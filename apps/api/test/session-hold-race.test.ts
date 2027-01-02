/**
 * **세션 하나로 여럿이 함께 저장하는 동안 그 세션을 끊는다**(`src/tenant.ts` 의 `holding`). 판을 세우지 않고 진짜로 겹친다 — 한 질의 앞에 붙잡는
 * 판(`guard-in-lock` · `auth-password-review` · `admin-deactivate-race`)이 못 세우는 차례를 찾는다.
 *
 * 재는 것은 셋이다 — 교착 0 · 500 0 · «끊었다» 고 답한 뒤에 보낸 저장이 커밋된 것 0. 시험은 짧다(2초 남짓). 잠금의 차례를 고쳤으면 오래 돌려 본다:
 *
 *   WB_RACE_SECONDS=30 pnpm vitest run --project api apps/api/test/session-hold-race.test.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { admin, adminOf, deadlockCount } from './accounts-fixtures'
import {
  addMember,
  createMenuNode,
  createPage,
  createProject,
  getTestDb,
  resetRealData,
  signup,
  withRealApi,
  type RealApiContext,
  type SignedUpUser,
  cookieOf,
  signIn,
  ORIGIN,
} from './helpers'

beforeEach(resetRealData)
afterEach(resetRealData)

const ROUNDS = 4
/** 주면 그 시간 동안 되풀이한다. */
const SECONDS = Number(process.env.WB_RACE_SECONDS ?? 0)
const SAVERS = 4

async function enter(ctx: RealApiContext, email: string, password: string, address: string): Promise<SignedUpUser['cookie'] | null> {
  const res = await signIn(ctx, email, password, { remoteAddress: address })
  return res.statusCode === 200 ? cookieOf(res) : null
}

describe('세션 하나로 겹쳐 저장하는 동안 끊기', () => {
  it(
    '로그아웃 · 비밀번호 바꾸기 · 비활성화와 섞여도 교착 0 · 500 0 · 끊은 뒤의 저장 0',
    async () => {
      await withRealApi(async (ctx) => {
        const boss = await adminOf(ctx)
        const people = [await signup(ctx), await signup(ctx), await signup(ctx)]
        const project = await createProject(ctx, boss.cookie)
        const menu = await createMenuNode(ctx, boss.cookie, project.id)
        const pages = [await createPage(ctx, boss.cookie, project.id, menu.id), await createPage(ctx, boss.cookie, project.id, menu.id)]
        for (const person of people) await addMember(ctx, project.id, person.user.id, 'owner')
        const before = await deadlockCount(getTestDb())
        const seen: number[] = []
        const late: number[] = []
        let saved = 0
        let slowest = 0
        const until = performance.now() + SECONDS * 1_000
        let node = 0

        const live = async (person: SignedUpUser, at: number): Promise<void> => {
          let password = person.password
          const call = (cookie: SignedUpUser['cookie'], method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
            ctx.app.inject({
              method,
              url,
              cookies: cookie,
              headers: { origin: ORIGIN },
              ...(payload ? { payload } : {}),
              remoteAddress: `10.9.${at}.1`,
            })
          for (let round = 0; SECONDS > 0 ? performance.now() < until : round < ROUNDS; round++) {
            const cookie = await enter(ctx, person.user.email, password, `10.9.${at}.1`)
            if (cookie === null) throw new Error(`다시 로그인하지 못했다: ${person.user.email}`)
            let endedAt = Infinity
            let stop = false
            const savers = Array.from({ length: SAVERS }, async (_, i) => {
              while (!stop) {
                const page = pages[(i + round) % pages.length]!
                const read = await call(cookie, 'GET', `/api/projects/${project.id}/pages/${page.id}`)
                if (read.statusCode !== 200) continue
                const sentAt = performance.now()
                const res =
                  i === 0
                    ? await call(cookie, 'PATCH', `/api/projects/${project.id}`, { description: `n${++node}` })
                    : await call(cookie, 'PATCH', `/api/projects/${project.id}/pages/${page.id}/ops`, {
                        baseSeq: read.json().headSeq,
                        ops: [{ op: 'add', path: '/root/children/-', value: { id: `n_${++node}`, type: 'Text', props: {} } }],
                      })
                seen.push(res.statusCode)
                if (res.statusCode < 300) saved++
                if (res.statusCode < 300 && sentAt > endedAt) late.push(res.statusCode)
              }
            })
            await new Promise((resolve) => setTimeout(resolve, 60 + 40 * ((at + round) % 3)))
            const how = (at + round) % 3
            const endsAt = performance.now()
            if (how === 0) {
              expect((await call(cookie, 'POST', '/api/auth/logout')).statusCode).toBe(204)
            } else if (how === 1) {
              const other = (await enter(ctx, person.user.email, password, `10.9.${at}.1`))!
              const next = `orange-tray-${at}-${round}`
              const res = await call(other, 'POST', '/api/auth/change-password', { currentPassword: password, newPassword: next })
              expect(res.statusCode, res.body).toBe(204)
              password = next
            } else {
              const off = await admin(ctx, boss.cookie, 'POST', `/users/${person.user.id}/deactivate`)
              expect(off.statusCode, off.body).toBe(200)
            }
            endedAt = performance.now()
            slowest = Math.max(slowest, endedAt - endsAt)
            await new Promise((resolve) => setTimeout(resolve, 60))
            stop = true
            await Promise.all(savers)
            if (how === 2) expect((await admin(ctx, boss.cookie, 'POST', `/users/${person.user.id}/activate`)).statusCode).toBe(200)
          }
        }
        await Promise.all(people.map(live))
        const deadlocks = (await deadlockCount(getTestDb())) - before
        console.log('[session hold race]', { sent: seen.length, saved, deadlocks, late: late.length, slowestEndMs: Math.round(slowest) })

        expect(saved).toBeGreaterThan(20)
        expect(seen.filter((status) => status >= 500)).toEqual([])
        expect(late).toEqual([])
        expect(deadlocks).toBe(0)
      })
    },
    60_000 + SECONDS * 2_000,
  )
})

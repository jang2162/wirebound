/**
 * **비밀번호 재설정 링크**(`src/repos/password-resets.ts` · 만들기는 `src/routes/admin-users.ts`). 링크를 쓰는 화면은 로그인 꾸러미의
 * `/recover` 다. 여기서는 이 앱이 더한 것을 본다 — 만든 관리자가 물러나면 링크도 죽는 것, 기록, 0.3 까지 보낸 `/reset/…` 링크.
 */
import { sql } from 'kysely'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hashTokenValue, randomTokenValue } from '../src/auth/token-hash'
import { insertApiToken } from '../src/repos/api-tokens'
import { RESET_BLOCKED, RESET_INACTIVE } from '../src/routes/admin-users'
import { RELOAD } from '../src/routes/auth'
import { RESET_UNUSABLE } from '../src/routes/password-reset'
import { WS_CLOSE } from '../src/ws/protocol'
import { admin, adminOf, auditActions, GOOD_PASSWORD, recover } from './accounts-fixtures'
import {
  createProject,
  ORIGIN,
  resetRealData,
  SESSION_COOKIE,
  signIn,
  signup,
  withApi,
  withProxiedRealApi,
  withRealApi,
  type SignedUpUser,
  type TestContext,
} from './helpers'
import { joinRoom } from './ws-client'

const DAY_MS = 86_400_000

async function makeReset(ctx: TestContext, cookie: SignedUpUser['cookie'], userId: string): Promise<string> {
  const res = await admin(ctx, cookie, 'POST', `/users/${userId}/reset-links`)
  expect(res.statusCode, res.body).toBe(201)
  return res.json().url
}

/** 0.3 이 만든 링크 — 원문은 링크에, 해시는 표에 있다. */
async function oldReset(ctx: TestContext, maker: string, userId: string): Promise<string> {
  const token = randomTokenValue()
  await ctx.db
    .insertInto('password_resets')
    .values({ user_id: userId, created_by: maker, token_hash: hashTokenValue(token), expires_at: new Date(Date.now() + DAY_MS) })
    .execute()
  return token
}

const exchange = (ctx: TestContext, token: string) =>
  ctx.app.inject({ method: 'POST', url: `/api/auth/resets/${token}/recovery`, headers: { origin: ORIGIN } })

const me = (ctx: TestContext, cookies: Record<string, string>) => ctx.app.inject({ url: '/api/auth/me', cookies })

describe('만들기', () => {
  it('201 이 주소와 만료(24 시간)를 낸다 — 주소는 이 서버의 `/recover` 이고 키는 `#` 뒤에 있다', async () => {
    await withApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const bob = await signup(ctx)
      const res = await admin(ctx, boss.cookie, 'POST', `/users/${bob.user.id}/reset-links`)
      expect(res.statusCode, res.body).toBe(201)
      expect(Object.keys(res.json()).sort()).toEqual(['expiresAt', 'url'])
      const url = new URL(res.json().url)
      expect([url.origin, url.pathname, url.search]).toEqual([ORIGIN, '/recover', ''])
      expect(url.hash.length).toBeGreaterThan(20)
      expect(Math.round((Date.parse(res.json().expiresAt) - Date.now()) / 3_600_000)).toBe(24)
      // 링크의 진짜 기한도 같다.
      const { rows } = await sql<{ hours: number }>`
        select round(extract(epoch from expires_at - now()) / 3600)::int as hours from core.one_time_link where user_id = ${bob.user.id}`.execute(
        ctx.db,
      )
      expect(rows).toEqual([{ hours: 24 }])
    })
  })

  it('2단계 인증도 초기화할지는 준 대로 링크에 적히고, 모르는 칸은 400 이다', async () => {
    await withApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const bob = await signup(ctx)
      const resets = async () =>
        (
          await sql<{ on: boolean }>`select reset_second_factor as on from core.one_time_link where user_id = ${bob.user.id}`.execute(
            ctx.db,
          )
        ).rows[0]!.on
      await makeReset(ctx, boss.cookie, bob.user.id)
      expect(await resets()).toBe(false)
      const on = await admin(ctx, boss.cookie, 'POST', `/users/${bob.user.id}/reset-links`, { resetSecondFactor: true })
      expect([on.statusCode, await resets()]).toEqual([201, true])
      expect((await admin(ctx, boss.cookie, 'POST', `/users/${bob.user.id}/reset-links`, { reset2fa: true })).statusCode).toBe(400)
    })
  })

  it('비활성 대상 409 · 관리자 아님 403 · 없는 사람 404', async () => {
    await withApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const bob = await signup(ctx)
      expect((await admin(ctx, boss.cookie, 'POST', `/users/${bob.user.id}/deactivate`)).statusCode).toBe(200)
      const off = await admin(ctx, boss.cookie, 'POST', `/users/${bob.user.id}/reset-links`)
      expect(off.statusCode).toBe(409)
      expect(off.json().error.message).toBe(RESET_INACTIVE)
      const plain = await signup(ctx)
      expect((await admin(ctx, plain.cookie, 'POST', `/users/${boss.user.id}/reset-links`)).statusCode).toBe(403)
      expect((await admin(ctx, boss.cookie, 'POST', '/users/00000000-0000-4000-8000-000000000000/reset-links')).statusCode).toBe(404)
    })
  })

  it('새 링크가 앞 링크를 막는다', async () => {
    await withApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const bob = await signup(ctx)
      const first = await makeReset(ctx, boss.cookie, bob.user.id)
      const second = await makeReset(ctx, boss.cookie, bob.user.id)
      expect((await recover(ctx, first, GOOD_PASSWORD)).statusCode).toBe(401)
      expect((await recover(ctx, second, GOOD_PASSWORD)).statusCode).toBe(204)
    })
  })
})

describe('쓰기', () => {
  it('새 비밀번호로 로그인 · 옛 비밀번호 401 · 그 사람의 세션 전부 401 · API 토큰은 그대로 · 기록 둘', async () => {
    await withApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const bob = await signup(ctx)
      const project = await createProject(ctx, bob.cookie)
      const apiToken = await insertApiToken(ctx.db, { projectId: project.id, userId: bob.user.id, name: 'cli' })
      const url = await makeReset(ctx, boss.cookie, bob.user.id)

      expect((await recover(ctx, url, GOOD_PASSWORD)).statusCode).toBe(204)
      expect((await recover(ctx, url, GOOD_PASSWORD)).statusCode).toBe(401)
      expect((await me(ctx, bob.cookie)).statusCode).toBe(401)
      expect((await signIn(ctx, bob.user.email, bob.password)).statusCode).toBe(401)
      expect((await signIn(ctx, bob.user.email, GOOD_PASSWORD)).statusCode).toBe(200)
      const viaToken = await ctx.app.inject({
        url: `/api/projects/${project.id}`,
        headers: { authorization: `Bearer ${apiToken.value}` },
      })
      expect(viaToken.statusCode).toBe(200)
      expect((await auditActions(ctx.db)).filter((action) => action.startsWith('reset.'))).toEqual(['reset.create', 'reset.use'])
    })
  })

  it('만든 관리자가 비활성화 · 해제되면 그 링크는 죽는다', async () => {
    await withApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const leaver = await adminOf(ctx)
      const demoted = await adminOf(ctx)
      const bob = await signup(ctx)
      const carol = await signup(ctx)
      const fromLeaver = await makeReset(ctx, leaver.cookie, bob.user.id)
      const fromDemoted = await makeReset(ctx, demoted.cookie, carol.user.id)
      expect((await admin(ctx, boss.cookie, 'POST', `/users/${leaver.user.id}/deactivate`)).statusCode).toBe(200)
      expect((await admin(ctx, boss.cookie, 'DELETE', `/users/${demoted.user.id}/admin`)).statusCode).toBe(200)
      expect((await recover(ctx, fromLeaver, GOOD_PASSWORD)).statusCode).toBe(401)
      expect((await recover(ctx, fromDemoted, GOOD_PASSWORD)).statusCode).toBe(401)
    })
  })
})

describe('0.3 까지 보낸 링크(`/reset/…`)', () => {
  it('열면 새 링크로 바꿔 준다 — 비밀번호를 정할 때까지 다시 열 수 있고, 정하면 함께 죽는다', async () => {
    await withApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const bob = await signup(ctx)
      const token = await oldReset(ctx, boss.user.id, bob.user.id)
      expect((await exchange(ctx, token)).statusCode).toBe(200)
      const again = await exchange(ctx, token)
      expect(Object.keys(again.json())).toEqual(['key'])
      expect((await recover(ctx, `${ORIGIN}/recover#${again.json().key}`, GOOD_PASSWORD)).statusCode).toBe(204)
      expect((await signIn(ctx, bob.user.email, GOOD_PASSWORD)).statusCode).toBe(200)
      const used = await exchange(ctx, token)
      expect([used.statusCode, used.json().error.message]).toEqual([404, RESET_UNUSABLE])
    })
  })

  it('만료 · 새 링크를 만든 뒤 · 만든 관리자가 해제된 뒤 · 없는 원문은 같은 404 다', async () => {
    await withApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const other = await adminOf(ctx)
      const people = [await signup(ctx), await signup(ctx), await signup(ctx)]
      const expired = await oldReset(ctx, boss.user.id, people[0]!.user.id)
      await sql`update password_resets set expires_at = now() - interval '1 second' where token_hash = ${hashTokenValue(expired)}`.execute(
        ctx.db,
      )
      const replaced = await oldReset(ctx, boss.user.id, people[1]!.user.id)
      await makeReset(ctx, boss.cookie, people[1]!.user.id)
      const orphaned = await oldReset(ctx, other.user.id, people[2]!.user.id)
      expect((await admin(ctx, boss.cookie, 'DELETE', `/users/${other.user.id}/admin`)).statusCode).toBe(200)
      const bodies = new Set<string>()
      for (const token of [expired, replaced, orphaned, 'A'.repeat(43)]) {
        const res = await exchange(ctx, token)
        expect(res.statusCode).toBe(404)
        bodies.add(res.body)
      }
      expect([...bodies]).toEqual([JSON.stringify({ error: { code: 'not-found', message: RESET_UNUSABLE } })])
    })
  })

  it('열어 둔 0.3 의 화면이 부르는 주소는 새로고침하라고 답한다', async () => {
    await withApi(async (ctx) => {
      await signup(ctx)
      for (const method of ['GET', 'POST'] as const) {
        const res = await ctx.app.inject({ method, url: '/api/auth/resets/anything', headers: { origin: ORIGIN } })
        expect([res.statusCode, res.json().error.message]).toEqual([409, RELOAD])
      }
    })
  })
})

describe('진짜로 커밋한다', () => {
  beforeEach(resetRealData)
  afterEach(resetRealData)

  it('그 사람의 열린 WS 가 `revoked` 로 닫힌다', async () => {
    await withRealApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const bob = await signup(ctx)
      const project = await createProject(ctx, bob.cookie)
      const probe = await joinRoom(ctx.port, project.id, bob.cookie[SESSION_COOKIE])
      try {
        expect((await recover(ctx, await makeReset(ctx, boss.cookie, bob.user.id), GOOD_PASSWORD)).statusCode).toBe(204)
        expect(await probe.waitClosed(2_000)).toMatchObject({ code: WS_CLOSE.revoked })
      } finally {
        probe.close()
      }
    })
  })

  it('적은 뒤 링크를 만드는 사이에 만든 관리자가 해제되면 409 이고, 그 링크는 남지 않는다', async () => {
    await withProxiedRealApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const maker = await adminOf(ctx)
      const bob = await signup(ctx)
      const hold = ctx.proxy.holdQuery('insert into core.one_time_link')
      const making = admin(ctx, maker.cookie, 'POST', `/users/${bob.user.id}/reset-links`)
      await hold.held
      // 거두는 쪽은 아직 없는 링크를 거둘 수 없다.
      const demoted = admin(ctx, boss.cookie, 'DELETE', `/users/${maker.user.id}/admin`)
      await new Promise((resolve) => setTimeout(resolve, 300))
      hold.release()
      const [made, off] = await Promise.all([making, demoted])
      expect(off.statusCode, off.body).toBe(200)
      expect([made.statusCode, made.json().error?.message]).toEqual([409, RESET_BLOCKED])
      const { rows } = await sql`select 1 from core.one_time_link`.execute(ctx.db)
      expect(rows).toEqual([])
    })
  })
})

/**
 * **CLI 로그인 승인**(`src/auth/logins.ts` 의 `connect`). 차례와 숫자와 비밀값은 로그인 꾸러미의 것이다. 여기서는 이 앱이 정한 것을 본다 — 어느
 * 프로젝트의 토큰인지와 그때의 역할, 멤버가 아닌 사람에게 프로젝트의 이름을 알리지 않는 것, 전의 토큰이 그대로 사는 것.
 */
import { startConnect, type Connect } from '@sillplate/auth/connect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adminOf } from './accounts-fixtures'
import {
  addMember,
  createProject,
  getTestDb,
  ORIGIN,
  resetRealData,
  signup,
  withProxiedRealApi,
  withRealApi,
  type RealApiContext,
  type SignedUpUser,
} from './helpers'

beforeEach(resetRealData)
afterEach(resetRealData)

interface Issued {
  token: string
  project: string
  name: string
}

/** CLI 쪽. 진짜 CLI 가 묶어 쓰는 코드다. */
const ask = (ctx: RealApiContext, data: object, name = 'mac'): Promise<Connect<Issued>> =>
  startConnect<Issued>({ server: `http://127.0.0.1:${ctx.port}`, name, data })

const requestOf = (connect: Connect<Issued>): string => new URL(connect.url).hash.slice(1)

/** 승인 화면이 보내는 것. */
const screen = (ctx: RealApiContext, who: SignedUpUser, step: 'review' | 'approve' | 'deny', payload: object) =>
  ctx.app.inject({ method: 'POST', url: `/api/auth/connect/${step}`, headers: { origin: ORIGIN }, cookies: who.cookie, payload })

async function approve(ctx: RealApiContext, who: SignedUpUser, connect: Connect<Issued>): Promise<string> {
  const res = await screen(ctx, who, 'approve', { request: requestOf(connect), userId: who.user.id })
  expect(res.statusCode, res.body).toBe(200)
  return res.json().code
}

const read = (ctx: RealApiContext, projectId: string, token: string) =>
  ctx.app.inject({ url: `/api/projects/${projectId}/tree`, headers: { authorization: `Bearer ${token}` } })

describe('CLI 로그인 승인', () => {
  it.each(['viewer', 'editor', 'owner'] as const)(
    '%s 가 승인하면 그 프로젝트의 토큰을 받는다 — 토큰은 그 사람의 역할만큼 된다',
    async (role) => {
      await withRealApi(async (ctx) => {
        const boss = await signup(ctx)
        const me = await signup(ctx)
        const project = await createProject(ctx, boss.cookie, { name: '주문 관리자' })
        const other = await createProject(ctx, boss.cookie)
        for (const { id } of [project, other]) await addMember(ctx, id, me.user.id, role)

        const connect = await ask(ctx, { projectId: project.id })
        const shown = await screen(ctx, me, 'review', { request: requestOf(connect) })
        expect(shown.json()).toMatchObject({
          status: 'waiting',
          name: 'mac',
          user: { id: me.user.id },
          details: { project: '주문 관리자', role, tokenName: null },
        })
        const { result, user } = await connect.finish(await approve(ctx, me, connect))
        expect(user.id).toBe(me.user.id)
        expect(result).toMatchObject({ project: '주문 관리자', name: 'wireb@mac' })

        expect((await read(ctx, project.id, result.token)).statusCode).toBe(200)
        expect((await read(ctx, other.id, result.token)).statusCode).toBe(404)
        const write = await ctx.app.inject({
          method: 'POST',
          url: `/api/projects/${project.id}/menu`,
          headers: { authorization: `Bearer ${result.token}` },
          payload: { parentId: null, title: '토큰이 만든 메뉴' },
        })
        expect(write.statusCode).toBe(role === 'viewer' ? 403 : 201)
      })
    },
  )

  it('전에 있던 토큰을 갈아 끼우지 않는다 — 다른 컴퓨터가 끊기지 않고, 목록에 이름으로 갈린다', async () => {
    await withRealApi(async (ctx) => {
      const me = await signup(ctx)
      const project = await createProject(ctx, me.cookie)
      const tokens: string[] = []
      for (const [name, data] of [
        ['집', {}],
        ['회사', {}],
        ['x'.repeat(40), { tokenName: '  배포 서버  ' }],
      ] as const) {
        const connect = await ask(ctx, { projectId: project.id, ...data }, name)
        tokens.push((await connect.finish(await approve(ctx, me, connect))).result.token)
      }
      for (const token of tokens) expect((await read(ctx, project.id, token)).statusCode).toBe(200)
      const listed = (await ctx.app.inject({ url: `/api/projects/${project.id}/tokens`, cookies: me.cookie })).json() as { name: string }[]
      expect(listed.map((row) => row.name).sort()).toEqual(['wireb@집', 'wireb@회사', '배포 서버'].sort())
    })
  })

  it('멤버가 아니면 프로젝트의 이름을 알리지 않는다 — 없는 프로젝트와 같은 답이고, 서비스 관리자도 그렇다', async () => {
    await withRealApi(async (ctx) => {
      const boss = await signup(ctx)
      const project = await createProject(ctx, boss.cookie, { name: '비밀 프로젝트' })
      const bodies = new Set<string>()
      for (const who of [await signup(ctx), await adminOf(ctx)])
        for (const projectId of [project.id, '00000000-0000-4000-8000-000000000000']) {
          const connect = await ask(ctx, { projectId })
          for (const step of ['review', 'approve'] as const) {
            const res = await screen(ctx, who, step, { request: requestOf(connect), userId: who.user.id })
            expect(res.statusCode).toBe(404)
            const { reason, userMessage } = res.json()
            bodies.add(JSON.stringify({ reason, userMessage }))
            expect(res.body).not.toContain('비밀 프로젝트')
          }
        }
      expect([...bodies]).toEqual([
        JSON.stringify({
          reason: 'project_not_found',
          userMessage: '이 계정으로는 이 프로젝트를 볼 수 없습니다. 프로젝트의 멤버인 계정으로 로그인하세요.',
        }),
      ])
    })
  })

  it('승인한 뒤 멤버에서 빠지면 토큰을 주지 않는다', async () => {
    await withRealApi(async (ctx) => {
      const boss = await signup(ctx)
      const me = await signup(ctx)
      const project = await createProject(ctx, boss.cookie)
      await addMember(ctx, project.id, me.user.id, 'editor')
      const connect = await ask(ctx, { projectId: project.id })
      const code = await approve(ctx, me, connect)
      const out = await ctx.app.inject({ method: 'DELETE', url: `/api/projects/${project.id}/members/${me.user.id}`, cookies: boss.cookie })
      expect(out.statusCode).toBe(204)
      await expect(connect.finish(code)).rejects.toMatchObject({ kind: 'refused', reason: 'project_not_found' })
      expect(await getTestDb().selectFrom('api_tokens').select('id').execute()).toEqual([])
    })
  })

  it('토큰을 만드는 순간에 멤버에서 빠지면 기다렸다가 그 토큰까지 지운다', async () => {
    await withProxiedRealApi(async (ctx) => {
      const boss = await signup(ctx)
      const me = await signup(ctx)
      const project = await createProject(ctx, boss.cookie)
      await addMember(ctx, project.id, me.user.id, 'editor')
      const connect = await ask(ctx, { projectId: project.id })
      const code = await approve(ctx, me, connect)
      const hold = ctx.proxy.holdQuery('INSERT INTO public.api_tokens')
      const finishing = connect.finish(code)
      await hold.held
      const removing = ctx.app.inject({ method: 'DELETE', url: `/api/projects/${project.id}/members/${me.user.id}`, cookies: boss.cookie })
      await new Promise((resolve) => setTimeout(resolve, 300))
      hold.release()
      const { result } = await finishing
      expect((await removing).statusCode).toBe(204)
      expect((await read(ctx, project.id, result.token)).statusCode).toBe(401)
    })
  })

  it('거부하면 그 요청은 끝이고, 로그인하지 않은 화면에는 아무것도 보이지 않는다', async () => {
    await withRealApi(async (ctx) => {
      const me = await signup(ctx)
      const project = await createProject(ctx, me.cookie)
      const connect = await ask(ctx, { projectId: project.id })
      const bare = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/connect/review',
        headers: { origin: ORIGIN },
        payload: { request: requestOf(connect) },
      })
      expect(bare.statusCode).toBe(401)
      expect((await screen(ctx, me, 'deny', { request: requestOf(connect) })).statusCode).toBeLessThan(300)
      await expect(connect.finish('123456')).rejects.toMatchObject({ kind: 'connect_expired' })
    })
  })
})

/**
 * **열어 둔 채 서버가 바뀐 편집기.** 0.3 이 준 쿠키로 실시간 연결이 다시 붙고, 그다음의 저장이 새 쿠키를 받는다. 핸드셰이크의 답에는 쿠키를 실을 수
 * 없어 연결은 옛 세션의 번호를 들고, 저장은 새 세션의 번호를 든다 — 둘이 같은 탭의 것이다.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hashTokenValue, randomTokenValue } from '../src/auth/token-hash'
import { WS_CLOSE } from '../src/ws/protocol'
import { closeDeadConnections } from '../src/ws/notify'
import { admin, adminOf, GOOD_PASSWORD } from './accounts-fixtures'
import {
  addMember,
  cookieOf,
  createMenuNode,
  createPage,
  createProject,
  dropSessions,
  getTestDb,
  ORIGIN,
  resetRealData,
  SESSION_COOKIE,
  sessionIds,
  signup,
  testConfig,
  withRealApi,
  type RealApiContext,
  type SignedUpUser,
} from './helpers'
import { WsProbe } from './ws-client'

const db = getTestDb()
const probes: WsProbe[] = []
beforeEach(resetRealData)
afterEach(resetRealData)
afterEach(() => {
  for (const probe of probes.splice(0)) probe.close()
})

const OLD = testConfig().sessionCookieName

/** 0.3 의 세션. 새 세션은 없앤다. */
async function oldSession(who: SignedUpUser): Promise<Record<string, string>> {
  const token = randomTokenValue()
  await db
    .insertInto('sessions')
    .values({ id: hashTokenValue(token), user_id: who.user.id, expires_at: new Date(Date.now() + 86_400_000) })
    .execute()
  await dropSessions(db, who.user.id)
  return { [OLD]: token }
}

async function open(ctx: RealApiContext, projectId: string, cookies: Record<string, string>): Promise<WsProbe> {
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('; ')
  const probe = WsProbe.openWith(ctx.port, projectId, cookie)
  probes.push(probe)
  await probe.waitFor('joined')
  return probe
}

async function scene(ctx: RealApiContext) {
  const me = await signup(ctx)
  const peer = await signup(ctx)
  const project = await createProject(ctx, me.cookie)
  await addMember(ctx, project.id, peer.user.id, 'editor')
  const menu = await createMenuNode(ctx, me.cookie, project.id)
  const page = await createPage(ctx, me.cookie, project.id, menu.id)
  const jar = await oldSession(me)
  return { me, peer, project, page, jar, url: `/api/projects/${project.id}/pages/${page.id}` }
}

const add = (id: string) => [{ op: 'add', path: '/root/children/-', value: { id, type: 'Text', props: {} } }]

describe('0.3 의 쿠키로 연 연결', () => {
  it('핸드셰이크는 새 세션을 만들지 않고, 첫 저장이 새 쿠키를 받는다 — 내 편집이 내 탭에 남의 것으로 돌아오지 않는다', async () => {
    await withRealApi(async (ctx) => {
      const fx = await scene(ctx)
      const mine = await open(ctx, fx.project.id, fx.jar)
      const other = await open(ctx, fx.project.id, fx.peer.cookie)
      expect(await sessionIds(db, fx.me.user.id)).toEqual([])

      const { connectionId } = await mine.waitFor('joined')
      const head = (await ctx.app.inject({ url: fx.url, cookies: fx.peer.cookie })).json().headSeq
      const saved = await ctx.app.inject({
        method: 'PATCH',
        url: `${fx.url}/ops`,
        cookies: fx.jar,
        headers: { 'x-wb-connection-id': connectionId },
        payload: { baseSeq: head, ops: add('n_rest') },
      })
      expect(saved.statusCode, saved.body).toBe(200)
      expect(saved.cookies.map((cookie) => cookie.name)).toContain(SESSION_COOKIE)
      await other.waitFor('page-changed')
      expect(mine.received.filter((frame) => frame.type === 'page-changed')).toEqual([])

      // 연결로 온 저장도 된다 — 옛 세션을 커밋까지 붙든다.
      mine.send(JSON.stringify({ type: 'patch', pageId: fx.page.id, baseSeq: saved.json().seq, ops: add('n_ws'), clientOpId: 'op1' }))
      expect(await mine.waitFor('patch-ack')).toMatchObject({ clientOpId: 'op1' })
    })
  })

  it('로그아웃하면 그 연결도 닫힌다', async () => {
    await withRealApi(async (ctx) => {
      const fx = await scene(ctx)
      const mine = await open(ctx, fx.project.id, fx.jar)
      const entered = await ctx.app.inject({ url: '/api/auth/me', cookies: fx.jar })
      const cookies = { ...fx.jar, ...cookieOf(entered) }
      expect((await ctx.app.inject({ method: 'POST', url: '/api/auth/sign-out', cookies, headers: { origin: ORIGIN } })).statusCode).toBe(
        204,
      )
      expect(await mine.waitClosed(2_000)).toMatchObject({ code: WS_CLOSE.revoked })
    })
  })

  it('비밀번호를 바꾸거나 비활성화하면 그 연결도 닫힌다', async () => {
    await withRealApi(async (ctx) => {
      const fx = await scene(ctx)
      const mine = await open(ctx, fx.project.id, fx.jar)
      const changed = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/change-password',
        cookies: cookieOf(await ctx.app.inject({ url: '/api/auth/me', cookies: fx.jar })),
        headers: { origin: ORIGIN },
        payload: { currentPassword: fx.me.password, newPassword: GOOD_PASSWORD },
      })
      expect(changed.statusCode, changed.body).toBe(204)
      expect(await mine.waitClosed(2_000)).toMatchObject({ code: WS_CLOSE.revoked })

      const boss = await adminOf(ctx)
      const theirs = await open(ctx, fx.project.id, await oldSession(fx.peer))
      expect((await admin(ctx, boss.cookie, 'POST', `/users/${fx.peer.user.id}/deactivate`)).statusCode).toBe(200)
      expect(await theirs.waitClosed(2_000)).toMatchObject({ code: WS_CLOSE.revoked })
    })
  })

  it('서버 명령처럼 이 프로세스가 모르게 끊긴 세션은 물어서 닫는다 — 남은 사람의 연결은 그대로다', async () => {
    await withRealApi(async (ctx) => {
      const fx = await scene(ctx)
      const mine = await open(ctx, fx.project.id, fx.jar)
      const other = await open(ctx, fx.project.id, fx.peer.cookie)
      await db.deleteFrom('sessions').where('user_id', '=', fx.me.user.id).execute()
      await closeDeadConnections(ctx.app)
      expect(await mine.waitClosed(2_000)).toMatchObject({ code: WS_CLOSE.revoked })
      other.send(JSON.stringify({ type: 'ping' }))
      await other.waitFor('pong')
    })
  })
})

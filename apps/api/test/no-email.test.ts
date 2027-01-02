/**
 * **이메일이 없는 계정**(첫 설정과 `admin create` 가 만든다). `users.email` 이 비울 수 없는 열이라 `<사용자 이름>@noemail.invalid` 를 적는다
 * (`src/accounts/no-email.ts`). **그 값은 DB 밖으로 나가지 않고, 로그인 이름으로 쓰이지 않는다.** 그 사람이 나오는 답을 모두 모아 글자를 찾는다.
 */
import { Writable } from 'node:stream'
import { sql } from 'kysely'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { admin, adminOf, GOOD_PASSWORD, joinWith, makeInvite } from './accounts-fixtures'
import {
  cookieOf,
  createMenuNode,
  createPage,
  createProject,
  ORIGIN,
  SESSION_COOKIE,
  signIn,
  testConfig,
  withApi,
  withRealApi,
  resetRealData,
  type SignedUpUser,
  type TestContext,
} from './helpers'
import { joinRoom } from './ws-client'

const FAKE = 'noemail.invalid'

async function namedOnly(ctx: TestContext, username: string): Promise<SignedUpUser> {
  await ctx.app.logins.createAdmin({ username, password: GOOD_PASSWORD })
  const res = await signIn(ctx, username, GOOD_PASSWORD)
  expect(res.statusCode, res.body).toBe(200)
  const cookie = cookieOf(res)
  return { user: (await ctx.app.inject({ url: '/api/auth/me', cookies: cookie })).json(), cookie, password: GOOD_PASSWORD }
}

describe('이메일이 없는 계정', () => {
  it('답, 초대, 기록, 목록, 로그, 토큰의 답 어디에도 지어낸 이메일이 없고 사용자 이름이 나온다', async () => {
    let logged = ''
    const loggerStream = new Writable({
      write(chunk, _encoding, done) {
        logged += String(chunk)
        done()
      },
    })
    const answers: Record<string, string> = {}
    await withApi(
      async (ctx) => {
        const boss = await namedOnly(ctx, 'boss')
        // 지어낸 값은 DB 에 정말 있다 — 아래의 «없다» 가 공허하지 않다.
        const { rows } = await sql<{ email: string }>`select email from users where id = ${boss.user.id}`.execute(ctx.db)
        expect(rows).toEqual([{ email: `boss@${FAKE}` }])
        expect(boss.user).toMatchObject({ email: 'boss', name: 'boss', isInstanceAdmin: true })

        const keep = (name: string, res: { body: string; statusCode: number }, status = 200) => {
          expect([name, res.statusCode, res.body]).toEqual([name, status, expect.any(String)])
          answers[name] = res.body
        }
        const as = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
          ctx.app.inject({ method, url, cookies: boss.cookie, headers: { origin: ORIGIN }, ...(payload ? { payload } : {}) })

        // 나간 CLI 의 로그인
        keep('login', await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'boss', password: GOOD_PASSWORD } }))
        keep('session', await as('GET', '/api/auth/session'))
        // 다른 프로젝트에 사용자 이름으로 넣는다
        const owner = await adminOf(ctx)
        const project = await createProject(ctx, owner.cookie)
        const P = `/api/projects/${project.id}`
        const added = await ctx.app.inject({
          method: 'POST',
          url: `${P}/members`,
          cookies: owner.cookie,
          payload: { email: 'Boss', role: 'editor' },
        })
        keep('member', added, 201)
        expect(added.json().email).toBe('boss')
        keep('members', await as('GET', `${P}/members`))
        keep('projects', await as('GET', '/api/projects'))

        // 편집, 코멘트, 스냅샷, 이력 — 누가 했는지가 나오는 것
        const menu = await createMenuNode(ctx, boss.cookie, project.id)
        const page = await createPage(ctx, boss.cookie, project.id, menu.id)
        const nodeId = (page.schema as { root: { id: string } }).root.id
        keep('comment', await as('POST', `${P}/pages/${page.id}/comments`, { nodeId, body: '안녕하세요' }), 201)
        keep('comments', await as('GET', `${P}/pages/${page.id}/comments`))
        keep('comment index', await as('GET', `${P}/comments/index`))
        keep('snapshot', await as('POST', `${P}/snapshots`, { tag: 'v1' }), 201)
        keep('snapshots', await as('GET', `${P}/snapshots`))
        keep('revisions', await as('GET', `${P}/pages/${page.id}/revisions`))

        // 토큰으로 온 답 — CLI 와 MCP 가 읽는 것이다
        const token = (await as('POST', `${P}/tokens`, { name: 'mcp' })).json().value as string
        for (const path of ['', '/members', '/tree', `/pages/${page.id}`, `/pages/${page.id}/comments`, '/snapshots', '/comments/index'])
          keep(`토큰 ${path}`, await ctx.app.inject({ url: `${P}${path}`, headers: { authorization: `Bearer ${token}` } }))

        // 관리자 화면
        const invite = await makeInvite(ctx, boss.cookie, { kind: 'multi' })
        expect((await joinWith(ctx, invite.token)).statusCode).toBe(201)
        keep('invites', await as('GET', '/api/admin/invites'))
        keep('reset', await admin(ctx, owner.cookie, 'POST', `/users/${boss.user.id}/reset-links`), 201)
        keep('off', await admin(ctx, owner.cookie, 'POST', `/users/${boss.user.id}/deactivate`))
        const as2 = (url: string) => ctx.app.inject({ url, cookies: owner.cookie })
        keep('users', await as2('/api/admin/users'))
        keep('audit', await as2('/api/admin/audit'))
        keep('admin projects', await as2('/api/admin/projects'))
        expect(answers.users).toContain('"email":"boss"')
        expect(answers.audit).toContain('"email":"boss"')
        // 기록의 칸에도 적지 않는다
        const { rows: audit } = await sql<{ row: string }>`select a::text as row from admin_audit a`.execute(ctx.db)
        expect(audit.length).toBeGreaterThan(3)
        expect(audit.filter(({ row }) => row.includes(FAKE))).toEqual([])
      },
      { config: { ...testConfig(), logLevel: 'info' as const }, loggerStream },
    )
    expect(Object.keys(answers).length).toBeGreaterThanOrEqual(24)
    expect(Object.entries(answers).filter(([, body]) => body.includes(FAKE))).toEqual([])
    expect(logged.length).toBeGreaterThan(1_000)
    expect(logged).not.toContain(FAKE)
  }, 30_000)

  it('지어낸 이메일로는 로그인도, 멤버 찾기도, 가입도 되지 않는다 — 없는 계정과 같은 답이다', async () => {
    await withApi(async (ctx) => {
      const boss = await namedOnly(ctx, 'boss')
      const fake = `boss@${FAKE}`
      const nobody = await signIn(ctx, 'nobody@example.com', GOOD_PASSWORD)
      for (const login of [fake, fake.toUpperCase()]) {
        const res = await signIn(ctx, login, GOOD_PASSWORD)
        expect([res.statusCode, res.json().userMessage]).toEqual([401, nobody.json().userMessage])
        const cli = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: login, password: GOOD_PASSWORD } })
        expect(cli.statusCode).toBe(401)
      }
      const project = await createProject(ctx, boss.cookie)
      const url = `/api/projects/${project.id}/members`
      for (const email of [fake, fake.toUpperCase()])
        expect((await ctx.app.inject({ method: 'POST', url, cookies: boss.cookie, payload: { email, role: 'viewer' } })).statusCode).toBe(
          404,
        )
      const { token } = await makeInvite(ctx, boss.cookie)
      expect((await joinWith(ctx, token, { email: `other@${FAKE}` })).statusCode).toBe(400)
    })
  })
})

describe('실시간', () => {
  beforeEach(resetRealData)
  afterEach(resetRealData)

  it('연결과 참가자 목록에도 없다', async () => {
    await withRealApi(async (ctx) => {
      const boss = await namedOnly(ctx, 'boss')
      const project = await createProject(ctx, boss.cookie)
      const probe = await joinRoom(ctx.port, project.id, boss.cookie[SESSION_COOKIE])
      await probe.waitFor('presence')
      probe.close()
      const frames = JSON.stringify(probe.received)
      expect(frames).toContain('"userName":"boss"')
      expect(frames).not.toContain(FAKE)
    })
  })
})

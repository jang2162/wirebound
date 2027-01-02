/**
 * **모든 라우트를 앱 전용 DB 로그인으로 한 번씩 부른다.** 그 로그인은 조직의 표에 권한이 없어, `request.tenant.run`(또는 `app.system`)을 빠뜨린
 * 질의는 권한 오류로 500 이 된다. 되돌리는 하네스(`withApi`)는 표의 주인으로 돌아 그것을 못 본다.
 *
 * 분모는 Fastify 가 등록한 라우트다. 새 라우트를 더하고 여기서 안 부르면 마지막 단언이 죽는다.
 */
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp, type RegisteredRoute } from '../src/app'
import { APP_DATABASE_URL, getAppDb, getTestDb, resetRealData, signup, testConfig, cookieOf, signIn } from './helpers'
import { GOOD_PASSWORD, recover } from './accounts-fixtures'
import { createDb, createPool } from '../src/db/client'
import { callSitesByFile } from './source-census'
import { legacyRoutes } from './legacy-routes'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64')
const THEME = readFileSync(new URL('./fixtures/0.1.2/sample.wbtheme', import.meta.url))
const BUTTON = { id: 'n_button01', type: 'Button', props: { label: '저장' } }
const PASSWORD = GOOD_PASSWORD

beforeAll(resetRealData)
afterAll(resetRealData)

describe('앱 전용 DB 로그인', () => {
  it('등록된 라우트를 모두 부른다 — 하나도 권한 오류로 안 죽는다', async () => {
    const routes: RegisteredRoute[] = []
    const app = await buildApp({ db: getAppDb(), config: testConfig(), onRoute: legacyRoutes(routes) })
    const called = new Set<string>()

    const as =
      (cookies: Record<string, string>) =>
      async (
        method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
        pattern: string,
        params: Record<string, string> = {},
        body?: unknown,
        status = 200,
      ) => {
        const [path, query] = pattern.split('?') as [string, string?]
        const url = path.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(params[name]!)).replace('*', params['*'] ?? '')
        const bytes = Buffer.isBuffer(body)
        const res = await app.inject({
          method,
          url: query === undefined ? url : `${url}?${query}`,
          cookies,
          ...(body === undefined ? {} : { payload: body as object }),
          ...(bytes ? { headers: { 'content-type': path.includes('theme') ? 'application/zip' : 'image/png' } } : {}),
        })
        called.add(`${method} ${path}`)
        expect(res.statusCode, `${method} ${url} — ${res.body.slice(0, 300)}`).toBe(status)
        return (res.headers['content-type'] ?? '').toString().includes('json') && res.body !== '' ? res.json() : null
      }

    try {
      const boss = await signup({ app, db: getTestDb() }, { email: 'boss@example.com', password: PASSWORD })
      await getTestDb().updateTable('users').set({ is_instance_admin: true }).where('id', '=', boss.user.id).execute()
      const admin = as(boss.cookie)
      const nobody = as({})

      // 서버와 계정
      await nobody('GET', '/health')
      await nobody('GET', '/ready')
      await nobody('GET', '/api/config')
      await admin('GET', '/api/auth/me')
      const { token: link } = await admin('POST', '/api/admin/invites', {}, { name: '동료', kind: 'multi' }, 201)
      await nobody('GET', '/api/auth/invites/:token', { token: link })
      const mateUser = await nobody(
        'POST',
        '/api/auth/invites/:token/signup',
        { token: link },
        { email: 'mate@example.com', name: '동료', password: PASSWORD },
        201,
      )
      const spare = await admin('POST', '/api/admin/invites', {}, { name: '거둘 것', kind: 'single' }, 201)
      await admin('GET', '/api/admin/invites')
      await admin('POST', '/api/admin/invites/:inviteId/revoke', { inviteId: spare.invite.id })
      const userId = mateUser.id as string
      const reset = await admin('POST', '/api/admin/users/:userId/reset-links', { userId }, undefined, 201)
      // 0.3 의 화면과 링크가 부르는 것
      await nobody('GET', '/api/auth/resets/:token', { token: 'old' }, undefined, 409)
      await nobody('POST', '/api/auth/resets/:token', { token: 'old' }, {}, 409)
      await nobody('POST', '/api/auth/resets/:token/recovery', { token: 'old' }, undefined, 404)
      expect((await recover({ app, db: getTestDb() }, reset.url, PASSWORD)).statusCode).toBe(204)
      called.add('POST /api/auth/recover')
      await nobody('POST', '/api/auth/login', {}, { email: 'mate@example.com', password: PASSWORD })
      const mate = as(cookieOf(await signIn({ app }, 'mate@example.com', PASSWORD)))
      await mate('POST', '/api/auth/password', {}, {}, 409)

      // 프로젝트, 메뉴, 페이지
      const P = '/api/projects/:projectId'
      const projectId = (await admin('POST', '/api/projects', {}, { name: '하나', slug: 'one' }, 201)).id as string
      const other = (await admin('POST', '/api/projects', {}, { name: '둘', slug: 'two' }, 201)).id as string
      const at = { projectId }
      await admin('GET', '/api/projects')
      await admin('GET', P, at)
      await admin('PATCH', P, at, { name: '하나 더' })
      await admin('POST', `${P}/members`, at, { email: 'mate@example.com', role: 'editor' }, 201)
      await admin('GET', `${P}/members`, at)
      await admin('PATCH', `${P}/members/:userId`, { ...at, userId }, { role: 'editor' })
      const menu = await admin('POST', `${P}/menu`, at, { parentId: null, title: '회원' }, 201)
      const doomed = await admin('POST', `${P}/menu`, at, { parentId: null, title: '지울 것' }, 201)
      await admin('GET', `${P}/menu`, at)
      await admin('PATCH', `${P}/menu/:nodeId`, { ...at, nodeId: menu.id }, { title: '회원 관리' })
      await admin('DELETE', `${P}/menu/:nodeId`, { ...at, nodeId: doomed.id }, undefined, 204)
      const page = await admin('POST', `${P}/pages`, at, { menuNodeId: menu.id, title: '목록' }, 201)
      const onPage = { ...at, pageId: page.id as string }
      await admin('PATCH', `${P}/pages/:pageId`, onPage, { title: '회원 목록' })
      await admin('PATCH', `${P}/pages/:pageId/ops`, onPage, {
        baseSeq: page.headSeq,
        ops: [{ op: 'add', path: '/root/children/-', value: BUTTON }],
      })
      const stored = await admin('GET', `${P}/pages/:pageId`, onPage)
      await admin('PUT', `${P}/pages/:pageId/schema`, onPage, { schema: stored.schema })
      await admin('GET', `${P}/pages/:pageId/revisions`, onPage)
      await admin('GET', `${P}/pages/:pageId/revisions?mine=true&fields=inverse`, onPage)
      await admin('GET', `${P}/tree`, at)

      // 코멘트
      const C = `${P}/pages/:pageId/comments`
      const posted = await mate('POST', C, onPage, { nodeId: BUTTON.id, body: '이 단추는?', idempotencyKey: 'k1' }, 201)
      await mate('POST', C, onPage, { nodeId: BUTTON.id, body: '이 단추는?', idempotencyKey: 'k1' })
      const onComment = { ...onPage, commentId: posted.comment.id as string }
      await mate('PATCH', `${C}/:commentId`, onComment, { body: '이 단추는 무엇인가?' })
      await admin('GET', C, onPage)
      await admin('GET', `${P}/comments/index`, at)
      await admin('POST', `${C}/renumber`, onPage)
      await mate('DELETE', `${C}/:commentId`, onComment)

      // 그림
      const image = await admin('POST', `${P}/assets`, at, PNG, 201)
      await admin('GET', `${P}/assets`, at)
      await admin('GET', `${P}/assets/:id`, { ...at, id: image.id })
      await admin('POST', `${P}/assets/claim`, { projectId: other }, { ids: [image.id], from: { projectId } })
      await admin('POST', '/api/me/assets/claim', {}, { ids: [image.id], from: { projectId } })
      await admin('GET', '/api/me/assets/:id', { id: image.id })

      // 공통코드
      const K = `${P}/codes`
      const code = { ...at, key: 'STATUS', value: 'ON' }
      await admin('POST', K, at, { key: 'STATUS', name: '상태' }, 201)
      await admin('PATCH', `${K}/:key`, code, { name: '사용 여부' })
      await admin('POST', `${K}/:key/items`, code, { value: 'ON', name: '사용' }, 201)
      await admin('PATCH', `${K}/:key/items/:value`, code, { name: '켜짐' })
      await admin('GET', K, at)
      await admin('GET', `${K}/usage?group=STATUS`, at)
      await admin('GET', `${K}/usage-counts`, at)
      await admin('DELETE', `${K}/:key/items/:value`, code, undefined, 204)
      await admin('DELETE', `${K}/:key`, code, undefined, 204)

      // 모듈과 표시 옵션
      for (const [base, params] of [
        [`${P}/modules`, at],
        ['/api/me/modules', {}],
      ] as const) {
        const { module } = await admin('POST', base, params, { name: '단추', nodes: [BUTTON] }, 201)
        const one = { ...params, moduleId: module.id as string }
        await admin('GET', base, params)
        await admin('GET', `${base}/:moduleId`, one)
        await admin('PATCH', `${base}/:moduleId`, one, { name: '큰 단추' })
        await admin('DELETE', `${base}/:moduleId`, one, undefined, 204)
      }
      await admin('PUT', `${P}/view-prefs`, at, { hiddenRegions: ['subpage.gnb'] })
      await admin('PUT', `${P}/view-prefs`, at, { hiddenRegions: [] })
      await admin('GET', `${P}/view-prefs`, at)

      // 테마
      const theme = await admin('POST', '/api/admin/theme-packages', {}, THEME, 201)
      const pack = { themeId: theme.themeId as string, version: theme.version as string }
      await admin('PATCH', '/api/admin/theme-packages/:themeId/:version', pack, { hidden: false })
      await admin('GET', '/api/theme-packages')
      await admin('GET', '/api/theme-packages/:themeId/:version/manifest', pack)
      await admin('GET', '/api/theme-packages/:themeId/:version/files/*', { ...pack, '*': 'theme.js' })
      const bound = await admin('GET', `${P}/theme`, at)
      await admin('GET', `${P}/theme/impact?themeId=${pack.themeId}&version=${pack.version}`, at)
      await admin('PUT', `${P}/theme`, at, { ...pack, tokens: {}, rev: bound.rev })

      // 스냅샷, 내보내기, 가져오기
      const shot = await admin('POST', `${P}/snapshots`, at, { tag: 'v1' }, 201)
      const onShot = { ...at, snapshotId: shot.id as string }
      await admin('GET', `${P}/snapshots`, at)
      await admin('GET', `${P}/snapshots/:snapshotId`, onShot)
      await admin('GET', `${P}/snapshot`, at)
      await admin('POST', `${P}/snapshots/:snapshotId/restore`, onShot)
      await admin('GET', `${P}/export/preview?format=html`, at)
      await admin('GET', `${P}/export?format=html`, at)
      await admin('POST', `${P}/pages/import`, at, { menuNodeId: menu.id, file: '페이지 JSON 이 아니다' }, 400)

      // 토큰
      const token = await mate('POST', `${P}/tokens`, at, { name: '도구' }, 201)
      const bearer = await app.inject({
        method: 'GET',
        url: `/api/projects/${projectId}/tree`,
        headers: { authorization: `Bearer ${token.value}` },
      })
      expect(bearer.statusCode, bearer.body).toBe(200)
      await mate('GET', `${P}/tokens`, at)
      await mate('GET', '/api/auth/tokens')
      await mate('DELETE', `${P}/tokens/:tokenId`, { ...at, tokenId: token.id }, undefined, 204)
      const again = await mate('POST', `${P}/tokens`, at, { name: '도구 둘' }, 201)
      await mate('DELETE', '/api/auth/tokens/:tokenId', { tokenId: again.id }, undefined, 204)
      await mate('DELETE', '/api/auth/tokens')

      // 관리자의 일
      await admin('GET', '/api/admin/users')
      await admin('GET', '/api/admin/projects')
      await admin('POST', '/api/admin/users/:userId/admin', { userId })
      await admin('DELETE', '/api/admin/users/:userId/admin', { userId })
      await admin('POST', '/api/admin/projects/:id/owner', { id: projectId }, { userId }, 409)
      await admin('POST', '/api/admin/users/:userId/deactivate', { userId })
      await admin('POST', '/api/admin/users/:userId/activate', { userId })
      await admin('GET', '/api/admin/audit')
      // 빌드한 zip 이 있느냐에 따라 200 이거나 404 다. DB 는 관리자인지만 본다.
      const zip = await app.inject({ method: 'GET', url: '/api/admin/theme-template.zip', cookies: boss.cookie })
      expect([200, 404]).toContain(zip.statusCode)
      called.add('GET /api/admin/theme-template.zip')

      // 지우기
      await admin('DELETE', `${P}/members/:userId`, { ...at, userId }, undefined, 204)
      await admin('DELETE', `${P}/pages/:pageId`, onPage, undefined, 204)
      await admin('DELETE', P, at, undefined, 204)
      await admin('POST', '/api/auth/logout', {}, undefined, 204)

      // 실시간은 업그레이드가 있어야 한다 — `withRealApi` 를 쓰는 ws-*.test.ts 가 같은 로그인으로 부른다.
      called.add('GET /api/projects/:projectId/ws')
      // 로그인 꾸러미가 단 라우트는 `setup-contract.test.ts` 가 같은 권한의 로그인으로 부른다.
      const shared = new Set(app.logins.routes.map((route) => `${route.method} ${route.path}`))
      const registered = routes.filter((route) => route.method !== 'HEAD').map((route) => `${route.method} ${route.url.replace(/\/$/, '')}`)
      expect(registered.length).toBeGreaterThan(90)
      expect([...new Set(registered)].filter((route) => !called.has(route) && !shared.has(route))).toEqual([])
    } finally {
      await app.close()
    }
  }, 60_000)

  it('대조 — 같은 로그인으로 조직의 표를 바로 부르면 권한 오류다', async () => {
    const db = createDb(createPool(APP_DATABASE_URL, () => undefined))
    try {
      await expect(db.selectFrom('projects').select('id').execute()).rejects.toThrow(/permission denied/)
      await expect(db.selectFrom('api_tokens').select('id').execute()).rejects.toThrow(/permission denied/)
    } finally {
      await db.destroy()
    }
  })
})

describe('조직을 가로지르는 자리', () => {
  it('`withSystem` 은 `system.ts` 에만 있고, 부르는 곳은 관리자의 사용자 · 기록뿐이다', () => {
    expect(Object.fromEntries(callSitesByFile('withSystem'))).toEqual({ 'system.ts': 1 })
    expect(Object.fromEntries(callSitesByFile('createSystem'))).toEqual({ 'app.ts': 1 })
    expect(Object.fromEntries(callSitesByFile('app\\.system'))).toEqual({ 'routes/admin-audit.ts': 1, 'routes/admin-users.ts': 5 })
  })

  it('`withTenant` 는 `tenant.ts` 에만 있다', () => {
    expect(Object.keys(Object.fromEntries(callSitesByFile('withTenant')))).toEqual(['tenant.ts'])
  })
})

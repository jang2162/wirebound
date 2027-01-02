/**
 * **조직 주소(`/api/v1/orgs/{orgSlug}/…`)와 옛 주소.** 분모는 Fastify 가 등록한 라우트다 — 한쪽에만 더한 라우트, 목록의 모양을 안 적은 라우트,
 * 조직 확인을 비껴간 라우트가 여기서 죽는다. 답의 내용은 옛 주소의 시험이 잰다. 여기서는 새 주소가 그것을 어떻게 옮기는지만 본다.
 */
import { randomUUID } from 'node:crypto'
import type { LightMyRequestResponse } from 'fastify'
import type { PageDocument } from '@wirebound/schema'
import { describe, expect, it } from 'vitest'
import type { RegisteredRoute } from '../src/app'
import { ORG_LISTS, ORG_PREFIX, successorOf } from '../src/http/org-scope'
import { ApiError, conflict, type ApiErrorCode } from '../src/errors'
import { problemCode } from '../src/http/problem'
import { guardMinOf } from './guarded-routes'
import { type AuthCookie, addMember, createMenuNode, createPage, createProject, signup, withApi, type TestContext } from './helpers'

const ORG = '/api/v1/orgs/default'
const PROBLEM = /^application\/problem\+json/

async function withRoutes(fn: (ctx: TestContext, routes: RegisteredRoute[]) => Promise<void>): Promise<void> {
  const routes: RegisteredRoute[] = []
  await withApi(
    (ctx) =>
      fn(
        ctx,
        routes.filter((route) => route.method !== 'HEAD'),
      ),
    { onRoute: (route) => routes.push(route) },
  )
}

const tidy = (url: string) => url.replace(/\/$/, '')
/** 옛 주소의 라우트를 새 주소의 꼴로. 조직 데이터가 아니면 `null`. */
const moved = (route: RegisteredRoute) => {
  const to = successorOf(tidy(route.url))
  return to === null ? null : `${route.method} ${to.replace('/orgs/default', '/orgs/:orgSlug')}`
}
const filled = (url: string, params: Record<string, string> = {}) =>
  tidy(url)
    .replace(/:(\w+)/g, (_, name: string) => params[name] ?? randomUUID())
    .replace('*', 'theme.js')

describe('두 주소의 짝', () => {
  it('옛 주소의 조직 라우트 76 이 모두 새 주소에 있고, 새 주소에만 있는 것은 없다 — 최소 역할도 같다', async () => {
    await withRoutes(async (_ctx, routes) => {
      const fresh = new Map(routes.filter((r) => r.url.startsWith(ORG_PREFIX)).map((r) => [`${r.method} ${tidy(r.url)}`, r]))
      const old = routes.filter((route) => moved(route) !== null)
      expect(old).toHaveLength(76)
      expect([...fresh.keys()].sort()).toEqual(old.map((route) => moved(route)).sort())
      for (const route of old) {
        expect(await guardMinOf(fresh.get(moved(route)!)!.preHandlers), moved(route)!).toBe(await guardMinOf(route.preHandlers))
      }
      // 앱의 라우트는 조직의 것, 계정과 서버의 것, sillplate 의 셋으로 빠짐없이 갈린다.
      const rest = routes.filter((route) => moved(route) === null && !route.url.startsWith(ORG_PREFIX)).map((route) => tidy(route.url))
      expect(rest.filter((url) => !/^\/(api\/(auth|admin|config)|health|ready)(\/|$)/.test(url))).toEqual([])
    })
  })

  it('목록의 표에 적은 라우트는 모두 있다', async () => {
    await withRoutes(async (_ctx, routes) => {
      const gets = new Set(routes.filter((route) => route.method === 'GET').map((route) => tidy(route.url)))
      expect(Object.keys(ORG_LISTS).filter((path) => !gets.has(ORG_PREFIX + path))).toEqual([])
    })
  })

  it('새 주소마다: 로그인하지 않으면 401, 없는 조직이면 같은 404 다 — 프로젝트가 있든 없든', async () => {
    await withRoutes(async (ctx, routes) => {
      const owner = await signup(ctx)
      const project = await createProject(ctx, owner.cookie)
      const answers = new Set<string>()
      for (const route of routes.filter((r) => r.url.startsWith(ORG_PREFIX) && !r.url.endsWith('/ws'))) {
        const method = route.method as 'GET'
        const out = await ctx.app.inject({ method, url: filled(route.url, { orgSlug: 'default', projectId: project.id }) })
        expect([out.statusCode, out.json().code], `${method} ${route.url}`).toEqual([401, 'unauthenticated'])
        const other = await ctx.app.inject({
          method,
          url: filled(route.url, { orgSlug: 'other', projectId: project.id }),
          cookies: owner.cookie,
        })
        expect(other.statusCode, `${method} ${route.url}`).toBe(404)
        expect(other.headers['content-type']).toMatch(PROBLEM)
        const { requestId, ...body } = other.json()
        expect(requestId).toBe(other.headers['x-request-id'])
        answers.add(JSON.stringify(body))
      }
      expect([...answers]).toHaveLength(1)
    })
  })
})

describe('답의 모양', () => {
  it('목록은 `{ data, nextCursor }` 이고 나머지는 옛 답과 같다 — 옛 답은 그대로이고 새 자리를 알린다', async () => {
    await withRoutes(async (ctx, routes) => {
      const owner = await signup(ctx)
      const project = await createProject(ctx, owner.cookie)
      const menu = await createMenuNode(ctx, owner.cookie, project.id, { title: '메뉴' })
      const page = await createPage(ctx, owner.cookie, project.id, menu.id, { title: '페이지' })
      const post = async (path: string, payload: object) => {
        const res = await ctx.app.inject({ method: 'POST', url: `/api/projects/${project.id}${path}`, cookies: owner.cookie, payload })
        expect(res.statusCode, res.body).toBe(201)
        return res.json()
      }
      const root = (page.schema as PageDocument).root.id
      await post(`/pages/${page.id}/comments`, { nodeId: root, body: '말' })
      await post('/modules', { name: '모듈', nodes: [{ id: 'n_b', type: 'Text', props: { content: '글' } }] })
      await post('/codes', { key: 'STATUS', name: '상태' })
      const shot = await post('/snapshots', { tag: 'v1' })

      const params = { projectId: project.id, pageId: page.id, snapshotId: shot.id }
      const skip = /\/ws$|\/export|\/:(id|moduleId|themeId)\b|\/theme\/impact$/
      let compared = 0
      for (const route of routes.filter((r) => r.method === 'GET' && moved(r) !== null && !skip.test(r.url))) {
        const query = route.url.endsWith('/usage') ? '?group=STATUS' : ''
        const url = filled(route.url, params)
        const old = await ctx.app.inject({ method: 'GET', url: url + query, cookies: owner.cookie })
        const next = await ctx.app.inject({ method: 'GET', url: successorOf(url)! + query, cookies: owner.cookie })
        expect([old.statusCode, next.statusCode], url).toEqual(url.includes('/admin/') ? [403, 403] : [200, 200])
        expect(old.headers.link, url).toBe(`<${successorOf(url)}>; rel="successor-version"`)
        expect(old.headers.deprecation).toMatch(/^@\d+$/)
        expect([next.headers.link, next.headers.deprecation]).toEqual([undefined, undefined])
        if (old.statusCode !== 200) continue
        const key = ORG_LISTS[successorOf(tidy(route.url))!.slice(ORG.length)]
        const was = old.json()
        // 덤프는 뜬 시각이 든다.
        if (url.endsWith('/snapshot')) expect(Object.keys(next.json())).toEqual(Object.keys(was))
        else if (key === undefined) expect(next.json(), url).toEqual(was)
        else if (key === null) expect(next.json(), url).toEqual({ data: was, nextCursor: null })
        else {
          const { [key]: data, ...rest } = was
          expect(next.json(), url).toEqual({ data, nextCursor: null, ...rest })
        }
        compared += 1
      }
      expect(compared).toBeGreaterThanOrEqual(17)
    })
  })

  it('파일은 두 주소가 같은 바이트를 준다', async () => {
    await withApi(async (ctx) => {
      const owner = await signup(ctx)
      const themes = (await ctx.app.inject({ method: 'GET', url: `${ORG}/theme-packages`, cookies: owner.cookie })).json().data
      const path = `/theme-packages/${themes[0].themeId}/${themes[0].latest}/files/theme.js`
      const [old, next] = await Promise.all(
        [`/api${path}`, `${ORG}${path}`].map((url) => ctx.app.inject({ method: 'GET', url, cookies: owner.cookie })),
      )
      expect([old!.statusCode, next!.statusCode]).toEqual([200, 200])
      expect(next!.rawPayload.equals(old!.rawPayload)).toBe(true)
      expect(next!.headers['content-type']).toBe(old!.headers['content-type'])
    })
  })

  it('새 주소로 쓴다 — 만들기 · 고치기 · 지우기가 옛 주소와 같은 상태와 답이다', async () => {
    await withApi(async (ctx) => {
      const owner = await signup(ctx)
      const call = (method: 'POST' | 'PATCH' | 'DELETE' | 'GET', path: string, payload?: object) =>
        ctx.app.inject({ method, url: `${ORG}${path}`, cookies: owner.cookie, ...(payload === undefined ? {} : { payload }) })
      const project = await call('POST', '/projects', { name: '새 주소', slug: 'new-address' })
      expect(project.statusCode).toBe(201)
      const { id } = project.json()
      expect((await call('PATCH', `/projects/${id}`, { name: '고침' })).json().name).toBe('고침')
      const module = await call('POST', '/personal-modules', {
        name: '내 것',
        nodes: [{ id: 'n_b', type: 'Text', props: { content: '글' } }],
      })
      expect(module.statusCode).toBe(201)
      expect((await call('DELETE', `/personal-modules/${module.json().module.id}`)).statusCode).toBe(204)
      expect((await call('DELETE', `/projects/${id}`)).statusCode).toBe(204)
    })
  })
})

describe('나눠 주기', () => {
  const walk = async (ctx: TestContext, url: string, cookie: AuthCookie) => {
    const pages: { id: string }[][] = []
    let cursor: string | null = null
    do {
      const res: LightMyRequestResponse = await ctx.app.inject({
        method: 'GET',
        url: `${url}?limit=2${cursor === null ? '' : `&cursor=${cursor}`}`,
        cookies: cookie,
      })
      expect(res.statusCode, res.body).toBe(200)
      pages.push(res.json().data)
      cursor = res.json().nextCursor
    } while (cursor !== null && pages.length < 10)
    return pages
  }

  it('코멘트 · 스냅샷 · 이력을 두 개씩 끝까지 읽으면 옛 주소의 전부와 같다 — 만든 때가 같은 줄이 있어도', async () => {
    await withApi(async (ctx) => {
      const owner = await signup(ctx)
      const project = await createProject(ctx, owner.cookie)
      const menu = await createMenuNode(ctx, owner.cookie, project.id, { title: '메뉴' })
      const page = await createPage(ctx, owner.cookie, project.id, menu.id, { title: '페이지' })
      const at = `/projects/${project.id}`
      for (let i = 0; i < 5; i += 1) {
        for (const [path, payload] of [
          [`/pages/${page.id}/comments`, { nodeId: (page.schema as PageDocument).root.id, body: `말 ${i}` }],
          ['/snapshots', { tag: `v${i}` }],
        ] as const) {
          const res = await ctx.app.inject({ method: 'POST', url: `/api${at}${path}`, cookies: owner.cookie, payload })
          expect(res.statusCode, res.body).toBe(201)
        }
        const { headSeq } = (await ctx.app.inject({ method: 'GET', url: `/api${at}/pages/${page.id}`, cookies: owner.cookie })).json()
        const ops = [{ op: 'add', path: '/root/children/-', value: { id: `n_${i}`, type: 'Text', props: { content: '글' } } }]
        const edit = await ctx.app.inject({
          method: 'PATCH',
          url: `/api${at}/pages/${page.id}/ops`,
          cookies: owner.cookie,
          payload: { baseSeq: headSeq, ops },
        })
        expect(edit.statusCode, edit.body).toBe(200)
      }
      // 밀리초로는 같고 마이크로초로만 갈리는 줄과, 아주 같은 줄.
      await ctx.db
        .updateTable('comments')
        .set({ created_at: '2026-01-01T00:00:00.000100Z' as never })
        .where('body', 'in', ['말 1', '말 2'])
        .execute()
      await ctx.db
        .updateTable('comments')
        .set({ created_at: '2026-01-01T00:00:00.000200Z' as never })
        .where('body', '=', '말 3')
        .execute()
      await ctx.db
        .updateTable('snapshots')
        .set({ created_at: '2026-01-01T00:00:00Z' as never })
        .where('tag', 'in', ['v1', 'v2', 'v3'])
        .execute()

      for (const path of [`/pages/${page.id}/comments`, '/snapshots', `/pages/${page.id}/revisions`]) {
        const all = (await ctx.app.inject({ method: 'GET', url: `/api${at}${path}`, cookies: owner.cookie })).json() as { id: string }[]
        const pages = await walk(ctx, `${ORG}${at}${path}`, owner.cookie)
        expect(all.length, path).toBeGreaterThanOrEqual(5)
        expect(
          pages.flat().map((item) => item.id),
          path,
        ).toEqual(all.map((item) => item.id))
        expect(
          pages.every((items) => items.length <= 2 && items.length > 0),
          path,
        ).toBe(true)
      }
      for (const query of ['cursor=!!', 'cursor=WyJ4Il0', 'limit=0', 'limit=201', 'limit=x']) {
        const res = await ctx.app.inject({ method: 'GET', url: `${ORG}${at}/snapshots?${query}`, cookies: owner.cookie })
        expect([res.statusCode, res.json().code], query).toEqual([400, 'validation_failed'])
      }
    })
  })
})

describe('오류', () => {
  it('상태와 코드의 표', () => {
    const of = (code: ApiErrorCode, issue?: string) =>
      problemCode(new ApiError(code, '', issue === undefined ? undefined : [{ path: '', message: '', code: issue }]))
    expect(of('bad-request')).toEqual({ status: 400, code: 'validation_failed', reason: 'invalid_request' })
    expect(of('validation-failed')).toEqual({ status: 400, code: 'validation_failed', reason: 'invalid_document' })
    expect(of('unauthenticated')).toEqual({ status: 401, code: 'unauthenticated' })
    expect(of('forbidden')).toEqual({ status: 403, code: 'permission_denied' })
    expect(of('not-found')).toEqual({ status: 404, code: 'not_found' })
    expect(of('snapshot-gone')).toEqual({ status: 404, code: 'not_found', reason: 'snapshot_gone' })
    expect(of('conflict')).toEqual({ status: 409, code: 'conflict' })
    expect(of('conflict', 'code-key-taken')).toEqual({ status: 409, code: 'conflict', reason: 'code_key_taken' })
    expect(of('asset-quota')).toEqual({ status: 409, code: 'conflict', reason: 'asset_quota' })
    expect(of('too-large')).toEqual({ status: 413, code: 'bad_request', reason: 'too_large' })
    expect(of('unsupported-media')).toEqual({ status: 415, code: 'bad_request', reason: 'unsupported_media' })
    expect(of('locked')).toEqual({ status: 423, code: 'locked' })
    expect(of('rate-limited')).toEqual({ status: 429, code: 'rate_limited' })
    expect(of('internal')).toEqual({ status: 500, code: 'internal_error' })
    expect(problemCode({ status: 503, code: 'internal', reason: 'export_busy' })).toEqual({
      status: 503,
      code: 'unavailable',
      reason: 'export_busy',
    })
    expect(conflict('x').extra).toBeUndefined()
  })

  it('사람에게 보일 문장은 `userMessage`, 칸마다의 정보는 `errors` 와 `issues` 에 함께 든다', async () => {
    await withApi(async (ctx) => {
      const owner = await signup(ctx)
      const url = '/projects'
      const [old, next] = await Promise.all(
        [`/api${url}`, `${ORG}${url}`].map((at) =>
          ctx.app.inject({ method: 'POST', url: at, cookies: owner.cookie, payload: { name: '', slug: 'ok' } }),
        ),
      )
      const { error } = old!.json()
      expect(next!.headers['content-type']).toMatch(PROBLEM)
      expect(next!.json()).toEqual({
        type: 'about:blank',
        title: 'Validation failed',
        status: 400,
        code: 'validation_failed',
        reason: 'invalid_request',
        requestId: next!.headers['x-request-id'],
        userMessage: error.message,
        issues: error.issues,
        errors: [expect.objectContaining({ path: 'name', message: expect.stringMatching(/^[\x20-\x7e]+$/) })],
      })
    })
  })

  it('프로젝트가 없는 것과 멤버가 아닌 것의 답이 같다', async () => {
    await withApi(async (ctx) => {
      const owner = await signup(ctx)
      const stranger = await signup(ctx)
      const project = await createProject(ctx, owner.cookie)
      const bodies = await Promise.all(
        [project.id, randomUUID()].map(async (id) => {
          const res = await ctx.app.inject({ method: 'GET', url: `${ORG}/projects/${id}/tree`, cookies: stranger.cookie })
          const { requestId, ...body } = res.json()
          expect(requestId).toMatch(/./)
          return body
        }),
      )
      expect(bodies[0]).toEqual(bodies[1])
      expect(bodies[0].code).toBe('not_found')
    })
  })

  it('테마 저장이 겹치면 지금 값을 함께 준다 — 두 주소에서', async () => {
    await withApi(async (ctx) => {
      const owner = await signup(ctx)
      const project = await createProject(ctx, owner.cookie)
      const theme = (await ctx.app.inject({ method: 'GET', url: `/api/projects/${project.id}/theme`, cookies: owner.cookie })).json()
      const payload = { themeId: theme.themeId, version: theme.version, tokens: {}, rev: theme.rev + 7 }
      const [old, next] = await Promise.all(
        ['/api', ORG].map((at) =>
          ctx.app.inject({ method: 'PUT', url: `${at}/projects/${project.id}/theme`, cookies: owner.cookie, payload }),
        ),
      )
      expect(Object.keys(old!.json())).toEqual(['error', 'current'])
      expect([next!.statusCode, next!.json().code, next!.json().current]).toEqual([409, 'conflict', old!.json().current])
    })
  })

  it('없는 주소: `/api/v1` 아래는 RFC 9457, 옛 주소는 봉투다', async () => {
    await withApi(async (ctx) => {
      const get = (url: string) => ctx.app.inject({ method: 'GET', url })
      expect((await get('/api/v1/nope')).json().code).toBe('not_found')
      expect((await get('/api/nope')).json().error.code).toBe('not-found')
    })
  })

  it('토큰은 조직 주소의 제 프로젝트에만 닿는다', async () => {
    await withApi(async (ctx) => {
      const owner = await signup(ctx)
      const mate = await signup(ctx)
      const [mine, other] = [await createProject(ctx, owner.cookie), await createProject(ctx, owner.cookie)]
      await addMember(ctx, mine.id, mate.user.id, 'viewer')
      const token = (
        await ctx.app.inject({ method: 'POST', url: `${ORG}/projects/${mine.id}/tokens`, cookies: owner.cookie, payload: { name: '도구' } })
      ).json()
      const get = (path: string) =>
        ctx.app.inject({ method: 'GET', url: `${ORG}${path}`, headers: { authorization: `Bearer ${token.value}` } })
      expect((await get(`/projects/${mine.id}/tree`)).statusCode).toBe(200)
      expect((await get(`/projects/${other.id}/tree`)).statusCode).toBe(404)
      expect((await get('/projects')).statusCode).toBe(401)
    })
  })
})

import { DEFAULT_ORG_SLUG } from '@sillplate/config'
import type { FastifyInstance } from 'fastify'
import { closeUpgradeAfterReply } from '../auth/plugin'
import { notFound, unauthenticated } from '../errors'
import { replyWithEnvelope } from './error-handler'
import { replyWithProblem } from './problem'

/** 조직 데이터의 주소. 조직이 생기기 전까지 `default` 만 받는다. */
export const ORG_PREFIX = '/api/v1/orgs/:orgSlug'

declare module 'fastify' {
  interface FastifyRequest {
    /** 조직 주소(`/api/v1/orgs/…`)로 왔는가. 목록을 나눠 주고 실시간 오류에 새 코드를 싣는다. */
    orgAddress: boolean
    /** 나눠 준 목록의 다음 커서. 핸들러가 적고 아래의 모양 옮기기가 싣는다. */
    nextCursor: string | null
  }
}

/**
 * 목록을 주는 라우트. 값은 옛 답에서 목록이 든 칸의 이름이고, 답이 배열 그대로였으면 `null` 이다. 조직 주소는 모두
 * `{ data, nextCursor }` 로 준다. 여기 없는 라우트가 배열을 주면 500 이다 — 새 목록을 더하고 적기를 잊은 것이다.
 */
export const ORG_LISTS: Readonly<Record<string, string | null>> = {
  '/projects': null,
  '/projects/:projectId/members': null,
  '/projects/:projectId/menu': null,
  '/projects/:projectId/pages/:pageId/revisions': null,
  '/projects/:projectId/pages/:pageId/comments': null,
  '/projects/:projectId/snapshots': null,
  '/projects/:projectId/tokens': null,
  '/projects/:projectId/modules': 'modules',
  '/projects/:projectId/assets': 'assets',
  '/projects/:projectId/codes': 'groups',
  '/projects/:projectId/codes/usage': 'usage',
  '/personal-modules': 'modules',
  '/theme-packages': null,
  '/admin-projects': null,
}

export function decorateOrgRequest(app: FastifyInstance): void {
  app.decorateRequest('orgAddress', false)
  app.decorateRequest('nextCursor', null)
}

/** 조직 주소의 라우트를 등록하기 전에 부른다. 로그인과 조직을 확인하고 답의 모양을 옮긴다. */
export function orgScope(app: FastifyInstance): void {
  app.setErrorHandler(replyWithProblem)

  // 라우트마다 하지 않는다 — 빠뜨린 라우트는 조직 확인 없이 열린다. 없는 조직과 속하지 않은 조직은 같은 404 다.
  app.addHook('onRequest', async (request, reply) => {
    request.orgAddress = true
    const refused = request.currentUser === null ? unauthenticated() : orgSlugOf(request.params) === DEFAULT_ORG_SLUG ? null : notFound()
    if (refused === null) return
    closeUpgradeAfterReply(request, reply)
    throw refused
  })

  app.addHook('preSerialization', async (request, reply, payload) => {
    if (reply.statusCode >= 400 || (request.method !== 'GET' && request.method !== 'HEAD')) return payload
    const path = request.routeOptions.url?.slice(ORG_PREFIX.length) ?? ''
    const key = ORG_LISTS[path]
    if (key === undefined) {
      if (Array.isArray(payload)) throw new Error(`목록의 모양이 정해지지 않았습니다(${path}) — http/org-scope.ts 의 ORG_LISTS 에 적습니다`)
      return payload
    }
    const { nextCursor } = request
    if (key === null) return { data: payload, nextCursor }
    const { [key]: data, ...rest } = payload as Record<string, unknown>
    return { data, nextCursor, ...rest }
  })
}

function orgSlugOf(params: unknown): string | undefined {
  return (params as { orgSlug?: string }).orgSlug
}

/** 이 주소들을 폐기하기로 한 때(RFC 9745). 없애는 날은 다음 메이저 버전이라 `Sunset` 은 보내지 않는다. */
const DEPRECATED_AT = `@${Date.UTC(2026, 11, 25) / 1000}`

const MOVED: readonly (readonly [from: string, to: string])[] = [
  ['/api/projects', '/projects'],
  ['/api/me/modules', '/personal-modules'],
  ['/api/me/assets', '/personal-assets'],
  ['/api/theme-packages', '/theme-packages'],
  ['/api/admin/theme-packages', '/theme-packages'],
  ['/api/admin/projects', '/admin-projects'],
]

/** 옛 주소의 새 자리. 조직 데이터가 아니면 `null` 이다. */
export function successorOf(url: string): string | null {
  const path = url.split('?', 1)[0]!
  const moved = MOVED.find(([from]) => path === from || path.startsWith(`${from}/`))
  return moved === undefined ? null : `/api/v1/orgs/${DEFAULT_ORG_SLUG}${moved[1]}${path.slice(moved[0].length)}`
}

/** 0.1.2 까지의 주소. 언제나 기본 조직이고 답의 모양은 그대로다. 다음 메이저 버전에서 이 등록을 지운다. */
export function legacyScope(app: FastifyInstance): void {
  app.setErrorHandler(replyWithEnvelope)
  app.addHook('onRequest', async (request, reply) => {
    const successor = successorOf(request.url)
    if (successor === null) return
    reply.headers({ deprecation: DEPRECATED_AT, link: `<${successor.replaceAll(/[<>"]/g, encodeURIComponent)}>; rel="successor-version"` })
  })
}

/**
 * 조직 주소(`/api/v1/orgs/…`)의 목록이 선 위에서 갖는 모양. 시험은 화면이 읽는 모양으로 본문을 적고, 가짜 `fetch` 가 이것으로 옮겨 싣는다.
 * 규칙은 서버의 `ORG_LISTS`(`apps/api/src/http/org-scope.ts`)다. 진짜 서버와 맞는지는 브라우저 시험(`build-test/`)이 본다.
 */
import { ORG_API } from '../src/api/org-api'

const KEYED: Record<string, string> = {
  modules: 'modules',
  'personal-modules': 'modules',
  assets: 'assets',
  codes: 'groups',
  usage: 'usage',
}

export async function orgWire(url: string, method: string | undefined, response: Response): Promise<Response> {
  const path = url.split('?')[0]!
  if (!path.startsWith(ORG_API) || (method ?? 'GET') !== 'GET' || response.status !== 200) return response
  if (response.headers.get('content-type') !== 'application/json') return response
  const body: unknown = await response.json()
  const reply = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })
  if (Array.isArray(body)) return reply({ data: body, nextCursor: null })
  const key = KEYED[path.split('/').at(-1)!]
  if (key === undefined || body === null || typeof body !== 'object' || !(key in body)) return reply(body)
  const { [key]: data, ...rest } = body as Record<string, unknown>
  return reply({ ...rest, data, nextCursor: null })
}

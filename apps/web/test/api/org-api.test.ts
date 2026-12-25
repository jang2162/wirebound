/**
 * **조직 주소의 답을 화면이 아는 모양으로 되돌리는 자리.** 본문은 선 위의 모양 그대로다(`apps/api/src/http/problem.ts` · `org-scope.ts`).
 * 화면은 옛 `code` 와 상태로 갈라지므로, 여기서 틀리면 409 재전송 · 잠금 안내 · 검증 이슈가 조용히 다른 갈래로 간다.
 */
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../src/api/client'
import { createHttpClient } from '../../src/api/http-client'
import { parseServerFrame } from '../../src/realtime/protocol'

function wire(...bodies: [status: number, body: unknown][]) {
  const urls: string[] = []
  const fetchImpl: typeof fetch = async (input) => {
    urls.push(String(input))
    const [status, body] = bodies[urls.length - 1]!
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status < 400 ? 'application/json' : 'application/problem+json' },
    })
  }
  return { urls, api: createHttpClient(fetchImpl) }
}

const ERRORS: [status: number, code: string, reason: string | undefined, shown: [number, string]][] = [
  [400, 'validation_failed', 'invalid_request', [400, 'bad-request']],
  [400, 'validation_failed', 'invalid_document', [422, 'validation-failed']],
  [401, 'unauthenticated', undefined, [401, 'unauthenticated']],
  [403, 'permission_denied', undefined, [403, 'forbidden']],
  [404, 'not_found', undefined, [404, 'not-found']],
  [404, 'not_found', 'snapshot_gone', [404, 'snapshot-gone']],
  [409, 'conflict', 'code_key_taken', [409, 'conflict']],
  [409, 'conflict', 'asset_quota', [409, 'asset-quota']],
  [413, 'bad_request', 'too_large', [413, 'too-large']],
  [415, 'bad_request', 'unsupported_media', [415, 'unsupported-media']],
  [423, 'locked', undefined, [423, 'locked']],
  [429, 'rate_limited', undefined, [429, 'rate-limited']],
  [500, 'internal_error', undefined, [500, 'internal']],
  [503, 'unavailable', 'result_unknown', [503, 'internal']],
  [418, 'teapot', undefined, [418, 'internal']],
]

describe('오류', () => {
  it.each(ERRORS)('%i %s(%s)', async (status, code, reason, shown) => {
    const issues = [{ path: 'name', message: '이름', code: 'x' }]
    const body = {
      type: 'about:blank',
      title: 'T',
      status,
      code,
      reason,
      requestId: 'r',
      userMessage: '서버 문장',
      issues,
      current: { rev: 3 },
    }
    const error = await wire([status, body])
      .api.getProject('p1')
      .catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    const { status: at, code: name, message, issues: listed, enveloped, current } = error as ApiError
    expect([at, name, message, listed, enveloped, current]).toEqual([...shown, '서버 문장', issues, true, { rev: 3 }])

    const frame = {
      type: 'patch-error',
      projectId: 'p',
      pageId: 'g',
      clientOpId: 'o',
      status,
      code,
      reason,
      message: '서버 문장',
      issues: [],
    }
    expect(parseServerFrame(JSON.stringify(frame))).toMatchObject({ status: shown[0], code: shown[1], message: '서버 문장' })
  })
})

describe('목록', () => {
  const comment = (id: string) => ({
    id,
    nodeId: 'n',
    body: '말',
    authorId: 'u',
    authorName: '가',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })

  it('나눠 준 코멘트를 끝까지 읽는다 — 커서를 그대로 돌려보낸다', async () => {
    const { api, urls } = wire(
      [200, { data: [comment('a'), comment('b')], nextCursor: 'x=/+' }],
      [200, { data: [comment('c')], nextCursor: null }],
    )
    expect((await api.listComments('p1', 'g1')).map((each) => each.id)).toEqual(['a', 'b', 'c'])
    const at = '/api/v1/orgs/default/projects/p1/pages/g1/comments?limit=200'
    expect(urls).toEqual([at, `${at}&cursor=x%3D%2F%2B`])
  })

  it('둘째 쪽이 실패하면 앞쪽만 주지 않고 실패한다', async () => {
    const { api } = wire(
      [200, { data: [comment('a')], nextCursor: 'x' }],
      [503, { status: 503, code: 'unavailable', userMessage: '잠시 뒤' }],
    )
    await expect(api.listComments('p1', 'g1')).rejects.toMatchObject({ status: 503, message: '잠시 뒤' })
  })

  it('옆에 온 값을 지킨다', async () => {
    const { api } = wire([200, { data: [], nextCursor: null, usedBytes: 7, limitBytes: 9, fileLimitBytes: 8 }])
    expect(await api.listAssets('p1')).toEqual({ assets: [], usedBytes: 7, limitBytes: 9, fileLimitBytes: 8 })
  })

  it.each([[[]], [{}], [{ data: {}, nextCursor: null }], [{ data: [] }], [null]])('목록의 모양이 아니면 끊는다 — %j', async (body) => {
    await expect(wire([200, body]).api.listProjects()).rejects.toMatchObject({ message: '서버 응답을 이해할 수 없습니다' })
  })
})

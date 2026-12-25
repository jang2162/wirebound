/**
 * 조직 데이터의 주소(`/api/v1/orgs/{orgSlug}/…`)와 그 주소의 오류. 조직이 하나뿐이라 이름은 늘 `default` 다.
 *
 * 화면은 옛 주소의 `code` 와 상태로 갈라진다(`ApiErrorCode`). 새 주소의 것을 여기 한 자리에서 그 이름으로 되돌려, 화면이 두 가지 이름을 알지
 * 않게 한다. 옮기는 표의 반대쪽은 `apps/api/src/http/problem.ts` 다.
 */
import type { ApiErrorCode } from './client'

/** `/api` 뒤에 붙는 부분. */
export const ORG_PATH = '/v1/orgs/default'
export const ORG_API = `/api${ORG_PATH}`

/** 모르는 `code` 는 `internal` 이다. */
export function screenError(status: number, code: unknown, reason: unknown): { status: number; code: ApiErrorCode } {
  switch (code) {
    case 'validation_failed':
      return reason === 'invalid_document' ? { status: 422, code: 'validation-failed' } : { status, code: 'bad-request' }
    case 'bad_request':
      if (reason === 'too_large') return { status, code: 'too-large' }
      return { status, code: reason === 'unsupported_media' ? 'unsupported-media' : 'bad-request' }
    case 'unauthenticated':
    case 'locked':
      return { status, code }
    case 'permission_denied':
      return { status, code: 'forbidden' }
    case 'not_found':
      return { status, code: reason === 'snapshot_gone' ? 'snapshot-gone' : 'not-found' }
    case 'conflict':
      return { status, code: reason === 'asset_quota' ? 'asset-quota' : 'conflict' }
    case 'rate_limited':
      return { status, code: 'rate-limited' }
    default:
      return { status, code: 'internal' }
  }
}

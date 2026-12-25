import { badRequest } from '../errors'

/**
 * 조직 주소의 나눠 주는 목록(`?limit=` · `?cursor=`). 커서는 마지막으로 준 줄의 정렬 열쇠다 — 그 사이 줄이 지워져도 다음 쪽이 어긋나지 않는다.
 * 부르는 쪽에는 뜻 없는 글자다.
 */
export interface PageRequest {
  limit: number
  /** 이 열쇠의 다음 줄부터. 첫 쪽이면 `null` 이다. */
  after: string[] | null
}

const DEFAULT_LIMIT = 100
const MAX_LIMIT = 200

export function encodeCursor(key: readonly string[]): string {
  return Buffer.from(JSON.stringify(key)).toString('base64url')
}

/** `keys` 는 열쇠 조각마다의 꼴이다. 안 맞으면 DB 에 닿기 전에 400 이다. */
export function pageRequest(query: unknown, keys: readonly RegExp[]): PageRequest {
  const { limit, cursor } = (query ?? {}) as { limit?: unknown; cursor?: unknown }
  const count = limit === undefined ? DEFAULT_LIMIT : Number(limit)
  if (!Number.isInteger(count) || count < 1 || count > MAX_LIMIT) throw badRequest(`limit 은 1–${MAX_LIMIT} 의 정수여야 합니다`)
  if (cursor === undefined) return { limit: count, after: null }
  let after: unknown
  try {
    after = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'))
  } catch {
    after = null
  }
  const valid =
    Array.isArray(after) && after.length === keys.length && after.every((part, i) => typeof part === 'string' && keys[i]!.test(part))
  if (!valid) throw badRequest('cursor 가 올바르지 않습니다 — 앞 답의 nextCursor 를 그대로 보냅니다')
  return { limit: count, after: after as string[] }
}

/** Postgres 가 `timestamptz::text` 로 낸 글자. 마이크로초까지 든다 — `Date` 로 옮기면 밀리초에서 잘려 줄을 건너뛴다. */
export const TIMESTAMP_KEY = /^\d{4,6}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d{1,6})?[+-]\d\d(:\d\d){0,2}$/
export const UUID_KEY = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
export const SEQ_KEY = /^[1-9]\d{0,15}$/

/** 한 줄 더 읽은 `rows` 를 자르고 다음 커서를 짓는다. */
export function cutPage<T>(rows: T[], limit: number, keyOf: (row: T) => string[]): { rows: T[]; next: string | null } {
  if (rows.length <= limit) return { rows, next: null }
  const kept = rows.slice(0, limit)
  return { rows: kept, next: encodeCursor(keyOf(kept[limit - 1]!)) }
}

import { safeError } from '@sillplate/telemetry/error'

/** 문구를 뺀 자리에 남기는 글. PostgreSQL 은 값이 틀렸거나 제약에 걸린 오류의 문구와 `detail` 에 행의 값을 싣는다. */
const NO_MESSAGE = '행의 값이 들 수 있어 문구를 표시하지 않습니다'

type Safe = Record<string, unknown>

const NAMES = ['code', 'constraint', 'table', 'column'] as const

/** 오류 한 줄. 행의 값이 섞이는 문구는 빼고 코드와 제약의 이름으로 말한다. */
export function errorMessage(error: unknown): string {
  const safe: Safe = safeError(error)
  if (typeof safe.message === 'string') return safe.message
  const names = NAMES.filter((key) => safe[key] !== undefined).map((key) => `${key} ${String(safe[key])}`)
  return names.length === 0 ? NO_MESSAGE : `${NO_MESSAGE}(${names.join(', ')})`
}

/**
 * 콘솔에 남길 오류. 문구, 스택, 원인을 낸다. `console.error(error)` 는 오류의 속성을 모두 찍어 행의 값과 접속 주소가 남으므로 쓰지 않는다.
 */
export function errorText(error: unknown): string {
  const safe: Safe = safeError(error)
  const head = `${String(safe.type)}: ${errorMessage(error)}`
  const cause = error instanceof Error && error.cause !== undefined ? `\n원인: ${errorText(error.cause)}` : ''
  return `${head}${typeof safe.stack === 'string' ? `\n${safe.stack}` : ''}${cause}`
}

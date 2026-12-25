import { HttpProblem, toProblemBody } from '@sillplate/http'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { failureOf, type Failure } from './error-handler'

const TITLES: Record<string, string> = {
  validation_failed: 'Validation failed',
  bad_request: 'Bad request',
  unauthenticated: 'Authentication required',
  permission_denied: 'Permission denied',
  not_found: 'Not found',
  conflict: 'Conflict',
  locked: 'Locked',
  rate_limited: 'Too many requests',
  internal_error: 'Internal server error',
  unavailable: 'Service unavailable',
}

const snake = (code: string) => code.replaceAll('-', '_')
/** `code-key-taken` → `Code key taken.` */
const english = (code: string) => `${code[0]!.toUpperCase()}${code.slice(1)}.`.replaceAll(/[-_]/g, ' ')

/** 옛 상태와 코드를 sillplate ADR-0006 「상태 코드와 공통 `code`」 로 옮긴다. */
export function problemCode({ status, code, issues, reason }: Pick<Failure, 'status' | 'code' | 'issues' | 'reason'>): {
  status: number
  code: string
  reason?: string
} {
  if (status === 503) return { status, code: 'unavailable', reason }
  if (status >= 500) return { status, code: 'internal_error' }
  if (status === 413) return { status, code: 'bad_request', reason: 'too_large' }
  if (status === 415) return { status, code: 'bad_request', reason: 'unsupported_media' }
  switch (code) {
    case 'validation-failed':
      return { status: 400, code: 'validation_failed', reason: 'invalid_document' }
    case 'forbidden':
      return { status, code: 'permission_denied' }
    case 'snapshot-gone':
      return { status, code: 'not_found', reason: 'snapshot_gone' }
    case 'asset-quota':
      return { status, code: 'conflict', reason: 'asset_quota' }
    case 'conflict': {
      const first = issues?.[0]?.code
      return { status, code: 'conflict', ...(first === undefined ? {} : { reason: snake(first) }) }
    }
    case 'bad-request':
      return status === 400 ? { status, code: 'validation_failed', reason: 'invalid_request' } : { status, code: 'bad_request' }
    default:
      return { status, code: snake(code) }
  }
}

/**
 * RFC 9457. 조직 주소(`/api/v1/orgs/…`)의 오류다. `title` 과 `errors[].message` 는 개발자가 읽는 영어이고, 사람에게 보일 문장은 `userMessage` 다.
 * 칸마다의 정보(노드 · 지금 값 · 심각도)는 `errors[]` 에 다 못 담겨 `issues` 로 그대로 함께 싣는다.
 */
export function replyWithProblem(error: unknown, request: FastifyRequest, reply: FastifyReply): void {
  const failure = failureOf(error, request)
  const { status, code, reason } = problemCode(failure)
  const problem = new HttpProblem({
    status,
    code,
    title: TITLES[code] ?? english(code).slice(0, -1),
    reason,
    userMessage: failure.message,
    errors: failure.issues?.map((issue) => ({
      path: issue.path,
      code: snake(issue.code ?? 'invalid'),
      message: issue.code === undefined ? 'Invalid value.' : english(issue.code),
    })),
    extensions: { ...failure.extra, ...(failure.issues === undefined ? {} : { issues: failure.issues }) },
  })
  if (failure.retryAfterSeconds !== undefined) reply.header('retry-after', String(failure.retryAfterSeconds))
  reply
    .status(status)
    .type('application/problem+json')
    .send(toProblemBody(problem, { requestId: request.id }).body)
}

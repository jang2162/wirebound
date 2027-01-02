import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { HttpProblem } from '@sillplate/http'
import { DbConnectionLostError } from '../db/connection-loss'
import { NulByteError } from '../db/nul-guard'
import { ProjectGoneError } from '../repos/projects'
import { ExportBusyError } from '../services/export-worker'
import { ApiError, ERROR_STATUS, notFound, type ApiErrorCode, type ApiErrorIssue } from '../errors'
import { replyWithProblem } from './problem'

/**
 * 본문이 상한을 넘었을 때 Fastify가 붙이는 상태 코드.
 *
 * **`errors.ts`의 `ERROR_STATUS`에 두지 않는다** — 그 표는 **우리가 던지는** 코드의 표이고
 * 413에 대응하는 `ApiErrorCode`가 없다. 여기 있는 것은 *"남이 던진 상태를 알아보는"* 값이다.
 */
const ERROR_STATUS_PAYLOAD_TOO_LARGE = 413

/**
 * **DB 가 답하지 않은 실패의 상태 코드** — 그 요청이 반영됐는지 모른다(`db/connection-loss.ts`).
 *
 * **500 이 아닌 것이 요점이다.** 웹은 봉투 있는 500 을 «그 요청은 커밋 전»으로 읽어 코멘트 게시를 «확정 안
 * 달림»으로 판정한다(`apps/web`의 `comment-panel.tsx`의 `knownRejection` 표) — COMMIT 응답만 잃은 판이 그 모양으로
 * 나가면 사용자가 고쳐 달아 **두 행**이 된다. 503 은 그 표가 이미 «모른다»로 읽는 줄이다(웹을 고치지 않는다).
 *
 * **`code`는 `internal` 그대로다.** 413 과 같은 자리다 — `ERROR_STATUS`는 **우리가 던지는** 코드의 표이고, 코드를
 * 새로 세우면 웹의 계약 표(`API_ERROR_CODES`)에도 한 줄이 늘어야 한다. 화면이 이 실패를 코드로 가를 일은 없다 —
 * 가르는 것은 숫자다.
 */
const ERROR_STATUS_DB_UNREACHABLE = 503

/**
 * 그 503 의 문장. **메서드로 가른다** — 쓰지 않는 요청(GET · HEAD · OPTIONS)에 «반영됐는지 알 수 없습니다»를 말하면 사용자는
 * «내가 무엇을 바꿨나»를 묻는다. 웹은 서버 문장을 그대로 그리므로(쓰기 장부 · 목록 · 조회) 여기 한 자리가 문장을 정한다.
 * 웹이 이 503 을 가르는 값은 숫자다 — 문장은 사람에게만 간다(`README.md` 「에러 형식」).
 */
export const DB_UNREACHABLE_WRITE_MESSAGE = '데이터베이스 연결이 끊겨 저장됐는지 확인하지 못했습니다'
export const DB_UNREACHABLE_READ_MESSAGE = '불러오지 못했습니다. 데이터베이스 연결이 끊겼습니다. 잠시 뒤 다시 시도하세요.'

/**
 * 쓰지 않는 요청인가 — 이 서버의 GET · HEAD 라우트는 사용자의 데이터를 바꾸지 않고, OPTIONS 는 라우트가 없다(그 503 은
 * 핸들러 앞의 세션 조회에서 난다).
 */
const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * **DB 가 답하지 않은 실패의 답 한 벌** — REST(아래 핸들러)와 WS `patch`(`ws/routes.ts`의 프레임 `catch`)가 같은 값을 낸다. 두
 * 진입점이 같은 `applyEdit`을 지나므로 같은 COMMIT 유실에 같은 답이어야 한다 — 한쪽이 500 이면 웹은 그 판을 «서버 오류»로 말하고
 * 그쪽 README 계약(500 은 커밋 전)이 거짓이 된다.
 */
export function dbUnreachableFailure(reads: boolean): { status: number; code: 'internal'; message: string } {
  return {
    status: ERROR_STATUS_DB_UNREACHABLE,
    code: 'internal',
    message: reads ? DB_UNREACHABLE_READ_MESSAGE : DB_UNREACHABLE_WRITE_MESSAGE,
  }
}

/**
 * **내보내기 줄이 넘쳤다** — 일을 받지 않았다(`services/export-worker.ts`의 «줄은 길이로 묶는다»). DB 503 과 숫자가 같고
 * `code`도 같은 `internal`이다(위 상수의 근거) — 둘 다 «지금은 못 한다»이고, 가르는 것은 `Retry-After` 머리와 문장이다.
 * 내보내기는 읽기뿐이라 «반영됐는지 모른다»가 걸리지 않는다.
 */
const ERROR_STATUS_EXPORT_BUSY = 503

/** Fastify 내부 오류(잘못된 JSON 등)가 갖는 `statusCode`를 안전하게 읽는다. */
function statusCodeOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return undefined
  const value = (error as { statusCode: unknown }).statusCode
  return typeof value === 'number' ? value : undefined
}

/**
 * 전역 에러 처리와 404 처리를 앱에 등록한다.
 *
 * - `ApiError`는 자신의 status·code·message(있으면 issues)를 그대로 응답한다.
 * - Fastify가 자체적으로 던지는 4xx 오류(깨진 JSON 본문 등)는 `bad-request`로 묶는다.
 * - **DB 가 답하지 않은 실패**(`DbConnectionLostError`)는 **503** — 결과를 모른다(`ERROR_STATUS_DB_UNREACHABLE`).
 * - **내보내기 줄이 넘침**(`ExportBusyError`)은 **503** + `Retry-After` — 일을 받지 않았다(`ERROR_STATUS_EXPORT_BUSY`).
 * - **글자의 NUL**(`NulByteError`)은 400 `bad-request` — 쓰기 전에 거절했다.
 * - **트리 쓰기가 기다리는 사이 지워진 프로젝트**(`ProjectGoneError`)는 404 `not-found`.
 * - 그 외 예상 못 한 예외는 500 `internal` 고정 메시지로 응답하고, 원본은 로그에만 남긴다.
 *   응답 본문에 원본 메시지를 실으면 내부 정보가 새어 나갈 수 있어 절대 쓰지 않는다.
 */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler(replyWithEnvelope)

  // 조직 주소와 그 옆(`/api/v1/…`)의 없는 주소는 RFC 9457 로 답한다.
  app.setNotFoundHandler((request, reply) => {
    const answer = request.url.startsWith('/api/v1/') ? replyWithProblem : replyWithEnvelope
    answer(notFound(), request, reply)
  })
}

/** 오류 하나를 답으로 옮기기 앞의 판정 — 옛 주소의 봉투와 조직 주소의 RFC 9457(`problem.ts`)이 같은 것을 쓴다. */
export interface Failure {
  status: number
  code: ApiErrorCode
  message: string
  issues?: ApiErrorIssue[]
  extra?: Record<string, unknown>
  /** 503 을 가르는 이름. 조직 주소만 싣는다 — 옛 주소는 문장과 `Retry-After` 로 가른다. */
  reason?: string
  retryAfterSeconds?: number
}

/** 이 앱의 오류 처리기. 표는 `registerErrorHandler` 의 설명이 갖는다. */
export function replyWithEnvelope(error: unknown, request: FastifyRequest, reply: FastifyReply): void {
  const { status, code, message, issues, extra, retryAfterSeconds } = failureOf(error, request)
  if (retryAfterSeconds !== undefined) reply.header('retry-after', String(retryAfterSeconds))
  reply.status(status).send({ error: { code, message, ...(issues ? { issues } : {}) }, ...extra })
}

/** 로그인 꾸러미가 거절한 것에 사람이 읽을 글이 없을 때 */
const PROBLEM_TEXT: Readonly<Record<number, string>> = {
  401: '로그인이 필요합니다',
  403: '다른 주소의 화면이나 암호화되지 않은 연결에서 보낸 요청이라 거절했습니다. 서버의 공개 주소로 접속하세요.',
}

/** 로그인 꾸러미(`@sillplate/auth`)가 던진 거절을 이 API 의 모양으로 옮긴다. */
function problemFailure({ status, reason, userMessage, errors }: HttpProblem): Failure {
  const code = (Object.keys(ERROR_STATUS) as ApiErrorCode[]).find((key) => ERROR_STATUS[key] === status) ?? 'bad-request'
  return {
    status,
    code,
    message: userMessage ?? PROBLEM_TEXT[status] ?? '요청을 처리하지 못했습니다',
    ...(errors === undefined
      ? {}
      : { issues: errors.map((error) => ({ path: error.path, code: error.code, message: error.userMessage ?? error.message })) }),
    ...(reason === undefined ? {} : { reason }),
  }
}

/** 서버의 고장이면 원본을 로그에 남긴다. 답에는 까닭을 싣지 않는다. */
export function failureOf(error: unknown, request: FastifyRequest): Failure {
  if (error instanceof ApiError) {
    const { status, code, message, issues, extra } = error
    return { status, code, message, issues, extra }
  }

  if (error instanceof HttpProblem && error.status < 500) return problemFailure(error)

  const statusCode = statusCodeOf(error)
  if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
    // **413만 문장을 갈라 적는다.** 나머지 4xx는 *"형식이 올바르지 않다"*가 참인데
    // 본문이 너무 큰 것은 **형식이 멀쩡한데 크기가 넘은 것**이라 그 문장이 거짓이다.
    //
    // **가져오기가 그 갈래를 흔한 것으로 만든다** — 파일 크기를 사용자가 정하기 때문이고,
    // 경계는 Fastify의 기본 본문 상한 1MiB다(`test/page-import.test.ts`의 *"파일 크기 — 상한은
    // 이미 하나 있다"*가 양쪽을 잰다). 우리 상한을 새로 두지 않는 것은
    // 이미 상한이 하나 있고 그것이 **우리 코드에 닿기 전에** 끊기 때문이다 — 두 벌이 되면
    // 어느 쪽이 끊었는지가 응답에서 갈리지 않는다.
    // **본문 상한에 문장을 단 라우트**(라우트 옵션 `config.tooLarge` — 그림 올리기)는 그 문장 · `too-large` 로 답한다. 상한을 넘은 본문은
    // 가드 전에 끊긴다(Fastify 가 `content-length` 를 보고 읽지 않는다) — 다른 라우트의 413 과 같은 자리이고 문장만 다르다.
    const tooLarge = (request.routeOptions.config as { tooLarge?: (length: number | null) => string } | undefined)?.tooLarge
    if (statusCode === ERROR_STATUS_PAYLOAD_TOO_LARGE && typeof tooLarge === 'function') {
      const length = Number(request.headers['content-length'])
      return { status: statusCode, code: 'too-large', message: tooLarge(Number.isFinite(length) ? length : null) }
    }
    const message = statusCode === ERROR_STATUS_PAYLOAD_TOO_LARGE ? '요청 본문이 너무 큽니다' : '요청 형식이 올바르지 않습니다'
    return { status: statusCode, code: 'bad-request', message }
  }

  // **DB 가 답하지 않았다 — 결과를 모른다**(위 상수). 아래 500 보다 먼저다.
  if (error instanceof DbConnectionLostError) {
    request.log.error(error, 'DB 연결이 끊겨 요청의 결과를 확인하지 못했습니다')
    const reads = READ_METHODS.has(request.method)
    return { ...dbUnreachableFailure(reads), reason: reads ? 'db_unreachable' : 'result_unknown' }
  }

  if (error instanceof ExportBusyError) {
    return {
      status: ERROR_STATUS_EXPORT_BUSY,
      code: 'internal',
      message: error.message,
      reason: 'export_busy',
      retryAfterSeconds: error.retryAfterSeconds,
    }
  }

  // **사용자가 보낸 글자에 NUL 이 있다**(`db/nul-guard.ts`의 `NulByteError`) — 쓰기 전에 거절했다.
  if (error instanceof NulByteError) {
    return { status: ERROR_STATUS['bad-request'], code: 'bad-request', message: error.message }
  }

  // **트리 쓰기가 기다리는 사이 프로젝트가 지워졌다**(`repos/projects.ts`의 `lockProjectTree`) — 가드가 지워진 프로젝트에
  // 내는 것과 같은 404 다(`auth/roles.ts`).
  if (error instanceof ProjectGoneError) {
    return { status: ERROR_STATUS['not-found'], code: 'not-found', message: error.message }
  }

  request.log.error(error, '처리하지 못한 예외가 발생했습니다')
  return { status: ERROR_STATUS.internal, code: 'internal', message: '서버 오류가 발생했습니다' }
}

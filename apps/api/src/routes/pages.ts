/**
 * 페이지 라우트: 조회·생성·수정·삭제, 그리고 스키마 검증 게이트
 * (`PUT .../schema`). `menuRoutes`(`routes/menu.ts`)와 같은 `/api/projects` prefix로
 * 등록한다(`app.ts`) — 파일은 분리하되 URL 네임스페이스는 공유한다. 이 파일의
 * 라우트는 전부 `/:projectId/pages`(그 아래 `/:pageId`, `/:pageId/schema`) 아래에 있다.
 *
 * HTTP·zod 검증만 다룬다 — SQL과 정렬·이동 불변식은 전부 `repos/pages.ts`에 맡긴다.
 * 권한 판정은 `auth/roles.ts`의 `projectGuard` 하나가 전담한다 — 이 파일은 역할을
 * 비교하지 않는다.
 *
 * **`PUT .../schema`가 설계서 「정방향 흐름」의 서버 게이트다.** 순서가 규격이다:
 * 1. 본문을 `z.strictObject({ schema: DocumentEnvelopeSchema })`로 파싱한다.
 *    실패(봉투가 깨짐) → 400 `bad-request`.
 * 2. `migrateDocument`로 최신 버전까지 올린다. 던지면(지원하지 않는 버전) → 400.
 * 3. `validatePage`를 부른다. **`error` 이슈가 있으면**(봉투는 멀쩡한데 카탈로그 규칙 위반)
 *    → 422 `validation-failed`, `issues`에 `ValidationIssue[]`를 그대로 싣는다(경고까지 함께).
 *    **경고만 있으면 저장된다** — 응답의 `warnings`에 실린다.
 *    선을 긋는 것은 `partitionIssues` 하나이고 파이프라인 6단계도 그것을 쓴다.
 * 4. 통과한 문서만 `applyEdit`(편집 파이프라인)에 태워 저장한다 — `PATCH .../ops`와
 *    **같은 쓰기 경로**다.
 * 1·3단계가 갈리는 이유: "요청이 잘못됨"(400)과 "내용이 처리 불가함"(422)은 다른
 * 성질이다(설계서 「에러 처리」). 1~3 중 어디서든 실패하면 저장(4단계)에 도달하지 못하므로
 * 기존 `schema`는 그대로 남는다 — 이 게이트가 존재하는 이유 자체다.
 *
 * **`pages.schema`를 바꾸는 경로는 파이프라인 하나뿐이다.** 그래서
 * 통째 교체인 `PUT`도 revision을 남긴다. 예외를 두면 이렇게 깨진다: PUT이 문서만
 * 갈아 끼우고 `head_seq`를 그대로 두면, 그 뒤 클라이언트가 보내는 undo(저장된
 * `inverse`의 재적용)가 **교체된 문서** 위에서 돈다. 경로가 어긋나면 409로 튕기지만
 * 우연히 살아 있으면 조용히 엉뚱한 값이 들어간다. `repos/pages.ts`에 revision 없이
 * `schema`를 쓰는 함수를 두지 않는 것도
 * 같은 이유다 — 두 번째 쓰기 경로가 있으면 그것을 부르는 순간 같은 구멍이 다시 난다.
 *
 * **`POST .../pages/import`가 설계서 「페이지 JSON」의 가져오기다.** 문서 편집 하나라면
 * 새 엔드포인트가 필요 없지만 **가져오기는 다르다** —
 * **페이지 생성 · 문서 쓰기 · 코멘트 넣기** 세 자원을 만진다. 두 요청으로 나누면
 * 중간 실패에서 **빈 페이지가 남는다.** 조율은 `services/page-import.ts`가
 * 한 트랜잭션 안에서 하고, 이 파일은 봉투를 읽어 넘기고 결과를 HTTP로 옮기기만 한다
 * (`routes/snapshots.ts`가 `services/restore.ts`에 대해 하는 것과 같은 배치).
 *
 * **`:pageId`와 겹치지 않는다.** `import`에 오는 메서드는 `POST`뿐이고 `/:projectId/pages`
 * 아래의 `POST`는 생성 하나라, 같은 메서드로 두 패턴이 맞붙는 자리가 없다
 * (`routes/comments.ts`의 `renumber`와 같은 근거).
 *
 * **`PATCH .../ops`는 같은 게이트를 부분 편집에 대해 수행한다.** 다만 검증·적용·
 * 이력 기록을 이 파일이 직접 하지 않고 `services/edit-pipeline.ts`의 `applyEdit`
 * 하나에 맡긴다 — WebSocket 핸들러가 같은 함수를 부르므로, 규칙이 이 파일에
 * 있으면 두 진입점이 갈라진다. **같은 이유로 그 본문의 zod 경계(모양·경로 제약·ops
 * 상한)도 이 파일에 두지 않는다** — `http/patch-ops.ts`에 있고 `ws/protocol.ts`가 그것을 그대로
 * import한다. **실패 사유를 상태 코드로 옮기는 표도 이 파일에 없다** —
 * `http/edit-outcome.ts`에 있고, `routes/comments.ts`도 그 표를 쓴다.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  CURRENT_DOCUMENT_VERSION,
  PageEnvelopeSchema,
  PAGE_KINDS,
  PAGE_LAYOUTS,
  migrateDocument,
  newPageDocument,
  parsePageJson,
  replaceDocumentOps,
  PageDescriptionSchema,
  partitionIssues,
  validatePage,
  type PageLayout,
  type PatchOp,
} from '@wirebound/schema'
import { requestActor } from '../auth/actor'
import { projectGuard, recheckProjectRole } from '../auth/roles'
import { containsLoneSurrogate, containsNulByte } from '../db/nul-guard'
import { badRequest, conflict, notFound, unauthenticated, validationFailed, type ApiError } from '../errors'
// **실패 사유 → 상태 코드 표는 `http/edit-outcome.ts`에 둔다** — `routes/comments.ts`도 같은 표를
// 쓴다(코멘트가 번호를 부여하려고 같은 파이프라인을 부른다). `withWarnings`가
// `http/warnings.ts`에 있는 것과 같은 이유다.
import { editOutcomeToApiError } from '../http/edit-outcome'
import { parseBody, parseParams } from '../http/parse'
// **`http/warnings.ts`에 둔다** — 아래 세 응답이 같은 것을 쓴다.
import { withWarnings } from '../http/warnings'
import { OpsBody } from '../http/patch-ops'
import { lockConflictError } from '../lock/check'
import { applyEdit } from '../services/edit-pipeline'
import { runEditTransaction } from '../services/lost-commit'
import { broadcastOrigin, notifyMenuChanged, notifyPageChanged, pageStaleOnLateCommit } from '../ws/notify'
import { bumpMenuRev } from '../repos/menu'
import { runTreeTransaction } from '../services/tree-write'
import { importPage, type PageImportOutcome } from '../services/page-import'
import {
  MenuNodeNotFoundError,
  deletePage,
  findPageById,
  insertPage,
  lockPageMeta,
  staleMetaFields,
  updatePage,
  type PageRecord,
} from '../repos/pages'
import { roomOf } from '../ws/room-key'

const ProjectIdParams = z.object({ projectId: z.uuid() })
const PageParams = z.object({ projectId: z.uuid(), pageId: z.uuid() })

const Title = z.string().min(1, '제목을 입력하세요').max(200, '제목은 200자 이하여야 합니다')
/**
 * **수를 여기 적지 않는다** — 상한도 `null` 허용도 `@wirebound/schema`의
 * `PageDescriptionSchema` 하나가 갖는다(`routes/comments.ts`의 `Body`가
 * `COMMENT_BODY_MAX_LENGTH`에 대해 하는 것과 같은 자세). 그 수를 여기와 봉투에
 * 두 벌 두면 한쪽만 고쳐도 아무것도 안 죽는다.
 */
const Description = PageDescriptionSchema

/** `repos/menu.ts`의 `sortOrder`와 같은 이유(음수는 여기서 400, 형제 수보다 큰 값은 저장소가 클램프한다). */
const SortOrder = z.int().min(0)

/** `z.strictObject`라 선언되지 않은 키가 오면 그 자체로 400이다(`routes/menu.ts`와 같은 관례). */
const CreatePageBody = z
  .strictObject({
    menuNodeId: z.uuid(),
    title: Title,
    description: Description.optional(),
    /**
     * 페이지 레이아웃(`@wirebound/schema` 의 `newPageDocument`) — 팝업은 뿌리 `Popup`(제목 = 페이지 이름 · 바닥 `[취소][저장]`). 없으면 `kind` 에서
     * 짓는다 — `kind: 'popup'` 이면 팝업, 그 밖은 빈 레이아웃. **기본값이 `blank` 인 까닭:** API · MCP · 케이스 픽스처가 만든 페이지가 테마의 틀을
     * 얻으면 노드 좌표 · 그림 크기가 테마마다 바뀐다 — 사람의 기본값(`subpage`)은 에디터가 실어 보낸다.
     */
    layout: z.enum(PAGE_LAYOUTS as [PageLayout, ...PageLayout[]]).optional(),
    /** 페이지의 종류 — `kind: 'popup'` 은 `layout: 'popup'` 과 같다. 둘이 어긋나면 400. */
    kind: z.enum(PAGE_KINDS).optional(),
  })
  .superRefine((body, ctx) => {
    if (body.kind === undefined || body.layout === undefined) return
    if ((body.kind === 'popup') !== (body.layout === 'popup')) {
      ctx.addIssue({ code: 'custom', path: ['layout'], message: `kind(${body.kind})와 layout(${body.layout})이 서로 맞지 않습니다` })
    }
  })

/**
 * **고치기 전 값**(아래 `PATCH` 핸들러의 머리말). 칸마다 선택이고, 준 칸만 견준다.
 *
 * **바꿀 값의 규칙(`Title`·`Description`)으로 재지 않는다** — 이것은 저장할 값이 아니라 **견줄 값**이다. 규칙이
 * 바뀐 날(상한이 줄면) 옛 규칙으로 저장된 값을 바탕으로 보낸 요청이 400 이 되면, 그 값을 고칠 길이 막힌다.
 * 모양만 본다 — 제목은 문자열, 설명은 문자열이나 `null`. 크기는 본문 상한이 막는다.
 */
const MetaBase = z.strictObject({
  title: z.string().optional(),
  description: z.string().nullable().optional(),
})

/**
 * 필드가 전부 optional이므로, 빈 본문(`{}`)이 통과하지 않도록 `.refine`으로 따로 막는다(`routes/menu.ts`와 같은 관례).
 *
 * **`base`가 오면 그 칸은 바꾸는 메타 칸(제목 · 설명)과 같은 집합이어야 한다** — 규칙이 셋이고 문장도 셋이다:
 *
 * 1. **바꾸지 않는 칸의 바탕은 400** — `{ description, base: { title } }`. 받아 주면 «제목이 그대로면 설명을 쓴다»는
 *    **조건부 쓰기**가 되는데, 그것은 이 모델이 약속한 것(«내가 고친 칸이 고치는 동안 안 바뀌었다»)이 아니다.
 *    `base`만 오는 것도 바꿀 값이 없는 것이라 같은 400 이다.
 * 2. **바꾸는 메타 칸마다 바탕이 있어야 한다 — 없으면 400.** `{ description, base: {} }`를 받아 주면 «바탕 있음»의
 *    길을 타고 **아무것도 견주지 않고** 쓴다(`every`가 빈 집합에 참이다). 그 자체는 해가 없지만(바탕 없는 것과 같다),
 *    클라이언트가 바탕 칸을 `undefined`로 떨구면(`JSON.stringify`가 키를 지운다) 그 결함이 400 이 아니라
 *    **조용한 덮임**으로 나타난다. `{ title, description, base: { title } }`도 같다 — 받아 주면 설명은 견주지 않고 쓴다.
 * 3. **순서 · 소속 메뉴(`sortOrder`·`menuNodeId`)는 바탕과 한 본문에 못 싣는다 — 400.** 바탕이 있으면
 *    핸들러가 **이 행을 먼저** 잡고(`lockPageMeta`) 그 뒤 `updatePage`가 **형제 행**을 잡는다 — 바탕 없는 자리
 *    옮기기(형제 → 이 행)와 잠금 순서가 거꾸로라, 동시에 오면 교착이 는다.
 *    웹은 이 조합을 안 보낸다(이름 변경 · 설명 · 순서 · 이동이 각각 따로 간다). 막는 것이 잠금 순서를 고치는 것보다
 *    싸다 — 그 둘은 이 모델 밖이다(아래 핸들러 머리말).
 *
 * **셋은 차례로 보고 처음 어긋난 하나만 말한다**(`abort`) — `{ description, base: { title } }`는 1 과 2 를 함께 어기는데,
 * 둘을 다 말하면 고칠 것이 둘로 읽힌다(바탕 칸이 틀린 것 하나다).
 */
const UpdatePageBody = z
  .strictObject({
    title: Title.optional(),
    description: Description.optional(),
    menuNodeId: z.uuid().optional(),
    sortOrder: SortOrder.optional(),
    base: MetaBase.optional(),
  })
  .refine(({ base: _base, ...changes }) => Object.keys(changes).length > 0, { message: '변경할 값이 없습니다' })
  .refine(({ base, ...changes }) => Object.keys(base ?? {}).every((field) => field in changes), {
    path: ['base'],
    message: 'base는 변경하는 값에만 지정할 수 있습니다',
    abort: true,
  })
  .refine(
    ({ base, title, description }) =>
      base === undefined || ((title === undefined || 'title' in base) && (description === undefined || 'description' in base)),
    { path: ['base'], message: 'base에 변경할 제목과 설명이 필요합니다', abort: true },
  )
  .refine(({ base, sortOrder, menuNodeId }) => base === undefined || (sortOrder === undefined && menuNodeId === undefined), {
    path: ['base'],
    message: '순서와 메뉴 이동은 base와 함께 보낼 수 없습니다. 따로 보내세요.',
  })

/**
 * **페이지 메타 충돌의 이슈 코드.** 이 라우트가 내는 409 는 이것뿐이지만 **코드로 가른다** — 문장으로
 * 가르면 문장을 고치는 날 화면이 조용히 갈래를 잃는다(`routes/comments.ts`의 `REUSED_KEY`와 같은 자세).
 * 웹은 이 코드를 `apps/web/src/api/page-meta.ts`의 `PAGE_META_CHANGED`로 같은 글자로 든다.
 */
export const PAGE_META_CHANGED = 'page-meta-changed'
const PAGE_META_CHANGED_MESSAGE = '다른 곳에서 페이지를 변경했습니다'

/**
 * `PUT .../schema`의 본문. `schema` 하나만 선언한다 — 그 밖의 키는 게이트 1단계에서
 * 바로 400이다. `PageEnvelopeSchema`(`@wirebound/schema`)가 봉투(버전·루트 노드
 * 트리·화면 상태 목록) 형태를 검사한다: `version`은 양의 정수, 각 노드는 `id`(패턴 일치)·`type`을
 * 갖고 선언되지 않은 키(예: `style`)를 갖지 않으며, 상태 목록은 이름 · 수 · 겹침 규칙을 지킨다.
 */
const PutSchemaBody = z.strictObject({ schema: PageEnvelopeSchema })

/**
 * `POST .../pages/import`의 본문.
 *
 * **`file`을 `z.unknown()`으로 받는 것이 의도다.** 봉투를 zod로 여기서 다시 선언하면
 * *"모르는 `wireboundVersion`은 그 값을 말한다"*·*"`comments[].marker`는 `schema`의 노드로
 * 가라"* 같은 문장이 사라지고 일반 zod 오류가 나간다. 그 판정은 `@wirebound/schema`의
 * `parsePageJson` 하나가 갖고 **웹의 미리보기가 같은 함수를 쓴다** — 그래야 화면이 통과시킨
 * 파일을 서버가 다른 이유로 거절하는 일이 없다.
 *
 * **`title`은 파일의 제목을 덮는다.** 없으면 파일의 것을 쓴다 — `services/page-import.ts`의
 * `PageImportInput.title`에 근거가 있다.
 */
const ImportPageBody = z.strictObject({
  menuNodeId: z.uuid(),
  file: z.unknown(),
  title: Title.optional(),
})

/**
 * 가져오기 실패를 HTTP 에러로 옮긴다. **매핑 표가 곧 이 함수다**(`http/edit-outcome.ts`·
 * `routes/snapshots.ts`의 `restoreOutcomeToApiError`와 같은 관례).
 *
 * **`default` 절을 두지 않는다** — `PageImportOutcome`에 갈래가 늘면 "값을 반환하지 않고
 * 끝나는 경로가 있다"로 컴파일이 깨진다. `default`를 두면 새 갈래가 조용히 엉뚱한 상태
 * 코드로 나간다.
 *
 * **`edit-failed`만 다른 표로 넘긴다.** 그 실패는 편집 파이프라인의 것이고, 같은 위험에
 * 대한 규칙을 두 벌로 두면 한쪽만 고쳐진다.
 */
function pageImportOutcomeToApiError(outcome: Exclude<PageImportOutcome, { kind: 'imported' }>): ApiError {
  switch (outcome.kind) {
    case 'unsupported-version':
      return badRequest(outcome.message)
    case 'invalid-document':
      // 이슈의 `nodeId`가 **파일의 id**다 — 사용자에게 남는 것이 파일뿐이므로.
      return validationFailed('가져올 문서의 스키마 검증에 실패했습니다', outcome.issues)
    case 'menu-not-found':
      return notFound('메뉴를 찾을 수 없습니다')
    case 'comment-nul-byte':
      return badRequest('코멘트에 NUL 문자(U+0000)를 포함할 수 없습니다')
    case 'edit-failed':
      return editOutcomeToApiError(outcome.outcome, outcome.baseSeq)
  }
}

/** API 계약이 노출하는 필드만 담는다 — 저장소의 `projectId`는 응답에 싣지 않는다(경로에 이미 있다). */
function toResponse(page: PageRecord) {
  return {
    id: page.id,
    menuNodeId: page.menuNodeId,
    title: page.title,
    description: page.description,
    sortOrder: page.sortOrder,
    schemaVersion: page.schemaVersion,
    schema: page.schema,
    headSeq: page.headSeq,
  }
}

/** `app.ts`가 `app.register(pageRoutes(), { prefix: '/api/projects' })`로 등록하는 팩토리. */
export function pageRoutes() {
  return async function plugin(app: FastifyInstance): Promise<void> {
    app.get('/:projectId/pages/:pageId', { preHandler: projectGuard('viewer') }, async (request) => {
      const { projectId, pageId } = parseParams(PageParams, request.params)
      const page = await request.tenant.run((trx) => findPageById(trx, projectId, pageId))
      if (!page) {
        throw notFound()
      }
      // 설계서 「스키마 마이그레이션」: 읽을 때 최신 버전으로 올려 내보낸다. 이 응답을 만드는 데만
      // 쓰고, 올라간 결과를 다시 저장하지는 않는다 — 다음 저장(PUT .../schema) 때
      // 갱신된다.
      //
      // migrateDocument는 한 번만 부르고 `schemaVersion`·`schema`를 **그 결과 하나**에서
      // 함께 파생시킨다. 저장된 `schema_version` 컬럼을 그대로 흘려보내면(예:
      // `{ ...page, schema: migrateDocument(page.schema) }`처럼 스프레드로 옛 컬럼
      // 값을 살려 두면) 실제 마이그레이션이 문서 버전을 올리는 순간 응답의
      // `schemaVersion`과 `schema.version`이 서로 다른 값을 가리키게 된다 —
      // `PUT .../schema`가 저장 시 `migrated.version`으로 두 값을 동시에 맞추는 것과
      // 같은 이유로, 읽기도 똑같이 해야 한다.
      //
      // `PUT .../schema`(아래)와 마찬가지로 try/catch로 감싼다. PUT이 저장
      // 시점에 지원하지 않는 버전을 이미 400으로 막아 이 조회 경로가 그런 문서를
      // 볼 일이 없지만, 그 보장은 이 프로세스가 아는 `CURRENT_DOCUMENT_VERSION` 안에서만
      // 유효하다 — 더 새 배포가 저장한 문서를 이 프로세스가 되읽으면(예: 배포 롤백,
      // 여러 버전이 같은 DB를 공유하는 롤링 배포) `migrateDocument`가 똑같이 던진다.
      // 여기서 잡지 않으면 그 페이지의 모든 후속 GET이 처리되지 않은 예외로 500이 된다.
      //
      // **그리고 그런 문서는 API로 되살릴 수 없다 — 인지된 결과다.** PUT도 편집 파이프라인을
      // 타고, 그 2단계가 **저장된** 문서를 `migrateDocument`에 태워 `unsupported-version` →
      // 400으로 끝난다. 즉 GET·`PATCH .../ops`·`PUT .../schema` 세 경로가 전부 같은
      // 이유로 400이다. **들어온** 문서만 마이그레이션하고 저장된 문서를 통째로 덮어쓰는
      // 쓰기 경로를 두면 탈출구가 되지만 두지 않는다 — 그것은 «모든 스키마 변경이 revision을
      // 남긴다»(머리말)를 뚫는 일이다. 스냅샷 복원도 이 탈출구를 떠맡지 않는다(`apps/api/README.md`
      // 「미지원 버전 탈출구」 절). 여기서 500을 400으로 바꾸는 것은 최소한 원인을 말해 주기 위해서다.
      let migrated
      try {
        migrated = migrateDocument(page.schema)
      } catch (error) {
        throw badRequest(error instanceof Error ? error.message : '지원하지 않는 문서 버전입니다')
      }
      return toResponse({ ...page, schema: migrated, schemaVersion: migrated.version })
    })

    app.post('/:projectId/pages', { preHandler: projectGuard('editor') }, async (request, reply) => {
      const { projectId } = parseParams(ProjectIdParams, request.params)
      const body = parseBody(CreatePageBody, request.body)

      let written
      try {
        written = await runTreeTransaction(app, request.tenant, projectId, async (trx) => {
          let inserted
          try {
            inserted = await insertPage(trx, projectId, {
              menuNodeId: body.menuNodeId,
              title: body.title,
              description: body.description ?? null,
              schema: newPageDocument(body.layout ?? (body.kind === 'popup' ? 'popup' : 'blank'), body.title),
              schemaVersion: CURRENT_DOCUMENT_VERSION,
            })
          } catch (error) {
            // **«그 메뉴가 없다»(404)도 재확인한다** — 트리 잠금을 기다린 사이 빠지거나 내려간 사람이 그 사실을 받으면 가드 응답과 갈린다.
            // `insertPage` 의 세이브포인트가 이미 되돌렸으므로 이 트랜잭션은 살아 있다.
            if (error instanceof MenuNodeNotFoundError) await recheckProjectRole(trx, request)
            throw error
          }
          // **커밋 순간의 권한**(`auth/roles.ts`의 `recheckProjectRole`). 트리 쓰기의 첫 잠금(프로젝트 행)이
          // 복원 · 프로젝트 삭제 · 다른 트리 쓰기 뒤에 섰을 수 있다 — 그 대기 뒤의 역할로 판정한다.
          await recheckProjectRole(trx, request)
          // **트리 판 번호는 맨 끝이다**(`repos/menu.ts`의 `bumpMenuRev`) — 이 파일의 트리 쓰기 넷이 같다.
          return { page: inserted, rev: await bumpMenuRev(trx, projectId) }
        })
      } catch (error) {
        if (error instanceof MenuNodeNotFoundError) {
          throw notFound(error.message)
        }
        throw error
      }

      notifyMenuChanged(app, request.tenant, { projectId, rev: written.rev })
      reply.code(201)
      return toResponse(written.page)
    })

    /**
     * **파일 한 벌로 페이지를 만든다**(설계서 「페이지 JSON」).
     *
     * **`editor`다.** 설계서 「권한 모델」이 editor에게 *"메뉴·페이지·컴포넌트·코멘트·상호작용 편집"*을
     * 열었고 가져오기는 **페이지를 만드는 것**이므로 `POST .../pages`와 같은 등급이다.
     * 레이아웃처럼 프로젝트 전체를 한 번에 바꾸지 않는다.
     *
     * **덮지 않는다** — 언제나 **새 페이지**다:
     * *"`planRestore`는 payload 상태로 수렴시키고 가져오기는 삽입이다."*
     *
     * 응답이 나르는 것 셋:
     *
     * | 키 | 무엇 | 왜 |
     * |---|---|---|
     * | `page` | 만들어진 페이지(문서까지) | 화면이 곧바로 그 주소로 옮긴다 |
     * | `comments` | `{ inserted, dangling }` | **고아를 만들면서 들어간다** — 몇 개인지 말하지 않으면 사용자가 모른다 |
     * | `ignoredLayoutRef` | 파일이 든 `layoutRef` | **쓰지 않았다고 말한다.** 없으면 **키 자체가 없다** — 없는 것을 `null`로 흉내 내지 않는다 |
     */
    app.post('/:projectId/pages/import', { preHandler: projectGuard('editor') }, async (request, reply) => {
      const { projectId } = parseParams(ProjectIdParams, request.params)
      const body = parseBody(ImportPageBody, request.body)

      // 1단계: 봉투. 실패 문장과 **파일의 자리**(`issues[].path`)는 봉투가 만든다.
      const read = parsePageJson(body.file)
      if (read.status === 'failed') {
        throw badRequest(read.message, read.issues.length > 0 ? read.issues : undefined)
      }

      // `projectGuard('editor')`가 이미 인증을 요구하므로 여기 도달했다면 `currentUser`는
      // 있다. `as`로 좁히지 않고 던지는 것은 아래에서 `.id`·`.name`을 **반드시** 읽기
      // 때문이다(이 파일의 다른 쓰기 라우트와 같은 근거).
      const currentUser = request.currentUser
      if (!currentUser) {
        throw unauthenticated()
      }

      let rev = 0
      const outcome = await runTreeTransaction(app, request.tenant, projectId, async (trx) => {
        const imported = await importPage(trx, {
          projectId,
          menuNodeId: body.menuNodeId,
          file: read.file,
          ...(body.title !== undefined ? { title: body.title } : {}),
          // **actor는 요청이 정한다**(`auth/actor.ts`). `authorId`는 다르다:
          // 코멘트의 작성자는 **사람**이고 `comments.author_id`가 `users(id)`에 FK를 건다.
          actor: requestActor(request),
          authorId: currentUser.id,
        })
        // **커밋 순간의 권한.** 생성과 같은 자리다 — `insertPage`의 트리 쓰기 첫 잠금 뒤. 실패한 가져오기는
        // 제 세이브포인트를 이미 되돌렸다(`importPage`) — 쓴 것이 없으니 재확인하지 않는다. **«그 메뉴가 없다»(404)만은 한다** — 그것은 트리
        // 잠금을 기다린 사이 일어난 프로젝트 안의 사실이다(나머지 실패는 파일에서 오는 것이라 가드 앞 검증과 같은 값이다).
        if (imported.kind === 'imported' || imported.kind === 'menu-not-found') await recheckProjectRole(trx, request)
        if (imported.kind === 'imported') rev = await bumpMenuRev(trx, projectId)
        return imported
      })
      if (outcome.kind !== 'imported') {
        throw pageImportOutcomeToApiError(outcome)
      }
      notifyMenuChanged(app, request.tenant, { projectId, rev })

      reply.code(201)
      return withWarnings(
        {
          page: toResponse(outcome.page),
          comments: { inserted: outcome.inserted, dangling: outcome.dangling },
          ...(read.file.page.layoutRef !== undefined ? { ignoredLayoutRef: read.file.page.layoutRef } : {}),
        },
        outcome.warnings,
      )
    })

    /**
     * **페이지 메타(제목 · 설명)의 충돌 모델.**
     *
     * 나중에 저장한 쪽이 이기기만 하면 창 둘이 같은 설명을 고칠 때 뒤의 것이 앞의 것을 **조용히** 덮는다.
     * 그래서 요청이 **고치기 전 값**(`base` — 그 사람이 고치기 시작한 바탕)을 함께 보내면:
     *
     * | 지금 값 | 답 |
     * |---|---|
     * | `base`와 같다(빈 값은 `''`든 `null`이든 같다 — `@wirebound/schema`의 `samePageMeta`) | 쓴다 — 200 |
     * | `base`와 다르다 | **409** · 이슈 코드 `page-meta-changed` · 칸마다 이슈 하나(`path` = 칸 이름 · `current` = **지금 값**) — 쓰지 않는다 |
     * | `base`를 안 보냈다 | 쓴다 — 나중이 이긴다(바탕을 안 보내는 CLI · MCP · 가져오기 · 트리의 순서 · 메뉴 이동과 호환) |
     *
     * **견주기와 쓰기는 한 잠금 안이다** — `lockPageMeta`가 행을 잡고 읽고, 같은 트랜잭션이 쓴다. 둘이 같은 바탕으로
     * 동시에 오면 뒤의 것은 앞의 것이 커밋한 값을 읽고 409 다(`test/page-meta-conflict.test.ts`의 «둘이 같은 바탕으로 동시에 오면 …»).
     *
     * **지금 값을 409 에 싣는다 — 다시 읽게 하지 않는다.** 실린 값은 **서버가 견준 바로 그 값**이라, 화면이 보이는
     * «다른 사람의 값»과 «내 글로 덮기»가 새 바탕으로 보낼 값이 같다. 다시 읽게 하면 요청이 하나 늘고, 그 읽기가
     * 실패하는 갈래(값을 못 보인 충돌)가 화면에 하나 더 생긴다. 드러나는 것은 없다 — 이 요청을 낸 사람은 그 페이지를
     * 읽을 수 있는 사람이고(아래 재확인이 비교보다 먼저다), 실리는 것은 그 사람이 GET 으로 볼 수 있는 칸뿐이다.
     *
     * **재확인(`recheckProjectRole`)이 비교보다 먼저다** — 잠금을 기다리는 동안 멤버에서 빠진 사람에게 지금 값을 409 로 흘리지
     * 않는다. 순서는 «행 잠금 → 재확인 → 견줌 → 씀»이다.
     *
     * **순서 · 소속 메뉴(`sortOrder`·`menuNodeId`)는 이 모델 밖이다** — 바탕을 받지 않고(`MetaBase`에 칸이 없다)
     * 나중이 이긴다. **바탕이 없으면 잠금을 먼저 잡지 않는다** — 자리 옮기기의 잠금 순서(형제 행 → 이
     * 행)를 이 모델이 바꾸지 않는다. **바탕이 있으면 자리 옮기기가 같은 본문에 못 온다**(`UpdatePageBody`의 셋째
     * 규칙 — 400) — 한 본문에 실으면 이 행을 먼저 잡고 형제를 잡아 순서가 거꾸로 선다.
     *
     * **트리에 보이는 칸(제목 · 소속 메뉴 · 순서)을 쓰면 `menu-changed`를 방송한다**(`ws/notify.ts`의 `notifyMenuChanged`). 설명만 바꾸면
     * 안 보낸다 — 트리 응답에 설명이 없다(`readTreeRows`). 설명은 다른 창에 실시간으로 안 간다(`notifyPageChanged`는 문서의 `seq`를
     * 나른다) — 남이 바꾼 것은 저장할 때 409 로 안다.
     */
    app.patch('/:projectId/pages/:pageId', { preHandler: projectGuard('editor') }, async (request) => {
      const { projectId, pageId } = parseParams(PageParams, request.params)
      const { base, ...patch } = parseBody(UpdatePageBody, request.body)

      // 트리 응답에 실리는 칸을 쓰는가(위 머리말) — 설명만이면 판 번호도 방송도 없다.
      const touchesTree = patch.title !== undefined || patch.menuNodeId !== undefined || patch.sortOrder !== undefined
      let written
      try {
        written = await runTreeTransaction(app, request.tenant, projectId, async (trx) => {
          const bump = async (updated: PageRecord | null) =>
            updated === null ? null : { page: updated, rev: touchesTree ? await bumpMenuRev(trx, projectId) : null }
          if (base !== undefined) {
            const current = await lockPageMeta(trx, projectId, pageId)
            // **커밋 순간의 권한** — 비교보다 먼저다(위 머리말). **«페이지가 없다»(404)보다도 먼저다** — 행을 기다린 사이 빠지거나 내려간
            // 사람이 «지워졌다»를 받으면 가드 응답과 갈린다.
            await recheckProjectRole(trx, request)
            if (!current) return null
            const stale = staleMetaFields(base, current)
            if (stale.length > 0) {
              throw conflict(
                PAGE_META_CHANGED_MESSAGE,
                stale.map((field) => ({
                  path: field,
                  code: PAGE_META_CHANGED,
                  message: PAGE_META_CHANGED_MESSAGE,
                  current: current[field],
                })),
              )
            }
            return bump(await updatePage(trx, projectId, pageId, patch))
          }
          let updated
          try {
            updated = await updatePage(trx, projectId, pageId, patch)
          } catch (error) {
            // **«옮길 메뉴가 없다»(404)도 재확인한다** — 트리 잠금을 기다린 사이 빠지거나 내려간 사람이 그 사실을 받으면 가드 응답과 갈린다.
            if (error instanceof MenuNodeNotFoundError) await recheckProjectRole(trx, request)
            throw error
          }
          // **커밋 순간의 권한**(`auth/roles.ts`의 `recheckProjectRole`). 위 UPDATE 가 페이지 행
          // 잠금에 선다 — 그 대기 뒤의 역할로 판정한다. **«페이지가 없다»(404)도 지난다**(`null` 이어도) — 기다린 사이 지워졌다는 사실이다.
          await recheckProjectRole(trx, request)
          return bump(updated)
        })
      } catch (error) {
        if (error instanceof MenuNodeNotFoundError) {
          throw notFound(error.message)
        }
        throw error
      }

      if (written === null) {
        throw notFound()
      }
      if (written.rev !== null) notifyMenuChanged(app, request.tenant, { projectId, rev: written.rev })
      return toResponse(written.page)
    })

    app.put('/:projectId/pages/:pageId/schema', { preHandler: projectGuard('editor') }, async (request) => {
      const { projectId, pageId } = parseParams(PageParams, request.params)
      // 1단계: 봉투 파싱. 실패(모양이 깨짐, 선언 안 된 키, root.id 형식 위반 등)는
      // parseBody가 바로 400 bad-request로 던진다.
      const body = parseBody(PutSchemaBody, request.body)

      // 2단계: 최신 버전으로 마이그레이션. 지원하지 않는 버전(target보다 큰 버전,
      // 또는 체인에 없는 낮은 버전)이면 던진다 — 이것도 400이다(요청 자체가 처리
      // 불가한 버전을 실었다는 뜻이지, 카탈로그 규칙 위반이 아니다).
      let migrated
      try {
        migrated = migrateDocument(body.schema)
      } catch (error) {
        throw badRequest(error instanceof Error ? error.message : '지원하지 않는 문서 버전입니다')
      }

      // 3단계: 카탈로그 검증. 봉투는 멀쩡하지만 내용이 **처리 불가**하면 422다.
      //
      // **`error`만 422다.** 경고(예: `ignored-variant`)는 문서를
      // 무효로 만들지 않으므로 저장을 막지 않고 응답에 실려 나간다. 여기서 `filter`를
      // 다시 쓰지 않고 `partitionIssues`를 부르는 이유는 파이프라인 6단계와 같은 선을
      // 써야 하기 때문이다 — 한쪽만 고쳐지면 이 게이트가 막은 것을 파이프라인이 통과시키거나
      // 그 반대가 된다.
      //
      // 거부할 때 `issues`에는 **경고까지 전부** 싣는다(파이프라인과 같다).
      //
      // **`nested-page`는 여기서 거절하지 않는다** — 저장된 문서에 이미 서 있던 중첩 `Page`인지는 편집 전 문서를 봐야 알고, 파이프라인
      // 6단계가 그것을 본다(`excuseStandingNestedPages`). 여기서 막으면 옛 문서를 그대로 다시 올리는 통째 교체가 422 다. 새로 넣는 중첩은
      // 파이프라인이 같은 422 로 막는다.
      const issues = validatePage(migrated)
      if (partitionIssues(issues.filter((issue) => issue.code !== 'nested-page')).errors.length > 0) {
        throw validationFailed('스키마 검증에 실패했습니다', issues)
      }

      // 3.5단계: NUL 문자(U+0000) 검사. `DocumentEnvelopeSchema`(1단계)는 타입만,
      // `validatePage`(3단계)는 카탈로그 규칙만 본다 — 문자열 값의 문자 내용은
      // 둘 다 검사하지 않으므로 NUL이 여기까지 그대로 통과한다. 이 검사가 없으면
      // 4단계의 `schema::jsonb` 캐스팅이 Postgres에서 `22P05 unsupported Unicode
      // escape sequence`로 죽는다(실측 확인). Postgres의 텍스트 계열 타입이 NUL을
      // 담지 못하는 한정적 제약이라, 브라우저에서도 도는 `@wirebound/schema`
      // (`DocumentEnvelopeSchema`)가 아니라 여기(API, Postgres를 아는 계층)에서 막는다.
      //
      // 파이프라인도 같은 검사를 하므로(8단계) 지워도 400이 나오기는 한다. 그래도
      // 남기는 이유는 1~3단계와 같다 — 여기서 걸러야 이 요청이 잠금도 트랜잭션도
      // 열지 않고 끝난다.
      if (containsNulByte(migrated)) {
        throw badRequest('문서에 NUL 문자(U+0000)를 포함할 수 없습니다')
      }
      // 짝 없는 서로게이트도 같은 자리에서 끊는다 — jsonb 캐스팅이 죽어 500 이 된다(`db/nul-guard.ts` 의 `containsLoneSurrogate`).
      if (containsLoneSurrogate(migrated)) {
        throw badRequest('문서에 저장할 수 없는 문자가 있습니다')
      }

      // `PATCH .../ops`의 같은 검사와 같은 이유로 `as`로 좁히지 않고 던진다: 아래에서
      // `currentUser.id`·`.name`을 **반드시** 읽으므로, `as` 버전은 가드가 빠지는 순간
      // (본문·경로가 유효하면) 미인증 요청에 `null` 역참조로 500을 낸다.
      const currentUser = request.currentUser
      if (!currentUser) {
        throw unauthenticated()
      }

      // 4단계: 통과한 문서를 파이프라인에 태운다. 이 엔드포인트가 `PATCH .../ops`와
      // **같은 쓰기 경로**를 쓰는 것이 «모든 스키마 변경이 revision을 남긴다»(머리말)이다.
      //
      // `PUT`은 "통째 교체"이므로 baseSeq를 본문으로 받지 않고 라우트가 현재 head_seq를
      // 읽어 넘긴다 — 문서 한 벌을 통째로 올리는 호출자에게는 마지막 쓰기가 이기는 것이
      // 옳다. 에디터는 이 엔드포인트를 쓰지 않는다(`PATCH .../ops`를 쓴다). 가져오기·복원도
      // 이 라우트로 오지 않는다(아래 잠금 확인의 주석).
      //
      // **읽기와 파이프라인 호출 사이에는 경합 창이 있다.** 그 사이 다른 편집이
      // 커밋되면 파이프라인이 `stale`을 돌려주고, 그건 그대로 409가 된다(아래
      // `editOutcomeToApiError`). 재시도 루프를 넣지 않는다: 창이 매우 좁고, 409를 받은
      // 호출자(가져오기 도구)가 다시 시도하면 된다. `stale`을 조용히 삼켜 덮어쓰면
      // "덮어썼는데 무엇을 덮어썼는지 모르는" 상황이 된다.
      const before = await request.tenant.run((trx) => findPageById(trx, projectId, pageId))
      if (!before) {
        throw notFound()
      }

      // ops를 두 개로 만드는 이유: `applyOp`는 문서 루트(`""`)에 연산을 적용하지
      // 못하므로(`resolveSlot`이 거부한다) `{version, root}` 전체를 한 번에 갈아
      // 끼울 수 없다. `/root`와 `/version`을 따로 replace한다. `/version`이 같은
      // 값이어도 생략하지 않는다 — 두 필드를 항상 함께 기록해야 inverse가
      // 마이그레이션으로 올라간 버전까지 정확히 되돌린다.
      //
      // 이 `replace /version`은 파이프라인 7단계(`after.version !== before.version`이면
      // `invalid`)에 걸리지 않는다. **`MIGRATIONS`의 모든 단계가 `to <= CURRENT_DOCUMENT_VERSION`을
      // 지킨다는 전제 하에** `migrateDocument`는 목표 버전에 도달하거나 던지거나 둘 중
      // 하나이고, 저장된 문서(파이프라인 2단계)와 들어온 문서(위 2단계)를 둘 다 그
      // 함수에 태우므로 두 버전이 반드시 같다. 그 전제가 깨지면(어떤 단계의 `to`가
      // 목표를 넘으면) `migrateDocument`가 목표를 초과한 채 반환하므로 이 성질도 함께
      // 깨진다 — 그 보증은 `packages/schema`의 몫이다.
      // **`ops`를 한 번만 만든다.** 잠금 확인과 적용이 **같은 자리**를 봐야 한다 — 두 번
      // 만들면 한쪽만 고쳐지는 날 *"확인한 것과 적용한 것이 다른"* 상태가 되고, 그것은
      // 조용하다.
      //
      // **상태 목록도 함께 갈아 끼운다**(`replaceDocumentOps` — 빠지면 옛 목록이 남는다). 그 `add`/`remove`는 `before`(위에서 읽은
      // head)를 본다 — 그 사이 다른 편집이 커밋되면 파이프라인이 `stale`로 끊는다(위 «경합 창»).
      const putOps: PatchOp[] = replaceDocumentOps(before.schema, migrated)

      // **잠금 확인은 적용 직전이다**(설계서 「정방향 흐름」). `PUT`은 `/root`를 통째로 갈아 끼우므로
      // **잠긴 서브트리가 무엇이든 그 안에 있다** — 다른 사람이 무엇이든 잡고 있으면 막힌다.
      //
      // **가져오기·복원을 근거로 적지 마라.** 그 둘은 이 라우트로 오지 않고
      // `applyEdit`을 직접 부른다 — `test/lock-census.test.ts`가 그 둘을 별도 줄로 세면서
      // *"잠금을 안 본다"*고 판정한다. 여기 근거로 적으면 그 인구조사와 어긋난다.
      // **COMMIT 답을 잃으면 그 자리에서 확인한다** — `PATCH .../ops`와 같다(`services/lost-commit.ts`).
      const settled = await runEditTransaction(
        request.tenant,
        pageId,
        async (trx) => {
          // **판정은 이 트랜잭션 안에서 페이지 행을 잡고 한다**(`lock/check.ts`의 «판정은 페이지 행 안에서»). 막히면
          // 던진다 — 아직 아무것도 안 썼다.
          const blocked = await lockConflictError(app, trx, {
            room: roomOf(request.tenant, projectId),
            projectId,
            pageId,
            baseSeq: before.headSeq,
            ops: putOps,
            userId: currentUser.id,
          })
          if (blocked) {
            // **실패 갈래도 재확인한다**(`auth/roles.ts`의 `recheckProjectRole`) — 423 은 잠금을 쥔 멤버의 **이름**을 싣는다. 페이지 행을 기다리는 사이
            // 빠지거나 내려간 사람이 그 이름을 받으면 처음부터 그 자리였던 사람의 가드 응답과 갈린다. 아래 `applyEdit` 실패(409 · 422)도 같다.
            await recheckProjectRole(trx, request)
            throw blocked
          }
          const edited = await applyEdit(trx, {
            projectId,
            pageId,
            baseSeq: before.headSeq,
            ops: putOps,
            actor: requestActor(request),
          })
          // **커밋 순간의 권한**(`auth/roles.ts`의 `recheckProjectRole`). `applyEdit`이 페이지를
          // 잠갔다 — 그 대기 뒤의 역할로 판정한다. 던지면 이 트랜잭션째 되돌아간다. **성공 · 실패 갈래 모두다** — 실패(409 `stale` 의 머리 번호 ·
          // 422 issues)도 프로젝트 안의 사실이라, 빠진 사람이 받으면 가드 응답과 갈린다.
          await recheckProjectRole(trx, request)
          return edited
        },
        pageStaleOnLateCommit(app, request.tenant, projectId, pageId),
      )
      const outcome = settled.outcome

      if (!outcome.ok) {
        throw editOutcomeToApiError(outcome, before.headSeq)
      }
      if (settled.confirmedAfterLoss) {
        request.log.warn(
          { pageId, seq: outcome.seq, broadcast: settled.broadcast },
          'COMMIT 응답을 받지 못했지만 새 연결로 커밋을 확인했습니다',
        )
      }

      // **커밋 뒤에 알린다.** 위 트랜잭션은 풀 핸들 위에서 자기 트랜잭션을 열고 닫으므로 이 줄에 도달한 시점에 이미
      // 커밋돼 있다. COMMIT 답을 잃고 확인한 판이면 그 revision 이 머리일 때만이다.
      if (settled.broadcast)
        notifyPageChanged(app, request.tenant, {
          projectId,
          pageId,
          seq: outcome.seq,
          ops: replaceDocumentOps(before.schema, outcome.schema),
          warnings: outcome.warnings,
          origin: broadcastOrigin(request),
        })

      // 응답 형태는 바뀌지 않는다(페이지 객체 그대로). 바뀐 세 필드만 파이프라인
      // 결과로 덮어쓰고 나머지(제목·메뉴·순서)는 위에서 읽은 레코드를 쓴다 — 이
      // 엔드포인트는 그 필드들을 건드리지 않으므로 DB를 다시 조회할 이유가 없다.
      return withWarnings(
        toResponse({
          ...before,
          schema: outcome.schema,
          schemaVersion: outcome.schemaVersion,
          headSeq: outcome.seq,
        }),
        outcome.warnings,
      )
    })

    app.patch('/:projectId/pages/:pageId/ops', { preHandler: projectGuard('editor') }, async (request) => {
      const { projectId, pageId } = parseParams(PageParams, request.params)
      const body = parseBody(OpsBody, request.body)

      // `projectGuard('editor')`가 이미 인증을 요구하므로 여기 도달했다면
      // `currentUser`는 있다. 그래도 `as`로 좁히지 않고 던지는 이유: 이 핸들러는 아래에서
      // `currentUser.id`·`.name`을 **반드시** 읽으므로, `as` 버전은 가드가 빠지는 순간
      // 미인증 요청에 `null` 역참조로 500을 낸다(실측 — 단, `parseParams`·`parseBody`를
      // 통과한 요청에 한한다. 그 앞에서 걸리면 400이다). 500은 처리되지 않은 프로그래밍
      // 오류지 "로그인이 필요하다"는 응답이 아니다 — 이 던지기가 그것을 401로 바꾼다.
      //
      // **actor 없는 revision이 로그에 남는 것을 막는 것은 아니다.** `applyEdit`에 넘길
      // actor를 만드는 시점에 이미 던지므로, `as` 버전이든 이쪽이든 그 경우엔 아무것도
      // 기록되지 않는다. 반면 `routes/revisions.ts`의 같은 검사는 성질이 다르다 —
      // 그쪽엔 `currentUser`를 역참조하지 않는 경로가 있어 검사가 사라지면 실제로
      // 미인증 요청에 데이터가 나간다.
      const currentUser = request.currentUser
      if (!currentUser) {
        throw unauthenticated()
      }

      // 검증·적용·역패치·기록은 전부 파이프라인이 한 트랜잭션 안에서 한다. 이
      // 핸들러는 그 결과를 HTTP로 옮기기만 한다 — WebSocket이 같은 `applyEdit`을
      // 부르므로, 규칙을 여기 두면 두 진입점이 갈라진다.
      // **설계서 「정방향 흐름」의 순서다** — `projectGuard('editor')`가 권한을 봤고, 적용 전에 잠금을 본다.
      // **설계서 「LLM 편집 경로」의 MCP가 이 길로 들어온다:** 에이전트는 잠금을 걸지 않지만 남의 잠금에는
      // 막힌다 — 안 막으면 설계서 「소프트 잠금」의 2차 방어가 접속 방식에 따라 갈린다.
      // **COMMIT 답을 잃으면 그 자리에서 확인한다**(`services/lost-commit.ts`) — 커밋됐으면 성공으로 답하고, 그 revision 이
      // 아직 머리일 때만 방송한다.
      const settled = await runEditTransaction(
        request.tenant,
        pageId,
        async (trx) => {
          // 판정은 이 트랜잭션 안 — `PUT .../schema`와 같은 자리 · 같은 까닭이다.
          const blocked = await lockConflictError(app, trx, {
            room: roomOf(request.tenant, projectId),
            projectId,
            pageId,
            baseSeq: body.baseSeq,
            ops: body.ops,
            userId: currentUser.id,
          })
          if (blocked) {
            // 실패 갈래도 재확인한다 — `PUT .../schema`와 같은 자리 · 같은 까닭이다(423 이 잠금을 쥔 멤버의 이름을 싣는다).
            await recheckProjectRole(trx, request)
            throw blocked
          }
          const edited = await applyEdit(trx, {
            projectId,
            pageId,
            baseSeq: body.baseSeq,
            ops: body.ops,
            actor: requestActor(request),
          })
          // **커밋 순간의 권한.** `PUT .../schema`와 같은 자리 · 같은 까닭이다 — 성공 · 실패 갈래 모두.
          await recheckProjectRole(trx, request)
          return edited
        },
        pageStaleOnLateCommit(app, request.tenant, projectId, pageId),
      )
      const outcome = settled.outcome

      if (!outcome.ok) {
        throw editOutcomeToApiError(outcome, body.baseSeq)
      }
      if (settled.confirmedAfterLoss) {
        request.log.warn(
          { pageId, seq: outcome.seq, broadcast: settled.broadcast },
          'COMMIT 응답을 받지 못했지만 새 연결로 커밋을 확인했습니다',
        )
      }

      if (settled.broadcast)
        notifyPageChanged(app, request.tenant, {
          projectId,
          pageId,
          seq: outcome.seq,
          ops: body.ops,
          warnings: outcome.warnings,
          origin: broadcastOrigin(request),
          // **헤더가 없을 때의 두 번째 방벽이다.** 소켓이 아직 안 열려 발신자 제외가
          // 성립하지 않으면 낸 사람이 자기 편집을 되받는데, 받는 쪽의 리베이스가 그것을 두 번
          // 얹는다 — 이 값이 있으면 그 자리에서 건너뛴다(`ws/protocol.ts`의 그 필드).
          ...(body.clientOpId !== undefined ? { clientOpId: body.clientOpId } : {}),
        })

      // 성공 결과의 `schema`(적용 후 문서 전체)는 응답에 싣지 않는다 — 클라이언트는
      // 같은 ops를 자기도 적용했으므로 문서를 이미 갖고 있다. 편집마다 문서 전체를
      // 되돌려 주면 이 엔드포인트를 타이핑 속도로 부르는 의미가 없어진다.
      // `clientOpId`는 요청에 있었을 때만 넣는다 — 서버가 만들어 내는 값이 아니라
      // 클라이언트가 맡긴 값을 그대로 되돌려 주는 것이므로, 없던 키가 생기면
      // 클라이언트의 pending 큐 대조가 어긋난다.
      return withWarnings(
        {
          seq: outcome.seq,
          revisionId: outcome.revisionId,
          inverse: outcome.inverse,
          schemaVersion: outcome.schemaVersion,
          ...(body.clientOpId !== undefined ? { clientOpId: body.clientOpId } : {}),
        },
        outcome.warnings,
      )
    })

    app.delete('/:projectId/pages/:pageId', { preHandler: projectGuard('editor') }, async (request, reply) => {
      const { projectId, pageId } = parseParams(PageParams, request.params)

      let rev = 0
      const result = await runTreeTransaction(
        app,
        request.tenant,
        projectId,
        async (trx) => {
          const deleted = await deletePage(trx, projectId, pageId)
          // **커밋 순간의 권한.** 위 DELETE 가 페이지 행 잠금에 선다. **«이미 없다»(404)도 지난다** — 트리 잠금을 기다린 사이 지워졌다는 사실이다.
          await recheckProjectRole(trx, request)
          if (deleted === 'deleted') rev = await bumpMenuRev(trx, projectId)
          return deleted
        },
        (deleted) => (deleted === 'deleted' ? [pageId] : []),
      )
      if (result === 'not-found') {
        throw notFound()
      }
      notifyMenuChanged(app, request.tenant, { projectId, rev })
      reply.code(204).send()
    })
  }
}

/**
 * 코멘트 라우트 — 설계서 「설계서 화면 구조」의 *"우측 코멘트 탭 + 캔버스 번호 마커"*의 서버 쪽이다.
 * `pageRoutes`와 같은 `/api/projects` prefix로 등록한다(`app.ts`) — 파일은 분리하되
 * URL 네임스페이스는 공유한다(`routes/menu.ts`·`routes/revisions.ts`와 같은 관례).
 *
 * HTTP·zod 검증과 **번호 부여 규칙**만 다룬다. SQL은 `repos/comments.ts`, 문서를 실제로
 * 바꾸는 일은 `services/edit-pipeline.ts`가 한다. 권한 판정은 `projectGuard`와, 잠금을 잡은
 * 뒤의 재확인(`recheckProjectRole` — 같은 술어)이 한다 — 이 파일이 역할을 비교하는
 * 자리는 **작성자 판정 하나뿐**이고 그것은 역할이 아니라 소유권이다(아래 「남의 코멘트를 고칠 수 있는가」).
 *
 * ---
 *
 * ## 번호는 문서가 들고 본문은 표가 든다
 *
 * 설계서 「페이지 스키마 노드」: `"marker": 2, // 우측 코멘트 번호 (없으면 코멘트 없음)`. 문서만 봐도 마커를
 * 그릴 수 있어야 내보낸 HTML 번들(설계서 「HTML 정적 번들」)이 그것을 그린다. 본문·작성자·시각은
 * `comments` 표다 — 문서에 넣으면 코멘트 한 줄이 revision을 만들고 undo 스택에 섞인다.
 *
 * **설계서 「페이지 JSON」의 `comments: [{ marker, nodeId, body }]`와 함께 참이려면 같은 노드의 코멘트가
 * 같은 번호를 공유해야 한다.** 그래서 번호는 *"이 노드에 말이 붙어 있다"*는 표시이고
 * 스레드가 그 아래 쌓인다.
 *
 * ## 번호 부여가 편집 파이프라인을 지난다
 *
 * `marker`는 페이지 문서의 일부다. 파이프라인 밖에서 바꾸면 셋이 깨진다:
 * revision이 안 남아 undo가 못 되돌리고(설계서 「개인 undo/redo」), WS가 그 변화를 안 알리고,
 * `head_seq`가 안 올라 **그 뒤 편집의 `baseSeq`가 틀어진다.** 그래서 `POST`·`DELETE`·
 * `renumber` 셋이 `applyEdit`을 부른다.
 *
 * **대가 1 — 코멘트를 달았을 뿐인데 undo가 그것을 되돌린다. 그래도 옳다.**
 * 번호는 문서의 값이므로 그것을 바꾼 사람의 이력에 남는 것이 「개인 undo/redo」와 일관된다. 대가의
 * 모양을 정확히 적으면 이렇다: undo가 `remove /…/marker`를 적용하면 **번호는 사라지고
 * 코멘트 행은 남는다**(아래 「번호는 있는데 코멘트 행이 없는 노드」의 반대쪽 상태). 빠져나오는 길이 있다 — 그 노드에 코멘트를
 * 하나 더 달면 아래 규칙이 *"번호가 없으니 새로 준다"*로 번호를 되살린다.
 * **재번호(`renumberOps`)로는 못 되살린다** — 그쪽은 번호가 **있는** 노드만 다시 매기기 때문이다.
 * 반대쪽(파이프라인을 안 타는 판)의 대가는 *"다음 편집이 전부 409"*라 성질이 다르다 —
 * 하나는 눈에 보이고 되돌릴 수 있는 어긋남이고, 하나는 편집 자체가 멈추는 고장이다.
 *
 * **대가 2 — `baseSeq`를 누가 주는가. 서버가 읽는다.**
 *
 * **클라이언트가 주게 하지 않는 이유:** 클라이언트의 `baseSeq`는 *"내 낙관적 문서가 어느
 * revision 위에 서 있는가"*인데, 코멘트는 낙관적으로 앞서지 않는다 — 번호 값도 노드
 * 경로도 **서버가 자기 문서에서** 계산한다. 클라이언트가 주면 코멘트와 무관한 이유
 * (내 화면이 조금 뒤처졌다)로 코멘트가 거절된다.
 *
 * **그 값은 잠근 행의 `head_seq`다** — 아래 「번호는 잠근 뒤의 문서로 센다」.
 *
 * ## 번호는 잠근 뒤의 문서로 센다
 *
 * 게시 · 삭제 · 재번호 셋 다 문서에 낼 변화(붙일 번호 · 지울 번호 · 다시 매길 번호와 그 노드의 경로)를 **페이지 행을 잠근 뒤의
 * 문서**에서 센다 — 그 문서가 곧 파이프라인의 `before`이고 `baseSeq`는 잠근 행의 `head_seq`다. 잠그기 전에 읽은 문서로 세면
 * 틀린다: 서로 다른 두 노드에 동시에 달린 첫 코멘트가 **둘 다 1번**을 받고, 남이 마지막 코멘트를 지워 번호를 없앤 직후라면
 * *"번호가 이미 있다"*로 판단해 **번호 없는 코멘트**를 세우고, 그 사이 남이 노드를 옮겼으면 지울 번호의 경로가 **다른 노드**를
 * 가리킨다. 그것들을 낡음(409)으로 거절하면 겹친 두 쓰기 중 하나가 까닭 없이 실패한다 — 서로 다른 노드의 마지막 코멘트를 동시에
 * 지우면 한쪽이 409 다(`test/comments-concurrency.test.ts`의 «서로 다른 노드의 마지막 코멘트를 동시에 지우면»). 세 쓰기가 문서에
 * 내는 변화는 서버가 지금 문서에서 계산하므로 밀어붙일 남의 편집이 없다. 그래서 셋 다 `stale`을 내지 않는다.
 *
 * `PUT .../schema`는 다르다 — 문서 한 벌을 통째로 올리는 호출자의 것이라 잠그기 전에 읽은 `head_seq`로 낡음을 본다(그 라우트의
 * 주석에 경합 창이 적혀 있다).
 *
 * **대가 — 응답의 `markerOps`·`seq`는 보낸 화면이 아직 못 받은 revision 뒤의 것일 수 있다.** 웹은 `seq`가 제 다음 번호가
 * 아니면 사이 프레임을 기다렸다가 제 차례에 얹는다(`apps/web/src/store/editor-store.ts`의 `applyMarkerChange` «내 다음 번호가
 * 아니면 사이 프레임을 기다린다»). 문서를 안 바꾼 갈래(`markerOps: []`)의 `seq`는 그 요청이 본 `head_seq`이고 웹은 그것으로
 * `headSeq`를 안 옮긴다.
 *
 * ## 남의 코멘트를 고칠 수 있는가: 수정은 못 하고 삭제는 한다
 *
 * 설계서 「권한 모델」은 역할만 말하고 소유권을 말하지 않는다. 가른 근거는 **두 조작이 하는 일이 다르다**는
 * 것이다. 본문 수정은 남의 이름이 붙은 채로 내용이 바뀌는 것이라 **말을 지어내는 일**이
 * 된다(응답이 `authorName`을 싣는다 — 화면이 그것을 보인다). 삭제는 말을 없앨 뿐 없던
 * 말을 만들지 않는다. 그리고 같은 노드의 코멘트가 번호를 공유하므로 **삭제는 문서 위생의 일부**다 — 스레드를 정리해야
 * 번호가 사라진다. 그래서 `PATCH`는 작성자만(403), `DELETE`는 editor면 누구나다.
 *
 * ## 본문 길이 상한
 *
 * **수를 여기 적지 않는다** — 값은 `@wirebound/schema`의 `COMMENT_BODY_MAX_LENGTH` 하나이고
 * (아래 `Body`), 여기 적으면 그 상수가 바뀌는 날 이 문장만 낡는다.
 * `pages.description`과 같은 값으로 둔다(같은 결의 산문이다). 상한이 없으면 요청 하나가
 * 임의 크기의 텍스트를 실을 수 있고, 설계서 「스냅샷」의 스냅샷이 코멘트를 담으므로 그 비용이
 * payload로 그대로 옮겨 간다. 하한은 1이다 — 빈 코멘트는 코멘트가 아니다.
 *
 * ## 하드 삭제
 *
 * 소프트 삭제를 두지 않는다. (1) *"마지막 코멘트를 지우면 번호가 사라진다"*가
 * **살아 있는 행의 수**를 세는데, 소프트면 *"마지막"*의 뜻이 두 벌(전체 행 / 산 행)이 되고
 * 둘이 갈리는 날 번호가 유령처럼 남는다. (2) 지운 코멘트를 보는 화면이 설계에 없다.
 * (3) 복원의 근거는 「스냅샷」이다 — 스냅샷을 뜬 시점의 payload가 그 코멘트를 담고
 * 있으므로 복원 경로는 이미 있다.
 *
 * ## 쓰기 셋이 지키는 트랜잭션 규칙 둘
 *
 * **규칙 1 — 파이프라인이 실패하면 던진다. `return`하지 않는다.**
 *
 * `withTransaction`의 콜백이 **정상 종료하면 그 구간은 커밋된다**(`db/tx.ts`). 그래서
 * 실패를 `return`으로 내보내면 그 앞에서 이미 쓴 것이 **그대로 남는다.** `DELETE`가
 * 정확히 그 자리다: 행을 먼저 지우고 `applyEdit` 실패를 `return`하면 **409를 받았는데
 * 코멘트가 사라져 있다.** *"실패했다고 말하는데 조작은 일어났다"*의 트랜잭션 층 꼴이다.
 *
 * **`POST`는 순서가 반대라 `return`해도 안전하다** — 삽입이 `applyEdit` **뒤**에 있어 실패
 * 시점에 쓴 것이 없다. **그 순서에 기대지 않는다.** 셋 다 던지게 두면 *"순서가
 * 계약"*이 아니게 되고, 다음 사람이 순서를 뒤집어도 이 결함이 다시 나지 않는다.
 * (그래서 `POST`의 던지기를 `return`으로 바꿔도 지금은 죽는 테스트가 없다 — 그 자리의 순서가 아직 지키고 있다.)
 *
 * **규칙 2 — 쓰기는 페이지를 먼저 잠그고, 잠근 뒤의 문서로 센다.**
 *
 * `applyEdit`이 이미 `lockPageForEdit`을 갖고 있지만(그것이 「번호 부여가 편집 파이프라인을 지난다」가 성립하는 이유다) **문서를
 * 안 바꾸는 갈래는 그 잠금을 지나지 않는다** — 그 갈래가 *"이 노드에 코멘트가 몇 개
 * 남았나"*를 세어 번호를 지울지 정하므로, 잠금 없이는 두 요청이 같은 답을 본다 —
 * **같은 노드의 마지막 둘을 동시에 지우면 둘 다 *"마지막이 아니다"*로
 * 판정해 고아 번호가 남는다.**
 *
 * 그래서 셋 다 먼저 페이지 행을 `FOR UPDATE`로 잠가 **그 페이지의 코멘트 쓰기를 직렬화**하고(`lockPageForEdit`), 센 것은
 * 잠근 행의 문서에서 센다(「번호는 잠근 뒤의 문서로 센다」). 예외는 **바꿀 것이 없는 재번호** 하나다 — 잠그기 전에 읽은 문서에서
 * 이미 바꿀 것이 없으면 아무것도 안 쓰고 끝난다(잠그면 복원을 까닭 없이 기다린다).
 *
 * **비용은 쓰기 하나당 `SELECT … FOR UPDATE` 한 문장이다.** 코멘트 쓰기는 사람이 타이핑하는
 * 속도로 일어나므로 재지 않았다 — 재야 할 만큼 잦은 경로가 아니다.
 *
 * ## 번호는 있는데 코멘트 행이 없는 노드
 *
 * **문서가 진실이다(「번호는 문서가 들고 본문은 표가 든다」).** 캔버스는 그 노드에 번호를 그리고, 코멘트 탭에는 그 번호 아래
 * 아무것도 없다. 흉내 내지 않는다 — 화면이 문서를 고쳐 주지도, 없는 행을 만들어 내지도
 * 않는다. 도달 경로 셋: 위 대가 1의 undo, JSON 가져오기(「페이지 JSON」), 사람이 `marker`를
 * 직접 편집하는 경우. **반대쪽(행은 있는데 노드가 문서에 없다)도 실재한다** — 코멘트가
 * 달린 노드를 지우면 그 행이 남는다(`node_id`에 FK가 없다 — 0008의 주석). 그 행은 GET에
 * 그대로 실려 나가고 화면이 *"사라진 노드"* 무리로 묶는다.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import {
  COMMENT_BODY_MAX_LENGTH,
  COMMENT_BODY_MIN_LENGTH,
  findNodePath,
  migrateDocument,
  walkNodes,
  type PageDocument,
  type PatchOp,
  type ValidationIssue,
  type WbNode,
} from '@wirebound/schema'
import { requestActor, requestClientKind } from '../auth/actor'
import { outOfTokenScope, projectGuard, recheckProjectRole, requireProjectRole } from '../auth/roles'
import { containsNulByte } from '../db/nul-guard'
import type { DbHandle } from '../db/tx'
import type { ProjectRole } from '../db/types'
import { ApiError, badRequest, conflict, forbidden, notFound, unauthenticated } from '../errors'
import { editOutcomeToApiError } from '../http/edit-outcome'
import { parseBody, parseParams } from '../http/parse'
import {
  CommentNulByteError,
  countNodeComments,
  deleteComment,
  findCommentById,
  findCommentByIdempotencyKey,
  findPostRevision,
  hasCommentTombstone,
  insertComment,
  listCommentPage,
  listComments,
  lockProjectForBurial,
  updateCommentBody,
  type CommentRecord,
} from '../repos/comments'
import { findPageById, lockPageForEdit, lockPageShared } from '../repos/pages'
import { lockProjectShared } from '../repos/projects'
import { readCommentIndex } from '../services/comment-index'
import { applyEdit, type EditOutcome } from '../services/edit-pipeline'
import { NO_REVISION, runRevisionTransaction, type Settled, type WrittenRevision } from '../services/lost-commit'
import { broadcastOrigin, notifyCommentsChanged, notifyPageChanged, pageStaleOnLateCommit } from '../ws/notify'
import type { Tenant } from '../tenant'
import { cutPage, pageRequest, TIMESTAMP_KEY, UUID_KEY } from '../http/paging'

/**
 * 파이프라인 실패를 **트랜잭션 밖으로 던져** 그 구간을 되돌린다(머리말의 규칙 1).
 *
 * **`return`이 아니라 예외인 것이 요점이다.** `withTransaction`의 콜백이 정상 종료하면
 * 그 구간은 커밋되므로, 실패를 값으로 내보내면 그 앞에서 쓴 것이 남는다 —
 * 행을 먼저 지우는 `DELETE`에서 정확히 그렇게 된다.
 *
 * `edit-pipeline.ts`가 실패를 **값**으로 돌려주는 것과 어긋나지 않는다: 그쪽이 값으로
 * 두는 이유는 *"호출자가 두 경로를 모두 다루지 않게"*이고, 여기서 던지는 이유는
 * *"트랜잭션을 되돌리기 위해서"*다. 잡는 자리가 바로 아래 한 줄이라 두 경로가 되지 않는다.
 */
class EditRollback extends Error {
  readonly outcome: Extract<EditOutcome, { ok: false }>
  /** 파이프라인에 넘긴 `baseSeq` — 409 문장에 싣는다(`editOutcomeToApiError`). */
  readonly baseSeq: number

  constructor(outcome: Extract<EditOutcome, { ok: false }>, baseSeq: number) {
    super(`편집 파이프라인이 실패했습니다: ${outcome.reason}`)
    this.name = 'EditRollback'
    this.outcome = outcome
    this.baseSeq = baseSeq
  }
}

/**
 * 문서를 안 바꾼 갈래가 쓰는 빈 경고. **참조를 고정한다** — 매번 새 배열을 만들 이유가 없다.
 */
const NO_WARNINGS: ValidationIssue[] = []

/**
 * 코멘트 경로가 만든 **문서 변화**를 룸에 알린다.
 *
 * **셋이 이것만 쓴다.** 세 자리가 각자 `notifyPageChanged`를 부르면 한 자리가 인자를 다르게
 * 조립해도 아무도 모른다 — `runWrite`를 하나로 둔 것과 같은 이유다.
 *
 * **`markerOps`가 비면 아무것도 안 보낸다.** 그때는 revision도 안 쌓였고 문서도 그대로라,
 * 프레임을 보내면 받는 쪽이 *"뭔가 바뀌었다"*로 읽고 헛일을 한다.
 *
 * **호출 자리가 트랜잭션 밖이어야 한다** — `runWrite`가 반환한 **뒤**다. 안에서 부르면 받는
 * 쪽이 그 프레임을 보고 다시 읽었을 때 아직 커밋되지 않은 것을 읽는다.
 *
 * **번호는 문서 브로드캐스트가 나르고, 행(본문·작성자)의 변화는 신호만 간다** — 번호는 문서에 살므로 `page-changed`가 그것을 나르고,
 * 코멘트 행은 `comments-changed`(본문 없음 — 받는 쪽이 목록을 다시 읽는다 · `notifyCommentsChanged`)가 알린다. 쓰기 셋이 둘을 따로 부른다.
 */
function notifyMarkerChange(
  app: FastifyInstance,
  request: FastifyRequest,
  projectId: string,
  pageId: string,
  result: { seq: number; markerOps: PatchOp[]; warnings: ValidationIssue[] },
): void {
  if (result.markerOps.length === 0) return
  notifyPageChanged(app, request.tenant, {
    projectId,
    pageId,
    seq: result.seq,
    ops: result.markerOps,
    warnings: result.warnings,
    origin: broadcastOrigin(request),
  })
}

/** 게시의 가드가 요구하는 역할 — 라우트의 `projectGuard`와 가드 앞 재생의 재방송 판정(`passesPostGuardNow`)이 같은 값을 본다. */
const POST_MIN_ROLE: ProjectRole = 'editor'

/**
 * **그 사람이 지금 게시의 가드를 지나는가** — 가드 앞 재생이 재방송하기 전에 본다. 술어는 가드와 같다(`requireProjectRole` ·
 * `POST_MIN_ROLE` · 토큰 스코프). 재생 자체는 권한을 잃어도 돌려주지만(자기 행이다) **룸에 프레임을 내는 것은 룸에 쓰는
 * 일**이라 가드를 지나는 사람만 한다 — 안 보면 멤버에서 빠진 사람이 자기가 없는 룸에 재생 한 번마다 프레임 하나를 낸다.
 * 잠금 안 재생은 이미 가드를 지났으므로 보지 않는다.
 *
 * 대가: COMMIT 답을 잃은 사람이 재생 전에 권한까지 잃으면 그 번호 프레임은 아무 연결에도 안 간다 — 룸은 다음 프레임의 `seq`
 * 에서 `gap`으로 알고 다시 읽는다. 두 사건이 겹쳐야 서는 드문 판이라 그렇게 둔다.
 *
 * **던지지 않는다** — 재생은 이미 판정됐다. 거절(`ApiError`)은 «안 지난다»이고, 권한을 못 쟀으면 로그를 남기고 안 보낸다.
 */
async function passesPostGuardNow(request: FastifyRequest, projectId: string, userId: string): Promise<boolean> {
  try {
    await request.tenant.run((trx) => requireProjectRole(trx, projectId, userId, POST_MIN_ROLE, request.tokenProjectId))
    return true
  } catch (error) {
    if (!(error instanceof ApiError)) request.log.error({ err: error, projectId }, '코멘트를 다시 알리기 전에 권한을 확인하지 못했습니다')
    return false
  }
}

/**
 * **재생이 앞 요청의 번호 프레임을 룸에 다시 보낸다.** 앞 요청이 그 게시로 노드에 번호를 붙였으면(`0015-comment-revision-seq`)
 * 그 revision 을 `page-changed`로 보내고, 아니면 아무것도 안 보낸다.
 *
 * 왜 다시 보내나: COMMIT 답을 잃은 게시는 커밋됐는데 핸들러가 503 으로 끝나 `notifyMarkerChange`에 닿지 않는다. 웹은 같은
 * 키로 다시 보내 재생을 받는다 — 재생마저 안 보내면 그 번호 프레임은 아무 연결에도 안 가고, 남의 화면은 다음 변경의 `seq`가
 * 건너뛸 때 «연결이 끊긴 사이의 변경을 놓쳐…»를 띄운다(원인이 틀린 문장). 재생은 앞 요청이 방송했는지 모르므로 다시 보낸다 —
 * 받는 쪽은 자기 `headSeq` 이하의 프레임을 건너뛴다(`apps/web/src/store/editor-store.ts`의 `applyRemoteChange`).
 *
 * **발신 연결을 빼지 않는다** — 쓴 사람의 화면도 그 프레임을 못 받았다(앞 요청의 방송이 났어도 그 연결은 빠졌고, 재생 응답의
 * `markerOps`는 빈 배열이다 — `replayOf`). 경고는 싣지 않는다(revision 이 경고를 안 든다).
 *
 * **그 revision 이 지금 페이지의 머리일 때만 보낸다**(`pageHeadSeq === seq`). 뒤에 revision 이 더 있으면 그것의 방송이 이미
 * 나갔거나 나가는 중이다 — 이 번호 프레임을 놓친 연결은 그 `seq`가 건너뛰는 것을 보고 이미 `gap`이다(다시 읽기를 기다린다).
 * 그때 옛 `seq`를 보내면 받는 쪽은 그것을 «다음 번호»로 얹고 `gap`을 풀어, 뒤의 revision 이 빠진 화면을 최신으로 둔다
 * (`test/comment-replay-broadcast.test.ts`의 «뒤에 남의 revision 이 있으면»). 머리를 읽는 것과 보내는 것 사이에 남의 편집이
 * 커밋되면 그 방송과 이 방송이 연결마다 앞서거니 뒤서거니 한다(`ws/broadcast.ts`의 `deliver`가 연결마다 권한을 재고 보낸다) —
 * 두 방송이 겹치면 늘 있는 성질이고, 이 조건이 좁히는 것은 «재생이 늦게 와서 옛 번호를 보내는» 판이다.
 *
 * **던지지 않는다** — 재생은 이미 판정됐다. 조회가 실패하면 로그만 남긴다(`ws/notify.ts` 머리말 «던지지 않는다»와 같다).
 */
async function rebroadcastPostRevision(
  app: FastifyInstance,
  tenant: Tenant,
  projectId: string,
  pageId: string,
  commentId: string,
): Promise<void> {
  let revision
  try {
    revision = await tenant.run((trx) => findPostRevision(trx, pageId, commentId))
  } catch (error) {
    app.log.error({ err: error, projectId, pageId, commentId }, '다시 알릴 코멘트의 번호를 불러오지 못했습니다')
    return
  }
  if (revision === null || revision.pageHeadSeq !== revision.seq) return
  notifyPageChanged(app, tenant, {
    projectId,
    pageId,
    seq: revision.seq,
    ops: revision.ops,
    warnings: NO_WARNINGS,
  })
}

/**
 * 트랜잭션을 돌리되 `EditRollback`을 HTTP 에러로 옮긴다. **쓰기 셋이 이것만 쓴다** —
 * `try/catch`를 자리마다 쓰면 한 자리가 빠졌을 때 500이 나간다.
 *
 * **COMMIT 답을 잃으면 `revisionOf`가 낸 revision 을 새 연결로 확인한다**(`services/lost-commit.ts`) — 보이면 원래 성공처럼
 * 답하고, 그것이 머리일 때만 `broadcast`가 참이다. 삭제 · 재번호가 준다. **게시는 안 준다** — 웹이 같은 멱등 키로 다시 보내
 * 재생이 번호 프레임을 다시 보낸다(`rebroadcastPostRevision`). 둘이 겹치면 한 게시의 성공을 두 길이 저마다 판정한다.
 */
async function runWrite<T>(
  app: FastifyInstance,
  tenant: Tenant,
  projectId: string,
  pageId: string,
  fn: (trx: DbHandle) => Promise<T>,
  revisionOf: (result: T) => WrittenRevision | typeof NO_REVISION | null = () => null,
): Promise<Settled<T>> {
  try {
    // **한도 뒤에 커밋된 쓰기는 번호 없는 `page-stale`을 낸다**(`services/lost-commit.ts`의 «늦게 커밋된 편집 · 게시») — 쓰기 셋 모두다.
    // 게시는 `revisionOf`를 안 줘 확인이 «모름»이므로 한도 안에 커밋돼도 번호 프레임을 못 낸다(웹의 같은 키 재전송이 재생으로 낸다).
    return await runRevisionTransaction(tenant, pageId, fn, revisionOf, pageStaleOnLateCommit(app, tenant, projectId, pageId))
  } catch (error) {
    if (error instanceof EditRollback) throw editOutcomeToApiError(error.outcome, error.baseSeq)
    throw error
  }
}

/**
 * 문서를 바꾼 코멘트 쓰기의 revision — COMMIT 답을 잃었을 때 확인이 찾는다(`runWrite`). **문서를 안 바꿨으면 `NO_REVISION`이다**(마지막이 아닌 코멘트 삭제 ·
 * 바꿀 것 없는 재번호 · 없는 코멘트) — 알릴 revision 이 없어 `page-stale`도 안 낸다. `null`(«모름»)은 게시의 기본값만이다(`runWrite`의 기본 인자).
 */
function markerRevision(result: { seq: number; revisionId?: string } | 'not-found'): WrittenRevision | typeof NO_REVISION {
  return result === 'not-found' || result.revisionId === undefined ? NO_REVISION : { revisionId: result.revisionId, seq: result.seq }
}

const PageParams = z.object({ projectId: z.uuid(), pageId: z.uuid() })
const ProjectParams = z.object({ projectId: z.uuid() })
const CommentParams = z.object({ projectId: z.uuid(), pageId: z.uuid(), commentId: z.uuid() })

/**
 * 코멘트 본문. 상한 근거는 머리말의 「본문 길이 상한」에 있다.
 *
 * **경계를 `@wirebound/schema`에서 가져온다.** 설계서 「페이지 JSON」의 봉투가 같은
 * 상한을 걸어야 하는데(가져오기가 이 라우트를 지나지 않으므로), 여기 수를 따로 박으면
 * 값이 두 자리가 되고 봉투의 상수만 바꿔도 이 파일의 케이스가 전부 통과한다.
 *
 * **이 라우트가 `schema`를 참조하는 것이 방향에 맞는다** — `apps/api`는 이미 그 패키지에
 * 의존하고(반대는 금지다), 봉투는 브라우저에서도 도는 순수 층이라 **웹의 미리보기와
 * 서버가 같은 값을 본다.** 값이 한 자리라는 것은 아래 두 문장이 아니라
 * `comments.test.ts`의 경계 케이스가 지킨다(그 케이스가 숫자를 박지 않고 상수에서 만든다).
 *
 * **`node_id`에 형식 제약을 걸지 않는다.** 노드 id의 진짜 관문은 *"이 문서에 그 노드가
 * 있는가"*이고 아래 핸들러가 그것을 본다 — 패턴을 여기 한 번 더 적으면
 * `@wirebound/schema`의 `NODE_ID_PATTERN`과 갈릴 자리가 생기고, 갈려도 결과가 같아
 * (둘 다 거절) 아무도 모른다.
 */
const Body = z
  .string()
  .min(COMMENT_BODY_MIN_LENGTH, '코멘트를 입력하세요')
  .max(COMMENT_BODY_MAX_LENGTH, `코멘트는 ${COMMENT_BODY_MAX_LENGTH}자 이하여야 합니다`)

/**
 * 게시의 멱등 키(`0012-comment-idempotency-key`). **클라이언트가 짓는다** — 웹은 초안을 처음
 * 보낼 때 `crypto.randomUUID()`로 짓고 그 초안이 성공할 때까지 같은 키를 싣는다
 * (`apps/web/src/panels/comment-panel.tsx`의 `POST_KEYS`).
 *
 * **글자를 좁힌다** — `PATCH .../ops`의 `clientOpId`(`http/patch-ops.ts`)는 길이만 보는데, 이
 * 키는 **컬럼에 저장된다.** 아무 문자열이나 받으면 NUL 이 Postgres 에서 500 이 되는 길을 하나
 * 더 연다(`routes/pages.ts`의 NUL 절이 적은 부류). uuid 와 흔한 키 형식이 다 들어가는 영숫자·
 * `-`·`_` 1~64자로 두면 그 길이 봉투에서 400 으로 끝난다.
 */
const IdempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, '멱등 키는 영숫자·`-`·`_` 1~64자여야 합니다')

/** `z.strictObject`라 선언되지 않은 키가 오면 그 자체로 400이다(이 저장소의 관례). */
const CreateCommentBody = z.strictObject({
  nodeId: z.string().min(1),
  body: Body,
  idempotencyKey: IdempotencyKey.optional(),
})

/**
 * 키가 `body` 하나라 `.refine(빈 본문 금지)`를 걸지 않는다 — 그 키가 없는 것은
 * *"바꿀 값이 없다"*가 아니라 **본문이 없는 것**이고, zod가 그것을 이미 400으로 낸다.
 */
const UpdateCommentBody = z.strictObject({ body: Body })

/** API 계약이 노출하는 필드만 담는다 — `pageId`는 응답에 싣지 않는다(경로에 이미 있다). */
/**
 * **이 409 는 이슈 코드로 가른다.** 게시가 내는 409 는 둘이다 — 같은 키 · 다른 글(여기) · 달렸다가 지워진
 * 키(`deletedKey`). 게시는 번호를 잠근 뒤에 세므로 낡음(`stale`) · 적용 불가 409 를 내지 않는다(머리말 「게시는
 * 잠근 뒤의 문서로 번호를 매긴다」). 둘 다 `code: 'conflict'`라 이슈 코드가 없으면 문장 말고는 가를 값이 없다.
 * 웹은 이 409 를 **«그 키의 게시는 이미 달렸고 그 뒤 고쳐졌다»**로 읽는다 — 웹은 초안을 고치면 새 키를 지으므로,
 * 같은 키에 다른 글이 오는 길은 앞 행이 그 사이 **고쳐진** 판뿐이다(`apps/web/src/panels/comment-panel.tsx`의
 * `keyVerdict`). 상태 · `code` · 문장은 다른 409 와 같은 꼴이다 — 코드는 선택 필드인 `issues`에 실린다.
 */
export const REUSED_KEY = 'idempotency-key-reused'
const REUSED_KEY_MESSAGE = '같은 멱등 키로 다른 코멘트가 이미 등록되었습니다'

/**
 * **그 키의 게시는 달렸다가 그 뒤 지워졌다**(`0013-comment-tombstones`). `REUSED_KEY`와 같은
 * 꼴(409 · `code: 'conflict'` · 이슈 하나)이고 이슈 코드만 다르다 — 웹은 이 코드 하나로 «이미 달렸고 그 뒤
 * 지워졌다»로 끝낸다(초안 · 키 버림 · 목록 다시 받기 — `apps/web/src/panels/comment-panel.tsx`의 `keyVerdict`).
 *
 * **누가 지웠는지 말하지 않는다** — 묘비는 지운 사람을 적지 않는다. 제 손(다른 탭) · 남의 손 · 복원이 모두 같은
 * 답이다(서버가 아는 것만 말한다).
 *
 * **글은 견주지 않는다** — 묘비는 본문도, 본문의 지문도 들지 않는다.
 * 웹은 초안을 고치면 새 키를 지으므로 같은 키는 같은 글이다.
 */
export const DELETED_KEY = 'idempotency-key-deleted'
const DELETED_KEY_MESSAGE = '같은 멱등 키로 등록한 코멘트가 삭제되었습니다'

function deletedKey() {
  return conflict(DELETED_KEY_MESSAGE, [{ path: 'idempotencyKey', message: DELETED_KEY_MESSAGE, code: DELETED_KEY }])
}

/**
 * **같은 키로 이미 달린 게시에 답한다 — 앞 행을 그대로 돌려준다.** 새 행도, 새 번호도,
 * revision 도 없다(번호가 두 번 오르면 안 된다). 그래서:
 *
 * - `markerOps`는 **빈 배열**이고 `seq`는 **지금의** `head_seq`다 — 이 요청이 문서에 낸 변화가
 *   없다. 웹의 `applyMarkerChange`는 빈 `markerOps`면 아무것도 안 건드린다(`headSeq`도).
 * - `marker`는 그 노드의 **지금** 번호다. 그 사이 노드가 지워졌거나 번호가 사라졌으면 `null`이다 —
 *   게시는 있는데 번호가 없는 상태를 지어낸 번호로 덮지 않는다.
 * - 상태는 **200**이다(새로 만든 것이 없다). 201 은 이 요청이 행을 만들었을 때만이다.
 *
 * **같은 키에 다른 글(노드·본문)이 오면 409다.** 웹은 초안을 고치면 새 키를 짓는다(키가 초안의
 * **그 글**에 매인다 — `comment-panel.tsx`의 `POST_KEYS`) — 그러니 이 갈래는 클라이언트의 잘못이다.
 * 앞 행을 돌려주면 새 글이 **조용히 버려지고**, 새 행을 만들면 한 키 아래 게시가 둘이 되어
 * 키가 멱등이 아니게 된다. 둘 다 사용자가 모르는 채 일어나므로 실패로 말한다.
 */
function replayOf(existing: CommentRecord, request: { nodeId: string; body: string }, document: PageDocument, headSeq: number) {
  if (existing.nodeId !== request.nodeId || existing.body !== request.body) {
    throw conflict(REUSED_KEY_MESSAGE, [{ path: 'idempotencyKey', message: REUSED_KEY_MESSAGE, code: REUSED_KEY }])
  }
  const marker = nodeAt(document, existing.nodeId)?.marker
  return {
    comment: toResponse(existing),
    marker: typeof marker === 'number' ? marker : null,
    seq: headSeq,
    markerOps: [] as PatchOp[],
  }
}

/**
 * **같은 키로 이미 달렸으면 권한 가드보다 먼저 답한다.** 게시 라우트의
 * `preValidation`이다 — Fastify 는 `onRequest`(인증 — `auth/plugin.ts`) → `preValidation` → `preHandler`
 * (`projectGuard`) → 핸들러 순으로 돌리므로 여기는 **인증 뒤 · 권한 앞**이다.
 *
 * **왜 권한 앞인가.** 키를 핸들러 안(가드 뒤)에서 보면, 첫 게시가 커밋된 뒤 그 사람의 역할이
 * 내려가거나(403) 멤버에서 빠지면(404) 같은 키로 다시 보낸 것이 재생에 못 닿는다. 웹은 다시 보낸 것의
 * 4xx 를 «안 달림» 확정으로 읽어(`apps/web`의 `knownRejection`) 초안을 열어 주므로 — 권한을 되찾아 고쳐 달면
 * **DB 두 행**이 된다. 키가 낸 4xx(같은 키 다른 글 409)만 «그 키를 보고 낸 답»이다.
 *
 * **재생이 권한을 잃은 사람에게 돌려주는 것** — 그 사람이 그 키로 단 **자기 행**과, 그 페이지의 **지금**
 * `head_seq`·그 노드의 번호다(`replayOf`). 그것으로 무엇이 드러나는지는 `apps/api/README.md` 「멱등 키」 절이
 * 소유한다 — 여기 옮겨 적지 않는다(두 자리에 적으면 한쪽에만 더한 줄이 조용히 갈린다).
 *
 * **재생할 자기 행이 없으면 아무것도 안 한다** — 그 뒤는 이 훅이 없을 때와 글자 그대로 같다(가드가 401·403·404 를
 * 내고 핸들러가 400·404·409 를 낸다). 그래서 던지지 않고 빠지는 자리가 많다: 자격이 없다(401 은 가드가
 * 먼저다) · 토큰의 스코프 밖이다(가드가 404) · 파라미터·본문이 틀렸다(핸들러가 400) · 키가 없다 · 그 페이지가
 * 그 프로젝트에 없다 · 문서를 못 읽는다(핸들러가 400). **자기 행이 없는 사람에게 가드 앞에서 아무것도 알려
 * 주지 않는다** — 페이지가 있는지조차. 행을 먼저 찾고 페이지를 나중에 읽는 순서가 그것이다.
 *
 * 던지는 것은 둘이다: 헤더 400(`requestClientKind` — 가드가 먼저 내던 것과 같은 답이다. «입력
 * 검증이 조작보다 먼저»가 여기서도 선다) · 같은 키에 다른 글의 409(`replayOf`).
 *
 * **커밋 중 틈.** 여기는 잠그지 않고 본다. 앞 게시가 서버에서 아직 커밋 중이면 행이 없어
 * 가드로 넘어가고, 그 사이 권한이 바뀌었으면 403·404 를 받는다. 그때 앞 게시도 잠금을 잡은 뒤 권한을 다시
 * 보므로(아래 핸들러의 `recheckProjectRole`) 같은 답으로 되돌아간다 — 그 재확인이 없으면 403·404 **뒤에** 앞
 * 게시가 커밋돼 웹의 «안 달림»이 거짓이 된다.
 * 권한이 그대로면 핸들러가 잠금 안에서 키를 다시 보므로 재생이다. **가드 앞에서 잠금을 기다리지는 않는다** —
 * 잠금 줄에 서는 것은 가드를 지난 요청뿐이다. 서버 쪽 판정 순서는 `apps/api/README.md` 「멱등 키」 절이 소유한다.
 */
export async function replayBeforeGuard(request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  requestClientKind(request)
  const currentUser = request.currentUser
  if (!currentUser) return undefined
  const params = PageParams.safeParse(request.params)
  const body = CreateCommentBody.safeParse(request.body)
  if (!params.success || !body.success) return undefined
  const { projectId, pageId } = params.data
  const key = body.data.idempotencyKey
  if (key === undefined || containsNulByte(body.data.body)) return undefined
  if (outOfTokenScope(request.tokenProjectId, projectId)) return undefined

  const existing = await request.tenant.run((trx) => findCommentByIdempotencyKey(trx, pageId, currentUser.id, key))
  if (existing === null) {
    // **달렸다가 지워졌으면 그것도 여기서 말한다** — 재생과 같은 자리, 같은 순서다(행을 먼저 찾고
    // 페이지를 나중에). 가드 뒤에서만 보면 그 사이 권한을 잃은 사람은 403·404 를 받고, 웹은 그것을 «안 달림»으로
    // 확정한다 — 달렸고 지워졌다는 사실이 거짓으로 바뀐다. 묘비는 프로젝트에 매여(`0014`) 페이지가 지워져도 남는다 —
    // 그래서 페이지를 **뒤에** 본다: 페이지가 없으면 여기서 빠지고 가드 · 핸들러가 404 를 낸다(복원이 되살리면 409).
    // 두 조회 사이에 행이 지워지고 묘비가 서면(삭제가 커밋되면) 그 묘비를 본다 — 한 문장으로 지우고 묻으므로
    // «행도 묘비도 없는» 틈은 삭제 쪽에 없다. 첫 게시가 아직 커밋 중이면 둘 다 없어 핸들러로 가고, 거기서 잠근 뒤
    // 다시 본다.
    if (!(await request.tenant.run((trx) => hasCommentTombstone(trx, pageId, currentUser.id, key)))) return undefined
    if (!(await request.tenant.run((trx) => findPageById(trx, projectId, pageId)))) return undefined
    throw deletedKey()
  }
  const page = await request.tenant.run((trx) => findPageById(trx, projectId, pageId))
  if (!page) return undefined
  let document: PageDocument
  try {
    document = migrateDocument(page.schema)
  } catch {
    return undefined
  }
  const replay = replayOf(existing, body.data, document, page.headSeq)
  if (await passesPostGuardNow(request, projectId, currentUser.id)) {
    await rebroadcastPostRevision(request.server, request.tenant, projectId, pageId, existing.id)
    notifyCommentsChanged(request.server, request.tenant, { projectId, pageId })
  }
  return reply.code(200).send(replay)
}

function toResponse(comment: CommentRecord) {
  return {
    id: comment.id,
    nodeId: comment.nodeId,
    body: comment.body,
    authorId: comment.authorId,
    authorName: comment.authorName,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
  }
}

/**
 * 문서에서 쓰이고 있는 가장 큰 번호 + 1. 하나도 없으면 1이다(설계서 「설계서 화면 구조」: 번호는 1부터).
 *
 * **최댓값 + 1이지 개수 + 1이 아니다.** 개수로 매기면 3번만 지운 뒤 새 코멘트가 3번을
 * 다시 받아 **옛 번호를 가리키던 말이 다른 노드를 가리키게 된다.** 번호를 촘촘하게
 * 만드는 일은 사용자가 명시적으로 누르는 재번호(`renumberOps`)의 몫이다.
 *
 * `marker`가 정수가 아닌 값인 노드는 세지 않는다 — 봉투 검증(`z.int().positive()`)이
 * 막으므로 정상 경로에는 없지만, 여기서 `NaN`이 최댓값이 되면 그 뒤 모든 번호가 `NaN`이 된다.
 */
function nextMarker(document: PageDocument): number {
  let max = 0
  for (const visit of walkNodes(document.root)) {
    const marker = visit.node.marker
    if (typeof marker === 'number' && Number.isInteger(marker) && marker > max) {
      max = marker
    }
  }
  return max + 1
}

/**
 * 그 노드의 번호를 `marker`로 놓는 op. 이미 그 값이면 빈 배열이다.
 *
 * **`add`와 `replace`가 갈리는 이유는 `applyOps`가 그렇게 던지기 때문이다** —
 * 없는 키를 `replace`하면 `바꿀 키가 없습니다`로 던진다(`apps/web/src/edit/ops.ts`의
 * `variantOps`가 같은 자리에서 같은 표를 들고 있다).
 */
function setMarkerOps(node: WbNode, nodePath: string, marker: number): PatchOp[] {
  const path = `${nodePath}/marker`
  if (!Object.hasOwn(node, 'marker')) return [{ op: 'add', path, value: marker }]
  if (node.marker === marker) return []
  return [{ op: 'replace', path, value: marker }]
}

/** 그 노드의 번호를 지우는 op. 번호가 없으면 빈 배열이다(`remove`는 없는 키에서 던진다). */
function clearMarkerOps(node: WbNode, nodePath: string): PatchOp[] {
  return Object.hasOwn(node, 'marker') ? [{ op: 'remove', path: `${nodePath}/marker` }] : []
}

/**
 * **문서 순서대로 재번호.** 전위 순회하며 `marker`가 있는 노드에 1부터 다시 매긴다.
 *
 * **여러 노드를 한 patch로 바꾼다.** 노드마다 따로 부르면 중간 상태에 번호가 겹치고
 * (2번을 1번으로 바꾼 순간 1번이 둘이다), revision도 노드 수만큼 쌓여 undo가 한 번의
 * 재번호를 여러 번 눌러야 되돌리게 된다.
 *
 * **표는 안 건드린다.** 코멘트 행은 `nodeId`로만 매여 있어 번호를 모른다(머리말 「번호는 문서가 들고 본문은 표가 든다」) —
 * 번호가 바뀌어도 어느 코멘트가 어느 노드에 붙었는지는 그대로다.
 *
 * **번호가 없는 노드에 새로 주지 않는다.** *"코멘트가 있는데 번호가 없는 노드"*(대가 1의
 * undo가 만드는 상태)를 여기서 채우려면 이 함수가 표를 읽어야 하고, 그러면 같은 버튼이
 * 가져온 문서(설계서 「페이지 JSON」, 표가 아직 없다)와 편집 중인 문서에서 다르게 동작한다.
 */
function renumberOps(document: PageDocument): PatchOp[] {
  const ops: PatchOp[] = []
  let next = 1

  for (const visit of walkNodes(document.root)) {
    if (!Object.hasOwn(visit.node, 'marker')) continue
    if (visit.node.marker !== next) {
      ops.push({ op: 'replace', path: `${visit.path}/marker`, value: next })
    }
    next += 1
  }

  return ops
}

/** `app.ts`가 `app.register(commentRoutes(), { prefix: '/api/projects' })`로 등록하는 팩토리. */
export function commentRoutes() {
  return async function plugin(app: FastifyInstance): Promise<void> {
    /**
     * 프로젝트 전체의 번호 색인 — 코멘트 토큰을 푸는 자료(`services/comment-index.ts`). 읽기만 하므로 viewer 다.
     */
    app.get('/:projectId/comments/index', { preHandler: projectGuard('viewer') }, async (request) => {
      const { projectId } = parseParams(ProjectParams, request.params)
      return request.tenant.run((trx) => readCommentIndex(trx, projectId))
    })

    /**
     * 그 페이지의 코멘트 전부(설계서 「설계서 화면 구조」의 목록이 **전부**를 보인다).
     * 정렬은 저장소의 계약이다(`created_at` 오름차순). 번호 순으로 묶는 것은 문서를
     * 든 화면의 일이다 — 이 표는 번호를 모른다(머리말 「번호는 문서가 들고 본문은 표가 든다」).
     */
    app.get('/:projectId/pages/:pageId/comments', { preHandler: projectGuard('viewer') }, async (request) => {
      const { projectId, pageId } = parseParams(PageParams, request.params)

      // **페이지 존재를 먼저 확인한다.** `comments`에는 `project_id`가 없어 `page_id`만으로
      // 좁히므로, 이 확인이 없으면 남의 프로젝트 페이지 id로 그 페이지의 코멘트가 그대로
      // 나간다 — `routes/revisions.ts`가 같은 이유로 같은 확인을 한다(설계서 「권한 모델」).

      // 배열을 그대로 낸다 — `/members`·`/menu`·`/revisions`가 전부 그렇다.
      const page = request.orgAddress ? pageRequest(request.query, [TIMESTAMP_KEY, UUID_KEY]) : null
      return request.tenant.run(async (trx) => {
        if ((await findPageById(trx, projectId, pageId)) === null) throw notFound()
        if (page === null) return (await listComments(trx, pageId)).map(toResponse)
        const { rows, next } = cutPage(await listCommentPage(trx, pageId, page), page.limit, ({ key }) => key)
        request.nextCursor = next
        return rows.map(({ record }) => toResponse(record))
      })
    })

    /**
     * 코멘트를 만든다. **번호가 없는 노드면 번호도 함께 부여한다**(머리말 「번호 부여가 편집 파이프라인을 지난다」).
     *
     * 응답의 `markerOps`가 **이 요청이 문서에 낸 변화**다. 클라이언트는 자기 문서(낙관적
     * 편집이 이미 얹혀 있을 수 있다)에 같은 ops를 적용하고 `headSeq`를 `seq`로 맞춘다 —
     * 문서를 통째로 돌려주면 아직 보내지 않은 낙관적 편집이 화면에서 사라진다.
     * 문서가 안 바뀐 경우(이미 번호가 있는 노드)에는 빈 배열이고 `seq`는 그대로다.
     *
     * **`idempotencyKey`가 있으면 같은 게시를 두 번 커밋하지 않는다** — 같은 (페이지, 작성자, 키)로
     * 이미 달렸으면 앞 행을 200 으로 돌려준다(`replayOf`, `0012-comment-idempotency-key`). **그 판정은
     * 권한 가드보다 먼저다**(`preValidation` — `replayBeforeGuard`). 적는 순서와 도는 순서가 반대다:
     * Fastify 는 `preValidation`을 `preHandler`보다 먼저 돌린다. **가드 앞에 무엇이 달렸는지는 값으로 잰다** —
     * `test/pre-guard-hook-census.test.ts`의 허용 목록에 이 훅이 이 라우트의 것으로 있다. 옵션을 적는 순서는 뜻이 없다 —
     * 가드가 걸린 라우트를 세는 자들(`permission-matrix.test.ts` · `restore-lock-census.test.ts`)은 등록된 값으로 센다
     * (`test/guarded-routes.ts`).
     */
    app.post(
      '/:projectId/pages/:pageId/comments',
      { preHandler: projectGuard(POST_MIN_ROLE), preValidation: replayBeforeGuard },
      async (request, reply) => {
        const { projectId, pageId } = parseParams(PageParams, request.params)
        const body = parseBody(CreateCommentBody, request.body)

        // **NUL을 잠그기 전에 끊는다.** `repos/comments.ts`도 같은 검사를 하지만(마지막
        // 방벽), 여기서 걸러야 이 요청이 페이지 잠금도 트랜잭션도 열지 않고 끝난다 —
        // `routes/pages.ts`의 `PUT .../schema` 3.5단계와 같은 판단이다.
        if (containsNulByte(body.body)) {
          throw badRequest('코멘트에 NUL 문자(U+0000)를 포함할 수 없습니다')
        }

        // `projectGuard('editor')`가 이미 인증을 요구하므로 여기 도달했다면 `currentUser`는
        // 있다. `as`로 좁히지 않고 던지는 것은 아래에서 `.id`를 **반드시** 읽기 때문이다 —
        // 가드가 빠지는 순간 `as` 버전은 미인증 요청에 `null` 역참조로 500을 낸다
        // (`routes/pages.ts`의 같은 자리와 같은 근거).
        const currentUser = request.currentUser
        if (!currentUser) {
          throw unauthenticated()
        }

        const { document } = await loadDocument(request.tenant, projectId, pageId)
        const key = body.idempotencyKey

        // **이미 커밋된 같은 키는 여기 오지 않는다** — `replayBeforeGuard`가 가드 앞에서 재생했다(그것이
        // **노드를 보기 전**이기도 하다: 첫 게시 뒤 그 노드가 지워졌어도 게시는 있다. 노드부터 보면 404 로
        // «달렸는데 안 달렸다»가 된다). **아직 커밋 중인** 같은 키는 아래 잠금 안에서 한 번 더 본다.
        // 여기서 노드를 보는 것은 트랜잭션을 열기 전에 끊으려는 것이다 — 번호는 잠근 뒤의 문서로 다시 매긴다.
        markerPlanOf(document, body.nodeId)

        // **문서 변경과 행 삽입이 한 트랜잭션 안에서 일어난다.** `withTransaction`은 이미
        // 트랜잭션 안이면 SAVEPOINT로 감싸므로(`db/tx.ts`), 안쪽의 `applyEdit`이 여는
        // 트랜잭션은 이 구간의 세이브포인트가 된다. 나누면 *"번호는 붙었는데 코멘트가
        // 없다"*(머리말 「번호는 있는데 코멘트 행이 없는 노드」의 상태)가 실패 경로에서 실제로 만들어진다.
        const { result } = await runWrite(app, request.tenant, projectId, pageId, async (trx) => {
          // **잠근다.** 그리고 같은 키를 한 번 더 본다 — 같은 키가 동시에 왔으면 앞 요청이 방금 커밋했다.
          // 안 보면 이 요청이 같은 키로 둘째 행을 넣으려다 유일 색인에 걸려 **500** 이다(같은 게시를 두 번
          // 보낸 사람이 «모름»을 듣는다). 페이지 행을 잠갔으므로 같은 페이지의 게시는 여기서 한 줄로 선다.
          const locked = await lockPageForEdit(trx, projectId, pageId)
          if (locked === null) {
            // **«페이지가 사라졌다»(404)도 재확인한다** — 페이지 행을 기다린 사이 빠지거나 내려간 사람이 그 사실을 받으면 가드 응답과 갈린다.
            await recheckProjectRole(trx, request)
            throw new EditRollback({ ok: false, reason: 'not-found' }, 0)
          }
          if (key !== undefined) {
            const existing = await findCommentByIdempotencyKey(trx, pageId, currentUser.id, key)
            if (existing !== null) return { replay: replayOf(existing, body, migrateDocument(locked.schema), locked.headSeq) }
            // **달렸다가 지워졌다.** 가드 앞에서 둘 다 못 본 것은 첫 게시가 아직 커밋 중이었기 때문이다 —
            // 그 뒤 첫 게시와 삭제가 **이 요청보다 먼저** 페이지 행 잠금을 지나 커밋했으면 여기서 묘비를 본다. 삭제도
            // 페이지 행을 먼저 잠그므로(`lockPageForEdit` — 복원은 `lockProjectForRestore`) 이 조회와 겹칠 수 없다. 이
            // 조회가 없으면 새 행을 세운다 — 되살림이다(`test/comment-tombstone.test.ts`의 동시성 판).
            if (await hasCommentTombstone(trx, pageId, currentUser.id, key)) throw deletedKey()
          }
          // **커밋 순간의 권한**(`auth/roles.ts`의 `recheckProjectRole`). 잠금 대기 동안 강등·제외됐으면
          // 여기서 가드와 같은 403·404 로 끝나고 아무것도 안 남는다. **재생 뒤다** — 이미 커밋된 자기 행은 권한을
          // 잃어도 돌려준다(가드 앞 재생과 같은 판정). 그래서 «커밋 중 틈»이 닫힌다: 다시 보낸 것이 가드에서 403·404
          // 를 받았으면, 잠금 뒤에서 기다리던 첫 게시도 여기서 같은 답으로 되돌아간다 — 웹의 «안 달림»이 참이 된다.
          // **«재생 뒤»라는 순서는 `test/guard-in-lock.test.ts`의 «커밋 중 틈» 셋째 판이 잰다.** 앞 게시의 커밋과 이 요청의
          // 잠금 획득 **사이에** 강등이 끼는 판이다 — 같은 페이지의 남의 쓰기가 둘 사이에 줄을 서면 선다(페이지 행의 잠금
          // 대기열은 도착 순이다). 이 줄을 재생 앞으로 옮기면 그 판에서 달린 게시가 403 을 받는다.
          await recheckProjectRole(trx, request)
          // **번호는 잠근 뒤의 문서로 매긴다**(머리말 「번호는 잠근 뒤의 문서로 센다」). 잠그기 전에
          // 읽은 문서로 매기면 그 사이 남의 첫 코멘트가 같은 번호를 가져갔거나 마지막 코멘트를 지워 번호를 없앴을
          // 수 있다 — 그 판을 409 로 거절하는 대신 지금 문서에서 다시 센다. 노드도 여기서 다시 본다.
          const current = lockedDocument(locked.schema)
          const { marker, ops } = markerPlanOf(current, body.nodeId)

          if (ops.length === 0) {
            // 이미 번호가 있는 노드다 — 문서를 안 바꾸므로 revision도 만들지 않는다.
            // 빈 `ops`로 `applyEdit`을 부르면 **아무것도 안 바꾼 revision**이 쌓이고
            // `head_seq`가 올라, 이력이 코멘트 수만큼 부풀고 다른 클라이언트가 이유 없이
            // 재조회하게 된다.
            const comment = await insertComment(trx, {
              pageId,
              nodeId: body.nodeId,
              body: body.body,
              authorId: currentUser.id,
              ...(key === undefined ? {} : { idempotencyKey: key }),
            })
            return { comment, seq: locked.headSeq, marker, markerOps: [] as PatchOp[], warnings: NO_WARNINGS }
          }

          const outcome = await applyEdit(trx, {
            projectId,
            pageId,
            baseSeq: locked.headSeq,
            ops,
            actor: requestActor(request),
          })
          // **던진다 — `return`이 아니다**(규칙 1). 이 자리는 아직 아무것도 안 썼으므로
          // `return`으로도 지금은 안전하지만(그래서 이 던지기를 되돌려도 죽는 테스트가 없다), 그 안전이
          // **삽입이 아래에 있다는 순서**에만 기대고 있다. 셋이 같은 규칙을 쓰면 순서가
          // 계약이 아니게 된다 — 그 순서가 뒤집힌 자리가 `DELETE`다.
          if (!outcome.ok) throw new EditRollback(outcome, locked.headSeq)

          const comment = await insertComment(trx, {
            pageId,
            nodeId: body.nodeId,
            body: body.body,
            authorId: currentUser.id,
            ...(key === undefined ? {} : { idempotencyKey: key }),
            revisionSeq: outcome.seq,
          })
          return { comment, seq: outcome.seq, marker, markerOps: ops, warnings: outcome.warnings }
        })

        // 잠금 안에서 같은 키를 찾았다 — 이 요청은 아무것도 안 바꿨다. 앞 요청의 번호 프레임은 다시 보낸다(`rebroadcastPostRevision`).
        if ('replay' in result && result.replay !== undefined) {
          await rebroadcastPostRevision(app, request.tenant, projectId, pageId, result.replay.comment.id)
          notifyCommentsChanged(app, request.tenant, { projectId, pageId })
          reply.code(200)
          return result.replay
        }

        notifyMarkerChange(app, request, projectId, pageId, result)
        notifyCommentsChanged(app, request.tenant, { projectId, pageId, origin: broadcastOrigin(request) })

        reply.code(201)
        return {
          comment: toResponse(result.comment),
          marker: result.marker,
          seq: result.seq,
          markerOps: result.markerOps,
        }
      },
    )

    /**
     * 본문을 고친다. **문서를 안 바꾼다** — 번호는 노드에 매여 있고 본문 수정은 그것을
     * 건드리지 않으므로 revision도 `seq`도 없다. 그래서 응답이 코멘트 하나뿐이다
     * (*"없는 것을 흉내 내지 마라"* — `seq: 그대로`를 실으면 읽는 쪽이 그것을 변화로 읽는다).
     *
     * **작성자만 고칠 수 있다**(머리말 「남의 코멘트를 고칠 수 있는가」). 남이면 403이다 — 프로젝트 멤버인 것은 맞고
     * 이 조작에 대한 권리가 없는 것이므로 설계서 「권한 모델」의 403 자리다(404는 존재를 숨길 때다).
     */
    app.patch('/:projectId/pages/:pageId/comments/:commentId', { preHandler: projectGuard('editor') }, async (request) => {
      const { projectId, pageId, commentId } = parseParams(CommentParams, request.params)
      const body = parseBody(UpdateCommentBody, request.body)

      if (containsNulByte(body.body)) {
        throw badRequest('코멘트에 NUL 문자(U+0000)를 포함할 수 없습니다')
      }

      const currentUser = request.currentUser
      if (!currentUser) {
        throw unauthenticated()
      }

      const page = await request.tenant.run((trx) => findPageById(trx, projectId, pageId))
      if (!page) {
        throw notFound()
      }

      const existing = await request.tenant.run((trx) => findCommentById(trx, pageId, commentId))
      if (!existing) {
        throw notFound()
      }
      if (existing.authorId !== currentUser.id) {
        throw forbidden('다른 사람의 코멘트는 수정할 수 없습니다')
      }

      // 저장소도 NUL을 막으므로 던질 수 있다. 위에서 이미 걸렀지만 그 검사가 빠지는
      // 날 500이 되지 않도록 여기서 400으로 옮긴다.
      let updated
      try {
        updated = await request.tenant.run(async (trx) => {
          // **잠금 순서: 프로젝트 행 → 페이지 행 → 멤버 행(재확인) → 코멘트 행.** 프로젝트 행이 먼저인 것은 아래 재확인이
          // 멤버 행을 잡으므로 코멘트 행부터 잡으면 프로젝트 삭제의 CASCADE 와 고리가 되어서다(`repos/projects.ts`의
          // `lockProjectShared`). 페이지 행이 그다음인 것은 코멘트 행을 지우는 두 쓰기(코멘트 · 페이지 삭제)와 같은 줄에 서기
          // 위해서다(`repos/pages.ts`의 `lockPageShared` — 둘이 코멘트 행 · 멤버 행을 반대 순서로 잡는다).
          await lockProjectShared(trx, projectId)
          const pageLocked = await lockPageShared(trx, projectId, pageId)
          // **커밋 순간의 권한**(`auth/roles.ts`의 `recheckProjectRole`). 복원 · 프로젝트 삭제 · 같은 페이지의
          // 쓰기 뒤에 섰을 수 있다 — 그 대기 뒤의 역할로 판정한다. 이 뒤의 대기(같은 코멘트 행)는 멤버 행을 `FOR SHARE`로
          // 쥔 채라 그 사이의 강등은 이 쓰기의 커밋을 기다린다 — 판정이 커밋 순간의 것으로 남는다. **«페이지가 사라졌다»(404)보다 먼저다**
          // — 기다린 사이 빠지거나 내려간 사람이 그 사실을 받으면 가드 응답과 갈린다.
          await recheckProjectRole(trx, request)
          if (!pageLocked) return null
          return updateCommentBody(trx, pageId, commentId, body.body)
        })
      } catch (error) {
        if (error instanceof CommentNulByteError) throw badRequest(error.message)
        throw error
      }

      if (!updated) {
        // 위에서 찾았는데 갱신에서 사라졌다면 그 사이에 지워진 것이다.
        throw notFound()
      }
      notifyCommentsChanged(app, request.tenant, { projectId, pageId, origin: broadcastOrigin(request) })
      return toResponse(updated)
    })

    /**
     * 코멘트를 지운다. **그 노드의 마지막 코멘트였으면 번호도 함께 지운다**(설계서 「페이지 스키마 노드」의
     * *"없으면 코멘트 없음"*).
     *
     * **204가 아니라 200이다.** 다른 `DELETE` 셋(프로젝트·메뉴·페이지)은 204인데 여기만
     * 갈리는 이유는 이 삭제가 **문서를 바꿀 수 있기** 때문이다 — 클라이언트가 자기 문서와
     * `headSeq`를 맞추려면 `markerOps`·`seq`를 받아야 하고, 204에는 그것을 실을 자리가
     * 없다. 마지막이 아니어서 문서가 안 바뀐 경우에도 같은 모양을 낸다(`markerOps: []`) —
     * 갈래마다 상태 코드가 다르면 클라이언트가 두 경로를 갖게 된다.
     */
    app.delete('/:projectId/pages/:pageId/comments/:commentId', { preHandler: projectGuard('editor') }, async (request) => {
      const { projectId, pageId, commentId } = parseParams(CommentParams, request.params)

      const currentUser = request.currentUser
      if (!currentUser) {
        throw unauthenticated()
      }

      // 트랜잭션을 열기 전에 끊는다 — 없는 페이지 404 · 못 올리는 문서 400. 지울 번호는 잠근 뒤의 문서로 센다.
      await loadDocument(request.tenant, projectId, pageId)

      const { result, broadcast } = await runWrite(
        app,
        request.tenant,
        projectId,
        pageId,
        async (trx) => {
          // **지우기 전에 잠근다**(규칙 2). **같은 노드의 마지막 둘을 동시에 지우면** 잠금 없이는 둘 다 *"마지막이
          // 아니다"*로 판정해 **고아 번호**가 남는다 — 잠그면 뒤의 요청이 앞의 삭제를 보고 센다.
          // **묻을 트랜잭션의 첫 잠금 — 페이지 행보다 먼저**(`repos/comments.ts`의 `lockProjectForBurial`). 묘비의 FK 가
          // 프로젝트 행에 거는 `KEY SHARE`를 페이지 행을 쥔 뒤에 처음 잡으면 복원 · 프로젝트 삭제(프로젝트 → 페이지)와
          // 고리가 된다(`test/comment-tombstone.test.ts`의 «코멘트 삭제 ∥ 복원»).
          await lockProjectForBurial(trx, projectId)
          const locked = await lockPageForEdit(trx, projectId, pageId)
          // **커밋 순간의 권한.** 잠금 대기 뒤의 역할로 판정한다 — 게시와 같은 자리다. **«페이지가 사라졌다»(404)보다 먼저다** — 기다린 사이
          // 빠지거나 내려간 사람이 그 사실을 받으면 가드 응답과 갈린다.
          await recheckProjectRole(trx, request)
          if (locked === null) throw new EditRollback({ ok: false, reason: 'not-found' }, 0)

          // **삭제와 세기가 같은 트랜잭션 안이다.** 나누면 그 사이에 들어온 새 코멘트를
          // 못 보고 번호를 지워, *"코멘트는 있는데 번호가 없는 노드"*가 만들어진다.
          const deleted = await deleteComment(trx, pageId, commentId)
          if (deleted === 'not-found') return 'not-found' as const

          const unchanged = { seq: locked.headSeq, markerOps: [] as PatchOp[], warnings: NO_WARNINGS }
          const remaining = await countNodeComments(trx, pageId, deleted.nodeId)
          if (remaining > 0) return unchanged

          // 마지막이었다. **잠근 문서에서** 그 노드를 찾아 번호를 지운다(머리말 「번호는 잠근 뒤의 문서로 센다」). **노드가
          // 문서에 없을 수 있다** — 코멘트가 달린 노드를 지우면 행이 남기 때문이다(머리말 「번호는 있는데 코멘트 행이 없는 노드」).
          // 그때는 지울 번호도 없으므로 문서를 안 바꾼다.
          const document = lockedDocument(locked.schema)
          const nodePath = findNodePath(document.root, deleted.nodeId)
          const node = nodePath === undefined ? undefined : nodeAt(document, deleted.nodeId)
          const ops = nodePath !== undefined && node !== undefined ? clearMarkerOps(node, nodePath) : []
          if (ops.length === 0) return unchanged

          const outcome = await applyEdit(trx, {
            projectId,
            pageId,
            baseSeq: locked.headSeq,
            ops,
            actor: requestActor(request),
          })
          // **던진다 — `return`이 아니다**(규칙 1). 여기가 순서에 기댈 수 없는 자리다: 위에서 행을
          // 이미 지웠으므로 `return`하면 트랜잭션이 그 삭제를 **커밋한 채** 409를 낸다.
          if (!outcome.ok) throw new EditRollback(outcome, locked.headSeq)

          return { seq: outcome.seq, markerOps: ops, warnings: outcome.warnings, revisionId: outcome.revisionId }
        },
        markerRevision,
      )

      if (result === 'not-found') throw notFound()

      if (broadcast) notifyMarkerChange(app, request, projectId, pageId, result)
      // 행은 지워졌다 — 번호 프레임과 달리 머리 판정(`broadcast`)을 안 본다. 이 신호는 번호를 안 싣는다.
      notifyCommentsChanged(app, request.tenant, { projectId, pageId, origin: broadcastOrigin(request) })

      // 응답에서 `warnings`를 뺀다 — 이 라우트의 계약은 `{ seq, markerOps }`다
      // (`apps/api/README.md` 「엔드포인트」 절의 표). 넓히려면 그 계약부터 바꾼다.
      return { seq: result.seq, markerOps: result.markerOps }
    })

    /**
     * **문서 순서대로 재번호**(설계서 「설계서 화면 구조」의 버튼). 바꿀 것이 없으면 문서를 안 건드리고
     * `markerOps: []`를 낸다 — 눌러도 revision이 안 쌓인다.
     *
     * **경로가 `.../comments/renumber`인데 `:commentId`와 겹치지 않는다.** `renumber`에
     * 오는 메서드는 `POST`뿐이고 `:commentId` 쪽은 `PATCH`·`DELETE`뿐이라, 같은 메서드로
     * 두 패턴이 맞붙는 자리가 애초에 없다.
     */
    app.post('/:projectId/pages/:pageId/comments/renumber', { preHandler: projectGuard('editor') }, async (request) => {
      const { projectId, pageId } = parseParams(PageParams, request.params)

      const currentUser = request.currentUser
      if (!currentUser) {
        throw unauthenticated()
      }

      // 트랜잭션을 열기 전에 끊는다 — 없는 페이지 404 · 못 올리는 문서 400. **바꿀 것이 없으면 여기서 끝낸다** — 아무것도
      // 안 쓰는 요청이 페이지 행을 잠그면 복원 · 남의 쓰기를 까닭 없이 기다린다(`test/restore-lock-census.test.ts`의 «바꿀
      // 번호가 없다»). 바꿀 것이 있으면 다시 매길 번호는 잠근 뒤의 문서로 센다.
      const { document, page } = await loadDocument(request.tenant, projectId, pageId)
      if (renumberOps(document).length === 0) {
        return { seq: page.headSeq, markerOps: [] as PatchOp[] }
      }

      const { result, broadcast } = await runWrite(
        app,
        request.tenant,
        projectId,
        pageId,
        async (trx) => {
          const locked = await lockPageForEdit(trx, projectId, pageId)
          if (locked === null) {
            // **«페이지가 사라졌다»(404)도 재확인한다** — 아래 «아무것도 안 쓴다» 갈래와 달리 이 갈래는 남의 삭제를 기다린 끝에 나간다.
            await recheckProjectRole(trx, request)
            throw new EditRollback({ ok: false, reason: 'not-found' }, 0)
          }
          // **잠근 문서로 센다**(머리말 「번호는 잠근 뒤의 문서로 센다」) — 잠그기 전에 읽은 문서로 세면 그 사이 남의
          // 편집이 커밋됐을 때 까닭 없이 409 다.
          const ops = renumberOps(lockedDocument(locked.schema))
          // 그 사이 남이 이미 맞춰 놓았다 — revision 을 안 쌓는다. 권한 재확인도 없다: 아무것도 안 쓴다.
          if (ops.length === 0) return { seq: locked.headSeq, markerOps: ops, warnings: NO_WARNINGS }
          const edited = await applyEdit(trx, {
            projectId,
            pageId,
            baseSeq: locked.headSeq,
            ops,
            actor: requestActor(request),
          })
          if (!edited.ok) throw new EditRollback(edited, locked.headSeq)
          // **커밋 순간의 권한.** 페이지를 잠갔다 — 그 대기 뒤의 역할로 판정한다.
          await recheckProjectRole(trx, request)
          return { seq: edited.seq, markerOps: ops, warnings: edited.warnings, revisionId: edited.revisionId }
        },
        markerRevision,
      )

      if (broadcast) notifyMarkerChange(app, request, projectId, pageId, result)
      // 행은 그대로지만 번호가 바뀌었다 — 다른 페이지의 코멘트 토큰(«상세 #2»)은 이 페이지의 `page-changed` 를 안 받는 화면에서도 번호를 풀어
      // 보인다. 그 화면이 번호 색인을 다시 읽게 신호를 낸다(`apps/web/src/comments/comment-index.tsx`). 바꾼 것이 없으면 안 낸다.
      if (result.markerOps.length > 0) notifyCommentsChanged(app, request.tenant, { projectId, pageId, origin: broadcastOrigin(request) })

      return { seq: result.seq, markerOps: result.markerOps }
    })
  }
}

/**
 * 페이지와 **최신 버전으로 올린 문서**를 함께 읽는다. 없으면 404, 지원하지 않는 버전이면
 * 400이다 — `routes/pages.ts`의 GET이 같은 두 갈래를 갖고 근거도 같다.
 *
 * **파이프라인과 같은 기준으로 올려야 경로가 맞는다.** `applyEdit` 2단계가 저장된 문서를
 * `migrateDocument`에 태우므로, 여기서 안 올린 문서로 `findNodePath`를 하면 마이그레이션이
 * 트리 모양을 바꾸는 날 두 경로가 갈린다.
 *
 * **여기서 읽은 문서로 번호를 세지 않는다** — 셋 다 트랜잭션을 열기 전에 끊으려고(없는 페이지 · 노드 · 못 올리는 버전)
 * 읽고, 문서에 낼 변화는 잠근 뒤의 문서로 센다(머리말 「번호는 잠근 뒤의 문서로 센다」).
 */
async function loadDocument(
  tenant: Tenant,
  projectId: string,
  pageId: string,
): Promise<{ document: PageDocument; page: { headSeq: number } }> {
  const page = await tenant.run((trx) => findPageById(trx, projectId, pageId))
  if (!page) {
    throw notFound()
  }

  try {
    return { document: migrateDocument(page.schema), page: { headSeq: page.headSeq } }
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : '지원하지 않는 문서 버전입니다')
  }
}

/**
 * 게시가 그 노드에 붙일 번호와 그 번호를 놓는 op. 노드가 없으면 404 를 던진다.
 *
 * 노드에 번호가 있으면 그대로 쓰고(스레드), 없으면 문서의 최댓값 + 1 이다(`nextMarker`).
 */
function markerPlanOf(document: PageDocument, nodeId: string): { marker: number; ops: PatchOp[] } {
  const nodePath = findNodePath(document.root, nodeId)
  const node = nodePath === undefined ? undefined : nodeAt(document, nodeId)
  if (nodePath === undefined || node === undefined) {
    // 페이지가 없는 것과 같은 404다 — 둘 다 *"가리킨 것이 없다"*이고, 코멘트를 달
    // 대상이 없다는 점에서 사용자가 할 일도 같다(다시 고른다).
    throw notFound('이 페이지에 없는 노드입니다')
  }
  const marker = node.marker ?? nextMarker(document)
  return { marker, ops: setMarkerOps(node, nodePath, marker) }
}

/**
 * 잠근 행의 문서를 최신 버전으로 올린다. 못 올리면 `loadDocument`와 같은 400 이다 — 잠그기 전에 읽은
 * 문서가 이미 지났으므로 그 사이 저장된 문서가 못 올리는 버전이 된 판뿐이다.
 */
function lockedDocument(schema: PageDocument): PageDocument {
  try {
    return migrateDocument(schema)
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : '지원하지 않는 문서 버전입니다')
  }
}

/**
 * 문서에서 id로 노드를 찾는다.
 *
 * **`findNode`가 아니라 `walkNodes`를 직접 도는 이유는 없다** — 같은 것이다. 여기서
 * 따로 감싸는 것은 `findNodePath`와 **같은 순회를 두 번 도는 것**을 한 자리에 모아
 * 두기 위해서다(호출부가 둘 다 필요로 한다).
 */
function nodeAt(document: PageDocument, nodeId: string): WbNode | undefined {
  for (const visit of walkNodes(document.root)) {
    if (visit.node.id === nodeId) return visit.node
  }
  return undefined
}

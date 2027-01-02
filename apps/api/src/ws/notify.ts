/**
 * 라우트 핸들러가 부르는 자리. **`applyEdit`이 성공한 뒤, 그 트랜잭션이 커밋된 뒤에** 부른다.
 *
 * # 왜 파이프라인 밖인가
 *
 * `services/edit-pipeline.ts`가 *"`services/`는 SQL을 직접 쓰지 않고 HTTP도 모른다"*를
 * 계약으로 못박았다. 브로드캐스트를 그 안에 넣으면 `applyEdit`이 전송을 알게 된다.
 * **호출자가 성공 결과를 받아 알린다** — 그리고 **호출자가 빠뜨릴 수 있다.**
 * `test/broadcast-census.test.ts`가 그 자리를 소스에서 세어 고정한다.
 *
 * # 커밋 뒤여야 한다
 *
 * 트랜잭션 안에서 알리면 받는 쪽이 그 프레임을 보고 다시 조회했을 때 **아직 없는 것을
 * 읽는다.** `routes/pages.ts`처럼 `applyEdit(app.db, …)`를 부른 자리는 그 호출이 끝난
 * 시점에 이미 커밋돼 있고, `routes/comments.ts`처럼 바깥 트랜잭션이 있는 자리는 그
 * `withTransaction`이 **반환한 뒤**에 불러야 한다.
 *
 * # 던지지 않는다
 *
 * 알림이 실패해도 **편집은 성공한 것이다.** 여기서 던지면 이미 커밋된 쓰기에 5xx가 나가고
 * 클라이언트가 그것을 실패로 읽는다 — *"성공했는데 실패했다고 말하는"* 부류다. 실패는 로그로만 남긴다.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { PatchOp, ValidationIssue } from '@wirebound/schema'
import { roleAtLeast } from '../auth/roles'
import type { ProjectRole } from '../db/types'
import type { LateCommitWatch } from '../services/lost-commit'
import type { BroadcastOrigin } from './broadcast'
import { releaseLocksOf } from './lock'
import { MIN_ROLE_FOR_FRAME, WS_CLOSE, type ServerFrame } from './protocol'
import type { Tenant } from '../tenant'
import { roomOf } from './room-key'

/**
 * 편집을 낸 클라이언트가 자기 WebSocket 연결을 가리키는 헤더.
 *
 * **설계서 「정방향 흐름」이 *"[본인] ack / [타인] ops"*로 갈라 둔 것을 실행하는 값이다.** **편집이 REST로
 * 들어오면** 서버는 그 요청이 어느 WS 연결의 주인이 낸 것인지 알 방법이 달리 없다 —
 * 설계서 「LLM 편집 경로」의 MCP가 그 길이고, 웹 클라이언트도 소켓이 아직 안 열렸으면 그 길로 간다.
 * (WS로 들어온 편집은 **연결이 곧 발신자**라 이 헤더가 필요 없다 — `ws/patch.ts`.)
 *
 * 헤더가 없으면 **아무도 제외되지 않는다** — 즉 이 값을 안 보내는 클라이언트도 그냥
 * 동작하고, 자기 편집이 자기에게 한 번 더 온다. **그 되받기를 받는 쪽이 알아보는 수단이
 * 아래 `clientOpId`다**(리베이스가 그것을 두 번 얹지 않게 한다).
 *
 * **이 값이 빼는 것은 그 요청을 낸 사람의 연결뿐이다** — 위조해도 덜 받는 것은 **자기 연결**이다.
 * 사람을 안 보고 id 만 견주면 덜 받는 쪽은 **그 id 를 쥔 연결**이 된다 — 위조로 남의 연결을 뺄 수 있다
 * (id 는 `presence`로 룸의 모두에게 보인다). 규칙과 그 값은 `ws/broadcast.ts`의
 * `sentBy`가 소유한다.
 */
export const CONNECTION_ID_HEADER = 'x-wb-connection-id'

/**
 * 방송에서 뺄 발신 연결. 헤더가 없거나 문자열이 아니거나 **쿠키로 온 것이 아니면**(토큰 요청 — `ws/broadcast.ts`의
 * `sentBy`가 까닭을 적는다) `undefined`다 — 아무도 안 뺀다. 연결 id 는 요청이 말한 값이고, 사람은
 * `auth/plugin.ts`가 쿠키에서 읽은 값이다.
 */
export function broadcastOrigin(request: FastifyRequest): BroadcastOrigin | undefined {
  const raw = request.headers[CONNECTION_ID_HEADER]
  if (typeof raw !== 'string' || raw.length === 0 || request.authKind !== 'session' || !request.currentUser) return undefined
  return { connectionId: raw, userId: request.currentUser.id }
}

export interface PageChangedInput {
  projectId: string
  pageId: string
  seq: number
  ops: PatchOp[]
  warnings: ValidationIssue[]
  /** 방송에서 뺄 발신 연결(`broadcastOrigin`). 없으면 아무도 안 뺀다. */
  origin?: BroadcastOrigin
  /**
   * 낸 사람이 붙인 id. **있을 때만 프레임에 실린다** — 서버가 만들어 내는 값이 아니다
   * (`routes/pages.ts`의 응답이 같은 관례를 쓴다).
   *
   * 무엇에 쓰는지는 `protocol.ts`의 그 필드에 적혀 있다: **발신자 제외가 성립하지 않는
   * 창에서 받는 쪽이 자기 편집을 알아보는 수단**이다.
   */
  clientOpId?: string
}

/** 페이지 문서가 바뀌었다. `applyEdit` 성공 하나당 한 번. */
export function notifyPageChanged(app: FastifyInstance, tenant: Tenant, input: PageChangedInput): void {
  const { origin, ...frame } = input
  void app.realtime.broadcast
    .send(roomOf(tenant, input.projectId), { type: 'page-changed', ...frame }, origin === undefined ? undefined : { except: origin })
    .catch((error: unknown) => {
      app.log.error({ err: error, projectId: input.projectId, pageId: input.pageId }, 'page-changed 알림을 보내지 못했습니다')
    })
}

/**
 * 그 페이지가 낡았다 — **번호 없이** 알린다(`protocol.ts`의 `page-stale`). 답을 잃은 편집 · 게시가 확인 한도를 넘겨 **늦게** 커밋됐을 때, 그리고 한도 안에
 * 커밋이 확인됐는데 번호를 모를 때(게시) 부른다(`pageStaleOnLateCommit` — `services/lost-commit.ts` 머리말의 표).
 *
 * **`seq`는 힌트다 — 비교에만 쓴다.** 그 쓰기가 남긴 revision 의 번호(게시처럼 번호를 모르는 쓰기는 없다)로, 받는 쪽이 이미 그 번호 이상의 판을 읽었으면 경보를 안 세운다.
 * 번호 프레임이 아니다 — 받는 쪽은 이것을 «다음 번호»로 얹지 않는다(`apps/web`의 `EditorStore.markPageStale`).
 *
 * **낸 사람의 연결도 빼지 않는다**(`notifyRestored`와 같은 판정) — 연결에서 제 연결을 빼는 방송은 이 신호를 안 보내, 답을 잃은 낸 탭이 그 탭의
 * 다시 읽기보다 늦게 커밋된 편집을 모른 채 조용히 낡는다. 던지지 않는다 — 쓰기는 이미 커밋됐다.
 */
export function notifyPageStale(app: FastifyInstance, tenant: Tenant, input: { projectId: string; pageId: string; seq?: number }): void {
  void app.realtime.broadcast.send(roomOf(tenant, input.projectId), { type: 'page-stale', ...input }).catch((error: unknown) => {
    app.log.error({ err: error, projectId: input.projectId, pageId: input.pageId }, 'page-stale 알림을 보내지 못했습니다')
  })
}

/**
 * 답을 잃은 쓰기(편집 · 게시)의 COMMIT 이 한도 뒤에 커밋되면(또는 한도 안에 확인됐는데 번호를 모르면) `page-stale`을 내게 하는 인자 — `runEditTransaction` ·
 * `runRevisionTransaction`의 `late`에 그대로 넘긴다. **서버가 지은 값(프로젝트 · 페이지 id · 그 트랜잭션이 쓴 revision 의 `seq`)만 싣는다.**
 */
export function pageStaleOnLateCommit(
  app: FastifyInstance,
  tenant: Tenant,
  projectId: string,
  pageId: string,
): { watch: LateCommitWatch; onCommit: (revision: { seq: number } | null) => void } {
  return {
    watch: app.lateCommits,
    onCommit: (revision) => notifyPageStale(app, tenant, { projectId, pageId, ...(revision === null ? {} : { seq: revision.seq }) }),
  }
}

/**
 * 복원을 낸 탭이 그 요청에 붙인 id(`protocol.ts`의 `restored` 프레임의 `clientRestoreId`). 탭이 지은 무작위 값이고 서버는 저장하지 않고
 * 프레임에 되돌려 줄 뿐이다 — `page-changed`의 `clientOpId`와 같은 부류다(복원은 본문이 없어 머리로 싣는다).
 */
export const RESTORE_ID_HEADER = 'x-wb-restore-id'

/** 룸의 모두에게 되비치는 값이라 글자와 길이를 묶는다 — 벗어나면 안 실은 것으로 본다(`broadcastOrigin`이 틀린 연결 id 를 버리는 것과 같다). */
const RESTORE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/** 요청이 실은 복원 id. 없거나 꼴이 틀리면 `undefined`다 — 프레임에 안 실린다. */
export function clientRestoreId(request: FastifyRequest): string | undefined {
  const raw = request.headers[RESTORE_ID_HEADER]
  return typeof raw === 'string' && RESTORE_ID_PATTERN.test(raw) ? raw : undefined
}

export interface RestoredInput {
  projectId: string
  snapshotId: string
  /** 그 복원이 만든 안전망 스냅샷(`protocol.ts`의 그 필드). */
  safetySnapshotId: string
  /** 낸 탭이 붙인 복원 id(`clientRestoreId`). **있을 때만 프레임에 실린다.** */
  clientRestoreId?: string
}

/**
 * 스냅샷 복원이 성공했다.
 *
 * **복원은 알려야 한다:** 복원은 다섯 자원을 한꺼번에 바꾸는데, 알리지 않으면 다른 접속자는
 * 낡은 문서 위에서 편집하다 `stale` 409를 받고 **화면은 왜인지 말할 수단이 없다.**
 *
 * **페이지별 `page-changed`를 내지 않는다.** 복원의 `applyEdit`은 복원 트랜잭션 **안**에
 * 있어 그 자리에서 알리면 커밋 전이고, 페이지마다 프레임을 내면 받는 쪽이 그것을 평범한
 * 편집으로 읽어 하나씩 적용하려 든다 — 복원은 페이지가 사라지고 생기기도 하는 사건이라
 * ops로 표현되지 않는다. **한 프레임으로 *"판이 갈렸다"*를 말하고 받는 쪽이 다시 읽는다.**
 *
 * **낸 사람의 연결도 빼지 않는다** — 편집의 방송(`notifyPageChanged`)과 다른 점이다. 복원의 답을 잃으면 낸 탭은 서버가 복원했는지 모르고,
 * 커밋이 그 탭의 다시 읽기보다 늦으면 이 신호만이 화면이 낡았다는 것을 안다(`apps/web/build-test/editor-restore-signal-order.test.ts`
 * «답을 잃음 · 다시 읽기보다 늦게 커밋» — 연결을 빼던 판에서는 서버 `원문` · 캔버스 옛 글 · 배너 없음). 낸 탭은 답을 받은 복원을 안전망
 * 스냅샷 id 로 알아보고 넘긴다(`apps/web`의 `EditorStore.markRestored`). 대가는 낸 연결마다 프레임 하나다.
 */
export function notifyRestored(app: FastifyInstance, tenant: Tenant, input: RestoredInput): void {
  const { clientRestoreId: restoreId, ...frame } = input
  void app.realtime.broadcast
    .send(roomOf(tenant, input.projectId), {
      type: 'restored',
      ...frame,
      ...(restoreId === undefined ? {} : { clientRestoreId: restoreId }),
    })
    .catch((error: unknown) => {
      app.log.error({ err: error, projectId: input.projectId }, 'restored 알림을 보내지 못했습니다')
    })
}

export interface MenuChangedInput {
  projectId: string
  /** 그 쓰기가 올린 메뉴 트리 판 번호(`repos/menu.ts`의 `bumpMenuRev`). */
  rev: number
}

/**
 * 메뉴 · 페이지 트리가 바뀌었다 — 트리 쓰기가 **커밋 뒤에** 부른다. 부르는 자리는 `test/menu-broadcast-census.test.ts`가 소스에서 센다.
 *
 * **낸 사람의 연결도 빼지 않는다**(`notifyRestored`와 같은 판정). 쓰기의 답을 잃으면 낸 탭은 서버가 썼는지 모르고, 커밋이 그 탭의 다시
 * 받기보다 늦으면 이 신호만이 트리가 낡았다는 것을 안다. 낸 탭은 답 뒤의 다시 받기로 이미 그 판(`rev`)을 들고 있으면 넘긴다 — 대가는
 * 다시 받기가 신호보다 늦은 판의 조회 하나다(`apps/web`의 `tree/use-tree-commands.tsx`).
 *
 * 던지지 않는다 — 쓰기는 이미 커밋됐다(`notifyPageChanged`와 같은 자세).
 */
export function notifyMenuChanged(app: FastifyInstance, tenant: Tenant, input: MenuChangedInput): void {
  void app.realtime.broadcast.send(roomOf(tenant, input.projectId), { type: 'menu-changed', ...input }).catch((error: unknown) => {
    app.log.error({ err: error, projectId: input.projectId, rev: input.rev }, 'menu-changed 알림을 보내지 못했습니다')
  })
}

/**
 * 그 페이지의 코멘트 행이 바뀌었다 — 달기 · 고치기 · 지우기가 **커밋 뒤에** 부른다(`protocol.ts`의 `comments-changed`). 신호만 싣는다.
 *
 * `origin`(`broadcastOrigin`)을 주면 낸 연결을 뺀다 — 낸 화면은 쓰기의 답 뒤에 스스로 다시 읽는다. 재생처럼 앞 요청의 신호가 안 갔을 수
 * 있는 자리는 안 준다. 던지지 않는다 — 쓰기는 이미 커밋됐다(`notifyPageChanged`와 같은 자세).
 */
export function notifyCommentsChanged(
  app: FastifyInstance,
  tenant: Tenant,
  input: { projectId: string; pageId: string; origin?: BroadcastOrigin },
): void {
  const { origin, ...frame } = input
  void app.realtime.broadcast
    .send(roomOf(tenant, input.projectId), { type: 'comments-changed', ...frame }, origin === undefined ? undefined : { except: origin })
    .catch((error: unknown) => {
      app.log.error({ err: error, projectId: input.projectId, pageId: input.pageId }, 'comments-changed 알림을 보내지 못했습니다')
    })
}

/**
 * 프로젝트의 공통코드 표가 바뀌었다 — 표 쓰기(`routes/codes.ts`)와 표를 덮는 복원이 **커밋 뒤에** 부른다(`protocol.ts`의 `codes-changed`).
 * 신호만 싣는다. `origin` 을 주면 낸 연결을 뺀다(`notifyCommentsChanged` 와 같다). 던지지 않는다 — 쓰기는 이미 커밋됐다.
 */
export function notifyCodesChanged(app: FastifyInstance, tenant: Tenant, input: { projectId: string; origin?: BroadcastOrigin }): void {
  const { origin, ...frame } = input
  void app.realtime.broadcast
    .send(roomOf(tenant, input.projectId), { type: 'codes-changed', ...frame }, origin === undefined ? undefined : { except: origin })
    .catch((error: unknown) => {
      app.log.error({ err: error, projectId: input.projectId }, 'codes-changed 알림을 보내지 못했습니다')
    })
}

export interface ThemeChangedInput {
  projectId: string
  themeId: string
  version: string
  tokens: Record<string, string | number>
  rev: number
}

/**
 * 프로젝트의 테마 바인딩이 바뀌었다 — 저장(`routes/project-theme.ts`)과 판 3 복원(`routes/snapshots.ts`)이 커밋 뒤에 부른다.
 *
 * **낸 사람의 연결도 빼지 않는다**(`notifyRestored` 와 같은 판정) — 같은 사람이 다른 탭에서 같은 프로젝트를 열고 있을 수 있고, 저장한
 * 탭은 `rev` 로 자기 것을 알아본다(프레임의 `rev` 가 자기가 받은 답의 `rev` 보다 크지 않으면 버린다).
 */
export function notifyThemeChanged(app: FastifyInstance, tenant: Tenant, input: ThemeChangedInput): void {
  void app.realtime.broadcast.send(roomOf(tenant, input.projectId), { type: 'theme-changed', ...input }).catch((error: unknown) => {
    app.log.error({ err: error, projectId: input.projectId }, 'theme-changed 알림을 보내지 못했습니다')
  })
}

export interface MembershipChangedInput {
  projectId: string
  /** 멤버십이 바뀐 사람. **그 사람의 연결에만** 간다 — 룸의 다른 사람은 이것으로 할 일이 없다. */
  userId: string
  /** 바뀐 뒤의 역할. **`null`이면 멤버에서 빠졌다.** 프레임에는 안 실린다(`protocol.ts`의 그 갈래). */
  role: ProjectRole | null
}

/**
 * 멤버 행이 바뀐 **커밋 뒤에** 부른다(`routes/members.ts` — 역할 변경 · 제거).
 *
 * # 무엇을 하는가 — 그 사람의 연결마다
 *
 * | 바뀐 뒤 | 프레임 | 잠금 | 연결 |
 * |---|---|---|---|
 * | 잠금을 쥘 수 있는 역할(`MIN_ROLE_FOR_FRAME.lock` 이상) | `membership-changed` | 그대로 | 그대로 |
 * | 그 아래(viewer) | `membership-changed` | **놓는다** | 그대로 — viewer 는 계속 받는다 |
 * | 멤버가 아님 | `membership-changed` | **놓는다** | 여기서 안 닫는다 — 아래 «제거는 여기서 안 닫는다» |
 *
 * **잠금을 여기서 놓는 까닭.** 여기서 안 놓으면 강등된 연결의 잠금을 놓을 길이 없다 — 그 연결이 보내는 `unlock`은
 * `MIN_ROLE_FOR_FRAME.unlock`(editor)에 걸려 조용히 버려지고, 연결은 룸에 남으므로 닫힘도 안 온다(잠금이 TTL 까지
 * 남는다). Chrome: 앨리스가 캐럴을 viewer 로 내린 뒤에도 앨리스의 구조 트리에
 * «캐럴 편집 중»이 남아 앨리스가 그 카드를 **못 고른다.** `unlock`의 문턱을 viewer 로 내리는 길도 있지만, 그러면 강등을
 * 모르는(프레임을 못 받은) 클라이언트는 여전히 쥔 채다 — 멤버십을 바꾼 서버가 놓는 것이 받는 쪽에 기대지 않는다.
 *
 * **제거는 알리되 여기서 안 닫는다.** 알리지 않으면 제거된 연결의 화면은 **다음 프레임까지** 아무것도 모른다. 알림을
 * 받은 웹은 다시 읽고 404 를 받아 셸째 내려가며 **자기 소켓을 닫는다.** 서버가 여기서 닫지 않는
 * 까닭은 **나가 있던 편집의 답**이다: 잠금에 줄 선 WS `patch`는 커밋 순간의 재확인이 404 를 `patch-error`로
 * 답하는데(`test/guard-in-lock.test.ts`의 «멤버에서 빠지면 404»), 여기서 닫으면 그 답이 갈 길이 없어 낸 쪽은 «답을 못
 * 받았다»(웹의 «모름»)로 끝난다 — 이미 확정된 거절을 모름으로 바꾸는 것이다. 닫는 일은 평소의 회수가 한다 — 그
 * 연결이 무엇을 보내거나(`ws/routes.ts` · 하트비트 25초) 방송이 지나갈 때(`ws/broadcast.ts`의 `stillAllowed`) 4403 이고
 * (보낼 때의 회수는 도는 프레임의 답 뒤에 닫는다 — `RoomConnection.closeWhenIdle`),
 * **그 사이 그 연결로 프로젝트의 무엇도 나가지 않는다**(방송이 보내기 전에 자격을 본다). 잠금은 여기서 놓는다 — 닫힘을
 * 기다리면 그동안 남의 선택을 막는다. **그 사람이 잠금을 쥐고 있었으면 놓는 `locks` 방송이 곧 그 회수다** — 방송이
 * 그 연결의 자격을 보고 룸에서 뺀 뒤 도는 프레임의 답 뒤에 닫는다(`ws/broadcast.ts`의 «회수는 프레임 쪽 회수와 같은 순서다»).
 *
 * **잠금을 쥘 수 없게 됐으면 연결의 멤버십 세대도 여기서 올린다**(`RoomConnection.membershipEpoch`). 그 연결이 보낸 `lock`
 * 프레임이 자격을 보는 중(await)이면 여기서 놓아도 놓을 것이 아직 없고, 뒤이어 그 프레임이 잡는다 — 그 잠금은 TTL 까지 남는다.
 * 프레임 경로가 await 앞에서 읽은 세대와 견줘 바뀌었으면 잡지 않는다(`ws/lock.ts`의 표). 재는 법 — `stillAllowed`의
 * editor 판정에 30ms 지연을 넣고 그 사이 강등한다: 세대를 안 보면 **29초까지** 남고 31초에 풀린다, 보면 **0.5초에 이미 없다**.
 *
 * **세대는 놓는 판정과 같은 값(`canHold`)으로만 올린다.** 세대가 바뀐 `lock`은 거절되며 쥔 것을 놓으므로, 모든 변경에 올리면
 * **편집 권한이 그대로인 변경**(editor↔owner · 같은 역할의 PATCH) 사이에 닿은 하트비트 하나가 정당한 잠금을 놓는다 — 여기는
 * «놓지 않음», 프레임은 «놓음»으로 두 자리가 갈린다. 쥘 수 있는 채로 남는 변경은 그 프레임이 잡아도 맞다 — 여기서도 안 놓는다.
 * 재는 자리: `test/ws-membership.test.ts` 「editor → owner · 같은 역할의 PATCH 가…」.
 *
 * **역할이 그대로인 PATCH 에도 프레임은 간다** — 멤버 행 변경의 «그대로인가»는 라우트(`routes/members.ts`)가 옛 값을 읽어야 알고,
 * 받는 화면의 다시 읽기(`membership-changed` → `reread`)는 그 신호를 무해하게 받는다(역할이 같으면 바뀌는 것이 없다). 잠금에는
 * 아무 일도 안 한다.
 *
 * # 보내기 전에 권한을 다시 보지 않는다
 *
 * `broadcast.ts`의 `send`는 프레임마다 받을 자격(viewer)을 다시 본다 — 프로젝트의 내용이 실려서다. 이 프레임은
 * `projectId` 하나뿐이고 받는 사람 **자신의** 멤버십이 바뀌었다는 사실이다. 제거된 사람도 받아야 뜻이 있다(자격을
 * 보면 그 사람만 못 받는다). **세션은 연결이 붙을 때 이미 본 값이다** — 세션이 사라진 연결도 이것을 받을 수 있지만,
 * 거기 실린 것은 그 연결이 이미 아는 `projectId`뿐이다.
 *
 * 던지지 않는다 — 멤버 행은 이미 커밋됐다(`notifyPageChanged`와 같은 자세).
 */
export function notifyMembershipChanged(app: FastifyInstance, tenant: Tenant, input: MembershipChangedInput): void {
  const frame: ServerFrame = { type: 'membership-changed', projectId: input.projectId }
  const payload = JSON.stringify(frame)
  const canHold = input.role !== null && roleAtLeast(input.role, MIN_ROLE_FOR_FRAME.lock)
  const { rooms } = app.realtime
  for (const connection of rooms.membersOf(roomOf(tenant, input.projectId))) {
    if (connection.userId !== input.userId) continue
    // **세대를 먼저 올린다** — 자격을 보는 중이던 `lock` 프레임이 이 뒤에 잡지 않게(`RoomConnection.membershipEpoch`).
    // 보내기가 던져도 오른 채다(아래 `try` 밖). **쥘 수 없게 된 변경에만** — 아래 `releaseLocksOf`와 같은 값이다.
    if (!canHold) connection.membershipEpoch += 1
    try {
      connection.send(payload)
      if (!canHold) releaseLocksOf(app, connection)
    } catch (error) {
      app.log.error({ err: error, projectId: input.projectId, connectionId: connection.id }, 'membership-changed 알림을 보내지 못했습니다')
    }
  }
}

/**
 * **그 세션으로 붙은 연결을 닫고 그 연결의 잠금을 놓는다** — 세션을 끊은 **뒤에** 부른다(`app.ts` 의 `onSessionsEnded`).
 *
 * 세션 행을 지우는 것만으로는 이미 열린 연결이 안 닫힌다 — 평소의 회수(그 연결이 보내는 프레임 · 방송이 지나갈 때
 * `stillAllowed`)가 닿을 때까지 열려 있고, 그 연결이 쥔 잠금은 남의 화면에 «편집 중»으로 남는다. 잰 값(api 하네스 · 잠근 채
 * 로그아웃 · 그 뒤 아무도 아무것도 안 보냄): **30.96s** 뒤 만료가 걷을 때에야 풀렸고 연결도 그 만료 알림에서 4403 으로 닫혔다.
 *
 * **그 세션만이다** — `sessionId`는 로그아웃 요청의 세션이라, 같은 사람의 다른 로그인(다른 브라우저) · 남의 연결은
 * 안 건드린다. 같은 브라우저의 다른 탭은 같은 세션이라 함께 닫힌다 — 그 탭들도 이미 로그아웃됐다(다음 요청이 401).
 *
 * **회수의 닫기와 같은 순서다**(`ws/routes.ts`의 «권한이 회수되었습니다») — 룸에서 빼고, 닫고, 놓고, 알린다. 닫힘 이벤트가
 * 뒤따라 같은 일을 다시 해도 조용히 지난다.
 *
 * **소켓은 도는 프레임이 끝난 뒤에 닫는다**(`RoomConnection.closeWhenIdle`) — 룸에서 빼고 잠금을 놓는 것은 곧바로다. 곧바로
 * 닫으면 잠금에 줄 선 WS `patch`의 답(커밋 순간의 재확인이 낸 401)이 갈 길을 잃어, 낸 쪽은 확정된 거절을 «모름»으로 받는다
 * (`notifyMembershipChanged`가 닫지 않는 까닭과 같다 · `test/guard-in-lock.test.ts`의 «WS patch 프레임: 잠금에 쥐인 채
 * 로그아웃하면»). 룸에서 뺐으므로 그동안 그 연결로 방송은 안 나간다. 그 사이 온 새 프레임(웹의 `ping` · 잠금 하트비트의 `lock`)은
 * 자격 확인에서 회수 갈래로 가는데, 그 갈래도 같은 기다리는 닫기라 닫힘을 앞당기지 않고 사유도 먼저 정한 «로그아웃했습니다»가
 * 남는다(`ws/routes.ts`의 «권한이 회수되었습니다»).
 * **그래서 잠금은 여기서 놓는다** — 닫힘을 기다리면 줄 선 프레임이 끝날 때까지 남의 화면에 남는다(도는 프레임이 없으면 닫힘
 * 이벤트가 곧바로 같은 일을 한다 — 그 판은 이 줄 없이도 초록이고, 이 줄은 `test/logout-realtime.test.ts`의 «편집이 잠금에 선
 * 채»가 소유한다).
 *
 * 던지지 않는다 — 세션 행은 이미 지워졌다.
 */
export function closeSessionConnections(app: FastifyInstance, sessionId: string): void {
  const { rooms, broadcast } = app.realtime
  for (const connection of rooms.ofSession(sessionId)) {
    rooms.leave(connection.room, connection.id)
    try {
      connection.closeWhenIdle(WS_CLOSE.revoked, '로그아웃했습니다')
    } catch (error) {
      app.log.error({ err: error, projectId: connection.projectId, connectionId: connection.id }, '로그아웃한 연결을 닫지 못했습니다')
    }
    releaseLocksOf(app, connection)
    void broadcast.announcePresence(connection.room).catch((error: unknown) => {
      app.log.error({ err: error, projectId: connection.projectId }, 'presence 알림을 보내지 못했습니다(로그아웃)')
    })
  }
}

/**
 * 세션이 더는 통하지 않는 연결을 닫는다. `userId` 를 주면 그 사람의 것만 본다.
 *
 * 로그인 꾸러미가 알려 주지 않는 것이 여기서 드러난다 — 옛 쿠키로 연 연결, 서버 명령이 끊은 세션, 기한이 지난 세션.
 */
export async function closeDeadConnections(app: FastifyInstance, userId?: string): Promise<void> {
  const open = app.realtime.rooms.sessions(userId)
  if (open.length === 0) return
  const live = await app.logins.live(open)
  for (const sessionId of open) if (!live.has(sessionId)) closeSessionConnections(app, sessionId)
}

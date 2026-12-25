/**
 * ⚠️ 이 파일은 테스트 DB에 **실제로 커밋한다.** `restore-lock-census.test.ts`와 같은 부류다.
 *
 * # 무엇을 재나 — 커밋 순간의 권한
 *
 * 권한 가드(`projectGuard`)는 핸들러 **앞에서 한 번** 돈다. 쓰기가 페이지 잠금에 쥐인 동안 그 사람이
 * 강등되거나 멤버에서 빠져도, 가드만 있으면 잠금이 풀린 뒤 **그 사람 이름으로 커밋된다** — 커밋된 행의
 * 작성자는 그 순간 이미 viewer·비멤버다.
 *
 * 그래서 페이지 잠금에 서는 쓰기는 **잠금을 잡은 뒤 같은 트랜잭션 안에서** 권한을 다시 본다
 * (`auth/roles.ts`의 `recheckProjectRole` — 가드와 같은 술어). 이 파일이 라우트마다 잰다:
 *
 * > 잠금에 쥐인 채 강등 → 풀림 → **가드와 같은 상태 코드로 거절 · 프로젝트의 행이 하나도 안 바뀐다.**
 *
 * **라우트마다 대조가 붙는다** — 강등이 없으면 같은 요청이 풀린 뒤 커밋되고 상태가 **바뀐다.** 그것이
 * 없으면 «거절»이 «원래 실패하는 요청»과, «안 바뀐다»가 «상태를 못 보는 자»와 구분되지 않는다.
 *
 * # 분모 — 페이지 잠금에 서는 쓰기
 *
 * 쓰기 라우트 전부를 페이지 행 잠금(`lockPageForEdit`) 아래에서 쏘아(700ms 창) **서는 것만** 고른다.
 * 아래 `분모` 절이 **등록된** 쓰기 라우트(Fastify 의 `onRoute` 값)와 WS 프레임 종류를 «잠금에 선다»(이 표와 아래
 * `PROJECT_PROBES`)와 «어느 잠금에도 안 선다»(`NOT_LOCKED`)로 **빠짐없이** 가르게 한다 — 새 쓰기가 생기면 이 파일이 먼저
 * 죽고, 사람이 «이것이 잠금에 서는가»를 판정한다.
 *
 * # 프로젝트 잠금 뒤에 서는 쓰기
 *
 * 페이지 행을 안 잡는 쓰기도 복원(`lockProjectForRestore`) · 트리 쓰기(`lockProjectTree`) 뒤에 선다 — 같은 판이다. 아래
 * `프로젝트 잠금에 쥐인 쓰기` 절이 그 두 잠금을 진짜 함수로 쥔 채 라우트마다 잰다(`PROJECT_PROBES`).
 *
 * # 잠금 순서 — 재확인이 연 교착
 *
 * 프로젝트 삭제는 재확인을 위해 기다릴 것을 먼저 잡으므로 잠금 순서가 있다. 아래 `잠금 순서` 절이 그 순서가
 * 복원과 같은지(프로젝트 행 → 페이지)를 교착 두 판으로, 삭제가 owner 행을 멤버 쓰기와 같은 순서로 재확인 앞에서 잡는지를 한 판(E12)으로, 메뉴 행을 owner 행 앞에서 잡아 메뉴 제목 쓰기와 고리를 안 만드는지를 세 판(E13)으로, 모듈 행을 같은 자리에서 잡아 모듈 이름 바꾸기 · 삭제와 고리를 안 만드는지를 여덟 판(E15 — 쓰기 둘 × 역할 둘 × 차례 둘)으로, 삭제가 쥔 행에 선 바탕 없는 제목 쓰기가 404 인지를 두 판(E14)으로, 프로젝트 행을 `KEY SHARE`로 먼저 잡는 쓰기(`lockProjectShared`)가
 * 삭제의 CASCADE 와 고리를 안 만드는지(프로젝트 행 → 자기 행 → 멤버 행)를 다섯 판(E4 · E5 · E6 · E8 · E9)으로, 코멘트 수정이 코멘트 행을
 * 지우는 두 쓰기 · 역할 변경과 3자 고리를 안 만드는지(프로젝트 행 → 페이지 행 → 멤버 행 → 코멘트 행)를 두 판(F3 · F3′)으로 잰다.
 */
import { DEFAULT_ORG_ID } from '../src/tenant'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { sql } from 'kysely'
import type { RegisteredRoute } from '../src/app'
import { withTransaction, type DbHandle } from '../src/db/tx'
import { findMembership } from '../src/auth/roles'
import { lockOwnerIds, updateMemberRole } from '../src/repos/members'
import { insertMenuNode } from '../src/repos/menu'
import { lockPageForEdit } from '../src/repos/pages'
import { lockProjectTree } from '../src/repos/projects'
import { lockProjectForRestore } from '../src/repos/snapshots'
import { MIN_ROLE_FOR_FRAME } from '../src/ws/protocol'
import {
  addMember,
  createMenuNode,
  createPage,
  createProject,
  getTestDb,
  resetRealData,
  signup,
  withApi,
  withProxiedRealApi,
  type ProxiedRealApi,
  withRealApi,
  type RealApiContext,
  type SignedUpUser,
} from './helpers'
import { joinRoom, type WsProbe } from './ws-client'
import { SYSTEM_ADMIN } from '@wirebound/test-support/system-admin'
import { png, sha256 } from './asset-samples'
import { legacyRoutes } from './legacy-routes'

const db = getTestDb()

beforeEach(resetRealData)
afterEach(resetRealData)

type BobRole = 'editor' | 'owner'

interface Fx {
  projectId: string
  /** 페이지 넷이 매인 메뉴. */
  menuId: string
  pageId: string
  /** 코멘트가 없는 페이지 — 그 루트에 처음 다는 코멘트는 번호를 붙인다(`applyEdit` 갈래). */
  barePageId: string
  sparePageId: string
  /** 문서의 `marker`가 어긋나 있는 페이지 — `renumber`가 실제로 쓰는 판(`restore-lock-census`와 같은 픽스처). */
  misnumberedPageId: string
  nodeId: string
  bareNodeId: string
  /** 밥이 `pageId`의 루트에 단 코멘트. 그 노드의 **마지막** 코멘트다(지우면 번호도 지운다). */
  bobCommentId: string
  snapshotId: string
  alice: SignedUpUser
  bob: SignedUpUser
}

/**
 * 앨리스(owner)의 프로젝트 하나와 그 안의 밥. **밥의 역할은 라우트가 요구하는 최소 역할이다** — 거기서
 * 한 단계 내리면 가드가 403 을 낼 자리가 된다.
 */
async function fixture(ctx: RealApiContext, bobRole: BobRole): Promise<Fx> {
  const alice = await signup(ctx)
  const bob = await signup(ctx)
  const project = await createProject(ctx, alice.cookie)
  // 앨리스가 owner 로 남으므로 밥을 owner 에서 내려도 «마지막 owner»가 아니다.
  await addMember(ctx, project.id, bob.user.id, bobRole)

  const menu = await createMenuNode(ctx, alice.cookie, project.id, { title: '설정' })
  const page = await createPage(ctx, alice.cookie, project.id, menu.id, { title: '사용자 목록' })
  const bare = await createPage(ctx, alice.cookie, project.id, menu.id, { title: '빈 페이지' })
  const spare = await createPage(ctx, alice.cookie, project.id, menu.id, { title: '지울 페이지' })
  const misnumbered = await createPage(ctx, alice.cookie, project.id, menu.id, { title: '번호가 어긋난 페이지' })
  const nodeId = (page.schema as { root: { id: string } }).root.id
  const bareNodeId = (bare.schema as { root: { id: string } }).root.id

  const comment = await ctx.app.inject({
    method: 'POST',
    url: `/api/projects/${project.id}/pages/${page.id}/comments`,
    cookies: bob.cookie,
    payload: { nodeId, body: '밥이 먼저 단 말' },
  })
  if (comment.statusCode !== 201) throw new Error(`코멘트 픽스처 실패: ${comment.body}`)

  await db
    .updateTable('pages')
    .set({ schema: sql`jsonb_set(schema, '{root,marker}', '5')` })
    .where('id', '=', misnumbered.id)
    .execute()

  const snapshot = await ctx.app.inject({
    method: 'POST',
    url: `/api/projects/${project.id}/snapshots`,
    cookies: alice.cookie,
    payload: { tag: '되돌릴 판' },
  })
  if (snapshot.statusCode !== 201) throw new Error(`스냅샷 픽스처 실패: ${snapshot.body}`)
  // 스냅샷 뒤에 하나를 바꿔 둔다 — 복원이 **실제로 쓰는** 판이어야 대조가 «바뀐다»를 본다.
  const renamed = await ctx.app.inject({
    method: 'PATCH',
    url: `/api/projects/${project.id}/pages/${page.id}`,
    cookies: alice.cookie,
    payload: { title: '스냅샷 뒤에 바꾼 제목' },
  })
  if (renamed.statusCode !== 200) throw new Error(`제목 픽스처 실패: ${renamed.body}`)

  return {
    projectId: project.id,
    menuId: menu.id,
    pageId: page.id,
    barePageId: bare.id,
    sparePageId: spare.id,
    misnumberedPageId: misnumbered.id,
    nodeId,
    bareNodeId,
    bobCommentId: (comment.json() as { comment: { id: string } }).comment.id,
    snapshotId: (snapshot.json() as { id: string }).id,
    alice,
    bob,
  }
}

/**
 * 그 프로젝트의 **쓰기가 닿을 수 있는 행 전부.** 라우트마다 무엇을 쓰는지 따로 적지 않는다 — 한 벌로
 * 전부를 보면 «거절했는데 곁에서 무엇이 커밋됐다»도 잡힌다. 밥의 멤버 행은 뺀다(강등이 그것을 바꾼다) — 다른
 * 멤버 행은 본다(초대가 쓴다). 토큰은 `last_used_at`을 뺀다(밥의 토큰 판이 쓰기만 해도 인증이 그것을 고친다).
 */
async function projectState({ projectId, bob }: Pick<Fx, 'projectId' | 'bob'>) {
  const project = await db.selectFrom('projects').selectAll().where('id', '=', projectId).executeTakeFirst()
  const pages = await db.selectFrom('pages').selectAll().where('project_id', '=', projectId).orderBy('id').execute()
  const pageIds = pages.map((page) => page.id)
  const inPages = <T>(query: () => Promise<T[]>): Promise<T[]> => (pageIds.length === 0 ? Promise.resolve([]) : query())
  return {
    project,
    pages,
    menu: await db.selectFrom('menu_nodes').selectAll().where('project_id', '=', projectId).orderBy('id').execute(),
    comments: await inPages(() => db.selectFrom('comments').selectAll().where('page_id', 'in', pageIds).orderBy('id').execute()),
    revisions: await inPages(() =>
      db.selectFrom('revisions').select(['id', 'page_id', 'seq']).where('page_id', 'in', pageIds).orderBy('id').execute(),
    ),
    snapshots: await db.selectFrom('snapshots').select(['id', 'tag']).where('project_id', '=', projectId).orderBy('id').execute(),
    members: await db
      .selectFrom('project_members')
      .selectAll()
      .where('project_id', '=', projectId)
      .where('user_id', '!=', bob.user.id)
      .orderBy('user_id')
      .execute(),
    modules: await db.selectFrom('modules').selectAll().where('project_id', '=', projectId).orderBy('id').execute(),
    tokens: await db.selectFrom('api_tokens').select(['id', 'user_id', 'name']).where('project_id', '=', projectId).orderBy('id').execute(),
    assets: await db
      .selectFrom('project_assets')
      .select(['sha256', 'name'])
      .where('project_id', '=', projectId)
      .orderBy('sha256')
      .execute(),
    // 공통코드 표 — 그룹 · 항목의 키 · 이름 · 차례 · 사용 여부(시각 칸은 빼고 — 견주는 것은 쓰기가 남긴 값이다).
    codes: await db
      .selectFrom('code_groups')
      .leftJoin('code_items', 'code_items.group_id', 'code_groups.id')
      .select([
        'code_groups.key',
        'code_groups.name',
        'code_groups.sort_order',
        'code_items.value',
        'code_items.name as item_name',
        'code_items.sort_order as item_order',
        'code_items.active',
      ])
      .where('code_groups.project_id', '=', projectId)
      .orderBy('code_groups.key')
      .orderBy('code_items.value')
      .execute(),
    // 표시 옵션 — 사람마다의 행(`routes/view-prefs.ts`). 시각 칸은 뺀다.
    viewPrefs: await db
      .selectFrom('project_view_prefs')
      .select(['user_id', 'hidden_regions'])
      .where('project_id', '=', projectId)
      .orderBy('user_id')
      .execute(),
  }
}

/** 요청 하나. REST 는 `inject`, WS 는 프레임의 답(`patch-ack` → 200 · `patch-error` → 그 상태). */
interface Fired {
  done: () => boolean
  promise: Promise<{ status: number; body: string }>
}

/** 판마다 먼저 세우는 것 — WS 는 방에 든 소켓, 토큰 판은 밥의 토큰 헤더. 잠금을 잡기 **전에** 세운다. */
interface Prepared {
  socket?: WsProbe
  authorization?: string
}

/** 보낸 요청을 «끝났는가»를 볼 수 있는 모양으로 싼다. */
function track(response: PromiseLike<{ statusCode: number; body: string }>): Fired {
  let settled = false
  const promise = Promise.resolve(response).then((res) => {
    settled = true
    return { status: res.statusCode, body: res.body }
  })
  return { done: () => settled, promise }
}

function fireRest(
  ctx: RealApiContext,
  fx: Fx,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  payload?: Record<string, unknown>,
  prepared: Prepared = {},
): Fired {
  // 토큰 판은 쿠키를 싣지 않는다 — 실으면 쿠키가 이긴다(`auth/plugin.ts`).
  const auth = prepared.authorization === undefined ? { cookies: fx.bob.cookie } : { headers: { authorization: prepared.authorization } }
  return track(ctx.app.inject({ method, url, ...auth, ...(payload === undefined ? {} : { payload: payload as never }) }))
}

/** 끝나기를 `ms`까지만 기다리고, 그 안에 끝났는지를 돌려준다(막혔으면 `false` — 요청은 계속 돈다). */
async function settlesWithin(fired: Fired, ms: number): Promise<boolean> {
  await Promise.race([fired.promise, new Promise((resolve) => setTimeout(resolve, ms))])
  return fired.done()
}

async function headSeqOf(pageId: string): Promise<number> {
  const row = await db.selectFrom('pages').select('head_seq').where('id', '=', pageId).executeTakeFirstOrThrow()
  return Number(row.head_seq)
}

interface Probe {
  /** 등록된 라우트의 키(`METHOD /api/…` — 아래 «분모» 절)와 맞대는 값. WS 는 `WS <프레임 종류>`. */
  route: string
  label: string
  bobRole: BobRole
  /** 이 요청이 기다릴 페이지 — 그 행을 잡아 둔다. */
  lockPage: (fx: Fx) => string
  /** 먼저 세울 것이 있는 판(WS · 토큰)만 — 잠금을 잡기 전에 방에 들어가 있거나 토큰이 있어야 한다. */
  prepare?: (ctx: RealApiContext, fx: Fx) => Promise<Prepared>
  fire: (ctx: RealApiContext, fx: Fx, prepared: Prepared) => Promise<Fired>
  /** 강등이 없을 때 풀린 뒤 나오는 상태. */
  okStatus: number
}

/** 아래 절들이 표의 판을 라벨로 다시 꺼낸다(`probeLabeled`). */
const BARE_COMMENT = '코멘트 게시 (번호를 붙인다 — Chrome a-4 의 판)'
const OPS_EDIT = '페이지 ops 편집'
const WS_PATCH = 'WS patch 프레임'

const PROBES: Probe[] = [
  {
    route: 'PATCH /api/projects/:projectId/pages/:pageId',
    label: '페이지 메타 수정',
    bobRole: 'editor',
    lockPage: (fx) => fx.pageId,
    fire: async (ctx, fx) => fireRest(ctx, fx, 'PATCH', `/api/projects/${fx.projectId}/pages/${fx.pageId}`, { title: '밥이 바꾼 제목' }),
    okStatus: 200,
  },
  {
    route: 'DELETE /api/projects/:projectId/pages/:pageId',
    label: '페이지 삭제',
    bobRole: 'editor',
    lockPage: (fx) => fx.sparePageId,
    fire: async (ctx, fx) => fireRest(ctx, fx, 'DELETE', `/api/projects/${fx.projectId}/pages/${fx.sparePageId}`),
    okStatus: 204,
  },
  {
    route: 'PUT /api/projects/:projectId/pages/:pageId/schema',
    label: '페이지 스키마 저장',
    bobRole: 'editor',
    lockPage: (fx) => fx.pageId,
    fire: async (ctx, fx) =>
      fireRest(ctx, fx, 'PUT', `/api/projects/${fx.projectId}/pages/${fx.pageId}/schema`, {
        schema: { version: 5, root: { id: fx.nodeId, type: 'Page', children: [] } },
      }),
    okStatus: 200,
  },
  {
    route: 'PATCH /api/projects/:projectId/pages/:pageId/ops',
    label: OPS_EDIT,
    bobRole: 'editor',
    lockPage: (fx) => fx.pageId,
    fire: async (ctx, fx) =>
      fireRest(ctx, fx, 'PATCH', `/api/projects/${fx.projectId}/pages/${fx.pageId}/ops`, {
        baseSeq: await headSeqOf(fx.pageId),
        ops: [{ op: 'add', path: '/root/children/-', value: { id: 'n_bob_ops', type: 'Text', props: {} } }],
      }),
    okStatus: 200,
  },
  {
    route: 'POST /api/projects/:projectId/pages/:pageId/comments',
    label: BARE_COMMENT,
    bobRole: 'editor',
    lockPage: (fx) => fx.barePageId,
    fire: async (ctx, fx) =>
      fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/pages/${fx.barePageId}/comments`, {
        nodeId: fx.bareNodeId,
        body: '밥의 말',
        idempotencyKey: 'k-bob-bare',
      }),
    okStatus: 201,
  },
  {
    // 재확인은 두 갈래(번호를 붙인다 / 행만 넣는다) **앞에 한 줄**이다 — 그 줄을 지우면 위 판과 함께 죽는다(그 축은
    // 위 판이 소유한다). 이 판이 혼자 재는 것은 «행만 넣는 갈래도 재확인을 지난다»다: 재확인을 `applyEdit` 갈래로만
    // 옮기면 이 판만 죽는다.
    route: 'POST /api/projects/:projectId/pages/:pageId/comments',
    label: '코멘트 게시 (번호가 이미 있다 — 행만 넣는다)',
    bobRole: 'editor',
    lockPage: (fx) => fx.pageId,
    fire: async (ctx, fx) =>
      fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/pages/${fx.pageId}/comments`, {
        nodeId: fx.nodeId,
        body: '밥의 둘째 말',
        idempotencyKey: 'k-bob-numbered',
      }),
    okStatus: 201,
  },
  {
    route: 'DELETE /api/projects/:projectId/pages/:pageId/comments/:commentId',
    label: '코멘트 삭제 (마지막이라 번호도 지운다)',
    bobRole: 'editor',
    lockPage: (fx) => fx.pageId,
    fire: async (ctx, fx) => fireRest(ctx, fx, 'DELETE', `/api/projects/${fx.projectId}/pages/${fx.pageId}/comments/${fx.bobCommentId}`),
    okStatus: 200,
  },
  {
    // 코멘트 수정은 문서를 안 바꾸지만 페이지 행을 `KEY SHARE`로 잡는다(`repos/pages.ts`의
    // `lockPageShared`). 그 값으로 같은 페이지의 쓰기 뒤에 선다 — 이 판이 «선다 · 그 뒤의 역할로 판정한다»를 잰다.
    route: 'PATCH /api/projects/:projectId/pages/:pageId/comments/:commentId',
    label: '코멘트 수정 (작성자 — 페이지 행 KEY SHARE 로 선다)',
    bobRole: 'editor',
    lockPage: (fx) => fx.pageId,
    fire: async (ctx, fx) =>
      fireRest(ctx, fx, 'PATCH', `/api/projects/${fx.projectId}/pages/${fx.pageId}/comments/${fx.bobCommentId}`, {
        body: '밥이 고친 말',
      }),
    okStatus: 200,
  },
  {
    route: 'POST /api/projects/:projectId/pages/:pageId/comments/renumber',
    label: '코멘트 재번호 (바꿀 번호가 있다)',
    bobRole: 'editor',
    lockPage: (fx) => fx.misnumberedPageId,
    fire: async (ctx, fx) => fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/pages/${fx.misnumberedPageId}/comments/renumber`),
    okStatus: 200,
  },
  {
    route: 'POST /api/projects/:projectId/snapshots/:snapshotId/restore',
    label: '스냅샷 복원 (owner)',
    bobRole: 'owner',
    lockPage: (fx) => fx.pageId,
    fire: async (ctx, fx) => fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/snapshots/${fx.snapshotId}/restore`),
    okStatus: 200,
  },
  {
    route: 'DELETE /api/projects/:projectId',
    label: '프로젝트 삭제 (owner)',
    bobRole: 'owner',
    lockPage: (fx) => fx.pageId,
    fire: async (ctx, fx) => fireRest(ctx, fx, 'DELETE', `/api/projects/${fx.projectId}`),
    okStatus: 204,
  },
  {
    // 재확인을 지우면 아래 동시 역할 변경의 WS 판과 함께 죽는다. 이 판이 혼자 재는 것은 **자리**다 — 재확인을
    // `applyEdit` 앞(잠금 대기 앞)으로 옮기면 멤버 행을 쥔 채 잠금을 기다려 강등이 막히고, 이 판만 죽는다.
    route: 'WS patch',
    label: WS_PATCH,
    bobRole: 'editor',
    lockPage: (fx) => fx.pageId,
    prepare: async (ctx, fx) => {
      const socket = await joinRoom(ctx.port, fx.projectId, fx.bob.cookie.wb_session)
      // 참가 알림의 자격 확인이 끝난 뒤여야 한다 — `ws-patch.test.ts`의 `settleJoin`과 같은 이유.
      await socket.waitFor('presence')
      return { socket }
    },
    fire: async (_ctx, fx, { socket }) => {
      if (!socket) throw new Error('WS 판은 prepare 가 소켓을 준다')
      socket.send(
        JSON.stringify({
          type: 'patch',
          pageId: fx.pageId,
          baseSeq: await headSeqOf(fx.pageId),
          ops: [{ op: 'add', path: '/root/children/-', value: { id: 'n_bob_ws', type: 'Text', props: {} } }],
          clientOpId: 'op_bob_ws',
        }),
      )
      let settled = false
      const promise = (async () => {
        const answer = await Promise.race([socket.waitFor('patch-ack', 15_000), socket.waitFor('patch-error', 15_000)])
        settled = true
        return { status: answer.type === 'patch-ack' ? 200 : answer.status, body: JSON.stringify(answer) }
      })()
      return { done: () => settled, promise }
    },
    okStatus: 200,
  },
]

/**
 * 어떤 트랜잭션이 잠금을 기다리며 설 때까지 기다린다. `revisions-concurrency.test.ts`의 같은 이름 헬퍼와
 * 같은 질의다 — **왜 `pg_stat_activity`로 좁히는지는 그쪽 머리말이 소유한다.** 고정 `sleep`이 아닌 것은
 * 느린 머신에서 시나리오가 조용히 뒤집히지 않게 하려고서다 — 나타나지 않으면 던진다.
 */
async function waitForLockWaiter(atLeast = 1, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const result = await sql<{ n: number }>`
      select count(*)::int as n
        from pg_locks l
        join pg_stat_activity a on a.pid = l.pid
       where not l.granted
         and a.datname = current_database()
    `.execute(db)
    if ((result.rows[0]?.n ?? 0) >= atLeast) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('잠금을 기다리는 트랜잭션이 나타나지 않았습니다 — 시나리오가 성립하지 않았습니다')
}

interface QueuedLock {
  /** 잠금을 **잡았을 때** 풀린다. 남이 쥐고 있으면 그동안 줄에 서 있다. */
  acquired: Promise<void>
  /** 그 트랜잭션을 커밋한다(잡기 전에 부르면 잡자마자 커밋한다). */
  release: () => Promise<void>
}

/**
 * 잠금을 **진짜 잠금 함수로** 잡으러 간다 — 잠금 SQL 을 베끼지 않는다(`restore-lock-census`와 같은 판단).
 * 기다리지 않고 돌아온다 — 남이 쥐고 있으면 이 트랜잭션은 **줄에 선다**(«같은 페이지의 다른 사람 편집»).
 */
function queueLock(take: (trx: DbHandle) => Promise<void>): QueuedLock {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let markAcquired: () => void = () => {}
  const acquired = new Promise<void>((resolve) => {
    markAcquired = resolve
  })
  const holder = withTransaction(db, async (trx) => {
    await take(trx)
    markAcquired()
    await held
  })
  return {
    // 잡기 전에 트랜잭션이 던지면 그것을 그대로 드러낸다 — 영영 안 풀리는 약속으로 매달리지 않는다.
    acquired: Promise.race([acquired, holder]),
    release: async () => {
      release()
      await holder
    },
  }
}

/** 페이지 행 하나를 잡으러 간다(`queueLock`). */
function queuePageLock(projectId: string, pageId: string): QueuedLock {
  return queueLock(async (trx) => {
    const page = await lockPageForEdit(trx, projectId, pageId)
    if (!page) throw new Error('잡을 페이지가 없습니다')
  })
}

/** 페이지 행 하나를 잡고 **잡을 때까지** 기다린다. 돌려준 `release`를 부르면 그 트랜잭션이 커밋된다. */
async function holdPageLock(projectId: string, pageId: string): Promise<{ release: () => Promise<void> }> {
  const lock = queuePageLock(projectId, pageId)
  await lock.acquired
  return lock
}

/** 쓰기가 잠금에 쥐인 동안 밥에게 일어나는 것 — 권한이 줄거나(`role` · `member`) 요청의 자격이 죽는다(`logout` · `revoke`). */
type Demotion = 'role' | 'member' | 'logout' | 'revoke' | 'expire'

/**
 * 앨리스가 밥을 **API 로** 내린다 — 역할 한 단계(editor → viewer · owner → editor) 또는 멤버에서 뺀다. `logout` · `revoke`는
 * 밥 자신이 쿠키로 로그아웃하거나 이 프로젝트의 자기 토큰을 폐기한다.
 * 막히면 그것도 값이다: 3s 안에 안 끝나면 `blocked`로 적고 잠금을 푼 뒤 결과를 받는다.
 */
async function demote(ctx: RealApiContext, fx: Fx, bobRole: BobRole, kind: Demotion): Promise<number> {
  const url = `/api/projects/${fx.projectId}/members/${fx.bob.user.id}`
  if (kind === 'expire') {
    // **세션의 수명이 잠금을 기다리는 동안 다한다** — 만료 시각을 곧(200ms 뒤)으로 당기고 그 시각이 지날 때까지 기다린다. 쓰기의
    // 트랜잭션은 그보다 **먼저** 열렸다 — 그 트랜잭션의 `now()`로 보면 아직 산 세션이다. 답할 상태 코드가 없는 일이라 0 이다.
    await sql`update sessions set expires_at = clock_timestamp() + interval '200 milliseconds' where user_id = ${fx.bob.user.id}`.execute(
      db,
    )
    await new Promise((resolve) => setTimeout(resolve, 400))
    return 0
  }
  if (kind === 'logout') {
    return (await ctx.app.inject({ method: 'POST', url: '/api/auth/logout', cookies: fx.bob.cookie })).statusCode
  }
  if (kind === 'revoke') {
    const token = await db
      .selectFrom('api_tokens')
      .select('id')
      .where('project_id', '=', fx.projectId)
      .where('user_id', '=', fx.bob.user.id)
      .executeTakeFirstOrThrow()
    return (await ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}/tokens/${token.id}`, cookies: fx.bob.cookie }))
      .statusCode
  }
  const res = await ctx.app.inject(
    kind === 'role'
      ? { method: 'PATCH', url, cookies: fx.alice.cookie, payload: { role: bobRole === 'owner' ? 'editor' : 'viewer' } }
      : { method: 'DELETE', url, cookies: fx.alice.cookie },
  )
  return res.statusCode
}

interface HeldOutcome {
  status: number
  body: string
  demotionStatus: number | null
  /** 강등이 쓰기의 잠금 대기 동안 **끝났는가**(끝나야 «잠금에 쥐인 채 강등»이다). */
  demotedWhileHeld: boolean
  before: Awaited<ReturnType<typeof projectState>>
  after: Awaited<ReturnType<typeof projectState>>
}

/**
 * 잠금을 잡고 → 쏘고 → 그 요청이 잠금에 선 것을 확인하고 → (강등하고) → 푼다. 페이지 잠금(`runHeld`)과 프로젝트
 * 잠금(`runProjectHeld`)이 이 한 벌을 쓴다 — 무엇을 쥐는지만 다르다.
 */
async function heldWrite(
  ctx: RealApiContext,
  fx: Fx,
  label: string,
  bobRole: BobRole,
  lock: QueuedLock,
  fire: () => Promise<Fired>,
  kind: Demotion | null,
): Promise<Omit<HeldOutcome, 'before' | 'after'>> {
  await lock.acquired
  let request: Fired | undefined
  let demotion: Promise<number> | null = null
  let demotedWhileHeld = false
  try {
    request = await fire()
    await waitForLockWaiter()
    expect(request.done(), `${label}: 잠금에 서지 않았다`).toBe(false)
    if (kind !== null) {
      demotion = demote(ctx, fx, bobRole, kind)
      const early = await Promise.race([
        demotion.then(() => 'done' as const),
        new Promise<'blocked'>((resolve) => setTimeout(() => resolve('blocked'), 3_000)),
      ])
      demotedWhileHeld = early === 'done'
    }
  } finally {
    await lock.release()
  }
  const res = await request.promise
  const demotionStatus = demotion === null ? null : await demotion
  return { ...res, demotionStatus, demotedWhileHeld }
}

/** 페이지 행을 쥔 채 `heldWrite`. */
async function runHeld(ctx: RealApiContext, probe: Probe, kind: Demotion | null): Promise<HeldOutcome> {
  const fx = await fixture(ctx, probe.bobRole)
  const prepared = probe.prepare ? await probe.prepare(ctx, fx) : {}
  const before = await projectState(fx)
  try {
    const lock = queuePageLock(fx.projectId, probe.lockPage(fx))
    const outcome = await heldWrite(ctx, fx, probe.label, probe.bobRole, lock, () => probe.fire(ctx, fx, prepared), kind)
    return { ...outcome, before, after: await projectState(fx) }
  } finally {
    prepared.socket?.close()
  }
}

/**
 * 가드가 같은 판에서 내는 것 — 역할이 모자라면 403, 멤버가 아니면 404(`requireProjectRole`의 표), 자격이 죽었으면 401
 * (`projectGuard`의 «로그인하지 않았으면»).
 */
const REFUSED: Record<Demotion, number> = { role: 403, member: 404, logout: 401, revoke: 401, expire: 401 }

describe('페이지 잠금에 쥐인 쓰기 — 커밋 순간의 권한으로 판정한다', () => {
  for (const probe of PROBES) {
    describe(`${probe.route} — ${probe.label}`, () => {
      it('대조 — 강등이 없으면 잠금이 풀린 뒤 커밋되고 상태가 바뀐다', async () => {
        await withRealApi(async (ctx) => {
          const outcome = await runHeld(ctx, probe, null)
          expect(outcome.status, outcome.body).toBe(probe.okStatus)
          expect(outcome.after).not.toEqual(outcome.before)
        })
      }, 60_000)

      it('잠금에 쥐인 채 강등되면 풀린 뒤 403 — 프로젝트의 행이 하나도 안 바뀐다', async () => {
        await withRealApi(async (ctx) => {
          const outcome = await runHeld(ctx, probe, 'role')
          expect(outcome.demotedWhileHeld, '강등이 쓰기의 잠금 대기에 막혔다').toBe(true)
          expect(outcome.demotionStatus).toBe(200)
          expect(outcome.status, outcome.body).toBe(REFUSED.role)
          expect(outcome.after).toEqual(outcome.before)
        })
      }, 60_000)
    })
  }
})

/** 표에서 라벨로 한 줄을 꺼낸다 — 아래 절들이 표의 판을 그대로 다시 쓴다(요청을 두 벌 적지 않는다). */
function probeLabeled(label: string): Probe {
  const probe = PROBES.find((candidate) => candidate.label === label)
  if (!probe) throw new Error(`표에 없는 라벨: ${label}`)
  return probe
}

/**
 * **멤버에서 빠지면 404 — 가드와 같은 상태 코드다.** 재확인이 가드의 술어(`requireProjectRole`)를 그대로 쓰면
 * 비멤버는 404 · 역할 모자람은 403 으로 갈린다. 재확인에 술어를 한 벌 더 쓰면(예: «역할이 없거나 모자라면 403»)
 * 위 표의 403 판은 전부 그대로 지나고 **이 절만** 죽는다.
 *
 * **REST 와 WS 가 한 판씩이다 — 재확인이 두 자리에 따로 있기 때문이다**(`auth/roles.ts`의 `recheckProjectRole` ·
 * `ws/patch.ts`의 `requireProjectRole`). 한쪽만 두 벌 술어로 바꾸면 그쪽 판만 죽는다. REST 한 판뿐이면
 * WS 쪽을 두 벌로 바꾸는 변조에 api 전량이 통과한다. WS 는 거절이 `patch-error` 프레임의 상태다 —
 * 가드 경로의 WS(프레임 수신 확인)는 비멤버면 소켓을 끊지만(4403), 잠금 안의 재확인은 끊지 않고 404 를 답한다.
 *
 * 재확인 자리를 지우는 변조에는 표의 같은 라우트 판(`코멘트 게시 (번호를 붙인다 …)` · `WS patch 프레임`)과 **함께**
 * 죽는다 — 그 축(재확인이 서는가)은 그 판들이 소유한다. 이 절이 혼자 소유하는 것은 상태 코드(404)다.
 */
describe('멤버에서 빠지면 404 — 가드와 같은 상태 코드', () => {
  for (const label of [BARE_COMMENT, WS_PATCH]) {
    it(`${label}: 잠금에 쥐인 채 멤버에서 빠지면 풀린 뒤 404 — 아무것도 안 바뀐다`, async () => {
      await withRealApi(async (ctx) => {
        const outcome = await runHeld(ctx, probeLabeled(label), 'member')
        expect(outcome.demotedWhileHeld, '제외가 쓰기의 잠금 대기에 막혔다').toBe(true)
        expect(outcome.demotionStatus).toBe(204)
        expect(outcome.status, outcome.body).toBe(REFUSED.member)
        expect(outcome.after).toEqual(outcome.before)
      })
    }, 60_000)
  }
})

/** 밥의 토큰으로 낸 `PATCH .../ops` — 아래 두 절이 쓴다. */
const TOKEN_PROBE: Probe = {
  ...probeLabeled(OPS_EDIT),
  label: '페이지 ops 편집 — 토큰',
  prepare: async (ctx, fx) => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${fx.projectId}/tokens`,
      cookies: fx.bob.cookie,
      payload: { name: '밥의 토큰' },
    })
    if (res.statusCode !== 201) throw new Error(`토큰 픽스처 실패: ${res.body}`)
    return { authorization: `Bearer ${(res.json() as { value: string }).value}` }
  },
  fire: async (ctx, fx, prepared) =>
    fireRest(
      ctx,
      fx,
      'PATCH',
      `/api/projects/${fx.projectId}/pages/${fx.pageId}/ops`,
      {
        baseSeq: await headSeqOf(fx.pageId),
        ops: [{ op: 'add', path: '/root/children/-', value: { id: 'n_bob_token', type: 'Text', props: {} } }],
      },
      prepared,
    ),
}

/**
 * **토큰 요청도 같은 재확인을 지난다.** MCP·`wireb`는 토큰으로 쓴다(`currentUser`는 토큰 훅이 채운다). 재확인의
 * 입력은 가드와 같은 자리에서 읽으므로 토큰 갈래를 따로 두지 않는다 — «토큰이면 가드의 판정을 그대로 쓴다» 같은
 * 지름길이 생기면 이 판만 죽는다.
 *
 * **스코프 인자는 이 판이 못 잰다 — 0 사망이 설계다.** 토큰의 프로젝트는 바뀌지 않고 가드가 이미 봤으므로,
 * 재확인에서 스코프를 빼도 결과가 같다. 그래도 넘기는 것은 가드와 **같은 호출**이어야 해서다(`auth/roles.ts`).
 *
 * `PATCH .../ops`의 재확인을 지우거나 옮기는 변조에는 표의 `페이지 ops 편집` 판과 **함께** 죽는다 — 그 축은 그
 * 판이 소유한다.
 */
describe('토큰 요청도 커밋 순간의 권한으로 판정한다', () => {
  it('대조 — 강등이 없으면 토큰의 편집이 커밋된다', async () => {
    await withRealApi(async (ctx) => {
      const outcome = await runHeld(ctx, TOKEN_PROBE, null)
      expect(outcome.status, outcome.body).toBe(200)
      expect(outcome.after).not.toEqual(outcome.before)
    })
  }, 60_000)

  it('잠금에 쥐인 채 토큰 주인이 강등되면 풀린 뒤 403 — 아무것도 안 바뀐다', async () => {
    await withRealApi(async (ctx) => {
      const outcome = await runHeld(ctx, TOKEN_PROBE, 'role')
      expect(outcome.demotedWhileHeld).toBe(true)
      expect(outcome.status, outcome.body).toBe(REFUSED.role)
      expect(outcome.after).toEqual(outcome.before)
    })
  }, 60_000)
})

/**
 * **자격이 잠금을 기다리는 동안 죽으면 401 — 가드가 로그인하지 않은 요청에 내는 값이다.** 가드는 자격(세션 · 토큰)을 핸들러 앞에서
 * 한 번 본다. 쓰기가 잠금에 쥐인 동안 그 사람이 로그아웃하거나 토큰을 폐기해도 역할 · 멤버십은 그대로라, 재확인이 멤버 행만
 * 보면 풀린 뒤 **죽은 자격으로 커밋된다.** 그래서 재확인이 같은 트랜잭션에서 요청의 세션 · 토큰 행도 본다
 * (`auth/roles.ts`의 `recheckAtCommit` — REST 와 WS 가 같은 함수다).
 *
 * **로그아웃 · 폐기는 쓰기의 잠금 대기에 막히지 않는다** — 쓰기는 재확인 **전**이라 그 행을 아직 안 쥐었다(`…WhileHeld`).
 * 재확인이 그 행을 잡는 것은 커밋까지다(`FOR KEY SHARE` — 로그아웃의 `DELETE`와만 부딪힌다).
 *
 * 세 판은 자격이 사는 자리가 갈린다 — 요청의 쿠키(REST) · 연결이 든 세션(WS) · 토큰. 대조(자격이 살아 있으면 커밋)는 표의 같은 판이
 * 소유한다(`코멘트 게시 (번호를 붙인다 …)` · `WS patch 프레임` · 위 `토큰 요청도 …`의 대조).
 */
describe('자격이 잠금을 기다리는 동안 죽으면 401 — 커밋 순간에 세션 · 토큰도 본다', () => {
  for (const [label, kind] of [
    [BARE_COMMENT, 'logout'],
    [WS_PATCH, 'logout'],
  ] as const) {
    it(`${label}: 잠금에 쥐인 채 로그아웃하면 풀린 뒤 401 — 아무것도 안 바뀐다`, async () => {
      await withRealApi(async (ctx) => {
        const outcome = await runHeld(ctx, probeLabeled(label), kind)
        expect(outcome.demotedWhileHeld, '로그아웃이 쓰기의 잠금 대기에 막혔다').toBe(true)
        expect(outcome.demotionStatus).toBe(204)
        expect(outcome.status, outcome.body).toBe(REFUSED[kind])
        expect(outcome.after).toEqual(outcome.before)
      })
    }, 60_000)
  }

  /**
   * **세션의 수명(TTL)이 잠금을 기다리는 동안 다해도 401 이다.** 만료는 행을 지우지 않는다 — 시각이 지날 뿐이다. 생사의
   * 술어(`sessionIsLive`)가 트랜잭션 안의 `now()`로 보면 그것은 **트랜잭션이 열린 시각**(잠금 대기 전)이라 이미 지난 만료를
   * 산 것으로 읽고 커밋한다. 혼자 죽는 변조: `sessionIsLive`의 시각을 `statement_timestamp()`에서 `now()`로 되돌린다.
   */
  for (const label of [BARE_COMMENT, WS_PATCH] as const) {
    it(`${label}: 잠금에 쥐인 채 세션 만료 시각이 지나면 풀린 뒤 401 — 아무것도 안 바뀐다`, async () => {
      await withRealApi(async (ctx) => {
        const outcome = await runHeld(ctx, probeLabeled(label), 'expire')
        expect(outcome.demotedWhileHeld).toBe(true)
        expect(outcome.status, outcome.body).toBe(REFUSED.expire)
        expect(outcome.after).toEqual(outcome.before)
      })
    }, 60_000)
  }

  /**
   * **재확인 뒤의 로그아웃은 이 커밋을 기다린다** — 재확인이 세션 행을 `FOR KEY SHARE`로 잡는 까닭이다. 재확인 뒤에 기다림이
   * 남는 쓰기는 코멘트 수정이다(프로젝트 행 → 페이지 행 → 재확인 → 코멘트 행 — `routes/comments.ts`). 코멘트 행을 쥔 채 밥의
   * 수정을 세우고 밥이 로그아웃하면: 잡으면 로그아웃이 수정의 커밋까지 서고(수정 200 이 먼저), 안 잡으면 로그아웃 204 가 먼저
   * 끝나고 **그 뒤에 죽은 세션의 수정이 커밋된다.** 혼자 죽는 변조: `sessionIsLive`의 `'key-share'` 갈래가 행을 안 잡는다.
   */
  it('재확인을 지나 코멘트 행에 선 수정 — 그동안의 로그아웃은 그 커밋을 기다린다(수정 200 → 로그아웃 204)', async () => {
    await withRealApi(async (ctx) => {
      const fx = await fixture(ctx, 'editor')
      const door = queueLock(async (trx) => {
        await sql`select 1 from comments where id = ${fx.bobCommentId} for update`.execute(trx)
      })
      await door.acquired
      let edit: Fired | undefined
      let logout: Promise<number> | undefined
      let loggedOutWhileHeld = true
      try {
        edit = fireRest(ctx, fx, 'PATCH', `/api/projects/${fx.projectId}/pages/${fx.pageId}/comments/${fx.bobCommentId}`, {
          body: '밥이 고친 말',
        })
        await waitForLockWaiter(1)
        logout = ctx.app.inject({ method: 'POST', url: '/api/auth/logout', cookies: fx.bob.cookie }).then((res) => res.statusCode)
        loggedOutWhileHeld = await Promise.race([
          logout.then(() => true),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 700)),
        ])
      } finally {
        await door.release()
      }
      const [edited, loggedOut] = await Promise.all([edit.promise, logout])

      // 답이 도착한 순서는 견주지 않는다 — 커밋의 순서가 맞아도 뒤집혀 온다.
      expect(loggedOutWhileHeld, '로그아웃이 재확인을 지난 수정을 앞질렀다').toBe(false)
      expect(edited.status, edited.body).toBe(200)
      expect(loggedOut).toBe(204)
    })
  }, 60_000)

  it('페이지 ops 편집 — 토큰: 잠금에 쥐인 채 그 토큰을 폐기하면 풀린 뒤 401 — 아무것도 안 바뀐다', async () => {
    await withRealApi(async (ctx) => {
      const outcome = await runHeld(ctx, TOKEN_PROBE, 'revoke')
      expect(outcome.demotedWhileHeld, '폐기가 쓰기의 잠금 대기에 막혔다').toBe(true)
      expect(outcome.demotionStatus).toBe(204)
      expect(outcome.status, outcome.body).toBe(REFUSED.revoke)
      // 폐기가 지운 토큰 행 말고는 아무것도 안 바뀐다.
      expect(outcome.after.tokens).toEqual([])
      expect({ ...outcome.after, tokens: [] }).toEqual({ ...outcome.before, tokens: [] })
    })
  }, 60_000)
})

/**
 * **잠금에 안 서는 쓰기도 가드와 커밋 사이가 있다 — 모듈 이름 바꾸기 · 삭제.** 이 둘은 기다리는 잠금이 없어(아래 «분모»의
 * `NOT_LOCKED`) 가드와 `UPDATE` · `DELETE` 사이는 수 ms 다. 그 사이 강등 · 제외가 커밋되면 가드의 옛 판정으로 쓴다 — viewer 가 된 사람이
 * 모듈을 지우거나 이름을 바꾼다. 그 틈을 매번 서게 하려고 `BEFORE UPDATE OR DELETE` 트리거가 1s 를 끼운다(행은 이미 잡혔다). 재확인은
 * 쓰기 뒤 같은 트랜잭션에서 돈다(`routes/modules.ts`). 혼자 죽는 변조: 그 라우트의 재확인 한 줄을 뗀다(삭제 · 이름이 각각).
 */
describe('모듈 삭제 · 이름 바꾸기 — 가드와 커밋 사이의 강등도 커밋 순간에 본다', () => {
  async function moduleWriteRace(ctx: RealApiContext, write: 'delete' | 'rename', demotion: Demotion | null) {
    const fx = await fixture(ctx, 'editor')
    const made = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${fx.projectId}/modules`,
      cookies: fx.alice.cookie,
      payload: { name: '앨리스의 모듈', nodes: [{ id: 'm_a', type: 'Button', props: { label: '저장' } }] },
    })
    expect(made.statusCode, made.body).toBe(201)
    const moduleId = (made.json() as { module: { id: string } }).module.id
    await sql
      .raw(
        `create function zz_slow_module_write() returns trigger language plpgsql as $$ begin perform pg_sleep(1); if tg_op = 'DELETE' then return old; end if; return new; end $$`,
      )
      .execute(db)
    await sql`create trigger zz_slow_module_write before update or delete on modules for each row execute function zz_slow_module_write()`.execute(
      db,
    )
    try {
      const url = `/api/projects/${fx.projectId}/modules/${moduleId}`
      const fired = write === 'delete' ? fireRest(ctx, fx, 'DELETE', url) : fireRest(ctx, fx, 'PATCH', url, { name: '밥이 바꾼 이름' })
      // 트리거의 잠에 든 것을 본다 — 가드는 이미 지났다. `query`로 찾지 않는다: 그 칸은 최상위 문장(`delete from modules …`)이라
      // 트리거 안의 글자가 안 보이고, 찾는 글자를 담은 이 조회문 자신에 걸려 잠든 쓰기가 없어도 1 을 센다. 잠은 `wait_event`로 본다.
      const deadline = Date.now() + 5_000
      for (;;) {
        const { rows } = await sql<{ n: number }>`
          select count(*)::int as n from pg_stat_activity
           where datname = current_database() and wait_event = 'PgSleep' and pid <> pg_backend_pid()
        `.execute(db)
        if ((rows[0]?.n ?? 0) >= 1) break
        if (Date.now() > deadline) throw new Error('쓰기가 트리거에 서지 않았다 — 판이 서지 않았다')
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      const demoted = demotion === null ? null : await demote(ctx, fx, 'editor', demotion)
      const res = await fired.promise
      const left = await db.selectFrom('modules').select('name').where('id', '=', moduleId).execute()
      return { res, demoted, left: left.map((row) => row.name) }
    } finally {
      await sql`drop trigger if exists zz_slow_module_write on modules`.execute(db)
      await sql`drop function if exists zz_slow_module_write()`.execute(db)
    }
  }

  it('대조 — 강등이 없으면 지운다(204 · 행 0)', async () => {
    await withRealApi(async (ctx) => {
      const { res, left } = await moduleWriteRace(ctx, 'delete', null)
      expect(res.status, res.body).toBe(204)
      expect(left).toEqual([])
    })
  }, 60_000)

  it('삭제 — 가드 뒤 · 커밋 전에 viewer 로 내려가면 403 — 모듈이 남는다', async () => {
    await withRealApi(async (ctx) => {
      const { res, demoted, left } = await moduleWriteRace(ctx, 'delete', 'role')
      expect(demoted).toBe(200)
      expect(res.status, res.body).toBe(REFUSED.role)
      expect(left).toEqual(['앨리스의 모듈'])
    })
  }, 60_000)

  it('대조 — 강등이 없으면 이름을 바꾼다(200)', async () => {
    await withRealApi(async (ctx) => {
      const { res, left } = await moduleWriteRace(ctx, 'rename', null)
      expect(res.status, res.body).toBe(200)
      expect(left).toEqual(['밥이 바꾼 이름'])
    })
  }, 60_000)

  it('이름 바꾸기 — 가드 뒤 · 커밋 전에 viewer 로 내려가면 403 — 이름이 그대로다', async () => {
    await withRealApi(async (ctx) => {
      const { res, demoted, left } = await moduleWriteRace(ctx, 'rename', 'role')
      expect(demoted).toBe(200)
      expect(res.status, res.body).toBe(REFUSED.role)
      expect(left).toEqual(['앨리스의 모듈'])
    })
  }, 60_000)
})

/**
 * # 커밋 중 틈 — 같은 키로 다시 보낸 게시
 *
 * 웹은 응답을 10s 안에 못 받은 게시를 **같은 멱등 키로 다시 보내** 판정한다. 첫 게시가 페이지 잠금에 쥐인 채
 * 강등되면: 다시 보낸 것은 행이 아직 없어 가드 앞 재생을 지나쳐 가드에서 403 을 받고, 웹은 그것을 «안 달림»
 * 확정으로 읽는다. **첫 게시가 그 뒤 커밋되면** «안 달림»이 거짓이 되고 고쳐 달면 두 행이다.
 * 그래서 첫 게시도 잠금 뒤 재확인에서 같은 403 으로 되돌아간다.
 *
 * **이 판의 축(재확인이 서는가)은 표의 `코멘트 게시 (번호를 붙인다 …)` 판이 소유한다** — 같은 변조에 함께 죽는다.
 * 이 판이 더 재는 것은 **다시 보낸 것의 답과 첫 게시의 결말이 같은가**다. 대조는 권한이 그대로인 판 — 다시 보낸
 * 것이 잠금 뒤에 줄을 서 있다가 첫 게시의 행을 **잠금 안에서** 재생한다(`routes/comments.ts`).
 *
 * **셋째 판 — 재확인은 잠금 안 재생의 뒤다.** 첫 게시가 **커밋된 뒤**, 다시 보낸 것이 잠금을 잡기 **전에** 강등되면
 * 다시 보낸 것은 재생(200 · 같은 코멘트)이어야 한다 — 이미 커밋된 자기 행이다(가드 앞 재생과 같은 판정). 재확인을
 * 재생 앞으로 옮기면 403 이 나가고, 웹은 **달린 게시**를 «안 달림»으로 읽는다(고쳐 달면 두 행의 씨앗).
 *
 * 이 판은 **같은 페이지의 남의 쓰기가 줄에 끼면** 선다 — 페이지 행의 잠금 대기열은 도착 순이다. 첫 게시 → 남의 쓰기
 * → 다시 보낸 것 순으로 줄을 세우면, 첫 게시가 커밋한 뒤 남의 쓰기가 잠금을 쥔 동안 다시 보낸 것은 아직 잠금 밖이다
 * — 그 사이에 강등을 넣는다. («앞 게시의 커밋과 이 요청의 잠금 획득 사이에 기다리는 문장이 없어 세울 판이 없다»로
 * 보면 줄에 끼는 제삼자를 놓친다.)
 */
describe('커밋 중 틈 — 같은 키로 다시 보낸 게시', () => {
  const KEY = 'k-bob-resend'

  async function keyedRows(pageId: string, authorId: string): Promise<number> {
    const rows = await db
      .selectFrom('comments')
      .select('id')
      .where('page_id', '=', pageId)
      .where('author_id', '=', authorId)
      .where('idempotency_key', '=', KEY)
      .execute()
    return rows.length
  }

  function post(ctx: RealApiContext, fx: Fx): Fired {
    return fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/pages/${fx.barePageId}/comments`, {
      nodeId: fx.bareNodeId,
      body: '밥의 말',
      idempotencyKey: KEY,
    })
  }

  it('첫 게시가 쥐인 채 강등 → 다시 보낸 것은 가드에서 403 → 풀린 뒤 첫 게시도 403 · 행 0', async () => {
    await withRealApi(async (ctx) => {
      const fx = await fixture(ctx, 'editor')
      const hold = await holdPageLock(fx.projectId, fx.barePageId)
      let first: Fired | undefined
      let resent: { status: number; body: string } | undefined
      try {
        first = post(ctx, fx)
        await waitForLockWaiter()
        expect(await demote(ctx, fx, 'editor', 'role')).toBe(200)
        resent = await post(ctx, fx).promise
        expect(first.done(), '첫 게시가 다시 보낸 것보다 먼저 끝났다 — 판이 성립하지 않았다').toBe(false)
      } finally {
        await hold.release()
      }
      const settled = await first.promise

      expect(resent.status, resent.body).toBe(403)
      expect(settled.status, settled.body).toBe(403)
      expect(await keyedRows(fx.barePageId, fx.bob.user.id)).toBe(0)
    })
  }, 60_000)

  it('대조 — 권한이 그대로면 첫 게시는 201 · 다시 보낸 것은 잠금 안에서 재생 200 · 행 1', async () => {
    await withRealApi(async (ctx) => {
      const fx = await fixture(ctx, 'editor')
      const hold = await holdPageLock(fx.projectId, fx.barePageId)
      let first: Fired | undefined
      let resent: Fired | undefined
      try {
        first = post(ctx, fx)
        await waitForLockWaiter()
        resent = post(ctx, fx)
        // 둘 다 잠금에 서야 «다시 보낸 것이 잠금 안에서 재생한다»가 선다.
        await waitForLockWaiter(2)
      } finally {
        await hold.release()
      }
      const [a, b] = await Promise.all([first.promise, resent.promise])

      expect([a.status, b.status], `${a.body} / ${b.body}`).toEqual([201, 200])
      expect(await keyedRows(fx.barePageId, fx.bob.user.id)).toBe(1)
    })
  }, 60_000)

  it('첫 게시가 커밋된 뒤 · 다시 보낸 것이 잠금을 잡기 전에 강등되면 — 다시 보낸 것은 잠금 안에서 재생 200 · 행 1', async () => {
    await withRealApi(async (ctx) => {
      const fx = await fixture(ctx, 'editor')
      const hold = await holdPageLock(fx.projectId, fx.barePageId)
      let first: Fired | undefined
      let other: QueuedLock | undefined
      let resent: Fired | undefined
      try {
        first = post(ctx, fx)
        await waitForLockWaiter(1)
        // 같은 페이지의 **남의 쓰기**가 첫 게시 뒤에 줄을 선다.
        other = queuePageLock(fx.projectId, fx.barePageId)
        await waitForLockWaiter(2)
        resent = post(ctx, fx)
        await waitForLockWaiter(3)
      } finally {
        await hold.release()
      }
      const committed = await first.promise
      let demotion: number | undefined
      let resentWasWaiting = false
      try {
        // 첫 게시가 커밋했고, 남의 쓰기가 잠금을 쥐었다 — 다시 보낸 것은 아직 그 뒤에 서 있다.
        await other.acquired
        resentWasWaiting = !resent.done()
        demotion = await demote(ctx, fx, 'editor', 'role')
      } finally {
        await other.release()
      }
      const replayed = await resent.promise

      expect(committed.status, committed.body).toBe(201)
      expect(resentWasWaiting, '다시 보낸 것이 강등 전에 끝났다 — 판이 성립하지 않았다').toBe(true)
      expect(demotion).toBe(200)
      expect(replayed.status, replayed.body).toBe(200)
      const commentId = (body: string) => (JSON.parse(body) as { comment: { id: string } }).comment.id
      expect(commentId(replayed.body)).toBe(commentId(committed.body))
      expect(await keyedRows(fx.barePageId, fx.bob.user.id)).toBe(1)
    })
  }, 60_000)
})

/**
 * # 동시 역할 변경 — 재확인이 멤버 행을 `FOR SHARE`로 잡는다
 *
 * 역할 변경(`repos/members.ts`의 `updateMemberRole` — 진짜 함수를 부른다, SQL 을 베끼지 않는다)을 **커밋 전에**
 * 붙들어 둔 채 밥의 쓰기를 낸다. 가드는 커밋된 값(editor)을 보고 통과하고, 쓰기는 잠금 뒤 재확인에 닿는다.
 *
 * | 재확인이 | 역할 변경이 커밋하면 | 롤백하면 |
 * |---|---|---|
 * | 멤버 행을 잡는다(`FOR SHARE`) | 재확인이 그 커밋을 **기다렸다가** 바뀐 값으로 판정 → 403 · 행 0 | 기다렸다가 editor → 커밋 |
 * | 안 잡는다(평 `SELECT`) | 커밋된 값(editor)을 곧바로 보고 통과 → **역할 변경보다 먼저 끝나지만**, 그 둘의 커밋 순서는 경주다 | 같다 |
 *
 * 평 `SELECT`의 경주가 지는 판은 «재확인 → 역할 변경 커밋(강등 200) → 쓰기 커밋»이다 — 강등을 알린 **뒤에**
 * 옛 역할로 판정된 쓰기가 들어간다. 잡으면 이 판이 설 수 없다: 역할 변경의 UPDATE 가 그 행에서 쓰기의 커밋을
 * 기다린다(반대 방향). 반대 방향은 결정적으로 세울 판이 없어 이 파일이 재지 않는다 — 재확인 뒤로는 커밋밖에 없다.
 *
 * **REST 와 WS 가 각자 `'share'`를 넘긴다** — 한쪽만 지우는 변조에 그쪽 판만 죽는다. `findMembership`의 `forShare()`
 * 를 지우면 둘이 함께 죽는다.
 */
describe('동시 역할 변경 — 재확인이 멤버 행을 FOR SHARE 로 잡는다', () => {
  class RollbackRoleChange extends Error {}

  /** 밥을 viewer 로 내리는 **진짜 역할 변경**을 커밋 전에 붙들어 둔다. `settle(true)`면 커밋, `false`면 롤백. */
  async function holdRoleChange(fx: Fx): Promise<{ settle: (commit: boolean) => Promise<void> }> {
    let decide: (commit: boolean) => void = () => {}
    const decision = new Promise<boolean>((resolve) => {
      decide = resolve
    })
    let updated = false
    const holder = withTransaction(db, async (trx) => {
      // 요청한 사람이 없는 픽스처라 권한은 다시 보지 않는다 — 이 판이 재는 것은 강등이 커밋 전인 동안의 남의 쓰기다.
      const member = await updateMemberRole(trx, fx.projectId, fx.bob.user.id, 'viewer', {
        tokenId: null,
        credential: async () => {},
        role: async () => {},
      })
      if (member?.role !== 'viewer') throw new Error('역할 변경 픽스처 실패')
      updated = true
      if (!(await decision)) throw new RollbackRoleChange()
    }).catch((error: unknown) => {
      if (!(error instanceof RollbackRoleChange)) throw error
    })
    while (!updated) await new Promise((resolve) => setTimeout(resolve, 10))
    return {
      settle: async (commit) => {
        decide(commit)
        await holder
      },
    }
  }

  async function underRoleChange(ctx: RealApiContext, probe: Probe, commit: boolean) {
    const fx = await fixture(ctx, 'editor')
    const prepared = probe.prepare ? await probe.prepare(ctx, fx) : {}
    const before = await projectState(fx)
    const roleChange = await holdRoleChange(fx)
    let request: Fired | undefined
    let waitedOnRoleChange = false
    try {
      request = await probe.fire(ctx, fx, prepared)
      // 재확인이 그 행을 잡으면 역할 변경의 커밋을 기다리며 선다. 안 잡으면 그대로 끝난다 — 어느 쪽이 먼저인지 본다.
      await Promise.race([waitForLockWaiter(), request.promise])
      waitedOnRoleChange = !request.done()
    } finally {
      await roleChange.settle(commit)
    }
    const res = await request.promise
    prepared.socket?.close()
    return { ...res, waitedOnRoleChange, before, after: await projectState(fx) }
  }

  for (const label of [BARE_COMMENT, WS_PATCH]) {
    describe(label, () => {
      it('역할 변경이 커밋 전이면 재확인이 그것을 기다렸다가 바뀐 값으로 판정한다 — 403 · 아무것도 안 바뀐다', async () => {
        await withRealApi(async (ctx) => {
          const outcome = await underRoleChange(ctx, probeLabeled(label), true)
          expect(outcome.waitedOnRoleChange, '재확인이 역할 변경의 커밋을 안 기다렸다').toBe(true)
          expect(outcome.status, outcome.body).toBe(403)
          expect(outcome.after).toEqual(outcome.before)
        })
      }, 60_000)

      it('대조 — 역할 변경이 롤백되면 기다렸다가 옛 값(editor)으로 커밋한다', async () => {
        await withRealApi(async (ctx) => {
          const probe = probeLabeled(label)
          const outcome = await underRoleChange(ctx, probe, false)
          expect(outcome.waitedOnRoleChange).toBe(true)
          expect(outcome.status, outcome.body).toBe(probe.okStatus)
          expect(outcome.after).not.toEqual(outcome.before)
        })
      }, 60_000)
    })
  }
})

/**
 * # 잠금 순서 — 프로젝트 삭제는 복원과 같은 순서로 잠근다 (프로젝트 행 → 페이지)
 *
 * 프로젝트 삭제는 재확인 앞에서 기다릴 것을 먼저 다 잡는다(`routes/projects.ts`). 순서는 복원(`lockProjectForRestore`)과
 * 같이 **프로젝트 행 → 페이지**다(`repos/projects.ts`의 `lockProjectRow`). **페이지만** 먼저 잡으면 그 순서가 아래
 * 두 교착(E1 · E2)을 연다.
 *
 * | 판 | 페이지만 먼저 잡으면 무엇이 서로를 기다리나 | 이 절이 보는 것 |
 * |---|---|---|
 * | E1 — 남의 페이지 쓰기가 진행 중일 때 owner 둘이 삭제 · 복원 | 복원: 프로젝트 행을 쥐고 페이지를 · 삭제: 페이지를 쥐고 프로젝트 행을 | 복원이 삭제를 기다렸다가 404 · 삭제 204 · 교착 0 |
 * | E2 — FK 삽입이 진행 중일 때 삭제와 다른 owner 의 역할 변경 | 삭제: 제 멤버 행을 `FOR SHARE`로 쥐고 프로젝트 행을(FK 삽입 뒤) · 역할 변경(`lockOwnerIds`): 다른 owner 행을 쥐고 삭제의 멤버 행을 · 그다음 CASCADE 가 그 다른 owner 행을 | 역할 변경이 삭제를 **안 기다린다**(200) · 교착 0 |
 *
 * **교착은 `pg_stat_database.deadlocks`로 본다** — 희생자는 500 을 받으므로 상태 코드가 먼저 죽지만, 카운터는 «그
 * 500 이 교착이었다»를 따로 말한다.
 *
 * **E2 는 멤버 행의 물리 순서에 기댄다** — `lockOwnerIds`는 `ORDER BY` 없이 잠가 계획(heap 순서)의 순서로
 * 잡는다. 삭제하는 사람의 행이 **먼저**면 역할 변경은 교착 대신 그 행에서 **삭제가 끝날 때까지 기다린다.** 이 판은 둘 다 잡는다 — «역할 변경이 FK 삽입을 쥔 동안 끝났는가»를 본다. 앨리스를 나중에 owner 로 올리는
 * 것은 교착 쪽이 서기 쉽게 하려는 것이지 판의 전제가 아니다.
 *
 * **FK 삽입은 진짜 `insertMenuNode`다**(메뉴를 만드는 중인 트랜잭션) — 초대 · 페이지 · 스냅샷 · 토큰 생성이 프로젝트
 * 행에 거는 잠금(`FOR KEY SHARE`)과 같다.
 *
 * | 변조(`routes/projects.ts`) | 죽는 것 |
 * |---|---|
 * | 삭제의 `lockProjectRow`를 뺀다(페이지만 먼저) | E1 · E2 |
 * | `lockProjectRow`를 `lockProjectPages` **뒤로** | **E1 혼자** — 프로젝트 행 대기가 재확인 앞이라 E2 는 선다 |
 * | 삭제의 프로젝트 행 잠금을 `FOR NO KEY UPDATE`로 | **E2 혼자** — FK 삽입과 충돌하지 않아 그 대기가 재확인 뒤(`DELETE`)로 밀린다. 복원과는 여전히 충돌해 E1 은 선다 |
 */
async function deadlockCount(): Promise<number> {
  const result = await sql<{ n: number }>`
    select deadlocks::int as n from pg_stat_database where datname = current_database()
  `.execute(db)
  return result.rows[0]!.n
}

/**
 * 그 프로젝트에 **메뉴 노드를 넣는 중인** 트랜잭션을 붙들어 둔다 — 진짜 `insertMenuNode`다. 넣은 행의 FK 가 프로젝트
 * 행에 `FOR KEY SHARE`를 건다. 돌려준 `release`를 부르면 커밋된다.
 */
async function holdMenuInsert(projectId: string): Promise<{ release: () => Promise<void> }> {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let markInserted: () => void = () => {}
  const inserted = new Promise<void>((resolve) => {
    markInserted = resolve
  })
  const holder = withTransaction(db, async (trx) => {
    await insertMenuNode(trx, projectId, { parentId: null, title: '넣는 중인 메뉴' })
    markInserted()
    await held
  })
  await Promise.race([inserted, holder])
  return {
    release: async () => {
      release()
      await holder
    },
  }
}

describe('잠금 순서 — 프로젝트 삭제는 복원과 같은 순서로 잠근다 (프로젝트 행 → 페이지)', () => {
  it('E1 — 남의 페이지 쓰기가 진행 중일 때 owner 둘이 삭제 · 복원을 겹치면: 복원은 삭제를 기다렸다가 404 · 교착 0', async () => {
    await withRealApi(async (ctx) => {
      // 앨리스 · 밥 둘 다 owner. 스냅샷 뒤에 바꾼 것이 있어 복원이 실제로 쓰는 판이다.
      const fx = await fixture(ctx, 'owner')
      const deadlocksBefore = await deadlockCount()
      const pageWrite = await holdPageLock(fx.projectId, fx.pageId)
      let removal: Fired | undefined
      let restore: Fired | undefined
      try {
        removal = track(ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}`, cookies: fx.alice.cookie }))
        await waitForLockWaiter(1)
        restore = fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/snapshots/${fx.snapshotId}/restore`)
        // 둘 다 서야 판이 선다 — 삭제는 페이지에서, 복원은 (프로젝트 행 → 페이지 순서면) 프로젝트 행에서.
        await waitForLockWaiter(2)
      } finally {
        await pageWrite.release()
      }
      const [removed, restored] = await Promise.all([removal.promise, restore.promise])

      expect(restored.status, restored.body).toBe(404)
      expect(removed.status, removed.body).toBe(204)
      expect(await deadlockCount()).toBe(deadlocksBefore)
    })
  }, 60_000)

  it('E2 — FK 삽입이 진행 중일 때 삭제와 다른 owner 의 역할 변경을 겹치면: 역할 변경은 삭제를 안 기다린다 · 교착 0', async () => {
    await withRealApi(async (ctx) => {
      const carol = await signup(ctx)
      const alice = await signup(ctx)
      const bob = await signup(ctx)
      const project = await createProject(ctx, carol.cookie)
      await addMember(ctx, project.id, alice.user.id, 'editor')
      const promoted = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/projects/${project.id}/members/${alice.user.id}`,
        cookies: carol.cookie,
        payload: { role: 'owner' },
      })
      if (promoted.statusCode !== 200) throw new Error(`owner 승격 픽스처 실패: ${promoted.body}`)
      await addMember(ctx, project.id, bob.user.id, 'editor')
      const menu = await createMenuNode(ctx, carol.cookie, project.id, { title: '메뉴' })
      await createPage(ctx, carol.cookie, project.id, menu.id, { title: '페이지' })

      const deadlocksBefore = await deadlockCount()
      const insert = await holdMenuInsert(project.id)
      let removal: Fired | undefined
      let roleChange: Fired | undefined
      let roleChangedWhileHeld = false
      try {
        removal = track(ctx.app.inject({ method: 'DELETE', url: `/api/projects/${project.id}`, cookies: alice.cookie }))
        await waitForLockWaiter(1)
        roleChange = track(
          ctx.app.inject({
            method: 'PATCH',
            url: `/api/projects/${project.id}/members/${bob.user.id}`,
            cookies: carol.cookie,
            payload: { role: 'viewer' },
          }),
        )
        roleChangedWhileHeld = await settlesWithin(roleChange, 3_000)
      } finally {
        await insert.release()
      }
      const [removed, changed] = await Promise.all([removal.promise, roleChange.promise])

      expect(roleChangedWhileHeld, '역할 변경이 삭제의 대기에 묶였다').toBe(true)
      expect(changed.status, changed.body).toBe(200)
      expect(removed.status, removed.body).toBe(204)
      expect(await deadlockCount()).toBe(deadlocksBefore)
    })
  }, 60_000)

  /**
   * **E12 — 나중에 들어온 owner 가 지우고 먼저 들어온 owner 가 멤버를 쓴다.** 삭제는 재확인에서 삭제자(밥)의 멤버 행을 `FOR SHARE`로
   * 쥐고 CASCADE 에서 멤버 행 전부를 지운다. 역할 변경이 owner 행을 넣은 순서로(앨리스 → 밥) 잡으면 앨리스 행을 쥔 채 밥 행에 서고,
   * CASCADE 는 그 앨리스 행에 서서 고리다. 판을 세우는 문: 밥의 멤버 행을 테스트 트랜잭션이 `FOR UPDATE`로 쥔 채 삭제를 먼저, 역할
   * 변경을 다음에 그 행에 줄 세우고 푼다(줄의 머리가 삭제다). 삭제가 owner 행을 멤버 쓰기와 같은 순서로 재확인 **앞에서** 잡으면
   * 둘 중 하나가 아무것도 안 쥔 채 선다(`repos/members.ts`의 `lockOwnerIds`). 문은 SQL 로 직접 잡는다 — 줄을 세우는 문일 뿐 재는 대상이
   * 아니다(`FOR SHARE`로는 재확인과 호환이라 삭제가 문 앞에 안 선다). 혼자 죽는 변조: 삭제가 `lockOwnerIds`를 안 부른다
   * (`routes/projects.ts`) — 교착 +1 · 한쪽 500.
   */
  it('E12 — 나중 owner 의 삭제와 먼저 owner 의 역할 변경을 겹치면: 삭제 204 · 역할 변경 404 · 교착 0', async () => {
    await withRealApi(async (ctx) => {
      const alice = await signup(ctx)
      const bob = await signup(ctx)
      const carol = await signup(ctx)
      const project = await createProject(ctx, alice.cookie)
      await addMember(ctx, project.id, bob.user.id, 'owner')
      await addMember(ctx, project.id, carol.user.id, 'editor')
      const menu = await createMenuNode(ctx, alice.cookie, project.id, { title: '메뉴' })
      await createPage(ctx, alice.cookie, project.id, menu.id, { title: '페이지' })

      const deadlocksBefore = await deadlockCount()
      const door = queueLock(async (trx) => {
        await sql`select 1 from project_members where project_id = ${project.id} and user_id = ${bob.user.id} for update`.execute(trx)
      })
      await door.acquired
      let removal: Fired | undefined
      let roleChange: Fired | undefined
      try {
        removal = track(ctx.app.inject({ method: 'DELETE', url: `/api/projects/${project.id}`, cookies: bob.cookie }))
        await waitForLockWaiter(1)
        roleChange = track(
          ctx.app.inject({
            method: 'PATCH',
            url: `/api/projects/${project.id}/members/${carol.user.id}`,
            cookies: alice.cookie,
            payload: { role: 'viewer' },
          }),
        )
        await waitForLockWaiter(2)
      } finally {
        await door.release()
      }
      const [removed, changed] = await Promise.all([removal.promise, roleChange.promise])

      expect(await deadlockCount()).toBe(deadlocksBefore)
      expect(removed.status, removed.body).toBe(204)
      expect(changed.status, changed.body).toBe(404)
    })
  }, 60_000)

  /**
   * **E13 — 메뉴 제목 쓰기가 메뉴 행을 쥔 채 재확인에 서 있을 때 프로젝트 삭제.** 제목 쓰기는 프로젝트 행을 안 잡고 «메뉴 행 →
   * 재확인(자기 멤버 행 `FOR SHARE`)» 순이다(`routes/menu.ts`의 `PATCH`). 삭제가 메뉴 행을 CASCADE 에서 처음 만나면 그때 쓰는 사람의
   * 멤버 행을 이미 쥐고 있다 — owner 면 `lockOwnerIds`가, editor 면 CASCADE 가 먼저 지운 멤버 행이다. 판을 세우는 문: 쓰는 사람의
   * 멤버 행을 테스트 트랜잭션이 `FOR UPDATE`로 쥔 채 삭제를 먼저(그 행에 선다), 제목 쓰기를 다음에 세우고 푼다. 삭제가 메뉴 행을
   * owner 행 **앞에서** 잡으면(`routes/projects.ts` — `lockProjectMenuNodes`) 제목 쓰기가 메뉴 행에서 삭제를 기다렸다가 0 행 → 404 다.
   * 셋은 같은 변조에 함께 죽는다 — 삭제가 `lockProjectMenuNodes`를 안 부르면 교착 +1 · 한쪽 500. 셋을 두는 것은 쓰는 사람이
   * 삭제에 잡히는 자리(owner 행 · CASCADE)와 쓰기 경로(바탕 · 바탕 없음)가 갈려서다.
   */
  for (const probe of [
    { label: 'owner · 바탕 있는 제목', writer: 'bob' as const, base: true },
    { label: 'owner · 바탕 없는 제목', writer: 'bob' as const, base: false },
    { label: 'editor · 바탕 있는 제목', writer: 'carol' as const, base: true },
  ]) {
    it(`E13 — 메뉴 제목 쓰기(${probe.label})가 메뉴 행을 쥔 채 재확인에 섰을 때 삭제: 삭제 204 · 쓰기 404 · 교착 0`, async () => {
      await withRealApi(async (ctx) => {
        const alice = await signup(ctx)
        const bob = await signup(ctx)
        const carol = await signup(ctx)
        const project = await createProject(ctx, alice.cookie)
        await addMember(ctx, project.id, bob.user.id, 'owner')
        await addMember(ctx, project.id, carol.user.id, 'editor')
        const menu = await createMenuNode(ctx, alice.cookie, project.id, { title: '메뉴' })
        await createPage(ctx, alice.cookie, project.id, menu.id, { title: '페이지' })
        const writer = probe.writer === 'bob' ? bob : carol

        const deadlocksBefore = await deadlockCount()
        const door = queueLock(async (trx) => {
          await sql`select 1 from project_members where project_id = ${project.id} and user_id = ${writer.user.id} for update`.execute(trx)
        })
        await door.acquired
        let removal: Fired | undefined
        let rename: Fired | undefined
        try {
          removal = track(ctx.app.inject({ method: 'DELETE', url: `/api/projects/${project.id}`, cookies: alice.cookie }))
          await waitForLockWaiter(1)
          rename = track(
            ctx.app.inject({
              method: 'PATCH',
              url: `/api/projects/${project.id}/menu/${menu.id}`,
              cookies: writer.cookie,
              payload: probe.base ? { title: '고친 제목', base: { title: '메뉴' } } : { title: '고친 제목' },
            }),
          )
          await waitForLockWaiter(2)
        } finally {
          await door.release()
        }
        const [removed, renamed] = await Promise.all([removal.promise, rename.promise])

        expect(await deadlockCount()).toBe(deadlocksBefore)
        expect(removed.status, removed.body).toBe(204)
        expect(renamed.status, renamed.body).toBe(404)
      })
    }, 60_000)
  }

  /**
   * **E14 — 바탕 없는 제목 쓰기가 행을 읽은 뒤 삭제가 그 행을 쥐고 커밋하면 404 다(500 이 아니다).** 그 경로는 행을 잠그지 않고
   * 읽고 `UPDATE`에서 처음 잡는다 — 삭제의 커밋을 기다렸다가 0 행을 쓴다(`repos/menu.ts`의 `updateMenuNode` ·
   * `repos/pages.ts`의 `updatePage` 끝의 조회). 판을 세우는 문: 삭제하는 앨리스의 멤버 행을 쥐어 삭제를 `lockOwnerIds`에 세운다
   * (페이지 · 메뉴 행은 이미 쥔 뒤다). 변조: 그 끝의 조회를 `executeTakeFirstOrThrow`로 — 페이지 판은 혼자 500, 메뉴 판은 E13 의
   * «바탕 없는 제목»과 함께 500(그 판도 메뉴 행에서 삭제를 기다렸다가 0 행을 쓴다). 삭제의 `lockProjectMenuNodes`를 떼면 메뉴 판은
   * 쓰기가 서지 않고 먼저 커밋해 판이 안 선다.
   */
  for (const probe of [
    { label: '페이지 제목', target: 'page' as const },
    { label: '메뉴 제목', target: 'menu' as const },
  ]) {
    it(`E14 — 바탕 없는 ${probe.label} 쓰기가 삭제가 쥔 행에 서면: 삭제 204 · 쓰기 404`, async () => {
      await withRealApi(async (ctx) => {
        const alice = await signup(ctx)
        const carol = await signup(ctx)
        const project = await createProject(ctx, alice.cookie)
        await addMember(ctx, project.id, carol.user.id, 'editor')
        const menu = await createMenuNode(ctx, alice.cookie, project.id, { title: '메뉴' })
        const page = await createPage(ctx, alice.cookie, project.id, menu.id, { title: '페이지' })

        const door = queueLock(async (trx) => {
          await sql`select 1 from project_members where project_id = ${project.id} and user_id = ${alice.user.id} for update`.execute(trx)
        })
        await door.acquired
        let removal: Fired | undefined
        let rename: Fired | undefined
        try {
          removal = track(ctx.app.inject({ method: 'DELETE', url: `/api/projects/${project.id}`, cookies: alice.cookie }))
          await waitForLockWaiter(1)
          rename = track(
            ctx.app.inject({
              method: 'PATCH',
              url: probe.target === 'page' ? `/api/projects/${project.id}/pages/${page.id}` : `/api/projects/${project.id}/menu/${menu.id}`,
              cookies: carol.cookie,
              payload: { title: '고친 제목' },
            }),
          )
          await waitForLockWaiter(2)
        } finally {
          await door.release()
        }
        const [removed, renamed] = await Promise.all([removal.promise, rename.promise])

        expect(removed.status, removed.body).toBe(204)
        expect(renamed.status, renamed.body).toBe(404)
      })
    }, 60_000)
  }

  /**
   * **E15 — 모듈 쓰기(이름 바꾸기 · 삭제)가 모듈 행을 쥔 채 재확인에 서 있을 때 프로젝트 삭제.** 모듈 쓰기는 프로젝트 행을 안 잡고 «모듈 행
   * (`UPDATE` · `DELETE`) → 재확인(자기 멤버 행 `FOR SHARE`)» 순이다(`routes/modules.ts`) — E13 의 메뉴 제목 쓰기와 같은 모양이다. 판을
   * 세우는 문도 E13 과 같다: 쓰는 사람의 멤버 행을 쥔 채 두 쓰기를 차례로 세우고(둘 다 줄에 선 것을 `waitForLockWaiter`로 본다) 푼다.
   *
   * | 차례 | 기대 |
   * |---|---|
   * | 삭제 먼저 · 모듈 쓰기 다음 | 삭제가 모듈 행을 owner 행 **앞에서** 잡아(`routes/projects.ts` — `lockProjectModules`) 모듈 쓰기가 그 행에서 삭제를 기다렸다가 0 행 → 404 |
   * | 모듈 쓰기 먼저 · 삭제 다음(뒤집은 판) | 삭제가 `lockProjectModules`에서 모듈 쓰기를 기다린다 — 모듈 쓰기가 재확인을 지나 커밋(204 · 200)한 뒤 삭제 204 |
   *
   * | 변조(`routes/projects.ts`) | 죽는 것 |
   * |---|---|
   * | 삭제가 `lockProjectModules`를 안 부른다 | 둘 다 — 교착 +1 · 한쪽 500 |
   * | `lockProjectModules`를 `lockOwnerIds` **뒤로** | **owner 판 혼자** — owner 는 `lockOwnerIds`에서 이미 잡혀 있어 그 뒤의 모듈 대기가 고리를 닫는다. editor 는 CASCADE 에서 잡히므로 그 앞이면 된다 |
   *
   * editor 판은 혼자 죽는 변조가 없다 — 그 판이 따로 재는 것은 쓰는 사람이 CASCADE 에서 잡히는 자리인데, 그 자리보다 늦게 잡는
   * 변조는 owner 판의 자리(`lockOwnerIds`)보다도 늦다. 잠금 자리의 축은 owner 판이 소유한다.
   *
   * 재확인을 쓰기 **앞**으로 옮기는 길은 이 판에서는 초록이지만 고르지 않았다 — 그 까닭은 삭제 주석(CASCADE 순서).
   */
  for (const probe of [
    { label: 'owner · 삭제', writer: 'bob' as const, write: 'delete' as const },
    { label: 'editor · 삭제', writer: 'carol' as const, write: 'delete' as const },
    { label: 'owner · 이름', writer: 'bob' as const, write: 'rename' as const },
    { label: 'editor · 이름', writer: 'carol' as const, write: 'rename' as const },
  ]) {
    for (const order of ['project-first', 'module-first'] as const) {
      const expected = order === 'project-first' ? '모듈 쓰기 404' : `모듈 쓰기 ${probe.write === 'delete' ? 204 : 200}`
      it(`E15 — 모듈 ${probe.label}(${order === 'project-first' ? '삭제 먼저' : '모듈 쓰기 먼저'}): 삭제 204 · ${expected} · 교착 0`, async () => {
        await withRealApi(async (ctx) => {
          const alice = await signup(ctx)
          const bob = await signup(ctx)
          const carol = await signup(ctx)
          const project = await createProject(ctx, alice.cookie)
          await addMember(ctx, project.id, bob.user.id, 'owner')
          await addMember(ctx, project.id, carol.user.id, 'editor')
          const menu = await createMenuNode(ctx, alice.cookie, project.id, { title: '메뉴' })
          await createPage(ctx, alice.cookie, project.id, menu.id, { title: '페이지' })
          const writer = probe.writer === 'bob' ? bob : carol
          const made = await ctx.app.inject({
            method: 'POST',
            url: `/api/projects/${project.id}/modules`,
            cookies: writer.cookie,
            payload: { name: '쓸 모듈', nodes: [{ id: 'm_a', type: 'Button', props: { label: '저장' } }] },
          })
          expect(made.statusCode, made.body).toBe(201)
          const moduleId = (made.json() as { module: { id: string } }).module.id
          const moduleWrite = () =>
            track(
              ctx.app.inject({
                method: probe.write === 'delete' ? 'DELETE' : 'PATCH',
                url: `/api/projects/${project.id}/modules/${moduleId}`,
                cookies: writer.cookie,
                ...(probe.write === 'rename' ? { payload: { name: '바꾼 이름' } } : {}),
              }),
            )
          const projectRemoval = () =>
            track(ctx.app.inject({ method: 'DELETE', url: `/api/projects/${project.id}`, cookies: alice.cookie }))

          const deadlocksBefore = await deadlockCount()
          const door = queueLock(async (trx) => {
            await sql`select 1 from project_members where project_id = ${project.id} and user_id = ${writer.user.id} for update`.execute(
              trx,
            )
          })
          await door.acquired
          let first: Fired | undefined
          let second: Fired | undefined
          try {
            first = order === 'project-first' ? projectRemoval() : moduleWrite()
            await waitForLockWaiter(1)
            second = order === 'project-first' ? moduleWrite() : projectRemoval()
            await waitForLockWaiter(2)
          } finally {
            await door.release()
          }
          const [a, b] = await Promise.all([first.promise, second.promise])
          const [removed, written] = order === 'project-first' ? [a, b] : [b, a]

          expect(await deadlockCount()).toBe(deadlocksBefore)
          expect(removed.status, removed.body).toBe(204)
          expect(written.status, written.body).toBe(order === 'project-first' ? 404 : probe.write === 'delete' ? 204 : 200)
        })
      }, 60_000)
    }
  }

  /**
   * E4 — 자기 행만 쓰는 쓰기(코멘트 수정)의 재확인. 삭제의 CASCADE 가 밥의 멤버 행을 **먼저** 쥐게 세운다:
   * 밥의 다른 쓰기가 재확인 중이다(그 행 `FOR SHARE` — `findMembership`) → 삭제가 CASCADE 에서 그 행에 선다 → 밥의 쓰기를 쏜다
   * → 붙든 것을 푼다. 프로젝트 행을 먼저 잡지 않으면 그 쓰기는 자기 행을 쥔 채 재확인에서 삭제를 기다리고, 삭제는 그 행을
   * 기다린다.
   */
  for (const probe of [
    {
      label: 'E4 — 코멘트 수정',
      bobRole: 'editor' as const,
      fire: (ctx: RealApiContext, fx: ProjectFx) =>
        fireRest(ctx, fx, 'PATCH', `/api/projects/${fx.projectId}/pages/${fx.pageId}/comments/${fx.bobCommentId}`, {
          body: '밥이 고친 말',
        }),
    },
  ]) {
    it(`${probe.label}: 삭제의 CASCADE 가 멤버 행을 쥔 채 서 있을 때 쏘면 — 삭제 204 · 쓰기는 프로젝트 행에서 기다렸다가 404 · 교착 0`, async () => {
      await withRealApi(async (ctx) => {
        const fx = await projectFixture(ctx, probe.bobRole)
        const deadlocksBefore = await deadlockCount()
        const recheck = queueLock(async (trx) => {
          await findMembership(trx, fx.projectId, fx.bob.user.id, 'share')
        })
        await recheck.acquired
        let removal: Fired | undefined
        let write: Fired | undefined
        try {
          removal = track(ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}`, cookies: fx.alice.cookie }))
          await waitForLockWaiter(1)
          write = probe.fire(ctx, fx)
          await waitForLockWaiter(2)
        } finally {
          await recheck.release()
        }
        const [removed, written] = await Promise.all([removal.promise, write.promise])

        expect(removed.status, removed.body).toBe(204)
        expect(written.status, written.body).toBe(404)
        expect(await deadlockCount()).toBe(deadlocksBefore)
      })
    }, 60_000)
  }

  /**
   * E5 · E6 · E8 · E9 — FK 삽입 넷(스냅샷 · 초대 · 모듈 · 토큰 생성). 권한이 아니라 **봉투**의 판이다: 삽입의 FK 가 프로젝트
   * 행에 거는 `KEY SHARE`만으로는 삭제의 `FOR UPDATE` 뒤에 섰다가 깨어나 23503 — 봉투 없는 500 이 된다.
   * 트랜잭션 맨 앞의 `lockProjectShared`가 0 행을 보고 404 로 옮긴다. 판은 E4 와 같다.
   */
  for (const probe of [
    {
      label: 'E5 — 스냅샷 생성',
      bobRole: 'editor' as const,
      fire: (ctx: RealApiContext, fx: ProjectFx) =>
        fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/snapshots`, { tag: '밥의 스냅샷' }),
    },
    {
      label: 'E6 — 멤버 초대',
      bobRole: 'owner' as const,
      fire: (ctx: RealApiContext, fx: ProjectFx) =>
        fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/members`, { email: fx.inviteeEmail, role: 'viewer' }),
    },
    {
      label: 'E8 — 모듈 저장',
      bobRole: 'editor' as const,
      fire: (ctx: RealApiContext, fx: ProjectFx) =>
        fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/modules`, {
          name: '밥의 모듈',
          nodes: [{ id: 'm_a', type: 'Button', props: { label: '저장' } }],
        }),
    },
    {
      label: 'E9 — API 토큰 발급',
      bobRole: 'editor' as const,
      fire: (ctx: RealApiContext, fx: ProjectFx) =>
        fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/tokens`, { name: '밥의 토큰' }),
    },
  ]) {
    it(`${probe.label}: 삭제의 CASCADE 가 멤버 행을 쥔 채 서 있을 때 쏘면 — 삭제 204 · 쓰기는 봉투 있는 404 · 교착 0`, async () => {
      await withRealApi(async (ctx) => {
        const fx = await projectFixture(ctx, probe.bobRole)
        const deadlocksBefore = await deadlockCount()
        const recheck = queueLock(async (trx) => {
          await findMembership(trx, fx.projectId, fx.bob.user.id, 'share')
        })
        await recheck.acquired
        let removal: Fired | undefined
        let write: Fired | undefined
        try {
          removal = track(ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}`, cookies: fx.alice.cookie }))
          await waitForLockWaiter(1)
          write = probe.fire(ctx, fx)
          await waitForLockWaiter(2)
        } finally {
          await recheck.release()
        }
        const [removed, written] = await Promise.all([removal.promise, write.promise])

        expect(removed.status, removed.body).toBe(204)
        expect(written.status, written.body).toBe(404)
        expect(JSON.parse(written.body)).toMatchObject({ error: { code: 'not-found' } })
        expect(await deadlockCount()).toBe(deadlocksBefore)
      })
    }, 60_000)
  }

  /**
   * F3 · F3′ — 코멘트 수정의 3자 고리. 코멘트 행 `c`를 지우는 두 쓰기가 `c`와 멤버 행을 **반대 순서로**
   * 잡는다 — 코멘트 삭제는 «재확인 → `c`», 페이지 삭제는 «`c` → 끝의 재확인». 코멘트 수정이 둘 사이 어느 순서를 골라도 하나와
   * 엇갈리고, 다른 owner 의 역할 변경(`lockOwnerIds` — owner 행을 `user_id` 순서로 `FOR UPDATE`)이 셋째로 끼면 고리가 선다. 페이지 행을
   * 먼저 잡으면(`repos/pages.ts`의 `lockPageShared`) 두 삭제 뒤에 줄을 서 고리가 안 선다.
   *
   * 판을 세우는 법: K 가 한 owner 의 멤버 행을 `FOR SHARE`로 쥔다(«그 사람의 다른 쓰기가 재확인을 지난
   * 채») → 앨리스의 역할 변경이 K 앞에 선다 → 나머지 둘을 차례로 세운다 → K 를 푼다. 셋 다 선 것을 센 뒤에 푼다.
   *
   * | 코멘트 수정의 순서 | F3 | F3′ |
   * |---|---|---|
   * | 프로젝트 행 → `UPDATE c` → 재확인 | 교착 · 수정 500 | 0 |
   * | 프로젝트 행 → 재확인 → `UPDATE c` | 0 | 교착 · 페이지 삭제 500 |
   * | 프로젝트 행 → 페이지 행 → 재확인 → `UPDATE c`(이 순서를 쓴다) | 0 | 0 |
   */
  async function threeOwners(ctx: RealApiContext, lockOrder: 'bob-carol' | 'carol-bob') {
    // `lockOwnerIds`가 잡는 순서(`user_id`)대로 사람을 나눈다 — 앨리스가 맨 앞이다. 소문자 uuid 의 글자 순서가 DB 의 순서와 같다.
    const people = [await signup(ctx), await signup(ctx), await signup(ctx)].sort((a, b) => (a.user.id < b.user.id ? -1 : 1))
    const [alice, second, third] = people as [SignedUpUser, SignedUpUser, SignedUpUser]
    const [bob, carol] = lockOrder === 'bob-carol' ? [second, third] : [third, second]
    const project = await createProject(ctx, alice.cookie)
    for (const member of [bob, carol]) await addMember(ctx, project.id, member.user.id, 'owner')
    const menu = await createMenuNode(ctx, alice.cookie, project.id, { title: '메뉴' })
    const page = await createPage(ctx, alice.cookie, project.id, menu.id, { title: '페이지' })
    const nodeId = (page.schema as { root: { id: string } }).root.id
    const posted = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/pages/${page.id}/comments`,
      cookies: bob.cookie,
      payload: { nodeId, body: '밥의 말' },
    })
    if (posted.statusCode !== 201) throw new Error(`코멘트 픽스처 실패: ${posted.body}`)
    const commentId = (posted.json() as { comment: { id: string } }).comment.id
    const base = `/api/projects/${project.id}`
    return {
      alice,
      bob,
      carol,
      projectId: project.id,
      pageUrl: `${base}/pages/${page.id}`,
      commentUrl: `${base}/pages/${page.id}/comments/${commentId}`,
    }
  }

  for (const scenario of [
    {
      label: 'F3 — 코멘트 수정 ∥ 같은 코멘트의 삭제 ∥ 수정자를 내리는 역할 변경(owner 행: 밥 → 캐럴)',
      lockOrder: 'bob-carol' as const,
      // 캐럴의 다른 쓰기가 재확인을 지난 채 — 역할 변경은 밥 행을 쥔 채 캐럴 행에 선다.
      heldShare: 'carol' as const,
      demote: 'bob' as const,
      // 수정이 먼저 서고 삭제가 뒤에 선다.
      order: ['edit', 'delete-comment'] as const,
      // 수정은 삭제보다 먼저 서므로 보통 200 이지만, 순서가 이 판의 축은 아니다 — 축은 교착 · 5xx 다.
      expected: { demote: [200], edit: [200, 404], other: [200] },
    },
    {
      label: 'F3′ — 코멘트 수정 ∥ 그 페이지의 삭제 ∥ 삭제자를 내리는 역할 변경(owner 행: 캐럴 → 밥)',
      lockOrder: 'carol-bob' as const,
      // 밥의 다른 쓰기가 재확인을 지난 채 — 역할 변경은 캐럴 행을 쥔 채 밥 행에 선다.
      heldShare: 'bob' as const,
      demote: 'carol' as const,
      // 페이지 삭제가 코멘트를 지운 채 끝의 재확인에 서고, 수정이 뒤에 선다.
      order: ['delete-page', 'edit'] as const,
      expected: { demote: [200], edit: [200, 404], other: [204] },
    },
  ]) {
    it(`${scenario.label} — 교착 0`, async () => {
      await withRealApi(async (ctx) => {
        const fx = await threeOwners(ctx, scenario.lockOrder)
        const deadlocksBefore = await deadlockCount()
        const held = queueLock(async (trx) => {
          await findMembership(trx, fx.projectId, fx[scenario.heldShare].user.id, 'share')
        })
        await held.acquired
        const fired: Record<string, Fired> = {}
        try {
          fired.demote = track(
            ctx.app.inject({
              method: 'PATCH',
              url: `/api/projects/${fx.projectId}/members/${fx[scenario.demote].user.id}`,
              cookies: fx.alice.cookie,
              payload: { role: 'editor' },
            }),
          )
          await waitForLockWaiter(1)
          for (const [index, step] of scenario.order.entries()) {
            fired[step === 'edit' ? 'edit' : 'other'] =
              step === 'edit'
                ? track(ctx.app.inject({ method: 'PATCH', url: fx.commentUrl, cookies: fx.bob.cookie, payload: { body: '밥이 고친 말' } }))
                : track(
                    ctx.app.inject({
                      method: 'DELETE',
                      url: step === 'delete-page' ? fx.pageUrl : fx.commentUrl,
                      cookies: fx.carol.cookie,
                    }),
                  )
            await waitForLockWaiter(index + 2)
          }
        } finally {
          await held.release()
        }
        const [demoted, edited, other] = await Promise.all([fired.demote!.promise, fired.edit!.promise, fired.other!.promise])

        expect(await deadlockCount()).toBe(deadlocksBefore)
        expect(scenario.expected.demote, demoted.body).toContain(demoted.status)
        expect(scenario.expected.edit, edited.body).toContain(edited.status)
        expect(scenario.expected.other, other.body).toContain(other.status)
      })
    }, 60_000)
  }
})

/**
 * 토큰 절의 판 — 앨리스(owner)의 프로젝트에 밥을 `bobRole`로, 캐럴을 editor 로 넣고 밥의 이 프로젝트 토큰 둘을 발급한다(여러 행을
 * 잡는 순서까지 잰다).
 */
async function tokenFixture(ctx: RealApiContext, bobRole: 'editor' | 'owner') {
  const alice = await signup(ctx)
  const bob = await signup(ctx)
  const carol = await signup(ctx)
  const project = await createProject(ctx, alice.cookie)
  await addMember(ctx, project.id, bob.user.id, bobRole)
  await addMember(ctx, project.id, carol.user.id, 'editor')
  const menu = await createMenuNode(ctx, alice.cookie, project.id, { title: '메뉴' })
  const page = await createPage(ctx, alice.cookie, project.id, menu.id, { title: '페이지' })
  const tokens: string[] = []
  for (const name of ['첫 토큰', '둘째 토큰']) {
    const issued = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/tokens`,
      cookies: bob.cookie,
      payload: { name },
    })
    expect(issued.statusCode, issued.body).toBe(201)
    tokens.push((issued.json() as { value: string }).value)
  }
  return { alice, bob, carol, projectId: project.id, pageId: page.id, bobToken: `Bearer ${tokens[0]}` }
}

/** 토큰 행의 id 를 정한다 — 여러 행을 id 순으로 잡는 자리(`lockProjectTokens` · `lockMemberTokens`)의 순서를 세우려고. */
async function setTokenId(projectId: string, userId: string, name: string, id: string): Promise<void> {
  const result = await db
    .updateTable('api_tokens')
    .set({ id })
    .where('project_id', '=', projectId)
    .where('user_id', '=', userId)
    .where('name', '=', name)
    .executeTakeFirst()
  if (result.numUpdatedRows !== 1n) throw new Error(`토큰 ${name}의 id 를 못 바꿨습니다`)
}

async function roleOf(projectId: string, userId: string): Promise<string | null> {
  const row = await db
    .selectFrom('project_members')
    .select('role')
    .where('project_id', '=', projectId)
    .where('user_id', '=', userId)
    .executeTakeFirst()
  return row?.role ?? null
}

/** 요청이 끝나거나 · 누군가 잠금 줄에 설 때까지 기다린다(5s 안에 둘 다 없으면 던진다 — 판이 안 섰다). */
async function settledOrQueued(fired: Fired): Promise<void> {
  const deadline = Date.now() + 5_000
  while (Date.now() < deadline) {
    if (fired.done()) return
    const result = await sql<{ n: number }>`
      select count(*)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid
       where not l.granted and a.datname = current_database()`.execute(db)
    if ((result.rows[0]?.n ?? 0) >= 1) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('요청이 끝나지도 줄에 서지도 않았습니다 — 시나리오가 성립하지 않았습니다')
}

/**
 * 요청을 세울 질의 글자(프록시의 `holdQuery`) — 토큰의 재확인(`auth/roles.ts`의 `recheckAtCommit`), owner 행(`lockOwnerIds`),
 * 멤버 행 재확인, 멤버 제거의 첫 잠금(`lockMemberTokens`).
 */
const TOKEN_RECHECK = '"api_tokens" where "id" = $1 for key share'
const OWNER_LOCK = '"role" = $2 order by "user_id" for update'
const MEMBER_SHARE = '"user_id" = $2 for share'
const MEMBER_TOKENS_LOCK = 'order by "id" for update'
/** 가드의 멤버 조회(`auth/roles.ts`의 `findMembership` — 잠그지 않는 판). 재확인의 `for share` 판도 이 글자를 담으므로 먼저 오는 것을 붙잡는다. */
const GUARD_MEMBERSHIP = 'from "project_members" where "project_id" = $1 and "user_id" = $2'

/**
 * **멤버 제거가 빠지는 사람의 그 프로젝트 토큰을 지운다**(`repos/members.ts`의 `removeMember` → `repos/api-tokens.ts`의
 * `lockMemberTokens` · `deleteMemberTokens`). 그 쓰기가 토큰 행을 잡으므로 토큰 행을 잡는 자리와 고리를 안 만드는지 잰다.
 * 멤버 쓰기의 잠금 순서는 «토큰 행 → owner 행 → 멤버 행»이다(`repos/members.ts`의 `OwnerRecheck` «잠금 순서»).
 *
 * - **토큰으로 쓰는 owner 를 뺀다.** 토큰 쓰기의 재확인은 «토큰 행(`KEY SHARE`) → 제 멤버 행(`SHARE`)»이다. 제거가 owner 행
 *   (`lockOwnerIds` — 빠지는 owner 의 행도 든다) 뒤에 토큰을 잡으면 고리가 선다. 판: 제거를 역할 재확인(앨리스 멤버 행의 `SHARE`)
 *   에서 붙잡아(프록시의 `holdQuery`) 그 사이 밥의 토큰 쓰기를 세운다. **그 자리는 두 순서 모두에서 제거가 행을 쥔 자리다** —
 *   옳은 순서면 토큰 · owner 행을 쥐어 밥은 인증의 `last_used_at` 갱신에서 서고, 토큰을 owner 행 · 재확인 뒤로 옮긴 판이면 owner
 *   행을 쥐어 밥은 제 멤버 행 `SHARE`에서 선다(그다음 제거가 밥의 토큰 행에 서서 고리). 자격 재확인에서 붙잡으면 옮긴 판의 제거는
 *   아무것도 안 쥔 채 서서 밥이 기다릴 것이 없다 — 판이 안 선다.
 * - **프로젝트 삭제와 겹친다.** 삭제가 토큰 행을 CASCADE 에서 처음 만나면 그때 owner 행을 쥐고 있다 — 토큰 행을 쥔 채 owner
 *   행에 선 제거와 고리다. 판: owner 행을 테스트가 쥐고 둘을 차례로 줄 세운 뒤 푼다. 두 방향을 다 세운다(어느 쪽이 먼저
 *   owner 행 줄에 서나).
 * - **제거가 도는 사이 발급된 토큰.** 지우는 것은 멤버 행을 지운 뒤라 그 사이 커밋된 발급까지 지운다. 발급하자마자 그 토큰으로
 *   쓰는 요청과 겹치면 그 행은 건너뛴다(`SKIP LOCKED` — 기다리면 고리다).
 *
 * | 변조 | 죽는 것(교착이면 +1 · 한쪽 500) |
 * |---|---|
 * | `lockMemberTokens`를 `lockOwnerIds` · 재확인 **뒤로** | «토큰으로 쓰는 owner» · «제거가 먼저» · «발급하자마자 쓰는 요청» · 아래 절의 «토큰으로 남을 빼는 중에 프로젝트를 지우면» — 삭제가 토큰 행을 owner 행 앞에서 잡아 순서가 엇갈린다 |
 * | 프로젝트 삭제가 `lockProjectTokens`를 안 부른다 | «삭제가 먼저» · 아래 절의 «토큰으로 남을 빼는 중에 …» |
 * | `deleteMemberTokens`를 멤버 행 삭제 **앞으로**(owner 행 앞) | «제거가 도는 사이 발급된 토큰» 혼자 — 발급 토큰이 남아 다시 멤버가 되면 200 |
 * | `deleteMemberTokens`의 `SKIP LOCKED`를 뗀다 | «발급하자마자 쓰는 요청» 혼자 — 교착 +1 |
 * | 멤버 추가가 `deleteStaleMemberTokens`를 안 부른다 | «남은 토큰의 주인을 다시 넣으면» 셋 — 되살림 `[200, 200]` · «요청이 먼저»의 쓰기 200 · «넣기가 먼저»의 쓰기가 줄에 안 선다. 교착은 0 그대로 |
 * | 그 호출을 멤버 행 삽입 **뒤로** | «넣기가 먼저»의 카나리아(쓰기가 줄에 안 선다 — 판이 안 선 것이지 구분력이 아니다). 되살림은 여전히 막힌다 |
 *
 * «제거가 먼저»는 혼자 죽는 변조가 없다 — 제거의 토큰 자리 축은 «토큰으로 쓰는 owner»가 소유하고, 이 판은 뒤집은 방향을 세우려고
 * 둔다. 토큰을 안 지우던 판에서는 앞의 셋이 교착 0 이다(제거가 토큰 행을 안 잡는다) — 고리는 토큰을 지우는 자리가 여는 것이다.
 */
describe('멤버 제거가 토큰을 지운다 — 토큰 행을 잡는 자리와 고리를 안 만든다', () => {
  async function bobTokenRows(projectId: string, bobId: string): Promise<number> {
    const rows = await db.selectFrom('api_tokens').select('id').where('project_id', '=', projectId).where('user_id', '=', bobId).execute()
    return rows.length
  }

  it('토큰으로 쓰는 owner 를 빼면: 제거 204 · 쓰기 401 · 토큰 0 · 교착 0', async () => {
    await withProxiedRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'owner')
      const deadlocksBefore = await deadlockCount()
      const roleRecheck = ctx.proxy.holdQuery(MEMBER_SHARE)
      let removal: Fired | undefined
      let write: Fired | undefined
      try {
        removal = track(
          ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}/members/${fx.bob.user.id}`, cookies: fx.alice.cookie }),
        )
        await roleRecheck.held
        write = track(
          ctx.app.inject({
            method: 'PATCH',
            url: `/api/projects/${fx.projectId}/pages/${fx.pageId}/ops`,
            headers: { authorization: fx.bobToken },
            payload: { baseSeq: 0, ops: [{ op: 'add', path: '/root/children/-', value: { id: 'n_bob', type: 'Text', props: {} } }] },
          }),
        )
        await waitForLockWaiter(1)
      } finally {
        roleRecheck.release()
      }
      const [removed, written] = await Promise.all([removal.promise, write.promise])

      expect(await deadlockCount()).toBe(deadlocksBefore)
      expect(removed.status, removed.body).toBe(204)
      // 쓰기는 인증의 `last_used_at` 갱신에서 제거가 쥔 토큰 행에 섰다가, 제거가 그 토큰을 지우면 인증이 안 선다
      // (`repos/api-tokens.ts`의 `findApiTokenByValue` «갱신이 0 행이면 주체를 내지 않는다»).
      expect(written.status, written.body).toBe(401)
      expect(await bobTokenRows(fx.projectId, fx.bob.user.id)).toBe(0)
      expect(await headSeqOf(fx.pageId)).toBe(0)
    })
  }, 60_000)

  for (const first of ['삭제', '제거'] as const) {
    it(`프로젝트 삭제와 겹치면 — ${first}가 먼저 owner 행 줄에: 교착 0`, async () => {
      await withRealApi(async (ctx) => {
        const fx = await tokenFixture(ctx, 'editor')
        const deadlocksBefore = await deadlockCount()
        const door = queueLock(async (trx) => {
          await lockOwnerIds(trx, fx.projectId)
        })
        await door.acquired
        const fireDeletion = () =>
          track(ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}`, cookies: fx.alice.cookie }))
        const fireRemoval = () =>
          track(
            ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}/members/${fx.bob.user.id}`, cookies: fx.alice.cookie }),
          )
        let deletion: Fired | undefined
        let removal: Fired | undefined
        try {
          if (first === '삭제') {
            deletion = fireDeletion()
            await waitForLockWaiter(1)
            removal = fireRemoval()
          } else {
            removal = fireRemoval()
            await waitForLockWaiter(1)
            deletion = fireDeletion()
          }
          await waitForLockWaiter(2)
        } finally {
          await door.release()
        }
        const [deleted, removed] = await Promise.all([deletion.promise, removal.promise])

        expect(await deadlockCount()).toBe(deadlocksBefore)
        expect(deleted.status, deleted.body).toBe(204)
        // 삭제가 먼저면 제거는 프로젝트가 사라진 뒤에 재확인한다 — 404. 제거가 먼저면 둘 다 선다.
        expect(removed.status, removed.body).toBe(first === '삭제' ? 404 : 204)
      })
    }, 60_000)
  }

  it('제거가 도는 사이 발급된 토큰도 지운다 — 다시 멤버가 돼도 401', async () => {
    await withProxiedRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'editor')
      // 제거를 owner 행 질의 앞에 세운다 — 토큰 행은 이미 쥐었다. 그 사이 밥이 세션으로 새 토큰을 발급한다.
      const ownerLock = ctx.proxy.holdQuery(OWNER_LOCK)
      let removal: Fired | undefined
      let issued: Awaited<ReturnType<typeof ctx.app.inject>> | undefined
      try {
        removal = track(
          ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}/members/${fx.bob.user.id}`, cookies: fx.alice.cookie }),
        )
        await ownerLock.held
        issued = await ctx.app.inject({
          method: 'POST',
          url: `/api/projects/${fx.projectId}/tokens`,
          cookies: fx.bob.cookie,
          payload: { name: '늦은 토큰' },
        })
      } finally {
        ownerLock.release()
      }
      const removed = await removal.promise

      expect(issued.statusCode, issued.body).toBe(201)
      expect(removed.status, removed.body).toBe(204)
      expect(await bobTokenRows(fx.projectId, fx.bob.user.id)).toBe(0)
      await addMember(ctx, fx.projectId, fx.bob.user.id, 'editor')
      const reused = await ctx.app.inject({
        method: 'GET',
        url: `/api/projects/${fx.projectId}/pages/${fx.pageId}`,
        headers: { authorization: `Bearer ${(issued.json() as { value: string }).value}` },
      })
      expect(reused.statusCode, reused.body).toBe(401)
    })
  }, 60_000)

  it('발급하자마자 그 토큰으로 쓰는 요청과 겹쳐도 교착 0 — 그 토큰은 남는다(`deleteMemberTokens`의 «SKIP LOCKED»)', async () => {
    await withProxiedRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'editor')
      const deadlocksBefore = await deadlockCount()
      const ownerLock = ctx.proxy.holdQuery(OWNER_LOCK)
      const removal = track(
        ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}/members/${fx.bob.user.id}`, cookies: fx.alice.cookie }),
      )
      await ownerLock.held
      const issued = await ctx.app.inject({
        method: 'POST',
        url: `/api/projects/${fx.projectId}/tokens`,
        cookies: fx.bob.cookie,
        payload: { name: '늦은 토큰' },
      })
      expect(issued.statusCode, issued.body).toBe(201)
      // 새 토큰의 쓰기를 재확인 한가운데 — 토큰 행 `KEY SHARE`를 쥐고 제 멤버 행 `SHARE` 앞 — 에 세운다.
      const memberShare = ctx.proxy.holdQuery(MEMBER_SHARE)
      const write = track(
        ctx.app.inject({
          method: 'PATCH',
          url: `/api/projects/${fx.projectId}/pages/${fx.pageId}/ops`,
          headers: { authorization: `Bearer ${(issued.json() as { value: string }).value}` },
          payload: { baseSeq: 0, ops: [{ op: 'add', path: '/root/children/-', value: { id: 'n_late', type: 'Text', props: {} } }] },
        }),
      )
      await memberShare.held
      ownerLock.release()
      // 제거가 멤버 행을 지우고 토큰을 지우는 문장까지 가서 끝난다 — 그 토큰 행에 서지 않는다.
      const removed = await removal.promise
      memberShare.release()
      const written = await write.promise

      expect(await deadlockCount()).toBe(deadlocksBefore)
      expect(removed.status, removed.body).toBe(204)
      expect(written.status, written.body).toBe(404)
      expect(await headSeqOf(fx.pageId)).toBe(0)
      expect(await bobTokenRows(fx.projectId, fx.bob.user.id)).toBe(1)
    })
  }, 60_000)

  /**
   * **남은 토큰의 주인을 다시 넣으면 그 토큰은 되살아나지 않는다**(`repos/members.ts`의 `insertMember` — 넣기 전에 지운다). 위 판으로
   * 토큰 하나를 남긴 뒤 다시 넣는다. 고치기 전에는 다시 넣자마자 그 토큰의 읽기 · 쓰기가 200 이었다.
   *
   * 두 방향의 겹침도 잰다 — 지우는 문장이 그 토큰으로 도는 요청과 고리를 만들지 않는다:
   * - **요청이 먼저** — 남은 토큰의 쓰기가 인증을 지나 가드의 멤버 조회 앞에 선 사이 다시 넣고 푼다. 가드는 다시 넣은 멤버를 보고
   *   지나가지만 커밋 순간의 재확인이 지운 토큰 행을 못 찾아 401 이다. (비멤버인 동안 그 토큰의 요청은 가드에서 404 라 재확인까지 못
   *   간다 — 토큰 행을 쥔 채 이 추가를 기다리는 요청은 없다.)
   * - **넣기가 먼저** — 다시 넣기를 멤버 행 삽입 앞(토큰을 지운 뒤)에 세우고 남은 토큰으로 쓴다. 그 쓰기가 인증의 `last_used_at` 갱신에서
   *   지운 행 줄에 선 것을 본 뒤 푼다 — 쓰기 401.
   *
   * 대조(지우는 문장을 뗀 판): 두 겹침 다 교착 0 · 넣기 201 이고 토큰이 남는다(행 1 · «요청이 먼저»의 쓰기 200).
   */
  describe('남은 토큰의 주인을 다시 넣으면', () => {
    async function leaveLateToken(ctx: ProxiedRealApi, fx: Awaited<ReturnType<typeof tokenFixture>>): Promise<string> {
      const ownerLock = ctx.proxy.holdQuery(OWNER_LOCK)
      const removal = track(
        ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}/members/${fx.bob.user.id}`, cookies: fx.alice.cookie }),
      )
      await ownerLock.held
      const issued = await ctx.app.inject({
        method: 'POST',
        url: `/api/projects/${fx.projectId}/tokens`,
        cookies: fx.bob.cookie,
        payload: { name: '늦은 토큰' },
      })
      expect(issued.statusCode, issued.body).toBe(201)
      const late = `Bearer ${(issued.json() as { value: string }).value}`
      const memberShare = ctx.proxy.holdQuery(MEMBER_SHARE)
      const write = track(
        ctx.app.inject({ method: 'PATCH', url: opsUrl(fx), headers: { authorization: late }, payload: addOps(fx.pageId, 'n_late') }),
      )
      await memberShare.held
      ownerLock.release()
      expect((await removal.promise).status).toBe(204)
      memberShare.release()
      expect((await write.promise).status).toBe(404)
      // 판이 섰는가 — 제거가 그 토큰을 건너뛰었다.
      expect(await bobTokenRows(fx.projectId, fx.bob.user.id)).toBe(1)
      return late
    }
    const opsUrl = (fx: { projectId: string; pageId: string }) => `/api/projects/${fx.projectId}/pages/${fx.pageId}/ops`
    const addOps = (_pageId: string, id: string) => ({
      baseSeq: 0,
      ops: [{ op: 'add', path: '/root/children/-', value: { id, type: 'Text', props: {} } }],
    })
    const readd = (ctx: ProxiedRealApi, fx: Awaited<ReturnType<typeof tokenFixture>>) =>
      track(
        ctx.app.inject({
          method: 'POST',
          url: `/api/projects/${fx.projectId}/members`,
          cookies: fx.alice.cookie,
          payload: { email: fx.bob.user.email, role: 'editor' },
        }),
      )

    it('그 토큰은 401 · 행 0 — 되살아나지 않는다', async () => {
      await withProxiedRealApi(async (ctx) => {
        const fx = await tokenFixture(ctx, 'editor')
        const late = await leaveLateToken(ctx, fx)
        expect((await readd(ctx, fx).promise).status).toBe(201)
        const read = await ctx.app.inject({
          method: 'GET',
          url: `/api/projects/${fx.projectId}/pages/${fx.pageId}`,
          headers: { authorization: late },
        })
        const write = await ctx.app.inject({
          method: 'PATCH',
          url: opsUrl(fx),
          headers: { authorization: late },
          payload: addOps(fx.pageId, 'n_back'),
        })
        expect([read.statusCode, write.statusCode]).toEqual([401, 401])
        expect(await headSeqOf(fx.pageId)).toBe(0)
        expect(await bobTokenRows(fx.projectId, fx.bob.user.id)).toBe(0)
      })
    }, 60_000)

    it('요청이 먼저 — 인증을 지난 남은 토큰의 쓰기가 가드 앞에 선 사이 다시 넣어도 교착 0 · 넣기 201 · 쓰기 401 · 행 0', async () => {
      await withProxiedRealApi(async (ctx) => {
        const fx = await tokenFixture(ctx, 'editor')
        const late = await leaveLateToken(ctx, fx)
        const deadlocksBefore = await deadlockCount()
        const guard = ctx.proxy.holdQuery(GUARD_MEMBERSHIP)
        const write = track(
          ctx.app.inject({ method: 'PATCH', url: opsUrl(fx), headers: { authorization: late }, payload: addOps(fx.pageId, 'n_mid') }),
        )
        await guard.held
        const inserted = await readd(ctx, fx).promise
        guard.release()
        const written = await write.promise
        expect(await deadlockCount()).toBe(deadlocksBefore)
        expect([inserted.status, written.status]).toEqual([201, 401])
        expect(await headSeqOf(fx.pageId)).toBe(0)
        expect(await bobTokenRows(fx.projectId, fx.bob.user.id)).toBe(0)
      })
    }, 60_000)

    it('넣기가 먼저 — 토큰을 지운 넣기가 선 사이 남은 토큰으로 써도 교착 0 · 쓰기 401 · 넣기 201 · 행 0', async () => {
      await withProxiedRealApi(async (ctx) => {
        const fx = await tokenFixture(ctx, 'editor')
        const late = await leaveLateToken(ctx, fx)
        const deadlocksBefore = await deadlockCount()
        const insert = ctx.proxy.holdQuery('insert into "project_members"')
        const added = readd(ctx, fx)
        await insert.held
        const write = track(
          ctx.app.inject({ method: 'PATCH', url: opsUrl(fx), headers: { authorization: late }, payload: addOps(fx.pageId, 'n_after') }),
        )
        await settledOrQueued(write)
        // 판이 섰는가 — 쓰기가 끝나지 않고 지운 토큰 행 줄에 섰다.
        expect(write.done()).toBe(false)
        insert.release()
        const [written, inserted] = await Promise.all([write.promise, added.promise])
        expect(await deadlockCount()).toBe(deadlocksBefore)
        expect([written.status, inserted.status]).toEqual([401, 201])
        expect(await bobTokenRows(fx.projectId, fx.bob.user.id)).toBe(0)
      })
    }, 60_000)
  })
})

/**
 * **이미 멤버인 사람을 다시 넣으면 그 사람의 토큰 행을 잡지 않는다**(`repos/members.ts`의 `insertMember` — 멤버 행을 먼저 읽는다).
 * 토큰을 지우는 문장(`deleteStaleMemberTokens`)이 `FOR UPDATE`로 행을 잡은 **뒤에야** 삽입의 PK 위반(409)이 났다 — 그 토큰으로 도는
 * 요청을 기다리고, 잡은 동안은 그 토큰의 요청(인증의 `last_used_at` 갱신)을 세웠다.
 *
 * - **토큰 요청이 먼저** — owner 밥이 **토큰으로** 캐럴의 역할을 바꾸는 쓰기를 owner 행 줄에 세운다(토큰 행 `KEY SHARE`를 첫 잠금으로
 *   쥔 채다 — `OwnerRecheck` «잠금 순서»). 그 사이 앨리스가 밥을 다시 넣는다. **다시 넣기의 409 도 성공 갈래처럼 재확인의 멤버 행(`FOR SHARE`)에서
 *   owner 행을 기다린다**(N41 — 빠진 사람에게 «이미 멤버다» 를 안 알리려고 409 갈래에도 재확인을 둔다). 그래서 «곧바로 끝난다»가 아니라 «토큰 행에서
 *   기다리지 않는다» 를 잰다.
 * - **다시 넣기가 먼저** — 다시 넣기를 멤버 행 삽입 앞에 세우고(고치기 전에는 그 자리가 토큰 행을 쥔 뒤다) 밥의 토큰으로 읽는다.
 *
 * **먼저 읽는 것이 여는 판 — 없는 걸 본 뒤 넣는 사이 다른 초대가 끼는 판.** 읽기는 잠그지 않으므로 새 잠금이 없다. 끼어든 초대는
 * 삽입의 PK 위반이 그대로 409 로 잡는다. 두 방향(앞 초대가 삽입 앞 · 삽입 뒤에 선 사이 뒤 초대)을 세운다. 대조(읽기를 뗀 판)는
 * 두 방향 모두 같은 답 · 같은 줄이다 — 이 둘은 고치기 전에도 초록인 성질 잠금이다.
 */
describe('이미 멤버인 사람을 다시 넣으면 — 토큰 행을 잡지 않는다', () => {
  const invite = (ctx: RealApiContext, fx: { projectId: string; alice: SignedUpUser }, email: string) =>
    track(
      ctx.app.inject({
        method: 'POST',
        url: `/api/projects/${fx.projectId}/members`,
        cookies: fx.alice.cookie,
        payload: { email, role: 'editor' },
      }),
    )

  it('토큰 요청이 먼저 — 그 요청이 토큰 행을 쥔 채 서 있어도 다시 넣기는 토큰 행에서 안 기다린다(재확인의 멤버 행 줄에 선다) · 409 · 그 요청은 제 차례에 200 · 교착 0', async () => {
    await withRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'owner')
      const deadlocksBefore = await deadlockCount()
      const owners = queueLock(async (trx) => {
        await lockOwnerIds(trx, fx.projectId)
      })
      let change: Fired | undefined
      let readd: Fired | undefined
      let settled = false
      let waitingQueries: string[] = []
      let blockedOnOwners = 0
      try {
        await owners.acquired
        change = track(
          ctx.app.inject({
            method: 'PATCH',
            url: `/api/projects/${fx.projectId}/members/${fx.carol.user.id}`,
            headers: { authorization: fx.bobToken },
            payload: { role: 'viewer' },
          }),
        )
        await waitForLockWaiter()
        // 판이 섰는가 — 역할 변경이 owner 행 줄에 섰다.
        expect(change.done()).toBe(false)
        readd = invite(ctx, fx, fx.bob.user.email)
        // **«이미 멤버다» 409 도 커밋 순간의 권한을 다시 본다**(N41 — `routes/members.ts`). 앨리스(owner)의 재확인이 멤버 행 `FOR SHARE` 를
        // 잡으므로, owner 행 전부를 쥔 이 판에서 다시 넣기는 **owner 행에 줄 선다** — 성공 갈래(새 멤버 초대)가 원래부터 서던 줄이다(고치기 전
        // 기대는 «1s 안에 곧바로 409» 였다). 그래서 «끝난다»가 아니라 **«토큰 행에서 기다리지 않는다»** 를 잰다: 잠금을 기다리는 백엔드 가운데
        // `api_tokens` 를 담은 질의가 없다(옛 결함 — `deleteStaleMemberTokens` 가 그 행에서 기다렸다 — 은 그 질의가 대기자로 보인다).
        settled = await settlesWithin(readd, 1_000)
        const waiting = await sql<{ query: string; blocked: boolean }>`
          select a.query, cardinality(pg_blocking_pids(a.pid)) > 0 as blocked from pg_stat_activity a
           where a.datname = current_database() and a.pid <> pg_backend_pid() and a.wait_event_type = 'Lock'`.execute(db)
        waitingQueries = waiting.rows.map((row) => row.query)
        blockedOnOwners = waiting.rows.filter((row) => row.blocked && row.query.includes('for share')).length
      } finally {
        await owners.release()
      }
      const [changed, readded] = await Promise.all([change.promise, readd.promise])
      expect(await deadlockCount()).toBe(deadlocksBefore)
      expect([readded.status, changed.status]).toEqual([409, 200])
      // 성질 — 대기자 가운데 토큰 행을 기다리는 것은 없다(옛 결함에서는 그 질의가 보인다).
      expect(waitingQueries.filter((query) => query.includes('api_tokens'))).toEqual([])
      // 카나리아 — 판이 섰다: 다시 넣기가 재확인의 멤버 행(`FOR SHARE`)에서 owner 행을 쥔 쪽에 막혀 줄 서 있다(`pg_blocking_pids`) — 이것이
      // «settled 가 false» 의 까닭이다. 안 서면 위 성질은 아무것도 안 잰 것이다.
      expect(blockedOnOwners).toBeGreaterThanOrEqual(1)
      expect(settled).toBe(false)
      expect(await roleOf(fx.projectId, fx.carol.user.id)).toBe('viewer')
    })
  }, 60_000)

  it('다시 넣기가 먼저 — 밥의 토큰 읽기가 다시 넣기를 안 기다린다 · 다시 넣기 409 · 교착 0', async () => {
    await withProxiedRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'editor')
      const deadlocksBefore = await deadlockCount()
      // 고친 판의 다시 넣기는 이 질의에 안 닿는다 — 붙잡기는 짧은 한도 뒤에 조용히 거둔다.
      const insert = ctx.proxy.holdQuery('insert into "project_members"', 1_500)
      const readd = invite(ctx, fx, fx.bob.user.email)
      let settled = false
      let read: Fired | undefined
      try {
        await Promise.race([insert.held.catch(() => undefined), readd.promise])
        read = track(
          ctx.app.inject({
            method: 'GET',
            url: `/api/projects/${fx.projectId}/pages/${fx.pageId}`,
            headers: { authorization: fx.bobToken },
          }),
        )
        settled = await settlesWithin(read, 1_000)
      } finally {
        insert.release()
      }
      const [readded, got] = await Promise.all([readd.promise, read.promise])
      expect(await deadlockCount()).toBe(deadlocksBefore)
      expect([readded.status, got.status]).toEqual([409, 200])
      expect(settled).toBe(true)
    })
  }, 60_000)

  it('없는 사람을 둘이 함께 넣으면 — 앞 넣기가 삽입 앞에 선 사이 뒤 넣기: 뒤 201 · 앞 409 · 뒤는 줄에 안 선다 · 교착 0', async () => {
    await withProxiedRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'editor')
      const dave = await signup(ctx)
      const deadlocksBefore = await deadlockCount()
      const insert = ctx.proxy.holdQuery('insert into "project_members"')
      const first = invite(ctx, fx, dave.user.email)
      let second: Fired | undefined
      let queued = true
      try {
        await insert.held
        second = invite(ctx, fx, dave.user.email)
        queued = !(await settlesWithin(second, 1_000))
      } finally {
        insert.release()
      }
      const [firstDone, secondDone] = await Promise.all([first.promise, second.promise])
      expect(await deadlockCount()).toBe(deadlocksBefore)
      expect(queued).toBe(false)
      expect([firstDone.status, secondDone.status]).toEqual([409, 201])
      expect(await roleOf(fx.projectId, dave.user.id)).toBe('editor')
    })
  }, 60_000)

  it('없는 사람을 둘이 함께 넣으면 — 앞 넣기가 삽입 뒤(재확인 앞)에 선 사이 뒤 넣기: 앞 201 · 뒤 409 · 뒤는 앞의 멤버 행 줄에 선다 · 교착 0', async () => {
    await withProxiedRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'editor')
      const dave = await signup(ctx)
      const deadlocksBefore = await deadlockCount()
      const recheck = ctx.proxy.holdQuery(MEMBER_SHARE)
      const first = invite(ctx, fx, dave.user.email)
      let second: Fired | undefined
      let queued = false
      try {
        await recheck.held
        second = invite(ctx, fx, dave.user.email)
        await settledOrQueued(second)
        queued = !second.done()
      } finally {
        recheck.release()
      }
      const [firstDone, secondDone] = await Promise.all([first.promise, second.promise])
      expect(await deadlockCount()).toBe(deadlocksBefore)
      expect(queued).toBe(true)
      expect([firstDone.status, secondDone.status]).toEqual([201, 409])
    })
  }, 60_000)
})

/**
 * **토큰으로 낸 멤버 쓰기 — 자격 행이 owner 행보다 먼저다**(`repos/members.ts`의 `OwnerRecheck` «잠금 순서»).
 *
 * 멤버 쓰기(역할 변경 · 제거)는 owner 행을 쥔다. 토큰 요청의 자격 재확인(토큰 행 `KEY SHARE`)을 그 **뒤에** 하면, 토큰 행을 owner
 * 행 앞에서 잡는 두 쓰기와 반대 순서가 된다 — 그 토큰의 주인을 빼는 멤버 제거(`lockMemberTokens`)와 프로젝트 삭제
 * (`lockProjectTokens`). 대조는 같은 쓰기를 세션으로 낸 판이다(세션 행은 두 쓰기가 안 잡는다 — 교착 0).
 *
 * | 변조 | 죽는 것 |
 * |---|---|
 * | 역할 변경의 자격 확인을 `lockOwnerIds` 뒤로 | «토큰으로 역할을 바꾸는 owner 를 그때 빼면» · «토큰으로 역할을 바꾸는 중에 프로젝트를 지우면» — 둘 다 교착 +1 |
 * | 제거가 요청의 토큰을 `lockMemberTokens`에 안 싣는다(자격은 따로 `KEY SHARE`) — 거기에 제거의 자격 확인을 `lockOwnerIds` 뒤로 옮겨도 같다 | «토큰으로 남을 빼는 중에 …» · «owner 둘이 토큰으로 서로를 빼면» — 둘 다 교착 +1 |
 * | 제거가 토큰을 지운 **뒤에** 자격을 본다 | «토큰으로 자기를 빼면» 혼자 — 제 토큰이 지워져 401 |
 *
 * 역할 변경의 두 판은 늘 함께 죽는다 — 역할 변경의 자격 자리 축은 앞의 것이 소유하고, 뒤의 것은
 * 삭제의 토큰 선잠금과 엇갈리는 판을 세우려고 둔다.
 *
 * 요청의 토큰을 첫 잠금에 싣는 축은 «owner 둘이 토큰으로 서로를 빼면»이 소유한다 — 프로젝트 삭제 없이 서고, 두 토큰의 id 를
 * 바꿔 세워도 그 변조에 교착 +1 이다. «토큰으로 남을 빼는 중에 …»는 삭제의 토큰 선잠금과 엇갈리는 판을 세우려고 두고, 삭제가
 * `lockProjectTokens`를 안 부르는 변조에도 죽는다(위 절의 표). 두 판을 가르는 변조는 없다. 첫 잠금의 `ORDER BY`를 떼면 새
 * 케이스가 60 초 멈춰 죽는데 교착이 아니다 — 질의 글자가 `MEMBER_TOKENS_LOCK`과 안 맞아 밥을 못 세운다.
 */
describe('토큰으로 낸 멤버 쓰기 — 자격 행이 owner 행보다 먼저다', () => {
  /**
   * 역할 변경을 **자기 토큰의 재확인 질의 앞에** 세운다 — 인증은 지났다(먼저 쏘면 인증의 `last_used_at` 갱신이 상대가 쥔 토큰
   * 행에 서서 재확인까지 못 간다 — 가드의 404 가 난다). 그 사이 상대(`rival`)를 쏘고, 상대가 끝나거나 줄에 서면 푼다. 자격이
   * 첫 잠금이면 역할 변경은 아무것도 안 쥔 채 서 있으므로 상대가 먼저 끝난다. owner 행 뒤라면 상대가 그 owner 행에 서고, 풀린
   * 역할 변경이 상대가 쥔 토큰 행에 서서 고리다.
   */
  async function roleChangeAgainst(ctx: ProxiedRealApi, fx: Awaited<ReturnType<typeof tokenFixture>>, rival: () => Fired) {
    const recheck = ctx.proxy.holdQuery(TOKEN_RECHECK)
    let change: Fired | undefined
    let other: Fired | undefined
    try {
      change = track(
        ctx.app.inject({
          method: 'PATCH',
          url: `/api/projects/${fx.projectId}/members/${fx.carol.user.id}`,
          headers: { authorization: fx.bobToken },
          payload: { role: 'viewer' },
        }),
      )
      await recheck.held
      other = rival()
      await settledOrQueued(other)
    } finally {
      recheck.release()
    }
    const [changed, rivalled] = await Promise.all([change.promise, other.promise])
    return { changed, rivalled }
  }

  it('토큰으로 역할을 바꾸는 owner 를 그때 빼면: 교착 0 · 제거 204 · 역할 변경 401', async () => {
    await withProxiedRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'owner')
      const deadlocksBefore = await deadlockCount()
      const { changed, rivalled: removed } = await roleChangeAgainst(ctx, fx, () =>
        track(
          ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}/members/${fx.bob.user.id}`, cookies: fx.alice.cookie }),
        ),
      )

      expect(await deadlockCount()).toBe(deadlocksBefore)
      expect(removed.status, removed.body).toBe(204)
      // 밥의 토큰은 제거와 함께 지워졌다 — 자격이 죽었다.
      expect(changed.status, changed.body).toBe(401)
      expect(await roleOf(fx.projectId, fx.carol.user.id)).toBe('editor')
    })
  }, 60_000)

  it('토큰으로 역할을 바꾸는 중에 프로젝트를 지우면: 교착 0 · 삭제 204 · 역할 변경 401', async () => {
    await withProxiedRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'owner')
      const deadlocksBefore = await deadlockCount()
      const { changed, rivalled: deleted } = await roleChangeAgainst(ctx, fx, () =>
        track(ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}`, cookies: fx.alice.cookie })),
      )

      expect(await deadlockCount()).toBe(deadlocksBefore)
      expect(deleted.status, deleted.body).toBe(204)
      // 토큰은 삭제의 CASCADE 로 사라졌다 — 자격이 죽었다.
      expect(changed.status, changed.body).toBe(401)
    })
  }, 60_000)

  it('토큰으로 남을 빼는 중에 프로젝트를 지우면(요청의 토큰 id 가 더 작은 판): 교착 0', async () => {
    await withProxiedRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'owner')
      const carolToken = await ctx.app.inject({
        method: 'POST',
        url: `/api/projects/${fx.projectId}/tokens`,
        cookies: fx.carol.cookie,
        payload: { name: '캐럴 토큰' },
      })
      expect(carolToken.statusCode, carolToken.body).toBe(201)
      // 삭제는 토큰 행을 id 순으로 잡는다. 밥(요청)의 토큰이 캐럴(빠지는 사람)의 것보다 앞이어야 삭제가 밥의 것을 쥔 채 캐럴의
      // 것에 선다 — 반대 순서면 삭제가 첫 행에서 아무것도 안 쥐고 서서 어느 판이든 고리가 없다.
      await setTokenId(fx.projectId, fx.bob.user.id, '첫 토큰', '00000000-0000-4000-8000-000000000001')
      await setTokenId(fx.projectId, fx.carol.user.id, '캐럴 토큰', 'ffffffff-ffff-4fff-bfff-fffffffffff1')
      const deadlocksBefore = await deadlockCount()
      // 제거를 자기 토큰의 재확인 앞에 세운다.
      const recheck = ctx.proxy.holdQuery(TOKEN_RECHECK)
      let removal: Fired | undefined
      let deletion: Fired | undefined
      try {
        removal = track(
          ctx.app.inject({
            method: 'DELETE',
            url: `/api/projects/${fx.projectId}/members/${fx.carol.user.id}`,
            headers: { authorization: fx.bobToken },
          }),
        )
        await recheck.held
        deletion = track(ctx.app.inject({ method: 'DELETE', url: `/api/projects/${fx.projectId}`, cookies: fx.alice.cookie }))
        await waitForLockWaiter(1)
      } finally {
        recheck.release()
      }
      const [removed, deleted] = await Promise.all([removal.promise, deletion.promise])

      expect(await deadlockCount()).toBe(deadlocksBefore)
      expect(removed.status, removed.body).toBe(204)
      expect(deleted.status, deleted.body).toBe(204)
    })
  }, 60_000)

  it('owner 둘이 토큰으로 서로를 빼면: 교착 0 · 먼저 잡은 쪽 204 · 다른 쪽 401', async () => {
    await withProxiedRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'owner')
      const issued = await ctx.app.inject({
        method: 'POST',
        url: `/api/projects/${fx.projectId}/tokens`,
        cookies: fx.alice.cookie,
        payload: { name: '앨리스 토큰' },
      })
      expect(issued.statusCode, issued.body).toBe(201)
      const aliceToken = `Bearer ${(issued.json() as { value: string }).value}`
      await setTokenId(fx.projectId, fx.alice.user.id, '앨리스 토큰', '00000000-0000-4000-8000-000000000001')
      await setTokenId(fx.projectId, fx.bob.user.id, '첫 토큰', 'ffffffff-ffff-4fff-bfff-fffffffffff1')
      const deadlocksBefore = await deadlockCount()
      // 밥의 제거를 첫 잠금(`lockMemberTokens`) 앞에 세운다 — 인증은 지났고 아무것도 안 쥐었다. 그 사이 앨리스의 제거가 첫 잠금을
      // 지나 자기 토큰의 재확인 앞에 선다. 밥을 풀면 밥은 앨리스가 쥔 토큰 행에 선다. 요청의 토큰이 첫 잠금에 없으면 밥은 앨리스
      // 토큰을 먼저 쥐고 제 토큰의 `KEY SHARE`에서 서고, 풀린 앨리스는 제 토큰의 `KEY SHARE`에서 밥에게 서서 고리다.
      const bobLock = ctx.proxy.holdQuery(MEMBER_TOKENS_LOCK)
      let bobRemoval: Fired | undefined
      let aliceRemoval: Fired | undefined
      let aliceRecheck: { held: Promise<void>; release: () => void } | undefined
      try {
        bobRemoval = track(
          ctx.app.inject({
            method: 'DELETE',
            url: `/api/projects/${fx.projectId}/members/${fx.alice.user.id}`,
            headers: { authorization: fx.bobToken },
          }),
        )
        await bobLock.held
        aliceRecheck = ctx.proxy.holdQuery(TOKEN_RECHECK)
        aliceRemoval = track(
          ctx.app.inject({
            method: 'DELETE',
            url: `/api/projects/${fx.projectId}/members/${fx.bob.user.id}`,
            headers: { authorization: aliceToken },
          }),
        )
        await aliceRecheck.held
        bobLock.release()
        await waitForLockWaiter(1)
      } finally {
        bobLock.release()
        aliceRecheck?.release()
      }
      const [aliceRemoved, bobRemoved] = await Promise.all([aliceRemoval.promise, bobRemoval.promise])

      expect(await deadlockCount()).toBe(deadlocksBefore)
      expect(aliceRemoved.status, aliceRemoved.body).toBe(204)
      // 밥의 토큰은 앨리스의 제거와 함께 지워졌다 — 자격이 죽었다.
      expect(bobRemoved.status, bobRemoved.body).toBe(401)
      expect(await roleOf(fx.projectId, fx.alice.user.id)).toBe('owner')
      expect(await roleOf(fx.projectId, fx.bob.user.id)).toBeNull()
    })
  }, 60_000)

  it('토큰으로 자기를 빼면 204 — 그 토큰까지 지워진다', async () => {
    await withRealApi(async (ctx) => {
      const fx = await tokenFixture(ctx, 'owner')
      const left = await ctx.app.inject({
        method: 'DELETE',
        url: `/api/projects/${fx.projectId}/members/${fx.bob.user.id}`,
        headers: { authorization: fx.bobToken },
      })

      expect(left.statusCode, left.body).toBe(204)
      expect(await roleOf(fx.projectId, fx.bob.user.id)).toBeNull()
      const rows = await db
        .selectFrom('api_tokens')
        .select('id')
        .where('project_id', '=', fx.projectId)
        .where('user_id', '=', fx.bob.user.id)
        .execute()
      expect(rows).toHaveLength(0)
    })
  }, 60_000)
})

/**
 * # 프로젝트 잠금 뒤에 서는 쓰기 — 커밋 순간의 권한
 *
 * 위 표는 **페이지 행**에 서는 쓰기다. 페이지 행을 안 잡는 쓰기도 프로젝트를 통째로 쥐는 트랜잭션 뒤에 선다 — 복원
 * (`lockProjectForRestore` — 프로젝트 행 `FOR UPDATE` + 메뉴 · 페이지 · 레이아웃 · 코멘트 행)과 트리 쓰기의 첫 잠금
 * (`lockProjectTree` — 프로젝트 행 `FOR NO KEY UPDATE`)이다. 이 절이 그 둘을 **진짜 잠금 함수로** 쥔 채 같은 판을 잰다.
 *
 * **어디에 서나 — 잰 값**(잠금을 쥔 채 쏘아 700ms 창 · 아래 `NOT_LOCKED`의 판정과 같은 판):
 *
 * | 쓰기 | 복원 잠금 뒤에 서는 자리 | 트리 잠금 뒤에 |
 * |---|---|---|
 * | 메뉴 생성 · 자리 옮기기 · 삭제 · 페이지 생성 · 자리 옮기기 · 삭제 · 가져오기 | 자기의 `lockProjectTree`(프로젝트 행) | 선다 |
 * | 프로젝트 수정 | `UPDATE projects`(프로젝트 행) | 선다 |
 * | 복원 · 프로젝트 삭제 | 자기의 `lockProjectRow`(프로젝트 행 `FOR UPDATE`) | 선다 |
 * | 스냅샷 · 초대 · 모듈 · 토큰 생성 · 표시 옵션 저장 | 자기의 `lockProjectShared`(`INSERT`의 FK 가 부모 행에 거는 `KEY SHARE`와 모드는 같다 — 먼저 잡아 두면 삭제 뒤에 깰 때 500 이 아니라 404 다) | 안 선다(`KEY SHARE`는 `NO KEY UPDATE`와 안 부딪힌다) |
 * | 코멘트 수정 | 자기의 `lockProjectShared`(프로젝트 행 `KEY SHARE` — 자기 행(코멘트)보다 먼저) | 안 선다 |
 * | 코멘트 삭제 | 자기의 `lockProjectForBurial`(프로젝트 행 `KEY SHARE`) | 안 선다 |
 *
 * 프로젝트 삭제의 앞 잠금(`lockProjectRow` + `lockProjectPages`)은 복원 잠금의 부분이라 따로 세지 않는다 — 그 뒤에 서는
 * 쓰기는 전부 위 «복원» 열에 있다.
 *
 * **재확인이 없으면** 메뉴 생성 · 삭제 · 페이지 생성 · 가져오기 · 프로젝트 수정(두 잠금 모두) · 스냅샷 · 초대 ·
 * 모듈 · 토큰 생성 · 코멘트 수정이 강등 **뒤에** 옛 권한으로 커밋한다(201 · 200 · 204 — 토큰은 멤버에서 빠진 뒤
 * 원문까지 내준다). 메뉴 · 페이지 자리 옮기기 · 페이지 · 코멘트 삭제 · 복원 · 프로젝트 삭제의 재확인 축은 위 `PROBES` 와
 * `menu-title-conflict.test.ts`가 소유하고, 이 표는 «프로젝트 잠금 뒤에서도 선다»를 센다.
 *
 * **재확인 자리는 쓰기 뒤 · 같은 트랜잭션 안이다** — 기다림은 쓰는 문장에서 난다(트리 첫 잠금 · `UPDATE projects`). 프로젝트
 * 행을 `KEY SHARE`로 먼저 잡는 자리(`repos/projects.ts`의 `lockProjectShared` — 코멘트 수정 · FK 삽입 넷)도 FK 삽입은
 * 재확인이 쓰기 뒤다. **코멘트 수정만은 재확인이 `UPDATE` 앞이다** — 프로젝트 행 → 페이지 행(`repos/pages.ts`의 `lockPageShared`) →
 * 재확인 → 코멘트 행. 그 까닭은 «잠금 순서» 절의 F3 · F3′.
 */
type ProjectHolder = 'restore' | 'tree'

/** 쥐는 자 — 잠금 SQL 을 베끼지 않고 프로덕션 함수를 부른다. */

const PROJECT_HOLDERS: Record<ProjectHolder, { label: string; take: (trx: DbHandle, fx: ProjectFx) => Promise<void> }> = {
  restore: { label: '복원 잠금', take: (trx, fx) => lockProjectForRestore(trx, fx.projectId) },
  tree: { label: '트리 잠금', take: (trx, fx) => lockProjectTree(trx, fx.projectId) },
}

interface ProjectFx extends Fx {
  /** 아무것도 안 매인 메뉴 — 지울 수 있다. 메뉴의 둘째 형제다. */
  spareMenuId: string
  /** 계정은 있고 멤버는 아닌 사람 — 초대한다. */
  inviteeEmail: string
}

async function projectFixture(ctx: RealApiContext, bobRole: BobRole): Promise<ProjectFx> {
  const fx = await fixture(ctx, bobRole)
  const spareMenu = await createMenuNode(ctx, fx.alice.cookie, fx.projectId, { title: '지울 메뉴' })
  const invitee = await signup(ctx)
  // 공통코드 쓰기의 판 — 그룹 `KIND` 하나 · 항목 `A` 하나(고치고 지울 것).
  for (const [url, payload] of [
    ['', { key: 'KIND', name: '구분' }],
    ['/KIND/items', { value: 'A', name: '가' }],
  ] as const) {
    const made = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${fx.projectId}/codes${url}`,
      cookies: fx.alice.cookie,
      payload,
    })
    if (made.statusCode !== 201) throw new Error(`공통코드 픽스처 실패: ${made.body}`)
  }
  return {
    ...fx,
    spareMenuId: spareMenu.id,
    inviteeEmail: invitee.user.email,
  }
}

interface ProjectProbe {
  /** 등록된 라우트의 키 — 아래 «분모» 절과 맞댄다. */
  route: string
  label: string
  bobRole: BobRole
  /** 강등의 모양. 가드가 `viewer`인 라우트(토큰 발급)는 한 단계 내릴 자리가 없어 멤버에서 뺀다 — 404 다. */
  demotion: Demotion
  /** 이 쓰기가 서는 잠금 — 재서 고른 것이다(위 표). 판마다 «잠금에 섰다»를 다시 단언한다. */
  holders: readonly ProjectHolder[]
  fire: (ctx: RealApiContext, fx: ProjectFx) => Fired
  okStatus: number
}

const IMPORT_FILE = {
  wireboundVersion: '1',
  page: { title: '밥이 가져온 페이지' },
  schema: { version: 5, root: { id: 'n_root', type: 'Page', children: [] } },
  comments: [],
}

/**
 * 공통코드 쓰기 여섯 — «프로젝트 행 `FOR NO KEY UPDATE`(`lockProjectTree`) → 코드 행 → 재확인»(`routes/codes.ts` 머리말). 메뉴 쓰기와 같은 첫 잠금이라
 * 복원 · 트리 잠금 둘 다 뒤에 선다.
 */
const CODE_PROBES: ProjectProbe[] = (
  [
    ['POST /api/projects/:projectId/codes', '공통코드 그룹 만들기', 'POST', '', { key: 'NEW', name: '새 그룹' }, 201],
    ['PATCH /api/projects/:projectId/codes/:key', '공통코드 그룹 고치기', 'PATCH', '/KIND', { name: '밥의 이름' }, 200],
    ['DELETE /api/projects/:projectId/codes/:key', '공통코드 그룹 지우기', 'DELETE', '/KIND', undefined, 204],
    ['POST /api/projects/:projectId/codes/:key/items', '공통코드 항목 만들기', 'POST', '/KIND/items', { value: 'B', name: '나' }, 201],
    ['PATCH /api/projects/:projectId/codes/:key/items/:value', '공통코드 항목 고치기', 'PATCH', '/KIND/items/A', { active: false }, 200],
    ['DELETE /api/projects/:projectId/codes/:key/items/:value', '공통코드 항목 지우기', 'DELETE', '/KIND/items/A', undefined, 204],
  ] as const
).map(([route, label, method, path, payload, okStatus]) => ({
  route,
  label,
  bobRole: 'editor' as const,
  demotion: 'role' as const,
  holders: ['restore', 'tree'] as const,
  fire: (ctx: RealApiContext, fx: ProjectFx) =>
    fireRest(ctx, fx, method, `/api/projects/${fx.projectId}/codes${path}`, payload === undefined ? undefined : { ...payload }),
  okStatus,
}))

const PROJECT_PROBES: ProjectProbe[] = [
  ...CODE_PROBES,
  {
    route: 'POST /api/projects/:projectId/menu',
    label: '메뉴 생성',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/menu`, { title: '밥의 메뉴' }),
    okStatus: 201,
  },
  {
    route: 'PATCH /api/projects/:projectId/menu/:nodeId',
    label: '메뉴 자리 옮기기',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'PATCH', `/api/projects/${fx.projectId}/menu/${fx.spareMenuId}`, { sortOrder: 0 }),
    okStatus: 200,
  },
  {
    route: 'DELETE /api/projects/:projectId/menu/:nodeId',
    label: '메뉴 삭제',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'DELETE', `/api/projects/${fx.projectId}/menu/${fx.spareMenuId}`),
    okStatus: 204,
  },
  {
    route: 'DELETE /api/projects/:projectId/menu/:nodeId',
    label: '메뉴 연쇄 삭제',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) =>
      fireRest(ctx, fx, 'DELETE', `/api/projects/${fx.projectId}/menu/${fx.spareMenuId}`, {
        cascade: true,
        expect: { menuIds: [], pageIds: [] },
      }),
    okStatus: 200,
  },
  {
    route: 'POST /api/projects/:projectId/pages',
    label: '페이지 생성',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/pages`, { menuNodeId: fx.menuId, title: '밥의 페이지' }),
    okStatus: 201,
  },
  {
    route: 'PATCH /api/projects/:projectId/pages/:pageId',
    label: '페이지 자리 옮기기',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'PATCH', `/api/projects/${fx.projectId}/pages/${fx.sparePageId}`, { sortOrder: 0 }),
    okStatus: 200,
  },
  {
    route: 'DELETE /api/projects/:projectId/pages/:pageId',
    label: '페이지 삭제',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'DELETE', `/api/projects/${fx.projectId}/pages/${fx.sparePageId}`),
    okStatus: 204,
  },
  {
    route: 'POST /api/projects/:projectId/pages/import',
    label: '페이지 가져오기',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) =>
      fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/pages/import`, { menuNodeId: fx.menuId, file: IMPORT_FILE }),
    okStatus: 201,
  },
  {
    route: 'PATCH /api/projects/:projectId',
    label: '프로젝트 수정',
    bobRole: 'owner',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'PATCH', `/api/projects/${fx.projectId}`, { name: '밥이 바꾼 이름' }),
    okStatus: 200,
  },
  {
    route: 'PUT /api/projects/:projectId/theme',
    label: '테마 바인딩 저장',
    bobRole: 'owner',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) =>
      fireRest(ctx, fx, 'PUT', `/api/projects/${fx.projectId}/theme`, {
        themeId: 'system-admin',
        version: SYSTEM_ADMIN.version,
        tokens: { [SYSTEM_ADMIN.color.key]: '#123456' },
        rev: 0,
      }),
    okStatus: 200,
  },
  {
    route: 'POST /api/projects/:projectId/snapshots',
    label: '스냅샷 생성',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/snapshots`, { tag: '밥의 스냅샷' }),
    okStatus: 201,
  },
  {
    route: 'POST /api/projects/:projectId/members',
    label: '멤버 초대',
    bobRole: 'owner',
    demotion: 'role',
    holders: ['restore'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/members`, { email: fx.inviteeEmail, role: 'viewer' }),
    okStatus: 201,
  },
  {
    route: 'POST /api/projects/:projectId/modules',
    label: '모듈 저장',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore'],
    fire: (ctx, fx) =>
      fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/modules`, {
        name: '밥의 모듈',
        nodes: [{ id: 'm_a', type: 'Button', props: { label: '저장' } }],
      }),
    okStatus: 201,
  },
  {
    // 그림 올리기 — 프로젝트 행 `KEY SHARE` → 덩이 → 한도 자물쇠 → 소유 행 → 재확인(`repos/assets.ts` 머리말 «잠금»). 본문은 그림 바이트다.
    route: 'POST /api/projects/:projectId/assets',
    label: '그림 올리기',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore'],
    fire: (ctx, fx) =>
      fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/assets`, png(2, 2, 93) as unknown as Record<string, unknown>),
    okStatus: 201,
  },
  {
    // 그림 가져오기 — 같은 차례(출처가 개인 몫이면 출처 프로젝트 잠금이 없다).
    route: 'POST /api/projects/:projectId/assets/claim',
    label: '그림 가져오기',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore'],
    // 밥의 개인 몫에 그림 하나를 먼저 넣는다(행 — 개인 몫은 프로젝트 잠금에 안 선다) — 옮길 것이 있어야 «상태가 바뀐다» 를 잰다.
    fire: (ctx, fx) => {
      const bytes = png(2, 2, 94)
      const id = sha256(bytes)
      return track(
        (async () => {
          await db
            .insertInto('asset_blobs')
            .values({ org_id: DEFAULT_ORG_ID, sha256: id, bytes, mime: 'image/png', size: bytes.length, width: 2, height: 2 })
            .onConflict((oc) => oc.doNothing())
            .execute()
          await db
            .insertInto('personal_assets')
            .values({ org_id: DEFAULT_ORG_ID, owner_id: fx.bob.user.id, sha256: id, name: '밥의 그림.png' })
            .onConflict((oc) => oc.doNothing())
            .execute()
          return ctx.app.inject({
            method: 'POST',
            url: `/api/projects/${fx.projectId}/assets/claim`,
            cookies: fx.bob.cookie,
            payload: { ids: [id], from: { personal: true } },
          })
        })(),
      )
    },
    okStatus: 200,
  },
  {
    route: 'POST /api/projects/:projectId/tokens',
    label: 'API 토큰 발급 (가드가 viewer — 멤버에서 뺀다)',
    bobRole: 'editor',
    demotion: 'member',
    holders: ['restore'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/tokens`, { name: '밥의 토큰' }),
    okStatus: 201,
  },
  {
    // 표시 옵션 — 프로젝트 행 `KEY SHARE` → 자기 행 upsert → 재확인(`routes/view-prefs.ts`). 토큰 발급과 같은 차례 · 같은 가드(viewer).
    route: 'PUT /api/projects/:projectId/view-prefs',
    label: '표시 옵션 저장 (가드가 viewer — 멤버에서 뺀다)',
    bobRole: 'editor',
    demotion: 'member',
    holders: ['restore'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'PUT', `/api/projects/${fx.projectId}/view-prefs`, { hiddenRegions: ['subpage.gnb'] }),
    okStatus: 200,
  },
  {
    route: 'PATCH /api/projects/:projectId/pages/:pageId/comments/:commentId',
    label: '코멘트 수정',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore'],
    fire: (ctx, fx) =>
      fireRest(ctx, fx, 'PATCH', `/api/projects/${fx.projectId}/pages/${fx.pageId}/comments/${fx.bobCommentId}`, {
        body: '밥이 고친 말',
      }),
    okStatus: 200,
  },
  {
    route: 'DELETE /api/projects/:projectId/pages/:pageId/comments/:commentId',
    label: '코멘트 삭제',
    bobRole: 'editor',
    demotion: 'role',
    holders: ['restore'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'DELETE', `/api/projects/${fx.projectId}/pages/${fx.pageId}/comments/${fx.bobCommentId}`),
    okStatus: 200,
  },
  {
    route: 'POST /api/projects/:projectId/snapshots/:snapshotId/restore',
    label: '스냅샷 복원',
    bobRole: 'owner',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'POST', `/api/projects/${fx.projectId}/snapshots/${fx.snapshotId}/restore`),
    okStatus: 200,
  },
  {
    route: 'DELETE /api/projects/:projectId',
    label: '프로젝트 삭제',
    bobRole: 'owner',
    demotion: 'role',
    holders: ['restore', 'tree'],
    fire: (ctx, fx) => fireRest(ctx, fx, 'DELETE', `/api/projects/${fx.projectId}`),
    okStatus: 204,
  },
]

/** 프로젝트 잠금을 쥔 채 `heldWrite` — 그 사이 교착이 났는지도 센다(`pg_stat_database.deadlocks`). */
async function runProjectHeld(ctx: RealApiContext, probe: ProjectProbe, holder: ProjectHolder, kind: Demotion | null) {
  const fx = await projectFixture(ctx, probe.bobRole)
  const before = await projectState(fx)
  const deadlocksBefore = await deadlockCount()
  const lock = queueLock((trx) => PROJECT_HOLDERS[holder].take(trx, fx))
  const outcome = await heldWrite(ctx, fx, probe.label, probe.bobRole, lock, async () => probe.fire(ctx, fx), kind)
  const after = await projectState(fx)
  return { ...outcome, before, after, deadlocks: (await deadlockCount()) - deadlocksBefore }
}

describe('프로젝트 잠금에 쥐인 쓰기 — 커밋 순간의 권한으로 판정한다', () => {
  for (const probe of PROJECT_PROBES) {
    for (const holder of probe.holders) {
      const held = PROJECT_HOLDERS[holder].label
      describe(`${probe.route} — ${probe.label} · ${held}`, () => {
        it(`대조 — 강등이 없으면 ${held}이 풀린 뒤 커밋되고 상태가 바뀐다`, async () => {
          await withRealApi(async (ctx) => {
            const outcome = await runProjectHeld(ctx, probe, holder, null)
            expect(outcome.status, outcome.body).toBe(probe.okStatus)
            expect(outcome.after).not.toEqual(outcome.before)
            expect(outcome.deadlocks).toBe(0)
          })
        }, 60_000)

        it(`${held}에 쥐인 채 강등되면 풀린 뒤 ${REFUSED[probe.demotion]} — 프로젝트의 행이 하나도 안 바뀐다 · 교착 0`, async () => {
          await withRealApi(async (ctx) => {
            const outcome = await runProjectHeld(ctx, probe, holder, probe.demotion)
            expect(outcome.demotedWhileHeld, '강등이 쓰기의 잠금 대기에 막혔다').toBe(true)
            expect(outcome.status, outcome.body).toBe(REFUSED[probe.demotion])
            expect(outcome.after).toEqual(outcome.before)
            expect(outcome.deadlocks).toBe(0)
          })
        }, 60_000)
      })
    }
  }
})

/**
 * # 분모 — 등록된 쓰기를 빠짐없이 가른다
 *
 * **세는 것은 Fastify 가 등록한 라우트의 값이다** — `buildApp`의 `onRoute` 이음매(`pre-guard-hook-census.test.ts`가
 * 쓰는 것과 같다). 소스 글자를 정규식(`app.post('…', { preHandler: projectGuard(`)으로 세면
 * `preHandler: [projectGuard('editor')]`(배열)로 적은 새 쓰기 라우트를 조용히 못 본다 — api 전량이 통과하는 채로 그
 * 라우트가 강등 뒤에 뷰어 이름으로 커밋한다. 값으로 세면 옵션을 어떤 글꼴로 적든(배열 · `app.route({…})` ·
 * 옵션 순서 · 하위 디렉터리) 등록되는 한 분모에 든다.
 *
 * **단위는 `GET`·`HEAD`가 아닌 라우트 전부다** — 가드가 걸렸는지로 거르지 않는다(`projectGuard(…)`는 부를 때마다
 * 새 클로저라 값으로 알아볼 수 없다 · 거르지 않으면 알아볼 필요도 없다). 그래서 프로젝트 밖의 쓰기(로그인 · 로그아웃 ·
 * 프로젝트 생성)도 아래 목록에 있다.
 *
 * **WS 는 프레임 종류다** — `ws/protocol.ts`의 `MIN_ROLE_FOR_FRAME`의 키. 그 표는 `Record<ClientFrame['type'], …>`라
 * 프레임을 하나 더하면 거기서 컴파일이 막히고, 표에 더하면 이 절이 죽는다.
 *
 * 그 전부가 위 두 표 — `PROBES`(페이지 잠금에 선다) · `PROJECT_PROBES`(프로젝트 잠금에 선다) — 중 하나 이상, 또는 아래 목록
 * (어느 잠금에도 안 선다) 중 **정확히 한쪽**에 있어야 한다. 새 쓰기는 이 절을 먼저 죽이고, 사람이 어느 쪽인지 판정한다.
 *
 * **아래 목록의 판정은 잰 값이다** — 쓰기 라우트 전부를 페이지 행(`lockPageForEdit`)과 복원 잠금
 * (`lockProjectForRestore`) · 트리 잠금(`lockProjectTree`) · 프로젝트 삭제의 앞 잠금(`lockProjectRow` + `lockProjectPages`)
 * 아래에서 쏘아 700ms 창. WS 셋은 코드로 판정한다 — 핸들러가 동기라 DB 잠금을 기다릴 자리가 없다. **이 파일은
 * 목록을 다시 재지 않는다** — 목록에 넣는 사람이 잰다.
 *
 * **잴 때는 쥔 자의 쓰기까지 쥔다 — 잠금 함수만으로는 모자란다**(쥔 자의 쓰기가 거는 잠금이 빠진다). 재는 판(700ms 창):
 * 진짜 복원(`restoreSnapshot` — 메뉴 · 제목 · 코멘트를 실제로 쓴다) · 진짜 트리 쓰기(`deletePage` — 코멘트 달린 페이지 + `insertMenuNode`) · 진짜 프로젝트
 * 삭제(`deleteProject`까지 — CASCADE)를 커밋 전에 쥔다. 복원 · 트리 뒤에서 아래 목록은 **전부 안 선다.** 프로젝트 삭제
 * 뒤에서는 멤버 수정 · 삭제 · 모듈 이름 · 삭제 · 토큰 삭제가 **선다**(CASCADE 가 그 행을 쥔다) — 풀리면 행이 없어 **404 · 아무것도 커밋 안 됨**이라 권한 판정의 자리가 아니다(그
 * 사이의 강등도 같은 멤버 행에서 선다). «쓰이는 대상»의 판은 없다 — 멤버 · 모듈 · 토큰 행은 어느 FK 도 가리키지 않는다.
 *
 * **못 재는 것**: 플러그인의 `addHook`으로 단 훅이 잠금에 서는 쓰기 — 라우트가 아니라 분모에 안 든다(지금은 없다 ·
 * `pre-guard-hook-census.test.ts`의 «못 재는 것»과 같은 부류). 라우트 **밖**의 쓰기 경로(예: 서버가 스스로 도는 작업)도
 * 같다. 그리고 **이 두 부류가 아닌 줄** — 아래 목록의 멤버 수정 · 삭제는 프로젝트 잠금에는 안 서지만 다른 owner 의 역할
 * 변경(`repos/members.ts`의 `lockOwnerIds` — owner 행 `FOR UPDATE`)에는 선다. 그 판은 이 파일이 안 잰다.
 */
const NOT_LOCKED: Record<string, string> = {
  'POST /api/auth/login': '프로젝트 밖 — 세션 행만 쓴다',
  'POST /api/auth/logout': '프로젝트 밖 — 세션 행만 지운다',
  'POST /api/auth/password':
    '프로젝트 밖 — 사용자 행의 `password_hash` 를 고치고(`NO KEY UPDATE` — FK 의 `KEY SHARE` 와 안 부딪힌다) 같은 사람의 다른 세션 행을 지운다. 페이지 · 복원 · 트리 · 프로젝트 삭제(CASCADE) 뒤에서 안 선다. 같은 사람의 다른 세션이 낸 쓰기가 재확인(`KEY SHARE`)부터 커밋까지 그 세션 행을 쥔 동안은 선다 — 그 쓰기의 커밋까지다',
  'POST /api/projects': '새 프로젝트 — 남이 쥘 수 있는 행이 아직 없다',
  'PATCH /api/projects/:projectId/members/:userId':
    '멤버 행 — FK 열을 안 바꾸는 UPDATE 는 프로젝트 행을 안 잡고, 그 행을 가리키는 FK 가 없다(프로젝트 삭제 뒤에는 서지만 404)',
  'DELETE /api/projects/:projectId/members/:userId':
    '멤버 행 — 자식 행 삭제는 부모 행을 안 잡고, 그 행을 가리키는 FK 가 없다(프로젝트 삭제 뒤에는 서지만 404)',
  'PATCH /api/projects/:projectId/modules/:moduleId':
    '모듈 행 — FK 열을 안 바꾸는 UPDATE 는 프로젝트 행을 안 잡고, 그 행을 가리키는 FK 가 없다(프로젝트 삭제가 CASCADE 전에 쥔 모듈 행에는 서지만 404 — «E15»). 가드와 커밋 사이는 재확인한다 — 위 «모듈 삭제 · 이름 바꾸기 — 가드와 커밋 사이»',
  'DELETE /api/projects/:projectId/modules/:moduleId':
    '모듈 행 — 자식 행 삭제는 부모 행을 안 잡고, 그 행을 가리키는 FK 가 없다(프로젝트 삭제가 CASCADE 전에 쥔 모듈 행에는 서지만 404 — «E15»). 가드와 커밋 사이는 재확인한다 — 위 «모듈 삭제 · 이름 바꾸기 — 가드와 커밋 사이»',
  'DELETE /api/projects/:projectId/tokens/:tokenId':
    '토큰 행 — 자식 행 삭제는 부모 행을 안 잡고, 그 행을 가리키는 FK 가 없다(프로젝트 삭제가 CASCADE 전에 쥔 토큰 행에는 서지만 404 — `lockProjectTokens`). 재확인하지 않는다 — 지우는 것은 자기 토큰뿐(`deleteApiToken`의 `user_id`)이고 권한을 줄이는 쓰기다. 걸면 강등 · 로그아웃 직후의 폐기가 롤백돼 거두려던 자격이 남는다',
  'DELETE /api/auth/tokens/:tokenId':
    '토큰 행 하나 — 위 줄과 같다(프로젝트를 안 보고 `user_id`로만 거른다 — `deleteUserToken`). 재확인하지 않는다(같은 까닭)',
  'DELETE /api/auth/tokens':
    '내 토큰 행 전부를 id 순으로 — 토큰 행 밖을 안 잡는다(`deleteAllUserTokens`). 프로젝트 삭제 · 멤버 제거가 쥔 토큰 행에는 서고(`my-tokens-lock.test.ts`), 재확인하지 않는다(같은 까닭)',
  'POST /api/me/modules':
    '프로젝트 밖 — `personal_modules` 행 하나를 넣는다(FK 가 소유자 사용자 행에 `KEY SHARE` — 비밀번호 바꾸기의 `NO KEY UPDATE` 와 안 부딪힌다). 프로젝트 행을 안 잡고 프로젝트 삭제의 CASCADE 가 이 표에 안 닿는다 — `personal-modules.test.ts` «프로젝트 삭제를 쥔 동안». 재확인하지 않는다 — 프로젝트 권한이 판정에 없고 쓰이는 것은 그 사람 자신의 행뿐이다',
  'PATCH /api/me/modules/:moduleId':
    '프로젝트 밖 — 제 `personal_modules` 행 하나의 이름만(`owner_id` 로 거른다). 그 행을 가리키는 FK 가 없다. 프로젝트 삭제 뒤에서 안 선다(위 줄의 케이스). 재확인하지 않는다(같은 까닭)',
  'DELETE /api/me/modules/:moduleId':
    '프로젝트 밖 — 제 `personal_modules` 행 하나를 지운다. 그 행을 가리키는 FK 가 없다. 프로젝트 삭제 뒤에서 안 선다(위 줄의 케이스). 재확인하지 않는다(같은 까닭)',
  'POST /api/me/assets/claim':
    '프로젝트 권한의 쓰기가 아니다 — 개인 몫에 `personal_assets` 행을 넣는다(대상 프로젝트가 없다). 출처 프로젝트 행을 `KEY SHARE` 로 먼저 잡아 그 프로젝트의 복원 · 삭제 뒤에서는 선다 — 출처의 삭제와 덩이를 다른 차례로 잡지 않게(`0030-assets` 머리말 «①»). 출처의 멤버인지는 그 잠금 뒤 새 문장에서 읽는다(기다리는 사이 빠졌으면 `not-readable`) — 재확인 대신이다',
  'POST /api/admin/theme-packages':
    '프로젝트 밖 — `theme_packages` 행 하나를 넣는다(FK 가 올린 사람의 사용자 행에 `KEY SHARE`). 프로젝트 행을 안 잡는다. 커밋 직전에 자격 · 관리자 표시를 다시 본다 — `admin-themes.test.ts` «강등과 겹친 업로드»',
  'PATCH /api/admin/theme-packages/:themeId/:version':
    '프로젝트 밖 — `theme_packages` 행 하나의 `hidden_at` 만 고친다. 그 행을 가리키는 프로젝트의 FK 는 키를 안 바꾸는 UPDATE 에 안 선다. 커밋 직전에 자격 · 관리자 표시를 다시 본다(업로드와 같은 `recheckInstanceAdmin`)',
  'POST /api/auth/invites/:token/signup':
    '프로젝트 밖 — 초대 행 하나를 `FOR UPDATE` 로 잡고 사용자 · 기록 · 세션 행을 넣는다(`repos/invites.ts` 머리말 «잠금»). 프로젝트 행 · 페이지 행을 안 잡는다',
  'POST /api/auth/resets/:token':
    '프로젝트 밖 — 대상의 사용자 행(`NO KEY UPDATE`) → 재설정 행 → 그 사람의 세션 행 삭제(`repos/password-resets.ts` 머리말 «잠금»). 프로젝트 행을 안 잡는다',
  'POST /api/admin/invites': '프로젝트 밖 — 재확인(요청자 사용자 행 `SHARE` · 자격) 뒤 초대 행 하나를 넣는다',
  'POST /api/admin/invites/:inviteId/revoke': '프로젝트 밖 — 재확인 뒤 초대 행 하나를 `FOR UPDATE` 로 잡고 고친다',
  'POST /api/admin/users/:userId/deactivate':
    '프로젝트 밖 — 사용자 행(id 순) → 재확인 → 링크 행 → 그 사람의 세션 · 토큰 행 삭제(`routes/admin-users.ts` 머리말 «잠금 차례»). 토큰 행은 id 순이라 프로젝트 삭제 · 멤버 제거가 쥔 토큰 행에는 서지만 프로젝트 행 · 페이지 행은 안 잡는다(`admin-deactivate-race.test.ts`)',
  'POST /api/admin/users/:userId/activate': '프로젝트 밖 — 사용자 행 둘(id 순) → 재확인 → 대상 행 하나를 고친다',
  'POST /api/admin/users/:userId/admin': '프로젝트 밖 — 사용자 행 둘(id 순) → 재확인 → 대상 행 하나를 고친다',
  'DELETE /api/admin/users/:userId/admin': '프로젝트 밖 — 사용자 행 둘(id 순) → 재확인 → 대상 행 · 그 사람이 만든 링크 행을 고친다',
  'POST /api/admin/users/:userId/reset-links': '프로젝트 밖 — 사용자 행 둘(id 순) → 재확인 → 대상의 재설정 행을 막고 하나를 넣는다',
  'WS ping': '아무것도 안 쓴다',
  'WS lock': '메모리의 잠금 표만(`ws/lock.ts` — 동기 함수) — DB 를 안 쓴다',
  'WS unlock': '메모리의 잠금 표만(`ws/lock.ts` — 동기 함수) — DB 를 안 쓴다',
}

/** Fastify 가 등록한 쓰기 라우트 — `METHOD /api/…`. */
async function registeredWrites(): Promise<string[]> {
  const routes: RegisteredRoute[] = []
  await withApi(async () => {}, { onRoute: legacyRoutes(routes) })
  return routes.flatMap((route) =>
    route.method
      .split(',')
      .filter((method) => method !== 'GET' && method !== 'HEAD')
      .map((method) => `${method} ${route.url}`),
  )
}

/** WS 로 받는 프레임 종류 — `WS <type>`. */
function frameKinds(): string[] {
  return Object.keys(MIN_ROLE_FOR_FRAME).map((type) => `WS ${type}`)
}

/**
 * **프로젝트 행에 서되 판은 이 파일 밖에 있는 쓰기** — 관리자의 owner 넘기기는 프로젝트 행을 `KEY SHARE` 로 잡아 복원 · 삭제(`FOR UPDATE`) 뒤에
 * 선다. 요청자가 그 프로젝트의 멤버가 아니라(인스턴스 관리자) 위 표의 «강등» 판이 맞지 않는다 — 서는 자리는 `admin-projects.test.ts`
 * «owner 넘기기 × 프로젝트 삭제» 가, 재확인(관리자 해제 · 로그아웃)은 `admin-audit.test.ts` 와 같은 `recheckInstanceAdmin` 이 든다.
 */
const ADMIN_PROJECT_WRITES: Record<string, string> = {
  'POST /api/admin/projects/:id/owner': '사용자 행(id 순 `SHARE`) → 재확인 → 프로젝트 행 `KEY SHARE` → 대상 토큰 → owner 행',
}

describe('분모 — 등록된 쓰기가 «잠금에 선다»(두 표) · «안 선다»(목록) 중 정확히 한쪽에 있다', () => {
  const locked = new Set([...PROBES, ...PROJECT_PROBES].map((probe) => probe.route).concat(Object.keys(ADMIN_PROJECT_WRITES)))
  const free = new Set(Object.keys(NOT_LOCKED))

  it('분모를 실제로 만든다 — 이음매가 라우트와 프레임을 준다', async () => {
    // 이음매가 어긋나면 빈 집합에서 아래가 조용히 통과한다.
    expect((await registeredWrites()).length).toBeGreaterThan(20)
    expect(frameKinds()).toContain('WS patch')
  })

  it('쓰기가 하나도 빠지지 않았다', async () => {
    const declared = [...new Set([...(await registeredWrites()), ...frameKinds()])]
    expect(declared.filter((write) => !locked.has(write) && !free.has(write))).toEqual([])
  })

  it('두 목록이 겹치지 않고, 등록되지 않은 쓰기를 적지 않았다', async () => {
    const declared = new Set([...(await registeredWrites()), ...frameKinds()])
    expect([...locked].filter((write) => free.has(write))).toEqual([])
    expect([...locked, ...free].filter((write) => !declared.has(write))).toEqual([])
  })
})

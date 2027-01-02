/**
 * 사용자 저장소. SQL만 안다 — HTTP도 zod도 이 파일 밖의 일이다.
 *
 * **계정을 만들고 비밀번호를 바꾸는 것은 로그인 꾸러미다**(`auth/logins.ts`). 여기서는 이 앱이 갖는 것(관리자 표시 · 비활성화)만 쓴다.
 * 이 파일이 내는 `email` 은 모두 보일 이름표다(`accounts/no-email.ts`).
 */
import { sql } from 'kysely'
import { accountLabel, isNoEmail, realEmail } from '../accounts/no-email'
import { assertLocking } from '../db/locking'
import { withTransaction, type DbHandle, type LoginDb } from '../db/tx'
import { recordAdminAction } from './admin-audit'
import { deleteAllUserTokens } from './api-tokens'
import { revokeInvitesBy } from './invites'
import { blockResetsBy, blockResetsFor } from './password-resets'

export interface UserRecord {
  id: string
  email: string
  name: string
}

/**
 * 이메일이나 사용자 이름으로 사람을 찾는다(멤버 초대 · 서버 명령). `login` 은 소문자로 맞춘 값이다. 이메일이 없는 계정의 `users.email` 은 지어낸
 * 값이라 그것으로는 찾지 않는다.
 */
export async function findUserByLogin(db: LoginDb, login: string): Promise<(UserRecord & { active: boolean }) | null> {
  if (isNoEmail(login)) return null
  const { rows } = await sql<{ id: string; email: string; name: string; active: boolean }>`
    select u.id, u.email, u.name, u.deactivated_at is null as active
    from public.users u join core."user" c on c.id = u.id
    where ${login.includes('@') ? sql`u.email = ${login}` : sql`c.username = ${login}`}`.execute(db)
  return rows[0] === undefined ? null : { ...rows[0], email: accountLabel(rows[0].email) }
}

/**
 * 주어진 id 중 **실제로 있는 것**만 낸다(복원이 부른다).
 *
 * 복원은 payload의 코멘트를 되살릴 때 `author_id`를 그대로 쓰는데, 그 컬럼이
 * `ON DELETE RESTRICT`라(0008) 없는 사용자로 삽입하면 `23503`이고 그것은 `pg`의 raw
 * 예외이므로 **500**이 된다. 먼저 세어 400/409로 옮기는 것이 이 함수의 쓸모다.
 *
 * **오늘 그 상태에 도달하는 경로는 0건이다** — `deleteFrom('users')`가 `src/` 전체에
 * 없다(이 파일에도 없다). 그래도 두는 이유는
 * `services/restore.ts`의 6단계 주석에 있다: **payload는 이 표의 오늘 보장보다 오래 산다.**
 *
 * `ids`가 비어 있으면 질의를 돌지 않는다 — Kysely의 `in []`은 `false`로 컴파일되어
 * 결과는 같지만, 왕복을 하나 아끼고 *"물어볼 것이 없다"*를 코드가 말하게 한다.
 */
export async function countExistingUsers(db: LoginDb, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const rows = await db.selectFrom('users').select('id').where('id', 'in', ids).execute()
  return rows.map((row) => row.id)
}

/** 관리자 쓰기가 잡은 사용자 행의 지금 값. */
export interface LockedUser {
  id: string
  email: string
  name: string
  isInstanceAdmin: boolean
  active: boolean
}

/**
 * **관리자 쓰기의 첫 잠금 — 사용자 행들을 id 순으로.** 고치는 행은 `'update'`(`FOR NO KEY UPDATE`), 그대로 있어야 하는 행은 `'share'`
 * (`FOR SHARE`)다. 같은 id 가 둘이면 센 쪽을 잡는다. 없는 id 는 결과에 없다.
 *
 * **id 순인 까닭** — 관리자 둘이 서로를 해제 · 비활성화하면 둘 다 «요청자 행 + 대상 행» 을 잡는다. 요청자부터 잡으면 «A: A → B · B: B →
 * A» 로 고리다. id 순이면 둘이 같은 행에서 줄을 서고, 뒤 요청은 앞 커밋 뒤의 값을 본다(재확인이 403 · 대상이 이미 바뀌어 409).
 *
 * **요청자의 세션 다음이 사용자 행이다**(`auth/admin.ts` 의 `recheckInstanceAdmin`) — 비밀번호 바꾸기 · 재설정도 «세션 → 사용자 행» 이다.
 * 그 뒤에 링크 · 토큰 · 프로젝트 행을 잡는다. 링크를 잡는 쓰기(가입 · 거두기 · 재설정
 * 쓰기)는 만든 사람의 행을 잠그지 않고 읽는다(`repos/invites.ts` · `repos/password-resets.ts` 머리말 «잠금»).
 *
 * **`FOR UPDATE` 가 아니라 `FOR NO KEY UPDATE` 다** — 그 사람이 낸 편집 · 코멘트의 FK 검사(`KEY SHARE`)와 안 부딪혀, 비활성화가 그 사람의
 * 진행 중인 쓰기를 사용자 행에서 기다리지 않는다(커밋한 뒤의 세션 `DELETE` 에서 기다린다).
 */
export async function lockUserRows(trx: LoginDb, rows: { id: string; mode: 'update' | 'share' }[]): Promise<Map<string, LockedUser>> {
  assertLocking(trx, 'lockUserRows')
  const modes = new Map<string, 'update' | 'share'>()
  for (const row of rows) modes.set(row.id, modes.get(row.id) === 'update' ? 'update' : row.mode)
  const locked = new Map<string, LockedUser>()
  for (const id of [...modes.keys()].sort()) {
    const query = trx
      .selectFrom('users')
      .select(['id', 'email', 'name', 'is_instance_admin as isInstanceAdmin', 'deactivated_at as deactivatedAt'])
      .where('id', '=', id)
    const row = await (modes.get(id) === 'update' ? query.forNoKeyUpdate() : query.forShare()).executeTakeFirst()
    if (row !== undefined) {
      locked.set(id, {
        id: row.id,
        email: accountLabel(row.email),
        name: row.name,
        isInstanceAdmin: row.isInstanceAdmin,
        active: row.deactivatedAt === null,
      })
    }
  }
  return locked
}

/**
 * 그 사람이 만든 아직 쓸 수 있는 링크(초대 · 재설정)를 거둔다 — 비활성화 · 관리자 해제. 거둔 수와, 재설정 링크의 대상이던 사람들을 낸다 —
 * 그 링크의 열쇠는 로그인 꾸러미가 갖고 있어 부르는 쪽이 커밋한 다음에 거둔다(`revokeRecoveryLink`).
 */
async function revokeLinksMadeBy(trx: LoginDb, userId: string): Promise<{ count: number; resetsOf: string[] }> {
  const invites = await revokeInvitesBy(trx, userId)
  const resetsOf = await blockResetsBy(trx, userId)
  return { count: invites + resetsOf.length, resetsOf }
}

/**
 * **관리자 표시를 바꾼다 — 지정 · 해제의 몸통**(API `routes/admin-users.ts` 와 명령 `cli.ts` 가 함께 부른다). 부르는 쪽이 대상 행을
 * `lockUserRows` 로 `'update'` 로 잡고 조건(활성 · 이미 그 값 아님)을 봤다. 해제면 그 사람이 만든 쓸 수 있는 링크를 거둔다. 기록을 남긴다
 * (`actorId` 가 `null` 이면 서버 명령). 거둔 링크 수를 낸다.
 */
export async function applyInstanceAdmin(
  trx: LoginDb,
  target: LockedUser,
  value: boolean,
  actorId: string | null,
): Promise<{ revokedLinks: number; resetsOf: string[] }> {
  assertLocking(trx, 'applyInstanceAdmin')
  await trx.updateTable('users').set({ is_instance_admin: value }).where('id', '=', target.id).execute()
  const { count: revokedLinks, resetsOf } = value ? { count: 0, resetsOf: [] } : await revokeLinksMadeBy(trx, target.id)
  await recordAdminAction(trx, {
    action: value ? 'admin.grant' : 'admin.revoke',
    actorId,
    targetUserId: target.id,
    detail: { targetName: target.name, targetEmail: target.email, ...(value ? {} : { revokedLinks }) },
  })
  return { revokedLinks, resetsOf }
}

/**
 * 서비스 관리자 표시를 바꾼다(`cli.ts` 의 `admin grant` · `revoke`). 이메일이나 사용자 이름을 소문자로 맞춰 받는다.
 *
 * **한 트랜잭션 — 그 행을 `FOR NO KEY UPDATE` 로 잡고 바꾼다**(`applyInstanceAdmin`). 관리자 쓰기가 `FOR SHARE` 로 다시 읽는 것
 * (`auth/admin.ts` 의 `recheckInstanceAdmin`)과 줄을 선다 — 강등이 먼저 커밋되면 그 쓰기는 거짓을 읽고 되돌아간다. 해제는 API 와 같이 그
 * 사람의 링크를 거두고, 둘 다 기록에 «서버 명령» 으로 남는다. 비활성 계정은 지정하지 않는다(`'inactive'`).
 */
export async function setInstanceAdmin(
  db: LoginDb,
  login: string,
  value: boolean,
): Promise<{ outcome: 'changed' | 'unchanged' | 'missing' | 'inactive'; resetsOf: string[] }> {
  return withTransaction(db, async (trx) => {
    const found = await findUserByLogin(trx, login)
    const target = found === null ? undefined : (await lockUserRows(trx, [{ id: found.id, mode: 'update' }])).get(found.id)
    if (target === undefined) return { outcome: 'missing', resetsOf: [] }
    if (target.isInstanceAdmin === value) return { outcome: 'unchanged', resetsOf: [] }
    if (value && !target.active) return { outcome: 'inactive', resetsOf: [] }
    return { outcome: 'changed', resetsOf: (await applyInstanceAdmin(trx, target, value, null)).resetsOf }
  })
}

/**
 * **비활성화의 몸통** — 부르는 쪽(`routes/admin-users.ts`)이 대상 행을 `'update'` 로 잡고(`lockUserRows`) 조건을 봤다. 표시를 세우고
 * 관리자 표시를 지우고(spec «비활성화하면 관리자 표시도 지운다»), 그 사람이 만든 링크를 거두고, 그 사람에게 만든 재설정 링크를 막고,
 * API 토큰을 전부 지운다. 세션은 커밋한 다음에 부르는 쪽이 지운다(`routes/admin-users.ts` 머리말 «남의 세션은»).
 *
 * **토큰은 사용자 행 뒤다**(`lockUserRows` 머리말). 토큰은 id 순으로 잡는다 — 여러 토큰 행을 잡는 다른 자리(전부 폐기 · 프로젝트
 * 삭제 · 멤버 제거)와 같은 순서다(`repos/api-tokens.ts` 의 `deleteAllUserTokens`).
 */
export async function deactivateUser(
  trx: DbHandle,
  target: LockedUser,
  actorId: string,
): Promise<{ revokedLinks: number; resetsOf: string[] }> {
  assertLocking(trx, 'deactivateUser')
  await trx
    .updateTable('users')
    .set({ deactivated_at: sql<Date>`clock_timestamp()`, is_instance_admin: false })
    .where('id', '=', target.id)
    .execute()
  const { count: revokedLinks, resetsOf } = await revokeLinksMadeBy(trx, target.id)
  await blockResetsFor(trx, target.id)
  const tokens = await deleteAllUserTokens(trx, target.id)
  await recordAdminAction(trx, {
    action: 'user.deactivate',
    actorId,
    targetUserId: target.id,
    detail: {
      targetName: target.name,
      targetEmail: target.email,
      revokedLinks,
      tokens,
      ...(target.isInstanceAdmin ? { wasAdmin: true } : {}),
    },
  })
  return { revokedLinks, resetsOf }
}

/** **다시 활성화** — 표시만 지운다. 비밀번호 · 관리자 표시는 그대로다(관리자는 비활성화가 이미 지웠다). 부르는 쪽이 대상 행을 잡았다. */
export async function activateUser(trx: LoginDb, target: LockedUser, actorId: string): Promise<void> {
  assertLocking(trx, 'activateUser')
  await trx.updateTable('users').set({ deactivated_at: null }).where('id', '=', target.id).execute()
  await recordAdminAction(trx, {
    action: 'user.activate',
    actorId,
    targetUserId: target.id,
    detail: { targetName: target.name, targetEmail: target.email },
  })
}

/**
 * 관리자 화면의 사용자 한 줄. `lastSeenAt` 은 1분에 한 번 적는다(`auth/session.ts` 의 `touchActiveUser`).
 */
export interface AdminUserRecord {
  id: string
  email: string
  name: string
  isInstanceAdmin: boolean
  active: boolean
  createdAt: Date
  lastSeenAt: Date | null
  projectCount: number
  invite: { id: string; name: string } | null
}

function adminUserRows(db: DbHandle) {
  return db
    .selectFrom('users as u')
    .leftJoin('invites as i', 'i.id', 'u.invite_id')
    .select([
      'u.id',
      'u.email',
      'u.name',
      'u.is_instance_admin as isInstanceAdmin',
      'u.deactivated_at as deactivatedAt',
      'u.created_at as createdAt',
      'u.last_seen_at as lastSeenAt',
      sql<string>`(select count(*) from project_members m where m.user_id = u.id)`.as('projectCount'),
      'i.id as inviteId',
      'i.name as inviteName',
    ])
}

type AdminUserRow = Awaited<ReturnType<ReturnType<typeof adminUserRows>['executeTakeFirstOrThrow']>>

function toAdminUser(row: AdminUserRow): AdminUserRecord {
  return {
    id: row.id,
    email: accountLabel(row.email),
    name: row.name,
    isInstanceAdmin: row.isInstanceAdmin,
    active: row.deactivatedAt === null,
    createdAt: row.createdAt,
    lastSeenAt: row.lastSeenAt,
    projectCount: Number(row.projectCount),
    invite: row.inviteId === null || row.inviteName === null ? null : { id: row.inviteId, name: row.inviteName },
  }
}

/** 사용자 전부 — 가입 차례(먼저 만든 사람이 위). 비밀번호 해시는 없다. */
export async function listAdminUsers(db: DbHandle): Promise<AdminUserRecord[]> {
  const rows = await adminUserRows(db).orderBy('u.created_at', 'asc').orderBy('u.id', 'asc').execute()
  return rows.map(toAdminUser)
}

export async function findAdminUser(db: DbHandle, userId: string): Promise<AdminUserRecord | null> {
  const row = await adminUserRows(db).where('u.id', '=', userId).executeTakeFirst()
  return row === undefined ? null : toAdminUser(row)
}

/**
 * 그 사용자가 지금 서비스 관리자인가. 없는 사용자는 `false`. **요청마다 부른다** — 세션에 얼려 두면 강등이 그 세션이 끝날
 * 때까지 안 먹는다. `lock: 'share'` 는 커밋 직전 재확인이 쓴다(`setInstanceAdmin` 의 머리말).
 */
export async function isInstanceAdmin(db: LoginDb, userId: string, lock?: 'share'): Promise<boolean> {
  let query = db.selectFrom('users').select('is_instance_admin').where('id', '=', userId)
  if (lock === 'share') query = query.forShare()
  const row = await query.executeTakeFirst()
  return row?.is_instance_admin ?? false
}

export interface AccountLine {
  username: string
  email: string | null
  admin: boolean
  active: boolean
}

/** `admin list` 가 보일 계정 전부. 관리자가 먼저이고 그 안에서는 이름 차례다. */
export async function listAccounts(db: LoginDb): Promise<AccountLine[]> {
  const { rows } = await sql<{ username: string; email: string; admin: boolean; active: boolean }>`
    select c.username, u.email, u.is_instance_admin as admin, u.deactivated_at is null as active
    from public.users u join core."user" c on c.id = u.id
    order by u.is_instance_admin desc, c.username collate "C"`.execute(db)
  return rows.map((row) => ({ ...row, email: realEmail(row.email) }))
}

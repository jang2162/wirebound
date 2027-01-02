/**
 * **비밀번호 재설정 링크의 장부** — 관리자가 활성 사용자 한 사람에게 만든다(spec `docs/superpowers/specs/2026-10-31-workspace-admin-design.md`
 * «비밀번호 재설정 링크»). SQL 만 안다.
 *
 * **링크 자체는 로그인 꾸러미의 것이다**(`createRecoveryLink`). 이 표는 «누가 누구에게 만들었나» 를 갖는다 — 만든 관리자를 해제하거나
 * 비활성화하면 그 사람이 만든 링크를 함께 거둬야 하는데 꾸러미는 만든 사람을 모른다. `token_hash` 는 0.3 까지 이 표가 링크였던 흔적이다.
 * 그때 보낸 `/reset/…` 링크는 24시간 동안 여기서 찾아 새 링크로 바꿔 준다(`routes/password-reset.ts`). 지금 넣는 값은 아무도 모르는 무작위다.
 *
 * **쓸 수 있는가** — 안 썼다(`used_at` 이 비었다) · 만료 전이다(만든 뒤 24 시간) · 대상이 활성이다 · 만든 사람이 지금 활성 관리자다. 새
 * 링크 · 대상의 비활성화 · 만든 사람의 비활성화 · 해제는 `used_at` 을 채워 막는다(그 시각에 «쓰였다»가 아니라 «더 못 쓴다»는 뜻이다 —
 * 막은 줄은 기록이 말한다).
 *
 * ## 잠금 — 사용자 행 → 링크 행
 *
 * 만들기 · 대상의 비활성화가 모두 **대상의 사용자 행을 먼저** 잡는다. 같은 사람의 링크 둘이 동시에 만들어져도 하나만 산다(뒤 만들기가
 * 사용자 행에서 기다린 뒤 앞 링크를 막는다).
 */
import { sql } from 'kysely'
import { hashTokenValue, randomTokenValue } from '../auth/token-hash'
import { assertLocking } from '../db/locking'
import { withTransaction, type LoginDb } from '../db/tx'
import { recordAdminAction } from './admin-audit'
import { lockUserRows } from './users'

/** 링크의 수명 — 계획 «공통 제약» 의 24 시간. */
export const RESET_LINK_HOURS = 24

const USABLE = sql<boolean>`r.used_at is null and r.expires_at > statement_timestamp()`

/** 만든 것을 적는다 — 그 사람의 안 쓴 앞 링크를 먼저 막는다. 부르는 쪽이 대상의 사용자 행을 잡았다(머리말 «잠금»). */
export async function createPasswordReset(
  trx: LoginDb,
  input: { userId: string; createdBy: string },
): Promise<{ id: string; expiresAt: Date }> {
  assertLocking(trx, 'createPasswordReset')
  await blockResetsFor(trx, input.userId)
  const row = await trx
    .insertInto('password_resets')
    .values({
      user_id: input.userId,
      token_hash: hashTokenValue(randomTokenValue()),
      expires_at: sql<Date>`clock_timestamp() + make_interval(hours => ${RESET_LINK_HOURS})`,
      created_by: input.createdBy,
    })
    .returning(['id', 'expires_at as expiresAt'])
    .executeTakeFirstOrThrow()
  return row
}

/** 그 사람에게 만든 안 쓴 링크를 막는다(새 링크 · 대상의 비활성화). 막은 수를 낸다. */
export async function blockResetsFor(trx: LoginDb, userId: string): Promise<number> {
  assertLocking(trx, 'blockResetsFor')
  const rows = await trx
    .updateTable('password_resets')
    .set({ used_at: sql<Date>`clock_timestamp()` })
    .where('user_id', '=', userId)
    .where('used_at', 'is', null)
    .returning('id')
    .execute()
  return rows.length
}

/** 그 사람이 만든 **아직 쓸 수 있는** 링크를 막는다(만든 사람의 비활성화 · 해제). 그 링크의 대상이던 사람들을 낸다. */
export async function blockResetsBy(trx: LoginDb, creatorId: string): Promise<string[]> {
  assertLocking(trx, 'blockResetsBy')
  const rows = await trx
    .updateTable('password_resets as r')
    .set({ used_at: sql<Date>`clock_timestamp()` })
    .where('r.created_by', '=', creatorId)
    .where(USABLE)
    .returning('r.user_id as userId')
    .execute()
  return rows.map((row) => row.userId)
}

/** 아직 막히지 않았나 — 적은 뒤 링크를 만드는 사이에 만든 사람이 해제됐거나 대상이 비활성이 됐는지 본다. */
export async function resetIsUsable(db: LoginDb, id: string): Promise<boolean> {
  return (await db.selectFrom('password_resets as r').select('r.id').where('r.id', '=', id).where(USABLE).executeTakeFirst()) !== undefined
}

/** 0.3 까지의 링크(`/reset/<원문>`)를 찾아 **지금 쓸 수 있으면** 그 대상의 id(머리말 «쓸 수 있는가»). */
export async function findUsableReset(db: LoginDb, token: string): Promise<string | null> {
  const row = await db
    .selectFrom('password_resets as r')
    .innerJoin('users as target', 'target.id', 'r.user_id')
    .innerJoin('users as maker', 'maker.id', 'r.created_by')
    .select('r.user_id as userId')
    .where('r.token_hash', '=', hashTokenValue(token))
    .where(USABLE)
    .where('target.deactivated_at', 'is', null)
    .where('maker.is_instance_admin', '=', true)
    .where('maker.deactivated_at', 'is', null)
    .executeTakeFirst()
  return row?.userId ?? null
}

/** 링크를 썼다 — 그 사람의 남은 줄을 막고 기록을 남긴다. 비밀번호는 로그인 꾸러미가 이미 바꿨다. */
export function recordReset(db: LoginDb, userId: string): Promise<void> {
  return withTransaction(db, async (trx) => {
    const target = (await lockUserRows(trx, [{ id: userId, mode: 'update' }])).get(userId)
    if (target === undefined) return
    await blockResetsFor(trx, userId)
    await recordAdminAction(trx, {
      action: 'reset.use',
      actorId: userId,
      targetUserId: userId,
      detail: { targetName: target.name, targetEmail: target.email },
    })
  })
}

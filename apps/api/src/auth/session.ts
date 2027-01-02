import { sql } from 'kysely'
import { accountLabel } from '../accounts/no-email'
import type { LoginDb } from '../db/tx'

/** 쿠키나 토큰으로 알아본 사람. `email` 은 보일 이름표다 — 이메일이 없는 계정이면 사용자 이름이다. */
export interface SessionUser {
  id: string
  email: string
  name: string
}

/** 마지막 접속을 고치는 간격 */
const SEEN_EVERY_MS = 60_000

/**
 * 활성 계정이면 그 사람. 막았다고 저장한 뒤 세션을 끊기까지의 틈에 들어온 요청은 여기서 걸린다.
 *
 * 마지막 접속도 1분에 한 번 적는다. 그 행을 다른 쓰기가 쥐고 있으면 건너뛴다 — 접속 시각 때문에 요청이 기다리지 않는다.
 */
export async function touchActiveUser(db: LoginDb, userId: string): Promise<SessionUser | null> {
  const row = await db
    .selectFrom('users')
    .select(['id', 'email', 'name', 'last_seen_at'])
    .where('id', '=', userId)
    .where('deactivated_at', 'is', null)
    .executeTakeFirst()
  if (row === undefined) return null
  if (row.last_seen_at === null || Date.now() - row.last_seen_at.getTime() > SEEN_EVERY_MS) {
    await db
      .updateTable('users')
      .set({ last_seen_at: sql<Date>`clock_timestamp()` })
      .where('id', 'in', (eb) => eb.selectFrom('users').select('id').where('id', '=', userId).forNoKeyUpdate().skipLocked())
      .execute()
  }
  return { id: row.id, email: accountLabel(row.email), name: row.name }
}

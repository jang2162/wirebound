import type { Kysely } from 'kysely'
import { sql } from 'kysely'

/**
 * **0041 뒤의 마이그레이션이 조직의 표에 든 줄을 읽거나 고칠 때 이 안에서 한다.** 모든 조직의 줄이 보인다.
 *
 * 표의 주인도 정책을 받는다(`FORCE`). 이것 없이 부른 `update` 는 `single` 모드에서 **오류 없이 0줄을 고치고** 마이그레이션은 성공으로 끝난다.
 * 스키마를 바꾸는 문장은 밖에서 한다 — `roles` 모드의 안쪽은 표의 주인이 아니다.
 */
export async function withAllOrgs<T>(db: Kysely<unknown>, work: () => Promise<T>): Promise<T> {
  const { rows } = await sql<{ mode: string; role: string }>`select mode, current_setting('role') as role from core.db_mode`.execute(db)
  const { mode, role } = rows[0]!
  if (mode === 'roles') {
    await sql`set local role app_system`.execute(db)
    const result = await work()
    await sql`select set_config('role', ${role}, true)`.execute(db)
    return result
  }
  await sql`select set_config('app.system', 'on', true)`.execute(db)
  const result = await work()
  await sql`select set_config('app.system', '', true)`.execute(db)
  return result
}

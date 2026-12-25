import { sql } from 'kysely'
import type { DbHandle } from '../src/db/tx'
import { DEFAULT_ORG_ID } from '../src/tenant'

/**
 * 0040 앞의 스키마에서 지금의 `repos/` 를 부르게 한다. 지금의 코드는 넣는 줄에 `org_id` 를 적으므로 있는 표마다 빈 칸을 더하고, `app.org_id` 를
 * 이 DB 의 기본값으로 둔다(새 연결부터). 옛 판의 마이그레이션을 오르내리며 재는 케이스만 쓴다 — `down` 은 이 칸을 신경 쓰지 않는다.
 */
export async function acceptOrgColumn(db: DbHandle): Promise<void> {
  const { rows } = await sql<{ name: string }>`
    select relname as name from pg_class
     where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not like 'kysely%'
  `.execute(db)
  for (const { name } of rows) await sql`alter table ${sql.table(name)} add column if not exists org_id uuid`.execute(db)
}

/** DB 를 만든 바로 뒤, 그 DB 에 처음 붙기 전에 부른다. */
export async function defaultOrg(admin: DbHandle, database: string): Promise<void> {
  await sql.raw(`alter database "${database}" set app.org_id = '${DEFAULT_ORG_ID}'`).execute(admin)
}

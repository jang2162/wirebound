import { DEFAULT_ORG_ID } from '@sillplate/config'
import { type DbMode, getDbMode, withTenant } from '@sillplate/db'
import { type CompiledQuery, sql } from 'kysely'
import { borrowWithin } from './db/client'
import { takeTurn, type DbHandle, type LoginDb } from './db/tx'

export { DEFAULT_ORG_ID }

/** 한 조직의 데이터에 닿는 길. 조직의 표를 읽고 쓰는 질의는 모두 여기서 받은 트랜잭션으로 한다. */
export interface Tenant {
  readonly orgId: string
  /**
   * 이 조직의 트랜잭션 하나에서 `work` 를 돌린다. 던지면 되돌린다.
   *
   * 안에서 DB 가 아닌 일(요청 본문 · 비밀번호 해시 · 그리기)을 기다리지 않는다 — 서버가 트랜잭션 안에서 쉬는 세션을 끊는다. 풀이나 다른 `run` 도
   * 부르지 않는다 — 연결 둘을 쥐면 풀이 찼을 때 서로 기다린다.
   */
  run<T>(work: (trx: DbHandle) => Promise<T>): Promise<T>
  /** 조회 하나를 `ms` 안에 읽는다. 못 읽었으면(시간 · 오류 · 취소) `null` 이고 그 연결을 버린다. */
  readWithin<R>(build: (db: DbHandle) => CompiledQuery<R>, ms: number, signal?: AbortSignal): Promise<R[] | null>
  /** 로그인의 표와 트랜잭션의 결말(`pg_xact_status`)만 읽는다. 조직의 표는 권한이 없다. */
  readonly login: LoginDb
}

export type Tenants = (orgId: string) => Tenant

/** 넣는 줄의 `org_id`. 그 트랜잭션의 조직이라 다른 조직을 적을 수 없다. 조직이 없으면 오류다. */
export const currentOrg = sql<string>`current_setting('app.org_id')::uuid`

export function readDbMode(db: DbHandle): Promise<DbMode | null> {
  const query = (text: string) => sql.raw(text).execute(db)
  return getDbMode({ query } as unknown as Parameters<typeof getDbMode>[0])
}

export function createTenants(db: DbHandle, mode: DbMode): Tenants {
  return (orgId) => ({
    orgId,
    login: db,
    // 트랜잭션 안에서 선 앱(시험의 되돌리는 하네스)은 새 트랜잭션을 못 연다. 역할은 안 바꾼다 — 한 연결을 함께 쓰는 다른 질의까지 바뀐다.
    run: (work) =>
      db.isTransaction
        ? takeTurn(db, async (trx) => {
            await sql`select set_config('app.org_id', ${orgId}, true)`.execute(trx)
            return work(trx)
          })
        : withTenant(db, orgId, work, mode),
    readWithin: (build, ms, signal) =>
      borrowWithin(db, ms, signal, (one) => withTenant(one, orgId, async (trx) => (await trx.executeQuery(build(trx))).rows, mode)),
  })
}

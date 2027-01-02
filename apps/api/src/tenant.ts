import { DEFAULT_ORG_ID } from '@sillplate/config'
import { type DbMode, getDbMode, type QueryClient, withTenant } from '@sillplate/db'
import { CompiledQuery, sql } from 'kysely'
import { borrowWithin } from './db/client'
import { takeTurn, type DbHandle, type LoginDb } from './db/tx'
import { unauthenticated } from './errors'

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
  /**
   * 이 세션을 커밋까지 붙드는 같은 조직. 세션으로 온 쓰기는 이것으로 연다 — 요청이면 `app.ts` 가 `request.tenant` 로 이것을 준다.
   *
   * **조직으로 좁히기 전에 붙든다.** 좁힌 뒤의 역할은 로그인의 표를 읽지 못한다. 그래서 차례가 «세션 → 이 앱의 줄 → 사용자 줄» 이다 —
   * 세션을 지우는 쓰기도 세션을 먼저 잡는다(`auth/session.ts` 의 `lockUserSessions`).
   */
  holding(sessionId: string): Tenant
}

/** 통하는 세션이면 트랜잭션이 끝날 때까지 지우지 못하게 붙들고 `true` 다. 지우는 중이면 그 결과를 기다려 답한다. */
export type HoldSession = (client: QueryClient, sessionId: string) => Promise<boolean>

const held = new WeakMap<object, string>()

/** 이 트랜잭션에서 세션을 붙든다. 통하지 않으면 401. 첫 문장이어야 한다. */
export async function holdIn(trx: LoginDb, hold: HoldSession, sessionId: string): Promise<void> {
  const client: QueryClient = {
    query: async (text, params = []) => ({
      rows: [...(await trx.executeQuery(CompiledQuery.raw(text, [...params]))).rows] as Record<string, unknown>[],
    }),
  }
  if (!(await hold(client, sessionId))) throw unauthenticated()
  held.set(trx, sessionId)
}

/** 이 트랜잭션이 그 세션을 붙들고 있는가 — 커밋 직전의 재확인이 본다(`auth/roles.ts` 의 `recheckCredential`). */
export const holdsSession = (trx: LoginDb, sessionId: string): boolean => held.get(trx) === sessionId

export type Tenants = (orgId: string) => Tenant

/** 넣는 줄의 `org_id`. 그 트랜잭션의 조직이라 다른 조직을 적을 수 없다. 조직이 없으면 오류다. */
export const currentOrg = sql<string>`current_setting('app.org_id')::uuid`

export function readDbMode(db: DbHandle): Promise<DbMode | null> {
  const query = (text: string) => sql.raw(text).execute(db)
  return getDbMode({ query } as unknown as Parameters<typeof getDbMode>[0])
}

export function createTenants(db: DbHandle, mode: DbMode, hold: HoldSession): Tenants {
  const make = (orgId: string, sessionId: string | null): Tenant => ({
    orgId,
    login: db,
    holding: (id) => make(orgId, id),
    // 트랜잭션 안에서 선 앱(시험의 되돌리는 하네스)은 새 트랜잭션을 못 연다. 역할은 안 바꾼다 — 한 연결을 함께 쓰는 다른 질의까지 바뀐다.
    run: (work) => {
      if (db.isTransaction)
        return takeTurn(db, async (trx) => {
          if (sessionId === null) held.delete(trx)
          else await holdIn(trx, hold, sessionId)
          await sql`select set_config('app.org_id', ${orgId}, true)`.execute(trx)
          return work(trx)
        })
      if (sessionId === null) return withTenant(db, orgId, work, mode)
      const before = async (client: QueryClient): Promise<void> => {
        if (!(await hold(client, sessionId))) throw unauthenticated()
      }
      return withTenant(
        db,
        orgId,
        (trx) => {
          held.set(trx, sessionId)
          return work(trx)
        },
        mode,
        { before },
      )
    },
    readWithin: (build, ms, signal) =>
      borrowWithin(db, ms, signal, (one) => withTenant(one, orgId, async (trx) => (await trx.executeQuery(build(trx))).rows, mode)),
  })
  return (orgId) => make(orgId, null)
}

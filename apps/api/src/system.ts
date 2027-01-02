import { withSystem } from '@sillplate/db'
import { takeTurn, type DbHandle, type LoginDb, withTransaction } from './db/tx'
import { holdIn, type HoldSession, readDbMode } from './tenant'

/**
 * 조직을 가로지르는 트랜잭션. 조직의 격리를 우회하므로 부르는 자리를 `test/app-login.test.ts` 가 정해 둔 셋으로 묶는다:
 * 관리자의 사용자 목록과 상태 바꾸기, 관리자 기록 읽기, `reset-password` 명령이 보여 주는 남은 토큰.
 *
 * 세션으로 온 쓰기는 `sessionId` 를 준다 — 그 세션을 커밋까지 붙든다(`tenant.ts` 의 `holding` 과 같다).
 */
export type System = <T>(work: (trx: DbHandle) => Promise<T>, sessionId?: string) => Promise<T>

export async function createSystem(db: DbHandle, hold?: HoldSession): Promise<System> {
  // 트랜잭션 안에서 선 앱(시험의 되돌리는 하네스)은 새 트랜잭션을 못 연다(`tenant.ts` 의 `createTenants` 와 같다).
  if (db.isTransaction)
    return (work, sessionId) =>
      takeTurn(db, async (trx) => {
        if (sessionId !== undefined) await holdIn(trx, holdOf(hold), sessionId)
        return work(trx)
      })
  const mode = await readDbMode(db)
  if (mode === null) throw new Error('DB 모드가 정해지지 않았습니다. migrate를 먼저 실행하세요.')
  return (work, sessionId) => withSystem(sessionId === undefined ? db : holdingFirst(db, holdOf(hold), sessionId), work, mode)
}

function holdOf(hold: HoldSession | undefined): HoldSession {
  if (hold === undefined) throw new Error('세션을 붙들 길 없이 만든 system 이다')
  return hold
}

/** `withSystem` 에는 `withTenant` 의 `before` 가 없다. 트랜잭션을 열자마자 세션을 붙들고, 역할은 그다음에 바꾸게 한다. */
function holdingFirst(db: DbHandle, hold: HoldSession, sessionId: string): DbHandle {
  const transaction = () => ({
    execute: <T>(work: (trx: DbHandle) => Promise<T>) =>
      db.transaction().execute(async (opened) => {
        const trx = opened as unknown as DbHandle
        await holdIn(trx, hold, sessionId)
        return work(trx)
      }),
  })
  return { transaction } as unknown as DbHandle
}

/** 조직이 없는 표(초대 · 재설정 · 계정)를 고치는 트랜잭션. 요청한 세션을 커밋까지 붙든다. */
export function withHeldSession<T>(db: LoginDb, hold: HoldSession, sessionId: string, work: (trx: LoginDb) => Promise<T>): Promise<T> {
  return withTransaction(db, async (trx) => {
    await holdIn(trx, hold, sessionId)
    return work(trx)
  })
}

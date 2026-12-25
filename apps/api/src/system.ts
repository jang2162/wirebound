import { withSystem } from '@sillplate/db'
import { takeTurn, type DbHandle } from './db/tx'
import { readDbMode } from './tenant'

/**
 * 조직을 가로지르는 트랜잭션. 조직의 격리를 우회하므로 부르는 자리를 `test/app-login.test.ts` 가 정해 둔 셋으로 묶는다:
 * 관리자의 사용자 목록과 상태 바꾸기, 관리자 기록 읽기, `reset-password` 명령이 보여 주는 남은 토큰.
 */
export type System = <T>(work: (trx: DbHandle) => Promise<T>) => Promise<T>

export async function createSystem(db: DbHandle): Promise<System> {
  // 트랜잭션 안에서 선 앱(시험의 되돌리는 하네스)은 새 트랜잭션을 못 연다(`tenant.ts` 의 `createTenants` 와 같다).
  if (db.isTransaction) return (work) => takeTurn(db, work)
  const mode = await readDbMode(db)
  if (mode === null) throw new Error('DB 모드가 정해지지 않았습니다 — migrate 를 먼저 돌립니다')
  return (work) => withSystem(db, work, mode)
}

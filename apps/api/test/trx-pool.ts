import { CompiledQuery } from 'kysely'
import type { Pool } from 'pg'
import { takeTurn, type DbHandle } from '../src/db/tx'

interface Answer {
  command: string
  rows: unknown[]
  rowCount: number
}

class Undone extends Error {}

/**
 * 트랜잭션 하나를 로그인 꾸러미에 풀처럼 보여 준다 — 되돌리는 하네스(`helpers.ts` 의 `withApi`)의 앱이 쓴다. 꾸러미의 `BEGIN` · `COMMIT` ·
 * `ROLLBACK` 은 SAVEPOINT 하나의 시작과 끝이 되고, 앱이 여는 구간과 차례를 선다(`takeTurn`).
 */
export function poolOfTransaction(db: DbHandle): Pool {
  const ask = async (trx: DbHandle, text: string, values: unknown[] = []): Promise<Answer> => {
    const { rows, numAffectedRows } = await trx.executeQuery(CompiledQuery.raw(text, values))
    return {
      command: /^\s*(\w+)/.exec(text)?.[1]?.toUpperCase() ?? '',
      rows: [...rows],
      rowCount: numAffectedRows === undefined ? rows.length : Number(numAffectedRows),
    }
  }
  const alone = (text: string, values?: unknown[]): Promise<Answer> => takeTurn(db, (trx) => ask(trx, text, values))

  const connect = async () => {
    let open: { trx: DbHandle; end: (undo: boolean) => Promise<void> } | null = null
    const begin = () =>
      new Promise<void>((begun, failed) => {
        const turn = takeTurn(
          db,
          (trx) =>
            new Promise<void>((keep, undo) => {
              open = {
                trx,
                end: async (undoing) => {
                  open = null
                  if (undoing) undo(new Undone())
                  else keep()
                  await turn.catch((error: unknown) => {
                    if (!(error instanceof Undone)) throw error
                  })
                },
              }
              begun()
            }),
        )
        turn.catch(failed)
      })
    return {
      query: async (text: string, values?: unknown[]): Promise<Answer> => {
        const word = text.trim().toLowerCase()
        const nothing = { command: '', rows: [], rowCount: 0 }
        if (/^(begin|start transaction)\b/.test(word)) await begin()
        else if (/^(commit|rollback)$/.test(word)) await open?.end(word === 'rollback')
        else return open === null ? alone(text, values) : ask(open.trx, text, values)
        return nothing
      },
      release: () => {},
    }
  }
  return { connect, query: alone, options: {} } as unknown as Pool
}

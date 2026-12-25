/**
 * **지울 때의 연쇄가 0.2.0 의 스키마와 같다.** 0041 은 외래 키를 모두 떼고 다시 만든다. PostgreSQL 은 한 부모의 연쇄를 외래 키가 만들어진 차례로 돌아,
 * 정의가 같아도 차례가 다르면 `RESTRICT` 에 걸리는 자리가 달라진다. 같은 표본을 0040 과 0041 까지 올려 두고 표마다 줄을 하나씩 지워 견준다.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { runMigrations } from '@sillplate/db'
import type { Pool, PoolClient } from 'pg'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createDb, createPool } from '../src/db/client'
import { CORE_SOURCES, migrateTo } from '../src/db/migrate'
import type { DbHandle } from '../src/db/tx'
import { TEST_DATABASE_URL } from './helpers'

const DUMP = readFileSync(new URL('./fixtures/0.1.2/dump.sql', import.meta.url), 'utf8')
const ROWS = DUMP.split('\n')
  .filter((line) => /^INSERT INTO public\.(?!kysely)/.test(line))
  .join('\n')
const RUN = randomUUID().replaceAll('-', '')
const VERSIONS = ['0040-org-id', '0041-tenant-rls'] as const

let admin: Pool
const opened: { name: string; db: DbHandle; pool: Pool }[] = []

beforeAll(async () => {
  admin = createPool(TEST_DATABASE_URL)
  await Promise.all(
    VERSIONS.map(async (version, at) => {
      const name = `del_${version.slice(0, 4)}_${RUN}`
      await admin.query(`create database ${name}`)
      const url = new URL(TEST_DATABASE_URL)
      url.pathname = `/${name}`
      const pool = createPool(url.href)
      const db = createDb(pool)
      opened[at] = { name, db, pool }
      // 표본의 스키마가 아니라 줄만 쓴다 — 덤프로 되살린 외래 키는 이름 차례로 만들어져, 마이그레이션으로 자란 DB 와 차례가 다르다.
      const upTo = async (target: string) => {
        const service = { name: 'wirebound', migrate: () => migrateTo(db, target), pending: async () => 0 }
        await runMigrations({ pool, sources: CORE_SOURCES, service, log: () => {} })
      }
      await upTo('0039-view-prefs')
      const client = await pool.connect()
      await client.query(`set session_replication_role = replica; ${ROWS}`)
      client.release(true)
      await upTo(version)
    }),
  )
}, 60_000)
afterAll(async () => {
  for (const { name, db } of opened) {
    await db.destroy()
    await admin.query(`drop database ${name} with (force)`)
  }
  await admin.end()
})

const tablesOf = async (client: PoolClient) =>
  (
    await client.query<{ name: string }>(
      `select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not like 'kysely%' order by 1`,
    )
  ).rows.map((row) => row.name)

/** 표마다 남은 줄의 수와 `org_id` 를 뺀 내용. */
async function contents(client: PoolClient, tables: string[]): Promise<string[]> {
  const { rows } = await client.query<{ it: string }>(
    tables
      .map(
        (name) =>
          `select '${name} ' || count(*) || ' ' || coalesce(md5(string_agg((to_jsonb(t) - 'org_id')::text, '|' order by t::text)), '') as it from public.${name} t`,
      )
      .join(' union all ') + ' order by 1',
  )
  return rows.map((row) => row.it)
}

/** 표마다 줄을 스무 개까지 하나씩 지우고 결과를 적은 뒤 되돌린다. 오류면 코드와 제약의 이름이다. */
async function outcomes({ pool }: { pool: Pool }): Promise<Record<string, unknown>> {
  const client = await pool.connect()
  const out: Record<string, unknown> = {}
  try {
    const tables = await tablesOf(client)
    for (const table of tables) {
      const { rows } = await client.query<{ at: string; line: string }>(
        `select ctid::text as at, (to_jsonb(t) - 'org_id')::text as line from public.${table} t order by 2 limit 20`,
      )
      for (const { at, line } of rows) {
        await client.query('begin')
        try {
          await client.query(`delete from public.${table} where ctid = $1::tid`, [at])
          out[`${table} ${line}`] = await contents(client, tables)
        } catch (error) {
          const { code, constraint, table: on } = error as { code: string; constraint: string; table: string }
          out[`${table} ${line}`] = [code, constraint, on]
        }
        await client.query('rollback')
      }
    }
  } finally {
    client.release()
  }
  return out
}

it('표마다 줄 하나를 지운 결과가 0.2.0 과 같다 — 사라지는 줄도, 막는 제약도', async () => {
  const [before, after] = (await Promise.all(opened.map(outcomes))) as [Record<string, unknown>, Record<string, unknown>]
  const kinds = Object.values(before).map((it) => (/^\d/.test((it as string[])[0]!) ? 'refused' : 'deleted'))
  // 카나리아 — 표본이 비면 빈 것끼리 같다.
  expect(kinds.filter((kind) => kind === 'refused').length).toBeGreaterThan(5)
  expect(kinds.filter((kind) => kind === 'deleted').length).toBeGreaterThan(20)
  expect(after).toEqual(before)
}, 60_000)

it('외래 키가 만들어진 차례와 지울 때의 동작이 0.2.0 과 같다', async () => {
  const order = async ({ pool }: { pool: Pool }) =>
    (
      await pool.query<{ it: string }>(`
        select format('%s %s %s %s %s', conname, confrelid::regclass, confdeltype, confupdtype, condeferrable) as it from pg_constraint
        where contype = 'f' and connamespace = 'public'::regnamespace
          and exists (select from pg_attribute a where a.attrelid = confrelid and a.attname = 'org_id') order by oid`)
    ).rows.map((row) => row.it)
  const before = await order(opened[0]!)
  expect(before).toHaveLength(19)
  expect(await order(opened[1]!)).toEqual(before)
})

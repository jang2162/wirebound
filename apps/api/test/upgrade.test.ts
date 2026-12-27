/**
 * **0.1.2 의 DB 를 지금 판으로 올린다.** 표본은 `fixtures/0.1.2/dump.sql` 이다. 줄을 잃거나 바꾸지 않는지, 빈 DB 에서 올린 스키마와 같은지, 조직의
 * 역할과 앱 로그인이 필요한 만큼만 갖는지 본다. 파일마다 제 DB 를 만든다.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { runMigrations, withSystem, withTenant } from '@sillplate/db'
import type { Pool, PoolClient } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb, createPool } from '../src/db/client'
import { CORE_SOURCES, grantAppLogin, migrateAll, migrateDown, migrateTo } from '../src/db/migrate'
import { assertCoreSchema } from '../src/db/schema-version'
import type { DbHandle } from '../src/db/tx'
import { TEST_DATABASE_URL } from './helpers'

const DUMP = readFileSync(new URL('./fixtures/0.1.2/dump.sql', import.meta.url), 'utf8')
const DEFAULT_ORG = '00000000-0000-7000-8000-000000000001'
const RUN = randomUUID().replaceAll('-', '')

interface Opened {
  db: DbHandle
  pool: Pool
}
const opened: Opened[] = []
const databases: string[] = []
const logins: string[] = []
let admin: Pool

function open(database: string, login?: { name: string; password: string }): Opened {
  const url = new URL(TEST_DATABASE_URL)
  url.pathname = `/${database}`
  if (login !== undefined) Object.assign(url, { username: login.name, password: login.password })
  const pool = createPool(url.href)
  const one = { db: createDb(pool), pool }
  opened.push(one)
  return one
}

async function createLogin(kind: string): Promise<{ name: string; password: string }> {
  const login = { name: `up_${kind}_${RUN}`, password: randomUUID() }
  await admin.query(`create role ${login.name} login password '${login.password}'`)
  logins.push(login.name)
  return login
}

async function createDatabase(kind: string, owner?: string): Promise<string> {
  const name = `up_${kind}_${RUN}`
  await admin.query(`create database ${name}${owner === undefined ? '' : ` owner ${owner}`}`)
  databases.push(name)
  return name
}

/** 덤프는 세션의 `search_path` 를 비운다. 그 연결을 풀에 돌려주지 않는다. */
async function restore({ pool }: Opened): Promise<void> {
  const client = await pool.connect()
  await client.query(DUMP)
  client.release(true)
}

/** 이 앱의 것을 `target` 까지만 올린다. core 는 끝까지다. */
async function migrateAllTo({ db, pool }: Opened, target: string): Promise<void> {
  const service = { name: 'wirebound', migrate: () => migrateTo(db, target), pending: async () => 0 }
  await runMigrations({ pool, sources: CORE_SOURCES, service, log: () => {} })
}

const ORG_TABLES = `select c.relname as name from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1`

/** 표마다 줄 수와, `org_id` 를 뺀 내용의 해시. */
async function contents({ pool: all }: Opened): Promise<Record<string, string>> {
  // 표의 주인도 정책을 받는다(single 모드). 조직을 가로질러 본다.
  const pool = await all.connect()
  try {
    await pool.query(`select set_config('app.system', 'on', false)`)
    return await contentsOf(pool)
  } finally {
    pool.release(true)
  }
}

async function contentsOf(pool: PoolClient): Promise<Record<string, string>> {
  const { rows } = await pool.query<{ name: string }>(
    `select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not like 'kysely%' order by 1`,
  )
  const out: Record<string, string> = {}
  for (const { name } of rows) {
    const { rows: found } = await pool.query<{ it: string }>(
      `select count(*) || ' ' || coalesce(md5(string_agg(line, '|' order by line)), '') as it from (select (to_jsonb(t) - 'org_id')::text as line from public.${name} t) x`,
    )
    out[name] = found[0]!.it
  }
  return out
}

/** 열, 제약, 인덱스, 정책, 트리거, 권한. */
async function schemaOf({ pool }: Opened): Promise<string[]> {
  const { rows } = await pool.query<{ line: string }>(`
    select format('column %s.%s %s %s %s', table_name, column_name, data_type, is_nullable, column_default) as line from information_schema.columns where table_schema = 'public'
    union all select format('constraint %s %s %s', conrelid::regclass, conname, pg_get_constraintdef(oid)) from pg_constraint where connamespace = 'public'::regnamespace
    union all select format('index %s', indexdef) from pg_indexes where schemaname = 'public'
    union all select format('policy %s %s %s %s', tablename, policyname, qual, with_check) from pg_policies where schemaname = 'public'
    union all select format('function %s', pg_get_functiondef(oid)) from pg_proc where pronamespace = 'public'::regnamespace
    union all select format('grant %s %s', relname, relacl) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
    union all select format('grant %s.%s %s', attrelid::regclass, attname, attacl) from pg_attribute where attacl is not null and attrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)
    order by 1`)
  return rows.map((row) => row.line)
}

beforeAll(() => {
  admin = createPool(TEST_DATABASE_URL)
})
afterAll(async () => {
  for (const { db } of opened) await db.destroy()
  for (const name of databases) await admin.query(`drop database if exists ${name} with (force)`)
  for (const name of logins) await admin.query(`drop role if exists ${name}`)
  await admin.end()
})

describe('0.1.2 의 표본', () => {
  it.each(['roles', 'single'] as const)(
    '%s: 줄이 그대로이고 조직이 빈 줄이 없고 두 번째는 할 일이 없다',
    async (mode) => {
      const login = mode === 'single' ? await createLogin('owner') : undefined
      const one = open(await createDatabase(mode, login?.name), login)
      await restore(one)
      const before = await contents(one)
      expect(Object.keys(before)).toHaveLength(25)
      const log: string[] = []
      await migrateAll(one.db, one.pool, (line) => log.push(line))
      expect(log).toContain(`DB 모드: ${mode}`)
      expect(await contents(one)).toEqual(before)

      const { rows: tables } = await one.pool.query<{ name: string }>(ORG_TABLES)
      expect(tables).toHaveLength(20)
      const { rows: total } = await one.pool
        .query<{ org_id: string }>(
          `select set_config('app.system', 'on', false); ${tables.map(({ name }) => `select org_id from public.${name}`).join(' union ')}`,
        )
        .then((results) => (results as unknown as { rows: { org_id: string }[] }[])[1]!)
      expect(total).toEqual([{ org_id: DEFAULT_ORG }])
      const again: string[] = []
      await migrateAll(one.db, one.pool, (line) => again.push(line))
      expect(again).toContain('적용할 마이그레이션이 없습니다.')
      await expect(assertCoreSchema(one.pool, TEST_DATABASE_URL)).resolves.toBeUndefined()
      await one.pool.query(`delete from core.schema_migrations where version = 2`)
      await expect(assertCoreSchema(one.pool, TEST_DATABASE_URL)).rejects.toThrow(/적용하지 않은 core 마이그레이션이 있습니다.*0002/)
    },
    60_000,
  )

  it('빈 DB 에서 올린 것과 스키마가 같다', async () => {
    const fresh = open(await createDatabase('fresh'))
    await migrateAll(fresh.db, fresh.pool, () => {})
    const upgraded = open(await createDatabase('upgraded'))
    await restore(upgraded)
    await migrateAll(upgraded.db, upgraded.pool, () => {})
    expect(await schemaOf(upgraded)).toEqual(await schemaOf(fresh))
  }, 60_000)

  it('0.2.0 을 거쳐 올린 것과 바로 올린 것이 같다 — 줄도 그대로다', async () => {
    const straight = open(await createDatabase('straight'))
    await restore(straight)
    await migrateAll(straight.db, straight.pool, () => {})
    const stepped = open(await createDatabase('stepped'))
    await restore(stepped)
    await migrateAllTo(stepped, '0040-org-id')
    const at020 = await contents(stepped)
    await migrateAll(stepped.db, stepped.pool, () => {})
    expect(await contents(stepped)).toEqual(at020)
    expect(await schemaOf(stepped)).toEqual(await schemaOf(straight))
  }, 60_000)

  it('서버가 줄을 쥐고 있으면 오래 매달리지 않고 실패하고, 아무것도 안 바뀐다', async () => {
    const one = open(await createDatabase('busy'))
    await restore(one)
    const holder = await one.pool.connect()
    await holder.query('begin')
    await holder.query('lock table public.pages in row exclusive mode')
    const started = Date.now()
    await expect(migrateAll(one.db, one.pool, () => {})).rejects.toThrow(/lock timeout/)
    expect(Date.now() - started).toBeLessThan(15_000)
    await holder.query('rollback')
    holder.release()
    expect((await one.pool.query(ORG_TABLES)).rows).toEqual([])
    await migrateAll(one.db, one.pool, () => {})
    expect((await one.pool.query(ORG_TABLES)).rows).toHaveLength(20)
  }, 60_000)

  it('내릴 수 없는 것을 내리라고 하면 조용히 지나가지 않는다', async () => {
    const one = open(await createDatabase('down'))
    await migrateAll(one.db, one.pool, () => {})
    await expect(migrateDown(one.db)).rejects.toThrow(/되돌릴 수 없는 마이그레이션입니다: 0041-tenant-rls/)
    await expect(migrateTo(one.db, '0041-tenant-rls')).resolves.toBeUndefined()
  }, 60_000)
})

describe('권한 — 역할과 앱 로그인', () => {
  it('앱 로그인은 조직의 표를 바로 못 읽고 withTenant 로만 읽는다 — 비밀번호 해시는 그 안에서 안 보인다', async () => {
    const database = await createDatabase('login')
    const owner = open(database)
    await restore(owner)
    await migrateAll(owner.db, owner.pool, () => {})
    const login = await createLogin('app')
    await grantAppLogin(owner.pool, login.name)
    const { db, pool } = open(database, login)

    await expect(pool.query('select 1 from public.projects')).rejects.toThrow(/permission denied/)
    expect((await pool.query('select password_hash from public.users limit 1')).rows).toHaveLength(1)
    expect((await pool.query('select name from public.kysely_migration')).rows.length).toBeGreaterThan(0)

    const count = await withTenant(db, DEFAULT_ORG, (trx) => trx.selectFrom('projects').select('id').execute(), 'roles')
    expect(count.length).toBeGreaterThan(0)
    await withTenant(
      db,
      DEFAULT_ORG,
      async (trx) => {
        await trx.selectFrom('users').select(['id', 'email', 'name', 'is_instance_admin', 'deactivated_at']).forShare().execute()
        await trx.selectFrom('sessions').select('id').forKeyShare().execute()
      },
      'roles',
    )
    const hash = withTenant(db, DEFAULT_ORG, (trx) => trx.selectFrom('users').select('password_hash').execute(), 'roles')
    await expect(hash).rejects.toThrow(/permission denied/)
    await expect(withSystem(db, (trx) => trx.selectFrom('projects').select('id').execute(), 'roles')).resolves.toHaveLength(count.length)
  }, 60_000)
})

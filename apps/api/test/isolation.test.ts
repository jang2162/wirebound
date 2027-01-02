/**
 * **조직의 격리.** 조직 둘의 줄을 표마다 하나씩 넣고, 한 조직의 트랜잭션에서 다른 조직의 줄을 읽기 · 넣기 · 고치기 · 지우기가 안 되는지 두 DB 모드에서
 * 본다. 슈퍼유저의 직접 질의로는 재지 않는다 — 정책을 우회해 늘 다 보인다.
 */
import { randomUUID } from 'node:crypto'
import { withAllOrgs, withSystem } from '@sillplate/db'
import { sql } from 'kysely'
import type { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { holdSession } from '../src/auth/session'
import { createDb, createPool } from '../src/db/client'
import { grantAppLogin, migrateAll } from '../src/db/migrate'
import type { DbHandle } from '../src/db/tx'
import { createTenants, DEFAULT_ORG_ID as A } from '../src/tenant'
import { TEST_DATABASE_URL } from './helpers'

const B = '01890000-0000-7000-8000-000000000002'
const RUN = randomUUID().replaceAll('-', '')
const SHA = 'a'.repeat(64)

/** 조직이 없는 표. 새 표는 `org_id` 와 정책을 갖거나, 까닭이 있으면 여기 적는다. */
const NO_ORG = ['admin_audit', 'invites', 'kysely_migration', 'kysely_migration_lock', 'password_resets', 'sessions', 'users']

type Row = Record<string, unknown>

/** 표마다 줄 하나. 앞의 것이 부모다. 두 조직의 slug · 테마 · 그림의 해시 · 토큰의 해시가 같다. */
function rowsOf(orgId: string, userId: string): [table: string, row: Row][] {
  const [project, menu, page, group] = Array.from({ length: 4 }, () => randomUUID())
  const org = { org_id: orgId }
  const inProject = { ...org, project_id: project }
  return [
    [
      'theme_packages',
      { ...org, theme_id: 'shop', version: '1.0.0', name: 't', sdk_range: '^1', manifest: '{}', files: '', size: 0, sha256: SHA },
    ],
    ['asset_blobs', { ...org, sha256: SHA, bytes: 'x', mime: 'image/png', size: 1, width: 1, height: 1 }],
    ['projects', { ...org, id: project, name: 'p', slug: 'shop', theme_id: 'shop', theme_version: '1.0.0' }],
    ['project_members', { ...inProject, user_id: userId, role: 'owner' }],
    ['menu_nodes', { ...inProject, id: menu, title: 'm', sort_order: 0 }],
    ['pages', { ...inProject, id: page, menu_node_id: menu, title: 'p', sort_order: 0, schema: '{}', schema_version: 1 }],
    ['revisions', { ...org, page_id: page, seq: 1, actor_type: 'cli', actor_label: 'x', ops: '[]', inverse: '[]' }],
    ['page_seq_floors', { ...inProject, page_id: page, head_seq: 1 }],
    ['project_menu_revs', { ...inProject, rev: 1 }],
    ['comments', { ...org, page_id: page, node_id: 'n', body: 'b', author_id: userId }],
    ['comment_tombstones', { ...inProject, comment_id: randomUUID(), page_id: page, author_id: userId, idempotency_key: 'k' }],
    ['snapshots', { ...inProject, tag: 'v1', payload: '{}', created_by: userId }],
    ['modules', { ...inProject, name: 'm', nodes: '[]', created_by: userId }],
    ['code_groups', { ...inProject, id: group, key: 'S', name: 's', sort_order: 0 }],
    ['code_items', { ...org, group_id: group, value: 'ON', name: 'o', sort_order: 0 }],
    ['project_view_prefs', { ...inProject, user_id: userId }],
    ['personal_modules', { ...org, owner_id: userId, name: 'm', nodes: '[]' }],
    ['personal_assets', { ...org, owner_id: userId, sha256: SHA, name: 'a' }],
    ['project_assets', { ...inProject, sha256: SHA, name: 'a' }],
    ['api_tokens', { ...inProject, user_id: userId, token_hash: 'h', name: 't' }],
  ]
}
const TABLES = rowsOf(A, A).map(([table]) => table)

const insert = (trx: DbHandle, table: string, row: Row) =>
  sql`insert into ${sql.table(table)} (${sql.join(Object.keys(row).map((name) => sql.ref(name)))})
    values (${sql.join(Object.values(row).map((value) => sql`${value}`))})`.execute(trx)

interface World {
  owner: DbHandle
  app: DbHandle
  close: () => Promise<void>
}

async function world(mode: 'roles' | 'single'): Promise<World> {
  const [database, login] = [`iso_${mode}_${RUN}`, `iso_${mode}_login_${RUN}`]
  const admin: Pool = createPool(TEST_DATABASE_URL)
  await admin.query(`create role ${login} login password 'pw'`)
  await admin.query(`create database ${database}${mode === 'single' ? ` owner ${login}` : ''}`)
  const at = (asLogin: boolean) => {
    const url = new URL(TEST_DATABASE_URL)
    url.pathname = `/${database}`
    if (asLogin) Object.assign(url, { username: login, password: 'pw' })
    const pool = createPool(url.href)
    return { db: createDb(pool), pool }
  }
  // single 은 역할을 못 만드는 로그인이 표의 주인이고, 앱도 그 로그인으로 붙는다.
  const [owner, app] = [at(mode === 'single'), at(true)]
  await migrateAll(owner.db, owner.pool, () => {})
  if (mode === 'roles') await grantAppLogin(owner.pool, login)
  return {
    owner: owner.db,
    app: app.db,
    close: async () => {
      await Promise.all([owner.db.destroy(), app.db.destroy()])
      await admin.query(`drop database ${database} with (force)`)
      await admin.query(`drop role ${login}`)
      await admin.end()
    },
  }
}

/** 정책이 막은 것. 권한 오류도 코드가 같아 문구로 가른다. */
const refusedByPolicy = expect.objectContaining({ code: '42501', message: expect.stringContaining('row-level security') })
const refusedByForeignKey = expect.objectContaining({ code: '23503' })

describe.each(['roles', 'single'] as const)('%s', (mode) => {
  let it_: World
  let userId: string
  let mine: Map<string, Row>
  let theirs: Map<string, Row>
  const inOrg = <T>(orgId: string, work: (trx: DbHandle) => Promise<T>) => createTenants(it_.app, mode, holdSession)(orgId).run(work)
  /** `work` 를 돌리고 되돌린다. 다음 케이스가 같은 줄을 쓴다. */
  const undone = async (orgId: string, work: (trx: DbHandle) => Promise<void>) => {
    const undo = new Error('undo')
    await expect(
      inOrg(orgId, async (trx) => {
        await work(trx)
        throw undo
      }),
    ).rejects.toBe(undo)
  }

  beforeAll(async () => {
    it_ = await world(mode)
    userId = (
      await it_.owner
        .insertInto('users')
        .values({ email: 'a@example.com', name: 'a', password_hash: 'x' })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id
    const [a, b] = [rowsOf(A, userId), rowsOf(B, userId)]
    for (const [orgId, rows] of [
      [A, a],
      [B, b],
    ] as const) {
      await inOrg(orgId, async (trx) => {
        for (const [table, row] of rows) await insert(trx, table, row)
      })
    }
    ;[mine, theirs] = [new Map(a), new Map(b)]
  }, 60_000)
  afterAll(() => it_.close())

  it('모든 표가 조직과 강제한 정책을 갖거나, 조직이 없는 것의 목록에 있다', async () => {
    const { rows } = await sql<{ name: string; org: boolean; guarded: boolean }>`
      select c.relname as name,
        exists (select from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and a.attnotnull and not a.atthasdef) as org,
        c.relrowsecurity and c.relforcerowsecurity
          and exists (select from pg_policy p where p.polrelid = c.oid and p.polname = 'tenant_isolation') as guarded
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by 1`.execute(it_.owner)
    expect(rows.filter((row) => row.org && row.guarded).map((row) => row.name)).toEqual([...TABLES].sort())
    expect(rows.filter((row) => !row.org || !row.guarded).map((row) => row.name)).toEqual(NO_ORG)
  })

  it.each(TABLES)('%s: 제 조직의 줄만 읽고 고치고 지운다. 다른 조직의 줄은 못 넣고 못 옮긴다', async (table) => {
    const target = sql.table(table)
    await undone(A, async (trx) => {
      expect((await sql`select org_id from ${target}`.execute(trx)).rows).toEqual([{ org_id: A }])
      expect((await sql`select 1 from ${target} where org_id = ${B}`.execute(trx)).rows).toEqual([])
      expect((await sql`update ${target} set org_id = org_id where org_id = ${B}`.execute(trx)).numAffectedRows).toBe(0n)
      expect((await sql`delete from ${target} where org_id = ${B}`.execute(trx)).numAffectedRows).toBe(0n)
      expect((await sql`update ${target} set org_id = org_id`.execute(trx)).numAffectedRows).toBe(1n)
    })
    await expect(inOrg(A, (trx) => insert(trx, table, theirs.get(table)!))).rejects.toEqual(refusedByPolicy)
    await expect(inOrg(A, (trx) => sql`update ${target} set org_id = ${B}`.execute(trx))).rejects.toEqual(refusedByPolicy)
    // 조직을 안 정한 연결에는 아무것도 없다. roles 의 앱 로그인은 표를 읽을 권한도 없다.
    const bare = sql`select 1 from ${target}`.execute(it_.app)
    if (mode === 'roles') await expect(bare).rejects.toThrow(/permission denied/)
    else expect((await bare).rows).toEqual([])
    // 다른 쪽의 줄은 그대로다.
    await undone(B, async (trx) => {
      expect((await sql`select org_id from ${target}`.execute(trx)).rows).toEqual([{ org_id: B }])
    })
  })

  it('다른 조직의 부모를 가리키는 줄은 외래 키가 막는다 — 조직의 표를 가리키는 외래 키 전부', async () => {
    const { rows } = await sql<{ child: string; columns: string[] }>`
      select conrelid::regclass::text as child,
        array(select attname::text from unnest(conkey) k join pg_attribute on attrelid = conrelid and attnum = k where attname <> 'org_id') as columns
      from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace
        and exists (select from pg_attribute a where a.attrelid = confrelid and a.attname = 'org_id')`.execute(it_.owner)
    expect(rows).toHaveLength(19)
    for (const { child, columns } of rows) {
      const parent = Object.fromEntries(
        columns.map((name) => [name, name === 'parent_id' ? theirs.get('menu_nodes')!.id : theirs.get(child)![name]]),
      )
      // 해시와 테마의 이름은 두 조직이 같다 — 상대에게만 있는 값으로 바꿔 가리킨다.
      if ('sha256' in parent) parent.sha256 = 'b'.repeat(64)
      if ('theme_version' in parent) parent.theme_version = '2.0.0'
      await inOrg(B, async (trx) => {
        await sql`insert into asset_blobs (org_id, sha256, bytes, mime, size, width, height)
          values (${B}, ${'b'.repeat(64)}, 'x', 'image/png', 1, 1, 1) on conflict do nothing`.execute(trx)
        await sql`insert into theme_packages (org_id, theme_id, version, name, sdk_range, manifest, files, size, sha256)
          values (${B}, 'shop', '2.0.0', 't', '^1', '{}', '', 0, ${SHA}) on conflict do nothing`.execute(trx)
      })
      const point = inOrg(A, (trx) =>
        sql`update ${sql.table(child)} set ${sql.join(Object.entries(parent).map(([name, value]) => sql`${sql.ref(name)} = ${value}`))}`.execute(
          trx,
        ),
      )
      await expect(point, `${child} (${columns.join(', ')})`).rejects.toEqual(refusedByForeignKey)
    }
    await inOrg(B, async (trx) => {
      await trx.deleteFrom('asset_blobs').where('sha256', '=', 'b'.repeat(64)).execute()
      await trx.deleteFrom('theme_packages').where('version', '=', '2.0.0').execute()
    })
  })

  it('마지막으로 쓰는 곳이 없어지면 제 조직의 그림만 지운다 — 정책을 우회하는 역할에서도 같다', async () => {
    const drop = async (trx: DbHandle) => {
      await trx.deleteFrom('project_assets').where('org_id', '=', A).execute()
      expect(await trx.selectFrom('asset_blobs').select('org_id').where('org_id', '=', A).execute()).toHaveLength(1)
      await trx.deleteFrom('personal_assets').where('org_id', '=', A).execute()
      expect(await trx.selectFrom('asset_blobs').select('org_id').where('org_id', '=', A).execute()).toEqual([])
    }
    await undone(A, drop)
    const undo = new Error('undo')
    await expect(
      withSystem(
        it_.app,
        async (trx) => {
          await drop(trx as DbHandle)
          expect(await (trx as DbHandle).selectFrom('asset_blobs').select('org_id').execute()).toEqual([{ org_id: B }])
          throw undo
        },
        mode,
      ),
    ).rejects.toBe(undo)
  })

  it('프로젝트를 지우면 제 조직의 것만 연쇄로 사라진다', async () => {
    await undone(A, async (trx) => {
      await trx.deleteFrom('projects').execute()
      await sql`select set_config('app.org_id', ${B}, true)`.execute(trx)
      for (const table of TABLES) expect((await sql`select 1 from ${sql.table(table)}`.execute(trx)).rows, table).toHaveLength(1)
    })
    expect(mine.size).toBe(20)
  })

  it('뒤의 마이그레이션은 withAllOrgs 안에서 모든 조직의 줄을 고친다 — 밖에서는 single 이 0줄이다', async () => {
    const undo = new Error('undo')
    const rename = async (trx: DbHandle) => (await sql`update public.pages set title = title`.execute(trx)).numAffectedRows
    await expect(
      it_.owner.transaction().execute(async (one) => {
        const trx = one as unknown as DbHandle
        expect(await withAllOrgs(one as never, (all) => rename(all as never))).toBe(2n)
        expect(await rename(trx)).toBe(mode === 'single' ? 0n : 2n)
        // 나온 뒤에는 다시 표의 주인이다.
        await sql`alter table public.pages add column probe int`.execute(trx)
        throw undo
      }),
    ).rejects.toBe(undo)
  })
})

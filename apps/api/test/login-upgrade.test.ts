/**
 * **0.3 으로 쓰던 서버를 올린다.** 0.3 의 스키마(core 는 db 의 것까지)에 사람과 세션과 토큰을 넣고, 이 판의 `migrate` 를 돌린 뒤 그 DB 에 앱을
 * 세운다. 다시 로그인하거나 비밀번호를 다시 정할 사람이 없어야 하고, **첫 설정이 다시 열리지 않아야 한다.** 슈퍼유저로 설치한 서버(`roles`)와 DB
 * 주인 로그인으로 설치한 서버(`single`) 둘 다 본다.
 */
import { randomUUID } from 'node:crypto'
import { coreDbSource, runMigrations } from '@sillplate/db'
import type { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app'
import { DEFAULT_SCRYPT_PARAMS, hashPassword } from '../src/auth/password'
import { hashTokenValue } from '../src/auth/token-hash'
import { createDb, createPool } from '../src/db/client'
import { grantAppLogin, migrateAll, migrateTo } from '../src/db/migrate'
import { MIGRATIONS } from '../src/db/migrations/index'
import type { DbHandle } from '../src/db/tx'
import { DEFAULT_ORG_ID } from '../src/tenant'
import { cookieOf, ORIGIN, SESSION_COOKIE, signIn, TEST_DATABASE_URL, testConfig, type TestContext } from './helpers'

const RUN = randomUUID().replaceAll('-', '')
/** 운영에서 따로 정해 쓰던 쿠키의 이름 */
const OLD_COOKIE = 'wb_prod'
const KOREAN = '비밀번호는 한글로'
const PEOPLE = {
  boss: { email: 'boss@example.com', name: '대표', password: 'short-8!', admin: true },
  long: { email: 'long@example.com', name: '긴 사람', password: 'x'.repeat(180) },
  hangul: { email: 'hangul@example.com', name: '한글', password: KOREAN.normalize('NFC') },
  /** 정규화를 들이기 전에 조합형으로 정했다. */
  decomposed: { email: 'decomposed@example.com', name: '조합형', password: '한글비번'.normalize('NFD') },
  common: { email: 'common@example.com', name: '흔한 것', password: 'password1234' },
  off: { email: 'off@example.com', name: '떠난 사람', password: 'gone-away-1', off: true },
} satisfies Record<string, { email: string; name: string; password: string; admin?: boolean; off?: boolean }>

let admin: Pool
const logins: string[] = []
beforeAll(() => {
  admin = createPool(TEST_DATABASE_URL)
})
afterAll(async () => {
  for (const name of logins) await admin.query(`drop role if exists ${name}`)
  await admin.end()
})

async function login(kind: string): Promise<{ name: string; password: string }> {
  const name = `lu_${kind}_${RUN}`
  await admin.query(`create role ${name} login password 'pw'`)
  logins.push(name)
  return { name, password: 'pw' }
}

interface Upgraded {
  ctx: TestContext
  ids: Record<string, string>
  projectId: string
  log: string[]
  owner: { db: DbHandle; pool: Pool }
}

const ttl = `now() + interval '20 days'`

async function withUpgraded(mode: 'roles' | 'single', fn: (up: Upgraded) => Promise<void>): Promise<void> {
  const database = `lu_${mode}_${randomUUID().slice(0, 8)}_${RUN}`.slice(0, 60)
  const owner = mode === 'single' ? await login(`owner${randomUUID().slice(0, 4)}`) : undefined
  await admin.query(`create database ${database}${owner ? ` owner ${owner.name}` : ''}`)
  const at = (who?: { name: string; password: string }) => {
    const url = new URL(TEST_DATABASE_URL)
    url.pathname = `/${database}`
    if (who) Object.assign(url, { username: who.name, password: who.password })
    return createPool(url.href)
  }
  const pool = at(owner)
  const db = createDb(pool)
  const opened = [db]
  try {
    // 0.3 이 올린 만큼만
    const last = Object.keys(MIGRATIONS).at(-1)!
    await runMigrations({
      pool,
      sources: [coreDbSource],
      service: { name: 'wirebound', migrate: () => migrateTo(db, last), pending: async () => 0 },
      log: () => {},
    })
    const ids: Record<string, string> = {}
    for (const [key, person] of Object.entries(PEOPLE) as [string, (typeof PEOPLE)['off'] & { admin?: boolean; off?: boolean }][]) {
      const scrypt = { ...DEFAULT_SCRYPT_PARAMS, N: 1024 }
      // 조합형으로 정한 사람의 해시는 그때의 글자 그대로다.
      const hash = key === 'decomposed' ? await rawHash(person.password) : await hashPassword(person.password, scrypt)
      const { rows } = await pool.query<{ id: string }>(
        `insert into public.users (email, name, password_hash, is_instance_admin, deactivated_at) values ($1, $2, $3, $4, case when $5 then now() end) returning id`,
        [person.email, person.name, hash, person.admin ?? false, person.off ?? false],
      )
      ids[key] = rows[0]!.id
      await pool.query(`insert into public.sessions (id, user_id, expires_at) values ($1, $2, ${ttl})`, [
        hashTokenValue(`old-${key}`),
        ids[key],
      ])
    }
    const client = await pool.connect()
    let projectId: string
    try {
      await client.query(`select set_config('app.org_id', $1, false), set_config('app.system', 'on', false)`, [DEFAULT_ORG_ID])
      const { rows } = await client.query<{ id: string }>(
        `insert into public.projects (org_id, name, slug, theme_id, theme_version) values ($1, '주문 관리자', 'orders', null, null) returning id`,
        [DEFAULT_ORG_ID],
      )
      projectId = rows[0]!.id
      await client.query(
        `insert into public.project_members (org_id, project_id, user_id, role) values ($1, $2, $3, 'owner'), ($1, $2, $4, 'editor')`,
        [DEFAULT_ORG_ID, projectId, ids.boss, ids.long],
      )
      await client.query(`insert into public.api_tokens (org_id, project_id, user_id, token_hash, name) values ($1, $2, $3, $4, 'wireb')`, [
        DEFAULT_ORG_ID,
        projectId,
        ids.long,
        hashTokenValue('wb_old_token'),
      ])
    } finally {
      client.release(true)
    }

    const log: string[] = []
    await migrateAll(db, pool, (line) => log.push(line))
    const app = await login(`app${randomUUID().slice(0, 4)}`)
    if (mode === 'roles') await grantAppLogin(pool, app.name)
    const appDb = mode === 'roles' ? createDb(at(app)) : db
    if (appDb !== db) opened.push(appDb)
    const server = await buildApp({ db: appDb, config: { ...testConfig(), sessionCookieName: OLD_COOKIE } })
    try {
      await fn({ ctx: { app: server, db }, ids, projectId, log, owner: { db, pool } })
    } finally {
      await server.close()
    }
  } finally {
    for (const one of opened) await one.destroy()
    await admin.query(`drop database if exists ${database} with (force)`)
  }
}

/** 정규화하지 않고 해시한다 — 그 규칙이 없던 때의 서버다. */
async function rawHash(password: string): Promise<string> {
  const { randomBytes, scryptSync } = await import('node:crypto')
  const { r, p } = DEFAULT_SCRYPT_PARAMS
  const salt = randomBytes(16)
  const sample = (await hashPassword('x', { ...DEFAULT_SCRYPT_PARAMS, N: 1024 })).split('$')
  const key = scryptSync(password, salt, Buffer.from(sample[5]!, 'base64').length, { N: 1024, r, p })
  return [...sample.slice(0, 4), salt.toString('base64'), key.toString('base64')].join('$')
}

const withOldCookie = (key: string) => ({ [OLD_COOKIE]: `old-${key}` })

describe.each(['roles', 'single'] as const)('0.3 에서 올린 서버(%s)', (mode) => {
  it('첫 설정이 열리지 않는다 — 로그에도, 공개 설정에도, 키를 대 보아도', async () => {
    await withUpgraded(mode, async ({ ctx, log }) => {
      expect(log).toContain(`적용: @sillplate/auth 0001_auth.sql`)
      const config = (await ctx.app.inject({ url: '/api/config' })).json()
      expect(config.auth.setup).toEqual({ required: false })
      const printed: string[] = []
      await ctx.app.logins.announceSetup((line) => printed.push(line))
      expect(printed).toEqual([])
      const tried = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/setup',
        headers: { origin: ORIGIN },
        payload: {
          key: 'x'.repeat(40),
          organizationName: '남',
          username: 'intruder',
          password: 'orange-tray-4471',
          signInPolicy: 'password',
        },
      })
      expect(tried.statusCode).toBeGreaterThanOrEqual(400)
      expect(tried.statusCode).toBeLessThan(500)
      await expect(ctx.app.logins.createSetupKey((line) => printed.push(line))).rejects.toThrow()
      expect(printed.join('')).not.toContain('/setup#')
      const { rows } = await ctx.app.logins.listAccounts().then((accounts) => ({ rows: accounts.map((account) => account.username) }))
      expect(rows).not.toContain('intruder')
    })
  }, 60_000)

  it('쓰던 비밀번호로 그대로 들어온다 — 짧은 것, 180자, 흔한 것, 완성형과 조합형. 번호와 관리자도 그대로다', async () => {
    await withUpgraded(mode, async ({ ctx, ids }) => {
      const enters = async (email: string, password: string) => {
        const res = await signIn(ctx, email, password)
        expect([email, res.statusCode, res.json().status]).toEqual([email, 200, 'signed_in'])
        return (await ctx.app.inject({ url: '/api/auth/me', cookies: cookieOf(res) })).json()
      }
      expect(await enters('Boss@Example.com', PEOPLE.boss.password)).toEqual({
        id: ids.boss,
        email: PEOPLE.boss.email,
        name: PEOPLE.boss.name,
        isInstanceAdmin: true,
      })
      expect(await enters(PEOPLE.long.email, PEOPLE.long.password)).toMatchObject({ id: ids.long, isInstanceAdmin: false })
      await enters(PEOPLE.common.email, PEOPLE.common.password)
      await enters(PEOPLE.hangul.email, KOREAN.normalize('NFC'))
      await enters(PEOPLE.hangul.email, KOREAN.normalize('NFD'))
      await enters(PEOPLE.decomposed.email, PEOPLE.decomposed.password)
      const off = await signIn(ctx, PEOPLE.off.email, PEOPLE.off.password)
      expect([off.statusCode, off.json().userMessage]).toEqual([403, '비활성화된 계정입니다. 관리자에게 문의하세요.'])
    })
  }, 60_000)

  it('따로 정한 이름의 옛 쿠키가 새 쿠키로 이어진다 — 한꺼번에 온 요청에도 세션은 하나이고, 옛 쿠키도 산다', async () => {
    await withUpgraded(mode, async ({ ctx, ids }) => {
      const answers = await Promise.all(
        Array.from({ length: 12 }, () => ctx.app.inject({ url: '/api/auth/me', cookies: withOldCookie('boss') })),
      )
      expect(answers.map((res) => res.statusCode)).toEqual(Array.from({ length: 12 }, () => 200))
      const fresh = cookieOf(answers.find((res) => res.cookies.some((cookie) => cookie.name === SESSION_COOKIE))!)
      expect((await ctx.app.inject({ url: '/api/auth/me', cookies: fresh })).json().id).toBe(ids.boss)
      expect((await sessions(ctx, ids.boss!)).length).toBe(1)
      // 되돌린 0.3 에서도 로그인된 채여야 한다.
      expect((await ctx.db.selectFrom('sessions').select('id').where('user_id', '=', ids.boss!).execute()).length).toBe(1)

      expect((await ctx.app.inject({ url: '/api/auth/me', cookies: withOldCookie('off') })).statusCode).toBe(401)
      const out = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/sign-out',
        headers: { origin: ORIGIN },
        cookies: { ...fresh, ...withOldCookie('boss') },
      })
      expect(out.statusCode).toBe(204)
      for (const cookies of [fresh, withOldCookie('boss')])
        expect((await ctx.app.inject({ url: '/api/auth/me', cookies })).statusCode).toBe(401)
    })
  }, 60_000)

  it('쓰던 토큰으로 읽고 고치고, 옛 쿠키로 온 첫 저장도 된다', async () => {
    await withUpgraded(mode, async ({ ctx, projectId }) => {
      const bearer = { authorization: 'Bearer wb_old_token' }
      expect((await ctx.app.inject({ url: `/api/projects/${projectId}/tree`, headers: bearer })).statusCode).toBe(200)
      const add = { method: 'POST' as const, url: `/api/projects/${projectId}/menu` }
      const viaToken = await ctx.app.inject({ ...add, headers: bearer, payload: { parentId: null, title: '토큰이 만든 메뉴' } })
      expect(viaToken.statusCode, viaToken.body).toBe(201)
      const viaCookie = await ctx.app.inject({ ...add, cookies: withOldCookie('boss'), payload: { parentId: null, title: '첫 저장' } })
      expect(viaCookie.statusCode, viaCookie.body).toBe(201)
    })
  }, 60_000)

  it('migrate 를 다시 돌려도 같고, 그사이 앞 버전이 바꾼 비밀번호와 만든 계정을 가져온다', async () => {
    await withUpgraded(mode, async ({ ctx, owner }) => {
      expect((await signIn(ctx, PEOPLE.boss.email, PEOPLE.boss.password)).statusCode).toBe(200)
      const hash = await hashPassword('changed-by-0.3', { ...DEFAULT_SCRYPT_PARAMS, N: 1024 })
      await owner.pool.query('update public.users set password_hash = $1 where email = $2', [hash, PEOPLE.boss.email])
      await owner.pool.query(`insert into public.users (email, name, password_hash) values ('late@example.com', '늦은 사람', $1)`, [hash])
      const again: string[] = []
      await migrateAll(owner.db, owner.pool, (line) => again.push(line))
      expect(again).toContain('적용할 마이그레이션이 없습니다.')
      expect((await signIn(ctx, PEOPLE.boss.email, PEOPLE.boss.password)).statusCode).toBe(401)
      expect((await signIn(ctx, PEOPLE.boss.email, 'changed-by-0.3')).statusCode).toBe(200)
      expect((await signIn(ctx, 'late@example.com', 'changed-by-0.3')).statusCode).toBe(200)
    })
  }, 60_000)
})

async function sessions(ctx: TestContext, userId: string): Promise<string[]> {
  const { sessionIds } = await import('./helpers')
  return sessionIds(ctx.db, userId)
}

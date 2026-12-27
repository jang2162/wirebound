/** `wirebound-server` 를 이미지의 진입점과 같은 모양으로, 진짜 프로세스와 제 DB 로 부른다. */
import { type ChildProcess, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { Pool } from 'pg'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MIGRATIONS } from '../src/db/migrations/index'
import { TEST_DATABASE_URL } from './helpers'

const BIN = fileURLToPath(new URL('../bin/wirebound-server', import.meta.url))
const DUMP = new URL('./fixtures/0.1.2/dump.sql', import.meta.url)
const WAIT = { timeout: 30_000, interval: 100 }

let name: string
let url: string
let env: Record<string, string>
const running = new Set<ChildProcess>()

async function onServer(database: string, text: string): Promise<Record<string, unknown>[]> {
  const target = new URL(TEST_DATABASE_URL)
  target.pathname = `/${database}`
  const pool = new Pool({ connectionString: target.href, max: 1 })
  try {
    return (await pool.query(text)).rows
  } finally {
    await pool.end()
  }
}

async function freePort(): Promise<string> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  await new Promise((resolve) => server.close(resolve))
  return String(port)
}

beforeEach(async () => {
  name = `cli_${randomUUID().replaceAll('-', '')}_test`
  await onServer(new URL(TEST_DATABASE_URL).pathname.slice(1), `create database ${name}`)
  const target = new URL(TEST_DATABASE_URL)
  target.pathname = `/${name}`
  url = target.href
  env = { DATABASE_URL: url, HOST: '127.0.0.1', PORT: await freePort(), LOG_LEVEL: 'warn' }
})
afterEach(async () => {
  for (const child of running) child.kill('SIGKILL')
  running.clear()
  await onServer(new URL(TEST_DATABASE_URL).pathname.slice(1), `drop database ${name} with (force)`)
})

function start(args: string[], more: Record<string, string> = {}) {
  const child = spawn(BIN, args, { env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, ...env, ...more } })
  running.add(child)
  const io = { out: '', err: '' }
  child.stdout.on('data', (chunk) => (io.out += chunk))
  child.stderr.on('data', (chunk) => (io.err += chunk))
  const done = new Promise<{ code: number | null; out: string; err: string }>((resolve) =>
    child.on('close', (code) => {
      running.delete(child)
      resolve({ code, ...io })
    }),
  )
  return { child, done }
}
const cli = (args: string[], more?: Record<string, string>) => {
  const { child, done } = start(args, more)
  child.stdin.end()
  return done
}
const health = async () => (await fetch(`http://127.0.0.1:${env.PORT}/health`).catch(() => null))?.status

describe('wirebound-server', () => {
  it('빈 DB: 뜨지 않고 → migrate → 두 번째는 할 일이 없고 → 뜨고 → 신호에 0 으로 끝난다', async () => {
    const refused = await cli([])
    expect([refused.code, refused.err]).toEqual([1, expect.stringContaining('마이그레이션 0건')])
    expect((await cli(['migrate', 'status'])).out).toMatch(/정해지지 않음[^]*core 적용됨: 없음[^]*0001-users-sessions/)

    const migrated = await cli(['migrate'], {
      WIREBOUND_SEED_USER_EMAIL: 'me@example.com',
      WIREBOUND_SEED_USER_PASSWORD: randomUUID(),
      WIREBOUND_SEED_USER_ADMIN: '1',
    })
    expect([migrated.code, migrated.err]).toEqual([0, ''])
    expect(migrated.out).toMatch(/DB 모드: roles/)
    const again = await cli(['migrate'])
    expect([again.code, again.out]).toEqual([0, expect.stringContaining('적용할 마이그레이션이 없습니다')])
    expect((await cli(['migrate', 'status'])).out).toMatch(/DB 모드: roles[^]*core 미적용: 없음[^]*wirebound 미적용: 없음/)
    expect((await cli(['admin', 'list'])).out).toContain('me@example.com')

    const server = start([])
    await vi.waitFor(async () => expect(await health()).toBe(200), WAIT)
    // 이 앱의 마이그레이션이 빠진 DB 로 바뀌면(백업 복원) 준비되지 않은 것이다.
    const ready = async () => (await fetch(`http://127.0.0.1:${env.PORT}/ready`)).status
    expect(await ready()).toBe(200)
    const last = Object.keys(MIGRATIONS).at(-1)!
    const [row] = await onServer(name, `delete from public.kysely_migration where name = '${last}' returning timestamp`)
    expect(await ready()).toBe(503)
    await onServer(name, `insert into public.kysely_migration values ('${last}', '${String(row!.timestamp)}')`)
    expect(await ready()).toBe(200)
    server.child.kill('SIGTERM')
    expect((await server.done).code).toBe(0)
  }, 90_000)

  it('0.1.2 의 DB 를 그대로 물리면 뜨지 않고, MIGRATE_ON_START 면 올리고 뜬다', async () => {
    await onServer(name, readFileSync(DUMP, 'utf8'))
    const before = await onServer(
      name,
      'select (select count(*) from public.pages) pages, (select count(*) from public.revisions) revisions',
    )
    const refused = await cli(['serve'])
    expect([refused.code, refused.err]).toEqual([1, expect.stringContaining('미적용: 0040-org-id')])

    const server = start(['serve'], { MIGRATE_ON_START: 'true' })
    await vi.waitFor(async () => expect(await health()).toBe(200), WAIT)
    server.child.kill('SIGTERM')
    expect((await server.done).code).toBe(0)
    expect(
      await onServer(name, 'select (select count(*) from public.pages) pages, (select count(*) from public.revisions) revisions'),
    ).toEqual(before)
    // 0001 부터 다시 돌지 않았다.
    expect(await onServer(name, 'select count(*)::int as n from public.kysely_migration')).toEqual([{ n: Object.keys(MIGRATIONS).length }])
  }, 90_000)

  it('grant-app-login 은 compose 처럼 부르면 로그인을 만들고 비밀번호를 맞춘다 — 그 로그인으로 뜨고, 다시 불러도 같다', async () => {
    const [owner, app] = ['own', 'app'].map((kind) => `${kind}_${randomUUID().replaceAll('-', '')}`) as [string, string]
    // 접속 주소나 SQL 의 글자를 깨는 것들. compose 는 이 값을 주소에 끼우지 않고 PGPASSWORD 로 준다.
    const password = `p@/:#?'"$\\ ${randomUUID()}`
    const literal = `'${password.replaceAll("'", "''")}'`
    const as = (user: string) => {
      const target = new URL(url)
      target.username = user
      target.password = ''
      return { DATABASE_URL: target.href, PGPASSWORD: password }
    }
    try {
      // public 을 모두에게 열어 두지 않은 설치. 다시 만든 스키마도 이렇다.
      await onServer(name, 'revoke all on schema public from public')
      expect((await cli(['migrate'])).code).toBe(0)
      // 주소에 비밀번호가 있으면 만들지 않는다. 로그인을 따로 만드는 설치다.
      const missing = await cli(['grant-app-login', app])
      expect([missing.code, missing.err]).toEqual([1, expect.stringContaining(app)])

      await onServer(name, `create role ${owner} superuser login password ${literal}`)
      const from = performance.now()
      const made = await cli(['grant-app-login', app], as(owner))
      expect([made.code, made.err]).toEqual([0, ''])
      // 배포는 이것이 끝날 때까지 내려가 있다. 풀을 닫지 않으면 놀던 연결이 끊기는 10초 뒤에야 끝난다.
      expect(performance.now() - from).toBeLessThan(9_000)
      await onServer(name, `alter role ${app} password 'old'`)
      const again = await cli(['grant-app-login', app], as(owner))
      expect([again.code, again.err]).toEqual([0, ''])
      expect(made.out + again.out).not.toContain(password)
      const roles = await onServer(name, `select rolsuper, rolbypassrls, rolcanlogin from pg_roles where rolname = '${app}'`)
      expect(roles).toEqual([{ rolsuper: false, rolbypassrls: false, rolcanlogin: true }])

      const server = start(['serve'], as(app))
      await vi.waitFor(async () => expect(await health()).toBe(200), WAIT)
      expect((await fetch(`http://127.0.0.1:${env.PORT}/ready`)).status).toBe(200)
      server.child.kill('SIGTERM')
      expect((await server.done).code).toBe(0)

      expect((await cli(['grant-app-login', owner], as(owner))).code, '슈퍼유저').toBe(1)
    } finally {
      for (const role of [app, owner]) {
        await onServer(name, `drop owned by ${role}`).catch(() => {})
        await onServer(name, `drop role if exists ${role}`)
      }
    }
  }, 90_000)

  it('migrate --require-roles 는 역할을 못 만드는 로그인이면 아무것도 바꾸기 전에 멈춘다 — 안 주면 single 로 올라간다', async () => {
    const plain = `plain_${randomUUID().replaceAll('-', '')}`
    const target = new URL(url)
    target.username = plain
    target.password = 'pw'
    const as = { DATABASE_URL: target.href }
    try {
      await onServer(name, `create role ${plain} login password 'pw'`)
      await onServer(name, `grant create on database ${name} to ${plain}`)
      await onServer(name, `grant all on schema public to ${plain}`)
      const refused = await cli(['migrate', '--require-roles'], as)
      expect([refused.code, refused.err]).toEqual([1, expect.stringMatching(new RegExp(`${plain}.*슈퍼유저`))])
      const tables = `select count(*)::int n from pg_class where relnamespace::regnamespace::text in ('public', 'core')`
      expect(await onServer(name, tables)).toEqual([{ n: 0 }])

      const single = await cli(['migrate'], as)
      expect([single.code, single.out]).toEqual([0, expect.stringContaining('DB 모드: single')])
      expect((await cli(['migrate', '--require-roles'], as)).code, '이미 single').toBe(1)
    } finally {
      await onServer(name, `drop owned by ${plain} cascade`).catch(() => {})
      await onServer(name, `drop role if exists ${plain}`)
    }
  }, 90_000)

  it('config check 는 비밀 값을 가리고, 틀린 설정과 모르는 명령은 0 이 아니다', async () => {
    const secret = randomUUID()
    const ok = await cli(['config', 'check'], { WIREBOUND_SEED_USER_PASSWORD: secret })
    expect([ok.code, ok.out]).toEqual([0, expect.stringMatching(/설정 정상[^]*DB 모드: 정해지지 않음/)])
    expect(ok.out).not.toContain(secret)
    const bad = await cli(['config', 'check'], { PORT: 'abc' })
    expect([bad.code, bad.err]).toEqual([1, expect.stringContaining('PORT')])
    const unknown = await cli(['nope'])
    expect([unknown.code, unknown.err]).toEqual([2, expect.stringContaining('사용법')])
  }, 60_000)
})

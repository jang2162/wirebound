/** `wirebound-server` 를 이미지의 진입점과 같은 모양으로, 진짜 프로세스와 제 DB 로 부른다. */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MIGRATIONS } from '../src/db/migrations/index'
import { openBench, WAIT, type Bench } from './server-bench'

const DUMP = new URL('./fixtures/0.1.2/dump.sql', import.meta.url)

let bench: Bench
let name: string
let url: string
let env: Bench['env']
let onServer: Bench['onServer']
let start: Bench['start']
let cli: Bench['cli']
let health: Bench['health']

beforeEach(async () => {
  bench = await openBench()
  ;({ name, url, env, onServer, start, cli, health } = bench)
})
afterEach(() => bench.close())

describe('wirebound-server', () => {
  it('빈 DB: 뜨지 않고 → migrate → 두 번째는 할 일이 없고 → 뜨고 → 신호에 0 으로 끝난다', async () => {
    const refused = await cli([])
    expect([refused.code, refused.err]).toEqual([1, expect.stringContaining('마이그레이션 0건')])
    expect((await cli(['migrate', 'status'])).out).toMatch(/정해지지 않음[^]*core 적용됨: 없음[^]*0001-users-sessions/)

    const migrated = await cli(['migrate'])
    expect([migrated.code, migrated.err]).toEqual([0, ''])
    expect(migrated.out).toMatch(/DB 모드: roles/)
    const again = await cli(['migrate'])
    expect([again.code, again.out]).toEqual([0, expect.stringContaining('적용할 마이그레이션이 없습니다')])
    expect((await cli(['migrate', 'status'])).out).toMatch(/DB 모드: roles[^]*core 미적용: 없음[^]*wirebound 미적용: 없음/)
    expect((await cli(['admin', 'list'])).out).toContain('계정이 없습니다')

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
    const ok = await cli(['config', 'check'], { AUTH_SECRET: secret })
    expect([ok.code, ok.out]).toEqual([0, expect.stringMatching(/설정 정상[^]*DB 모드: 정해지지 않음/)])
    expect(ok.out).not.toContain(secret)
    const bad = await cli(['config', 'check'], { PORT: 'abc' })
    expect([bad.code, bad.err]).toEqual([1, expect.stringContaining('PORT')])
    const unknown = await cli(['nope'])
    expect([unknown.code, unknown.err]).toEqual([2, expect.stringContaining('사용법')])
    const without = await cli(['serve'], { AUTH_SECRET: '', SECRET_ENCRYPTION_KEYS: '' })
    expect([without.code, without.err]).toEqual([1, expect.stringMatching(/AUTH_SECRET[^]*SECRET_ENCRYPTION_KEYS/)])
  }, 60_000)

  it('admin: 계정을 만들고, 이메일이나 사용자 이름으로 지정하고 해제하고, 없어진 명령은 대신할 것을 알리고 1 로 끝난다', async () => {
    expect((await cli(['migrate'])).code).toBe(0)
    const password = `correct-${randomUUID()}`
    const made = await cli(['admin', 'create', 'boss'], undefined, `${password}\n`)
    expect([made.code, made.out.includes(password)]).toEqual([0, false])
    await onServer(name, `insert into public.users (email, name, password_hash) values ('bob@example.com', '밥', 'x')`)
    expect((await cli(['migrate'])).code).toBe(0)

    expect((await cli(['admin', 'grant', 'Bob@Example.com'])).out).toContain('관리자로 지정했습니다')
    const again = await cli(['admin', 'grant', 'bob@example.com'])
    expect([again.code, again.err]).toEqual([1, expect.stringContaining('이미 관리자입니다')])
    const list = (await cli(['admin', 'list'])).out
    expect(list.split('\n').filter(Boolean)).toEqual(['bob   관리자  bob@example.com', 'boss  관리자  -'])
    expect((await cli(['admin', 'revoke', 'boss'])).code).toBe(0)
    const nobody = await cli(['admin', 'grant', 'boss@noemail.invalid'])
    expect([nobody.code, nobody.err]).toEqual([1, expect.stringContaining('계정이 없습니다')])
    expect((await cli(['admin', 'list'])).out).not.toContain('noemail.invalid')

    await onServer(name, `update public.users set is_instance_admin = false, deactivated_at = now() where email = 'bob@example.com'`)
    const off = await cli(['admin', 'grant', 'bob@example.com'])
    expect([off.code, off.err]).toEqual([1, expect.stringContaining('비활성 계정입니다')])

    const unlock = await cli(['unlock-login', 'bob@example.com'])
    expect([unlock.code, unlock.err]).toEqual([1, expect.stringContaining('15분 뒤 저절로 풀리고')])
    const reset = await cli(['reset-password', 'bob@example.com'])
    expect([reset.code, reset.err]).toEqual([1, expect.stringContaining('admin reset-link <이메일이나 사용자 이름>')])
    const link = await cli(['admin', 'reset-link', 'boss'])
    expect([link.code, link.out]).toEqual([0, expect.stringMatching(/\/recover#\S{20,}/)])

    // 활성 관리자가 없는 서버는 뜨면서 그렇다고 말한다. 쓰는 데는 문제가 없다.
    const server = start(['serve'])
    await vi.waitFor(async () => expect(await health()).toBe(200), WAIT)
    server.child.kill('SIGTERM')
    const { out } = await server.done
    expect(out).toContain('활성 서비스 관리자가 없습니다')
    expect(out).not.toContain('/setup#')
  }, 90_000)

  it('admin lock-for-rollback 은 들어갈 관리자가 없으면 1 로 끝나고, migrate 는 풀지 않고 서버가 뜰 때 푼다', async () => {
    expect((await cli(['migrate'])).code).toBe(0)
    expect((await cli(['admin', 'create', 'boss'], undefined, `correct-${randomUUID()}\n`)).code).toBe(0)
    const hash = async () => (await onServer(name, 'select password_hash as h from public.users'))[0]!.h
    const before = await hash()
    const none = await cli(['admin', 'lock-for-rollback'])
    expect([none.code, none.out]).toEqual([0, expect.stringContaining('잠글 것이 없습니다')])

    await onServer(name, `update core."user" set second_factor = true`)
    const locked = await cli(['admin', 'lock-for-rollback'])
    expect([locked.code, locked.out, locked.err]).toEqual([
      1,
      expect.stringContaining('잠갔습니다: boss'),
      expect.stringContaining('로그인할 수 있는 관리자가 없습니다'),
    ])
    const kept = await hash()
    expect(kept).not.toBe(before)
    expect((await cli(['migrate'])).code).toBe(0)
    expect(await hash()).toBe(kept)

    const server = start(['serve'])
    await vi.waitFor(async () => expect(await health()).toBe(200), WAIT)
    expect(await hash()).toBe(before)
    server.child.kill('SIGTERM')
    expect((await server.done).code).toBe(0)
  }, 90_000)
})

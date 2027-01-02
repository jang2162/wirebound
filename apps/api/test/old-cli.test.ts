/**
 * **이미 나간 CLI 의 로그인**(`src/auth/old-cli.ts` · `src/routes/auth.ts`). 비밀번호로 쿠키를 받고, 그것으로 토큰을 만들고, 로그아웃한다.
 * 진짜 나간 판을 서버에 붙여 견주는 것은 `scripts/published-clients.mjs` 가 한다. 여기서는 그 쿠키로 되는 것과 안 되는 것, 그리고 **확인한
 * 다음에 쿠키나 토큰을 만드는 사이에 비밀번호가 바뀌거나 2단계 인증이 켜지는 틈**을 잰다.
 */
import { Writable } from 'node:stream'
import { sql } from 'kysely'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RegisteredRoute } from '../src/app'
import { CLI_COOKIE, CLI_PREFIX } from '../src/auth/old-cli'
import { LOGIN_FAILED, RELOAD, SECOND_FACTOR_NEEDED, SECOND_FACTOR_ON } from '../src/routes/auth'
import { admin, adminOf, GOOD_PASSWORD, heldBackend, settledOrQueued } from './accounts-fixtures'
import {
  addAccount,
  createProject,
  getTestDb,
  ORIGIN,
  resetRealData,
  SESSION_COOKIE,
  signIn,
  signup,
  testConfig,
  withApi,
  withProxiedRealApi,
  type SignedUpUser,
  type TestContext,
} from './helpers'

type CliCookie = Record<string, string>

function cliLogin(ctx: TestContext, who: SignedUpUser, more: { password?: string; headers?: Record<string, string>; from?: string } = {}) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: who.user.email, password: more.password ?? who.password },
    headers: more.headers ?? {},
    ...(more.from === undefined ? {} : { remoteAddress: more.from }),
  })
}

async function cliCookie(ctx: TestContext, who: SignedUpUser): Promise<CliCookie> {
  const res = await cliLogin(ctx, who)
  expect(res.statusCode, res.body).toBe(200)
  expect(res.cookies.map((cookie) => cookie.name)).toEqual([CLI_COOKIE])
  return { [CLI_COOKIE]: res.cookies[0]!.value }
}

const makeToken = (ctx: TestContext, projectId: string, cookies: CliCookie, headers: Record<string, string> = {}) =>
  ctx.app.inject({ method: 'POST', url: `/api/projects/${projectId}/tokens`, cookies, headers, payload: { name: 'wireb' } })

const changePassword = (ctx: TestContext, who: SignedUpUser) =>
  ctx.app.inject({
    method: 'POST',
    url: '/api/auth/change-password',
    headers: { origin: ORIGIN },
    cookies: who.cookie,
    payload: { currentPassword: who.password, newPassword: GOOD_PASSWORD },
  })

/** 등록을 마친 순간 꾸러미가 적는 것이다. */
const turnOnSecondFactor = (ctx: TestContext, who: SignedUpUser) =>
  sql`update core."user" set second_factor = true where id = ${who.user.id}`.execute(ctx.db)

const message = (res: { json: () => { error: { message: string } } }) => res.json().error.message

describe('로그인, 토큰, 로그아웃', () => {
  it('나간 CLI 가 하는 차례가 그대로 된다 — 답의 몸은 0.3 과 같고, 로그아웃한 쿠키는 401 이다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const project = await createProject(ctx, me.cookie)
      const res = await cliLogin(ctx, me)
      expect(res.json()).toEqual({ id: me.user.id, email: me.user.email, name: me.user.name, isInstanceAdmin: false })
      const cookies = { [CLI_COOKIE]: res.cookies[0]!.value }
      const issued = await makeToken(ctx, project.id, cookies)
      expect(issued.statusCode, issued.body).toBe(201)
      const read = await ctx.app.inject({
        url: `/api/projects/${project.id}/tree`,
        headers: { authorization: `Bearer ${issued.json().value}` },
      })
      expect(read.statusCode).toBe(200)
      expect((await ctx.app.inject({ method: 'POST', url: '/api/auth/logout', cookies })).statusCode).toBe(204)
      expect((await ctx.app.inject({ method: 'POST', url: '/api/auth/logout', cookies })).statusCode).toBe(401)
      expect((await makeToken(ctx, project.id, cookies)).statusCode).toBe(401)
    })
  })

  it('그 쿠키로 되는 것은 로그인, 토큰 만들기, 로그아웃 셋뿐이다 — 등록된 라우트를 모두 불러 본다', async () => {
    const routes: RegisteredRoute[] = []
    await withApi(
      async (ctx) => {
        const me = await adminOf(ctx)
        const project = await createProject(ctx, me.cookie)
        const cookies = await cliCookie(ctx, me)
        const shared = new Set(ctx.app.logins.routes.map((route) => route.path))
        const opened: string[] = []
        let asked = 0
        for (const route of routes) {
          if (route.method === 'HEAD' || route.url.endsWith('/ws')) continue
          // 그 셋은 위 케이스가 부른다. 로그아웃은 쿠키를 지우므로 여기서 부르지 않는다.
          const url = route.url.replace(':projectId', project.id).replace(/:\w+|\*/g, '00000000-0000-4000-8000-000000000000')
          const send = (jar: CliCookie) =>
            ctx.app.inject({
              method: route.method as 'GET',
              url,
              cookies: jar,
              ...(route.method === 'GET' || route.method === 'DELETE' ? {} : { payload: {} }),
            })
          if (route.url === '/api/auth/logout') continue
          const bare = await send({})
          const withCookie = await send(cookies)
          asked += 1
          // 이 쿠키를 실어도 아무것도 안 실은 것과 같다.
          if (withCookie.statusCode !== bare.statusCode) opened.push(`${route.method} ${route.url}`)
          if (shared.has(route.url))
            expect(withCookie.cookies.filter((cookie) => cookie.name === SESSION_COOKIE && cookie.value !== '')).toEqual([])
        }
        expect(asked).toBeGreaterThan(100)
        expect(opened.sort()).toEqual(['POST /api/projects/:projectId/tokens', 'POST /api/v1/orgs/:orgSlug/projects/:projectId/tokens'])
      },
      { onRoute: (route) => routes.push(route) },
    )
  }, 60_000)

  it('쿠키의 값을 웹의 쿠키나 0.3 의 쿠키에 옮겨 담아도 들어오지 못한다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const value = (await cliCookie(ctx, me))[CLI_COOKIE]!
      for (const name of [SESSION_COOKIE, testConfig().sessionCookieName]) {
        const res = await ctx.app.inject({ url: '/api/auth/me', cookies: { [name]: value } })
        expect([name, res.statusCode]).toEqual([name, 401])
      }
      // 되돌린 0.3 은 쿠키의 해시를 그대로 찾는다. 앞에 붙인 글자 때문에 맞지 않는다.
      const { rows } = await sql<{ id: string }>`select id from public.sessions where user_id = ${me.user.id}`.execute(ctx.db)
      expect(rows.every((row) => row.id.startsWith(CLI_PREFIX))).toBe(true)
      expect(rows.length).toBe(1)
    })
  })

  it('10분이면 끝난다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const project = await createProject(ctx, me.cookie)
      const cookies = await cliCookie(ctx, me)
      const { rows } = await sql<{ seconds: number }>`
        select extract(epoch from expires_at - now())::int as seconds from public.sessions where user_id = ${me.user.id}`.execute(ctx.db)
      expect(rows[0]!.seconds).toBeGreaterThan(590)
      expect(rows[0]!.seconds).toBeLessThanOrEqual(601)
      await sql`update public.sessions set expires_at = now() - interval '1 second' where user_id = ${me.user.id}`.execute(ctx.db)
      expect((await makeToken(ctx, project.id, cookies)).statusCode).toBe(401)
    })
  })

  it('브라우저가 보낸 요청이면 받지 않는다 — 로그인은 새로고침하라고 하고, 쿠키는 없는 것으로 본다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const project = await createProject(ctx, me.cookie)
      const cookies = await cliCookie(ctx, me)
      for (const headers of [{ origin: ORIGIN }, { 'sec-fetch-site': 'same-origin' }] as Record<string, string>[]) {
        const res = await cliLogin(ctx, me, { headers })
        expect([res.statusCode, message(res), res.cookies]).toEqual([409, RELOAD, []])
        expect((await makeToken(ctx, project.id, cookies, headers)).statusCode).toBe(401)
      }
    })
  })

  it('열어 둔 0.3 의 화면도 로그아웃은 된다 — 그 세션이 끝난다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const out = await ctx.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { origin: ORIGIN }, cookies: me.cookie })
      expect(out.statusCode).toBe(204)
      expect((await ctx.app.inject({ url: '/api/auth/me', cookies: me.cookie })).statusCode).toBe(401)
    })
  })
})

describe('거절', () => {
  it('틀린 비밀번호 · 없는 이메일 · 한 글자 비밀번호는 같은 401 이다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const answers = [
        await cliLogin(ctx, me, { password: '틀린 비밀번호' }),
        await cliLogin(ctx, me, { password: 'x' }),
        await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'nobody@example.com', password: 'whatever12' } }),
      ]
      for (const res of answers) expect([res.statusCode, message(res)]).toEqual([401, LOGIN_FAILED])
    })
  })

  it('2단계 인증을 켠 계정은 맞는 비밀번호에만 403 과 길을 알린다 — 틀린 비밀번호에는 켰는지 알리지 않는다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      await turnOnSecondFactor(ctx, me)
      const right = await cliLogin(ctx, me)
      expect([right.statusCode, message(right), right.cookies]).toEqual([403, SECOND_FACTOR_ON, []])
      const wrong = await cliLogin(ctx, me, { password: 'not-the-password' })
      expect([wrong.statusCode, message(wrong)]).toEqual([401, LOGIN_FAILED])
    })
  })

  it('2단계 인증이 필수인 서버에서 아직 등록하지 않은 계정은 웹에서 등록하라고 한다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      await sql`update core.instance set sign_in_policy = 'password_and_second_factor'`.execute(ctx.db)
      const res = await cliLogin(ctx, me)
      expect([res.statusCode, message(res)]).toEqual([403, SECOND_FACTOR_NEEDED])
    })
  })

  it('비활성 계정은 들어오지 못한다', async () => {
    await withApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const me = await signup(ctx)
      expect((await admin(ctx, boss.cookie, 'POST', `/users/${me.user.id}/deactivate`)).statusCode).toBe(200)
      const res = await cliLogin(ctx, me)
      expect(res.statusCode).toBe(403)
      expect(message(res)).toBe('비활성화된 계정입니다. 관리자에게 문의하세요.')
    })
  })

  it('시도 제한은 웹의 로그인과 함께 센다 — 어느 쪽에서 틀렸든 같은 사람과 주소면 둘 다 막힌다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const from = '203.0.113.20'
      for (let i = 0; i < 5; i += 1) {
        expect((await cliLogin(ctx, me, { password: 'not-the-password', from })).statusCode).toBe(401)
        expect((await signIn(ctx, me.user.email, 'not-the-password', { remoteAddress: from })).statusCode).toBe(401)
      }
      const cli = await cliLogin(ctx, me, { from })
      expect([cli.statusCode, message(cli)]).toEqual([
        429,
        expect.stringMatching(/^로그인 시도가 너무 많습니다\. \d+분 뒤 다시 시도하세요\.$/),
      ])
      expect(Number(cli.headers['retry-after'])).toBeGreaterThan(0)
      expect((await signIn(ctx, me.user.email, me.password, { remoteAddress: from })).statusCode).toBe(429)
      // 다른 주소의 그 사람은 그대로 들어온다.
      expect((await cliLogin(ctx, me, { from: '198.51.100.7' })).statusCode).toBe(200)
    })
  })
})

/**
 * 배포에서는 안쪽 Caddy 가 늘 믿는 앞단이다. 그 앞의 프록시를 `TRUSTED_PROXIES` 에 적지 않으면 안쪽 Caddy 가 `X-Forwarded-Proto` 를 `http` 로
 * 고쳐 적는다 — 웹은 되는데 CLI 만 막힌다.
 */
describe('공개 주소가 https 인데 앞단이 http 로 왔다고 전한다', () => {
  const WEB = '10.0.0.2'
  const config = { ...testConfig(), publicUrl: 'https://wirebound.example.com', logLevel: 'warn' as const, trustProxy: [WEB] }
  const through = (proto: string) => ({ 'x-forwarded-proto': proto, 'x-forwarded-for': '203.0.113.77' })
  /** `signup` 은 http 의 화면으로 로그인한다. 여기서는 계정만 만든다. */
  const account = async (ctx: TestContext): Promise<SignedUpUser> => {
    const password = 'some-password-77'
    const user = await addAccount(ctx.db, { email: 'https@example.com', name: '밖', password })
    return { user, password, cookie: { [SESSION_COOKIE]: '' } }
  }

  it('CLI 는 까닭이 적힌 403 을 받고, 서버는 경고를 한 번 남긴다 — 로그에 주소의 값은 없다', async () => {
    let logged = ''
    const loggerStream = new Writable({
      write(chunk, _encoding, done) {
        logged += String(chunk)
        done()
      },
    })
    await withApi(
      async (ctx) => {
        const me = await account(ctx)
        for (let i = 0; i < 3; i += 1) {
          const res = await cliLogin(ctx, me, { from: WEB, headers: through('http') })
          expect(res.statusCode).toBe(403)
          expect(message(res)).toContain('TRUSTED_PROXIES에 프록시의 주소를 설정해야 합니다')
        }
        // 새 CLI 의 첫 요청도 같다.
        const connect = await ctx.app.inject({
          method: 'POST',
          url: '/api/auth/connect/start',
          payload: {},
          remoteAddress: WEB,
          headers: through('http'),
        })
        expect(connect.statusCode).toBe(403)
        expect(connect.json().userMessage).toContain('TRUSTED_PROXIES')
      },
      { config, loggerStream },
    )
    expect(logged.match(/TRUSTED_PROXIES에 그 프록시의 주소가 있는지 확인하세요/g)).toHaveLength(1)
    for (const value of ['203.0.113.77', WEB, 'wirebound.example.com']) expect(logged).not.toContain(value)
  })

  it('앞단이 https 라고 전하면 된다 — 믿지 않는 쪽의 머리는 읽지 않는다', async () => {
    await withApi(
      async (ctx) => {
        const me = await account(ctx)
        const res = await cliLogin(ctx, me, { from: WEB, headers: through('https') })
        expect(res.statusCode).toBe(200)
        expect(res.cookies[0]).toMatchObject({ name: CLI_COOKIE, httpOnly: true, secure: true })
      },
      { config },
    )
  })
})

/**
 * **확인한 다음에 바뀌는 틈 넷.** 프록시로 한 질의 앞에 세워 두고 그사이 비밀번호를 바꾸거나 2단계 인증을 켠다.
 *
 * 쿠키를 만들 때와 토큰을 만들 때 계정을 잠그고 다시 보는 것(`holdPasswordAlone`)이 막는다. 쿠키 쪽을 빼면 앞의 둘이, 토큰 쪽을 빼면 2단계 인증의
 * 것이 떨어진다. 토큰을 만들기 전에 비밀번호가 바뀌는 것은 막이가 둘이다 — 바꾸기가 그 쿠키도 지운다.
 */
describe('틈 — 확인한 다음에 바뀐다', () => {
  beforeEach(resetRealData)
  afterEach(resetRealData)

  const db = getTestDb()
  const COOKIE_INSERT = 'INSERT INTO public.sessions'
  const TOKEN_INSERT = 'insert into "api_tokens"'
  const count = async (table: 'sessions' | 'api_tokens'): Promise<number> =>
    Number(
      (
        await db
          .selectFrom(table)
          .select((eb) => eb.fn.countAll<string>().as('n'))
          .executeTakeFirstOrThrow()
      ).n,
    )

  const changes: [string, (ctx: TestContext, who: SignedUpUser) => Promise<unknown>][] = [
    ['비밀번호가 바뀌면', async (ctx, who) => expect((await changePassword(ctx, who)).statusCode).toBe(204)],
    ['2단계 인증이 켜지면', turnOnSecondFactor],
  ]

  for (const [what, change] of changes) {
    it(`비밀번호를 확인한 뒤 쿠키를 만들기 전에 ${what} — 401 이고 쿠키가 안 생긴다`, async () => {
      await withProxiedRealApi(async (ctx) => {
        const me = await signup(ctx)
        // 확인을 마치고, 쿠키를 만들 트랜잭션을 열기 앞이다.
        const hold = ctx.proxy.holdQuery('DELETE FROM public.sessions WHERE expires_at <= now()')
        const login = cliLogin(ctx, me)
        await hold.held
        await change(ctx, me)
        hold.release()
        const res = await login
        expect([res.statusCode, message(res), res.cookies]).toEqual([401, LOGIN_FAILED, []])
        expect(await count('sessions')).toBe(0)
      })
    })

    it(`쿠키를 알아본 뒤 토큰을 만들기 전에 ${what} — 401 이고 토큰이 안 생긴다`, async () => {
      await withProxiedRealApi(async (ctx) => {
        const me = await signup(ctx)
        const project = await createProject(ctx, me.cookie)
        const cookies = await cliCookie(ctx, me)
        // 쿠키를 알아본 다음, 토큰의 트랜잭션이 첫 잠금을 잡기 앞이다.
        const hold = ctx.proxy.holdQuery('SELECT user_id AS "userId" FROM public.sessions')
        const made = makeToken(ctx, project.id, cookies)
        await hold.held
        await change(ctx, me)
        hold.release()
        expect((await made).statusCode).toBe(401)
        expect(await count('api_tokens')).toBe(0)
      })
    })
  }

  it('쿠키를 만드는 동안이면 비밀번호 바꾸기가 그 커밋을 기다렸다가 쿠키까지 지운다', async () => {
    await withProxiedRealApi(async (ctx) => {
      const me = await signup(ctx)
      const hold = ctx.proxy.holdQuery(COOKIE_INSERT)
      const login = cliLogin(ctx, me)
      await hold.held
      const changing = changePassword(ctx, me)
      expect(await settledOrQueued(db, changing, await heldBackend(db), 'FROM core."user"')).toBe('queued')
      hold.release()
      expect([(await login).statusCode, (await changing).statusCode]).toEqual([200, 204])
      expect(await count('sessions')).toBe(0)
    })
  })

  it('토큰을 만드는 동안이면 비활성화가 그 커밋을 기다렸다가 토큰까지 지운다', async () => {
    await withProxiedRealApi(async (ctx) => {
      const boss = await adminOf(ctx)
      const me = await signup(ctx)
      const project = await createProject(ctx, me.cookie)
      const cookies = await cliCookie(ctx, me)
      const hold = ctx.proxy.holdQuery(TOKEN_INSERT)
      const made = makeToken(ctx, project.id, cookies)
      await hold.held
      const off = admin(ctx, boss.cookie, 'POST', `/users/${me.user.id}/deactivate`)
      expect(await settledOrQueued(db, off, await heldBackend(db), 'for no key update')).toBe('queued')
      hold.release()
      expect([(await made).statusCode, (await off).statusCode]).toEqual([201, 200])
      expect(await count('api_tokens')).toBe(0)
    })
  })
})

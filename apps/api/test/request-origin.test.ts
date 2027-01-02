/**
 * **브라우저가 보낸 변경 요청 · WebSocket 연결이 이 서버의 화면에서 왔는가**(`src/auth/request-origin.ts`). 판정 자체는 표로, 어느 요청에
 * 거는지는 앱을 띄워 잰다 — 읽기 · 토큰 · `Origin` 이 없는 호출(CLI · MCP)은 그대로 지난다.
 */
import net from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fromAnotherOrigin } from '../src/auth/request-origin'
import { SESSION_COOKIE, createProject, resetRealData, signup, withApi, withRealApi, type TestContext, cookieHeader } from './helpers'

const HOST = 'wirebound.example.com'
const SAME = `https://${HOST}`
const OTHER = 'https://other.example.com'

describe('판정 — 화면의 출처인가', () => {
  const cases: [string, Record<string, string>, boolean][] = [
    ['Origin 도 Sec-Fetch-Site 도 없다(CLI · MCP · curl)', { host: HOST }, false],
    ['같은 출처', { host: HOST, origin: SAME, 'sec-fetch-site': 'same-origin' }, false],
    ['사람이 직접 낸 요청', { host: HOST, 'sec-fetch-site': 'none' }, false],
    ['이웃 서브도메인', { host: HOST, origin: OTHER, 'sec-fetch-site': 'same-site' }, true],
    ['다른 사이트', { host: HOST, origin: 'https://evil.test', 'sec-fetch-site': 'cross-site' }, true],
    // 브라우저의 판정이 이긴다 — 앞단이 Host 를 바꿔도 화면은 산다
    ['같은 출처 · 앞단이 Host 를 바꿨다', { host: '127.0.0.1:8080', origin: SAME, 'sec-fetch-site': 'same-origin' }, false],
    ['다른 출처 · 지어낸 것 같은 Host', { host: 'other.example.com', origin: OTHER, 'sec-fetch-site': 'same-site' }, true],
    // Sec-Fetch-Site 를 안 보내는 판(HTTP 로 연 LAN 주소 · 옛 브라우저 · 일부 WebSocket)은 Origin 을 Host 와 견준다
    ['Origin 만 · 같은 호스트', { host: HOST, origin: SAME }, false],
    ['Origin 만 · TLS 를 앞단이 끝내 Host 에 포트가 붙었다', { host: `${HOST}:80`, origin: SAME }, false],
    ['Origin 만 · 앞단이 Host 의 포트를 뗐다', { host: HOST, origin: `${SAME}:8443` }, false],
    ['Origin 만 · 대소문자', { host: 'WireBound.Example.com', origin: SAME }, false],
    ['Origin 만 · IPv6', { host: '[::1]:3001', origin: 'http://[::1]:5173' }, false],
    ['Origin 만 · 이웃 서브도메인', { host: HOST, origin: OTHER }, true],
    ['Origin 만 · 이름이 뒤에 붙은 다른 호스트', { host: HOST, origin: `https://${HOST}.evil.test` }, true],
    ['Origin 만 · 앞단이 Host 를 바꾸고 원래 것을 X-Forwarded-Host 로', { host: 'web', 'x-forwarded-host': HOST, origin: SAME }, false],
    ['Origin 만 · X-Forwarded-Host 목록', { host: 'web', 'x-forwarded-host': `${HOST}, inner`, origin: SAME }, false],
    ['Origin 만 · 둘 다 다르다', { host: 'web', 'x-forwarded-host': HOST, origin: OTHER }, true],
    ['Origin 이 null 이다', { host: HOST, origin: 'null' }, true],
    ['Origin 을 못 읽는다', { host: HOST, origin: 'nonsense' }, true],
    ['Host 가 없다', { origin: SAME }, true],
  ]
  it.each(cases)('%s', (_name, headers, foreign) => {
    expect(fromAnotherOrigin(headers)).toBe(foreign)
  })
})

const FOREIGN = { host: HOST, origin: OTHER, 'sec-fetch-site': 'same-site' }
const OWN = { host: HOST, origin: SAME, 'sec-fetch-site': 'same-origin' }

describe('REST', () => {
  it('쿠키로 낸 변경은 다른 출처면 403 이고 아무것도 안 바뀐다 — 이 서버의 화면 · Origin 없는 호출은 된다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const project = await createProject(ctx, me.cookie)
      const url = `/api/projects/${project.id}`
      const rename = (name: string, headers: Record<string, string>) =>
        ctx.app.inject({ method: 'PATCH', url, cookies: me.cookie, headers, payload: { name } })
      const refused = await rename('남이 지은 이름', FOREIGN)
      expect(refused.statusCode).toBe(403)
      expect(refused.json().error.code).toBe('forbidden')
      const read = await ctx.app.inject({ method: 'GET', url, cookies: me.cookie, headers: FOREIGN })
      expect(read.statusCode).toBe(200)
      expect(read.json().name).toBe(project.name)
      expect((await rename('화면이 지은 이름', OWN)).statusCode).toBe(200)
      expect((await rename('도구가 지은 이름', {})).statusCode).toBe(200)
    })
  })

  it('변경 메서드 넷 다 건다 — 몸이 없는 요청도', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const project = await createProject(ctx, me.cookie)
      const calls = [
        ['POST', '/api/auth/logout'],
        ['PUT', `/api/projects/${project.id}/view-prefs`],
        ['PATCH', `/api/projects/${project.id}`],
        ['DELETE', `/api/projects/${project.id}`],
      ] as const
      for (const [method, url] of calls) {
        const res = await ctx.app.inject({ method, url, cookies: me.cookie, headers: FOREIGN })
        expect([method, res.statusCode]).toEqual([method, 403])
      }
      expect((await ctx.app.inject({ url: '/api/auth/me', cookies: me.cookie })).statusCode).toBe(200)
      expect((await ctx.app.inject({ url: `/api/projects/${project.id}`, cookies: me.cookie })).statusCode).toBe(200)
    })
  })

  it('아직 쿠키가 없는 변경(로그인 · 가입 · 재설정)도 다른 출처면 403 — 로그인은 쿠키를 안 준다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const payload = { email: me.user.email, password: me.password }
      const refused = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: FOREIGN, payload })
      expect(refused.statusCode).toBe(403)
      expect(refused.cookies).toEqual([])
      for (const url of ['/api/auth/invites/nope/signup', '/api/auth/resets/nope']) {
        expect((await ctx.app.inject({ method: 'POST', url, headers: FOREIGN, payload: {} })).statusCode).toBe(403)
      }
      const foreign = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/sign-in',
        headers: FOREIGN,
        payload: { login: me.user.email, password: me.password },
      })
      expect([foreign.statusCode, foreign.cookies]).toEqual([403, []])
      // Origin 을 안 보내는 나간 `wireb login`
      expect((await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload })).statusCode).toBe(200)
    })
  })

  it('토큰으로 낸 요청은 어디서 왔든 된다 — 함께 온 쿠키는 다른 출처면 자격이 아니다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const project = await createProject(ctx, me.cookie)
      const issued = await ctx.app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/tokens`,
        cookies: me.cookie,
        payload: { name: '도구' },
      })
      const authorization = `Bearer ${issued.json().value}`
      const url = `/api/projects/${project.id}/codes`
      const add = (key: string, headers: Record<string, string>, cookies = {}) =>
        ctx.app.inject({ method: 'POST', url, headers: { ...headers, authorization }, cookies, payload: { key, name: key } })
      expect((await add('A', {})).statusCode).toBe(201)
      expect((await add('B', FOREIGN)).statusCode).toBe(201)
      expect((await add('C', FOREIGN, me.cookie)).statusCode).toBe(201)
      // 토큰이 안 듣는 라우트에서 쿠키로 새지 않는다
      const leaked = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers: { ...FOREIGN, authorization },
        cookies: me.cookie,
      })
      expect(leaked.statusCode).toBe(401)
    })
  })
})

/** 업그레이드 요청 하나를 날것으로 보내 상태 줄을 받는다 — 브라우저가 싣는 머리를 그대로 지어 적으려고 소켓을 쓴다. */
function handshake(port: number, projectId: string, token: string, headers: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1')
    const lines = {
      Host: HOST,
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
      Cookie: cookieHeader(token),
      ...headers,
    }
    socket.setTimeout(3000, () => socket.destroy(new Error('핸드셰이크에 답이 없다')))
    socket.once('error', reject)
    socket.once('data', (data) => {
      socket.destroy()
      resolve(String(data).split('\r\n', 1)[0]!)
    })
    socket.write(
      `GET /api/projects/${projectId}/ws HTTP/1.1\r\n${Object.entries(lines)
        .map(([k, v]) => `${k}: ${v}\r\n`)
        .join('')}\r\n`,
    )
  })
}

describe('WebSocket', () => {
  beforeEach(resetRealData)
  afterEach(resetRealData)

  it('다른 출처의 연결은 403 이고 룸에 안 든다 — 이 서버의 화면 · Origin 없는 연결은 붙는다', async () => {
    await withRealApi(async (ctx) => {
      const me = await signup(ctx as TestContext)
      const project = await createProject(ctx, me.cookie)
      const open = (headers: Record<string, string>) => handshake(ctx.port, project.id, me.cookie[SESSION_COOKIE], headers)
      expect(await open({ Origin: OTHER })).toBe('HTTP/1.1 403 Forbidden')
      expect(await open({ Origin: OTHER, 'Sec-Fetch-Site': 'same-site' })).toBe('HTTP/1.1 403 Forbidden')
      expect(ctx.app.realtime.rooms.roomCount()).toBe(0)
      expect(await open({ Origin: SAME })).toBe('HTTP/1.1 101 Switching Protocols')
      expect(await open({})).toBe('HTTP/1.1 101 Switching Protocols')
    })
  })
})

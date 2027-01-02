/**
 * **첫 설정** — 빈 서버를 진짜 프로세스로 띄워 밖에서 두드린다. 계약은 sillplate 의 것이고(`checkSetupContract`), 서버는 배포와 같이 앱 전용
 * 로그인으로 붙는다. 그 앞의 케이스는 첫 설정을 마치기 전에 이 앱의 문이 모두 닫혀 있는지 본다.
 */
import { randomUUID } from 'node:crypto'
import { checkSetupContract } from '@sillplate/testing/setup-contract'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openBench, WAIT, type Bench } from './server-bench'

let bench: Bench
let app: string
let asApp: Record<string, string>

beforeEach(async () => {
  bench = await openBench()
  app = `setup_${randomUUID().replaceAll('-', '')}`
  const url = new URL(bench.url)
  Object.assign(url, { username: app, password: 'pw' })
  asApp = { DATABASE_URL: url.href }
  await bench.onServer(bench.name, `create role ${app} login password 'pw'`)
  expect((await bench.cli(['migrate'])).code).toBe(0)
  expect((await bench.cli(['grant-app-login', app])).code).toBe(0)
})
afterEach(async () => {
  await bench.close()
  const home = new URL(bench.url).pathname.slice(1)
  await bench.onServer('postgres', `drop role if exists ${app}`).catch((error: unknown) => {
    throw new Error(`시험의 로그인을 지우지 못했습니다(${home})`, { cause: error })
  })
})

const serve = async (more: Record<string, string>) => {
  const server = bench.start(['serve'], { ...asApp, ...more })
  await vi.waitFor(async () => expect(await bench.health()).toBe(200), WAIT)
  return server
}

describe('첫 설정', () => {
  it('마치기 전에는 가입, 재설정, 로그인, 승인, 토큰이 모두 닫혀 있고, 화면의 파일과 첫 설정만 열려 있다', async () => {
    const base = `http://127.0.0.1:${bench.env.PORT}`
    const server = await serve({ PUBLIC_URL: base })
    const key = /\/setup#(\S+)/.exec(server.io.out)?.[1]
    expect(key?.length).toBeGreaterThan(20)
    const config = await (await fetch(`${base}/api/config`)).json()
    expect(config.auth.setup).toMatchObject({
      required: true,
      signInPolicies: ['password', 'password_and_second_factor'],
      previousToken: false,
    })

    const id = '00000000-0000-4000-8000-000000000000'
    const password = 'orange-tray-4471'
    const request = 'x'.repeat(60)
    const answers: Record<string, number[]> = {}
    const knock = async (method: string, path: string, body?: object, headers: Record<string, string> = {}) => {
      const res = await fetch(base + path, {
        method,
        headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
      ;(answers[`${method} ${path}`] ??= []).push(res.status)
      expect(res.headers.getSetCookie().filter((line) => line.includes('session_token=') && !/=;|Max-Age=0/.test(line))).toEqual([])
    }
    // 화면이 보낸 것, 토큰을 든 것, 아무것도 없는 것
    for (const headers of [{ origin: base }, { authorization: 'Bearer wb_anything' }, {}] as Record<string, string>[]) {
      await knock('POST', '/api/auth/sign-in', { login: 'boss', password }, headers)
      await knock('POST', '/api/auth/recover', { key: 'x', password }, headers)
      await knock('GET', '/api/auth/invites/x', undefined, headers)
      await knock('POST', '/api/auth/invites/x/signup', { email: 'a@example.com', name: '가', password }, headers)
      await knock('POST', '/api/auth/resets/x/recovery', undefined, headers)
      await knock('POST', '/api/auth/connect/review', { request }, headers)
      await knock('POST', '/api/auth/connect/approve', { request, userId: id }, headers)
      await knock('GET', '/api/auth/me', undefined, headers)
      await knock('GET', '/api/projects', undefined, headers)
      await knock('GET', `/api/projects/${id}/ws`, undefined, headers)
      await knock('POST', `/api/projects/${id}/tokens`, { name: 'x' }, headers)
      await knock('GET', '/api/v1/orgs/default/projects', undefined, headers)
      await knock('GET', '/api/admin/users', undefined, headers)
      await knock('POST', '/api/admin/invites', { name: '팀', kind: 'multi' }, headers)
    }
    // 나간 CLI 는 `Origin` 을 보내지 않는다
    await knock('POST', '/api/auth/login', { email: 'boss@example.com', password })
    const links = ['GET /api/auth/invites/x', 'POST /api/auth/invites/x/signup', 'POST /api/auth/resets/x/recovery']
    for (const [what, statuses] of Object.entries(answers))
      expect([what, [...new Set(statuses)]]).toEqual([what, [links.includes(what) ? 404 : 401]])
    expect(await bench.onServer(bench.name, 'select count(*)::int as n from public.users')).toEqual([{ n: 0 }])

    // 첫 관리자는 이 앱의 표에도 선다. 이메일이 없어 이름표는 사용자 이름이다.
    const setup = await fetch(`${base}/api/auth/setup`, {
      method: 'POST',
      headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify({
        key,
        organizationName: '우리 회사',
        username: 'boss',
        password: 'orange-tray-4471',
        signInPolicy: 'password',
      }),
    })
    expect(setup.status, await setup.clone().text()).toBe(200)
    const cookie = setup.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ')
    const me = await (await fetch(`${base}/api/auth/me`, { headers: { cookie } })).json()
    expect(me).toMatchObject({ email: 'boss', name: 'boss', isInstanceAdmin: true })
    expect((await fetch(`${base}/api/admin/users`, { headers: { cookie } })).status).toBe(200)
    server.child.kill('SIGTERM')
    expect((await server.done).code).toBe(0)
  }, 90_000)

  it.each(['http', 'https'] as const)(
    '공개 주소가 %s 일 때 첫 설정 계약을 모두 지킨다',
    async (scheme) => {
      const baseUrl = `http://127.0.0.1:${bench.env.PORT}`
      const publicUrl = scheme === 'http' ? baseUrl : 'https://wirebound.example.com'
      const server = await serve({ PUBLIC_URL: publicUrl, TRUST_PROXY: '127.0.0.1' })
      const checked = await checkSetupContract({
        baseUrl,
        publicUrl,
        readLog: () => server.io.out,
        run: async (args) => {
          const { code, out, err } = await bench.cli(args, { ...asApp, PUBLIC_URL: publicUrl })
          if (code !== 0) throw new Error(`${args.join(' ')} 이 ${code} 로 끝났다: ${err}`)
          return out
        },
        protectedPaths: ['/api/v1/orgs/default/projects', '/api/v1/orgs/default/theme-packages'],
      })
      console.log(`[setup contract ${scheme}]`, checked.length)
      expect(checked.length).toBeGreaterThanOrEqual(20)
    },
    120_000,
  )
})

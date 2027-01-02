import { createProbeDb } from '@sillplate/db'
import { describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app'
import { loadConfig } from '../src/config'
import { createDb, createPool } from '../src/db/client'
import { readinessOf } from '../src/db/migrate'
import { badRequest, conflict, forbidden, notFound, unauthenticated, validationFailed } from '../src/errors'
import { replyWithEnvelope } from '../src/http/error-handler'
import { getTestDb, TEST_DATABASE_URL, testConfig, withApi, TEST_SECRETS } from './helpers'
import { startFaultProxy } from './pg-fault-proxy'

const testEnv = {
  ...TEST_SECRETS,
  DATABASE_URL: 'postgres://wirebound:wirebound@127.0.0.1:5433/wirebound_test',
  NODE_ENV: 'test',
}

describe('loadConfig', () => {
  it('DATABASE_URL이 없거나 비면 필수라고 말한다', () => {
    expect(() => loadConfig({ NODE_ENV: 'test' })).toThrow('DATABASE_URL: 필수입니다')
    expect(() => loadConfig({ ...testEnv, DATABASE_URL: '' })).toThrow('DATABASE_URL: 필수입니다')
  })

  it('틀린 값을 한 번에 다 말한다', () => {
    expect(() => loadConfig({ NODE_ENV: 'staging', PORT: '포트', WIREBOUND_SESSION_TTL_HOURS: '하루' })).toThrow(
      /(?=[\s\S]*NODE_ENV)(?=[\s\S]*PORT)(?=[\s\S]*WIREBOUND_SESSION_TTL_HOURS은 숫자)(?=[\s\S]*DATABASE_URL)/,
    )
  })

  it('옛 이름이 있으면 새 이름을 모두 말하고 뜨지 않는다 — 새 이름이 함께 있어도', () => {
    const old = { ...testEnv, SESSION_TTL_HOURS: '24', SESSION_COOKIE_NAME: 'mine', WIREBOUND_SESSION_TTL_HOURS: '24' }
    expect(() => loadConfig(old)).toThrow(/이름이 변경되었습니다: SESSION_TTL_HOURS → WIREBOUND_SESSION_TTL_HOURS/)
    expect(() => loadConfig(old)).toThrow(/이름이 변경되었습니다: SESSION_COOKIE_NAME → WIREBOUND_SESSION_COOKIE_NAME/)
    // compose 는 안 적은 값을 빈 글자로 넘긴다
    expect(loadConfig({ ...testEnv, SESSION_COOKIE_NAME: '' }).port).toBe(3001)
  })

  it('첫 계정의 변수가 남아 있으면 지우라고 경고한다 — 비밀번호의 값은 말하지 않는다', () => {
    for (const key of ['WIREBOUND_SEED_USER_PASSWORD', 'SEED_USER_PASSWORD']) {
      const warnings: string[] = []
      loadConfig({ ...testEnv, [key]: 'the-old-first-password' }, (line) => warnings.push(line))
      expect(warnings).toEqual([expect.stringContaining(`${key}은(는) 더 이상 쓰지 않습니다. 이 줄을 지우세요`)])
      expect(warnings.join()).not.toContain('the-old-first-password')
    }
  })

  it('cloud 로는 뜨지 않는다', () => {
    expect(() => loadConfig({ ...testEnv, DEPLOYMENT_MODE: 'cloud' })).toThrow(/cloud를 지원하지 않습니다/)
  })

  it('기본값을 채운다', () => {
    const config = loadConfig(testEnv)
    expect(config.port).toBe(3001)
    expect(config.host).toBe('127.0.0.1')
    expect(config.sessionCookieName).toBe('wb_session')
    expect(config.nodeEnv).toBe('test')
    expect(config.publicUrl).toBe('http://localhost:3001')
    expect(config.publicValues).toEqual({ deploymentMode: 'selfhost', publicUrl: 'http://localhost:3001' })
  })

  it('숫자 env를 숫자로 만든다', () => {
    const config = loadConfig({ ...testEnv, PORT: '4000', WIREBOUND_SESSION_TTL_HOURS: '24' })
    expect(config.port).toBe(4000)
    expect(config.sessionTtlHours).toBe(24)
  })

  it('숫자가 아닌 PORT를 거부한다', () => {
    expect(() => loadConfig({ ...testEnv, PORT: '포트' })).toThrow()
  })

  it('알 수 없는 NODE_ENV를 거부한다', () => {
    expect(() => loadConfig({ ...testEnv, NODE_ENV: 'staging' })).toThrow()
  })
})

describe('ApiError', () => {
  it.each([
    [badRequest('잘못됨'), 400, 'bad-request'],
    [unauthenticated(), 401, 'unauthenticated'],
    [forbidden(), 403, 'forbidden'],
    [notFound(), 404, 'not-found'],
    [conflict('충돌'), 409, 'conflict'],
    [validationFailed('검증 실패', []), 422, 'validation-failed'],
  ])('%#: 코드에 맞는 상태를 갖는다', (error, status, code) => {
    expect(error.status).toBe(status)
    expect(error.code).toBe(code)
  })

  it('기본 메시지가 한국어다', () => {
    for (const error of [unauthenticated(), forbidden(), notFound()]) {
      expect(error.message).toMatch(/[가-힣]/)
    }
  })
})

describe('HTTP 계약', () => {
  it('GET /health가 200을 낸다', async () => {
    await withApi(async ({ app }) => {
      const res = await app.inject({ method: 'GET', url: '/health' })
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ status: 'ok' })
    })
  })

  it('없는 경로는 404 not-found 봉투를 낸다', async () => {
    await withApi(async ({ app }) => {
      const res = await app.inject({ method: 'GET', url: '/그런거없음' })
      expect(res.statusCode).toBe(404)
      expect(res.json().error.code).toBe('not-found')
      expect(res.json().error.message).toMatch(/[가-힣]/)
    })
  })

  it('깨진 JSON 본문은 400 bad-request를 낸다', async () => {
    await withApi(async ({ app }) => {
      const res = await app.inject({
        method: 'POST',
        url: '/health',
        headers: { 'content-type': 'application/json' },
        payload: '{ 이건 JSON이 아니다',
      })
      expect(res.statusCode).toBe(400)
      expect(res.json().error.code).toBe('bad-request')
    })
  })

  it('예상 못 한 예외는 500 internal이고 내부 메시지를 노출하지 않는다', async () => {
    // Fastify 5는 ready 이후 라우트 등록을 거부한다. withApi는 ready()를 부르지
    // 않으므로(inject()가 첫 호출에서 알아서 태운다) 다른 테스트와 똑같이 공용 헬퍼
    // 위에서 임시 라우트를 등록할 수 있다 — withApi가 ready()를 먼저 부르게 바뀌면
    // 이 등록이 거부된다.
    await withApi(async ({ app }) => {
      app.get('/__boom', { errorHandler: replyWithEnvelope }, async () => {
        throw new Error('데이터베이스 비밀번호가 담긴 내부 메시지')
      })
      const res = await app.inject({ method: 'GET', url: '/__boom' })
      expect(res.statusCode).toBe(500)
      expect(res.json().error.code).toBe('internal')
      expect(res.body).not.toContain('비밀번호가 담긴')
    })
  })

  it('에러 봉투에 issues가 없으면 키 자체가 없다', async () => {
    await withApi(async ({ app }) => {
      const res = await app.inject({ method: 'GET', url: '/그런거없음' })
      // 키 집합을 본다. JSON의 키 순서에 의존하지 않는다.
      expect(Object.keys(res.json().error).sort()).toEqual(['code', 'message'])
    })
  })
})

describe('상태 확인과 공개 설정', () => {
  it('/api/config 는 공개로 표시한 값만 내고, 답마다 요청 ID 가 붙는다', async () => {
    await withApi(async ({ app }) => {
      const res = await app.inject({ method: 'GET', url: '/api/config', headers: { 'x-request-id': 'abc-1' } })
      expect([res.statusCode, res.json()]).toEqual([
        200,
        {
          ...testConfig().publicValues,
          auth: {
            setup: { required: false },
            methods: ['password'],
            secondFactors: expect.arrayContaining(['totp']),
            singleAccount: false,
          },
        },
      ])
      expect(res.headers['x-request-id']).toBe('abc-1')
      const other = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { 'x-request-id': '한 줄\n더' } })
      expect(other.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/)
      expect(Object.keys(other.json())).toEqual(['error'])
    })
  })

  it('주소를 풀 수 없는 요청의 답은 Fastify 의 것 그대로다 — 라우터 앞에서 끝나 봉투를 안 지난다', async () => {
    await withApi(async ({ app }) => {
      const res = await app.inject({ method: 'GET', url: '/api/projects/%zz' })
      expect([res.statusCode, res.json().code]).toEqual([400, 'FST_ERR_BAD_URL'])
    })
  })

  it('DB 가 답을 멈추면 /ready 가 몇 초 안에 503 이고 돌아오면 200 이다 — /health 는 쿠키를 실어도 200 이다', async () => {
    const proxy = await startFaultProxy(TEST_DATABASE_URL)
    const probe = createProbeDb({ DATABASE_URL: proxy.url })
    const app = await buildApp({ db: getTestDb(), config: testConfig(), readiness: readinessOf(probe) })
    try {
      const ready = () => app.inject({ method: 'GET', url: '/ready' })
      expect((await ready()).json()).toEqual({ status: 'ready', checks: { db: 'ok', migrations: 'ok' } })
      const swallowed = proxy.swallowQueries('SELECT')
      const started = Date.now()
      expect((await ready()).statusCode).toBe(503)
      expect(Date.now() - started).toBeLessThan(4_000)
      expect((await app.inject({ method: 'GET', url: '/health', cookies: { wb_session: 'x' } })).statusCode).toBe(200)
      swallowed.stop()
      await vi.waitFor(async () => expect((await ready()).statusCode).toBe(200), { timeout: 10_000, interval: 200 })
    } finally {
      await app.close()
      await probe.close()
      await proxy.close()
    }
  })

  it('요청의 풀이 다 찼어도 /ready 가 답한다', async () => {
    const pool = createPool(TEST_DATABASE_URL, undefined, undefined, 1)
    const db = createDb(pool)
    const probe = createProbeDb({ DATABASE_URL: TEST_DATABASE_URL })
    const app = await buildApp({ db, config: testConfig(), readiness: readinessOf(probe) })
    const held = await pool.connect()
    try {
      // 풀이 정말 찼다 — `DATABASE_POOL_MAX` 가 풀에 닿는다.
      expect([pool.options.max, pool.totalCount, pool.idleCount]).toEqual([1, 1, 0])
      expect((await app.inject({ method: 'GET', url: '/ready' })).statusCode).toBe(200)
    } finally {
      held.release()
      await app.close()
      await probe.close()
      await db.destroy()
    }
  })
})

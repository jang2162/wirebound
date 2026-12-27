/**
 * **오류를 로그에 남길 때 행의 값과 접속 주소가 남지 않는다.** PostgreSQL 의 오류를 진짜로 내어 잰다. `22P02` 는 문구에, `23514` 는 `detail` 에
 * 값이 있어 둘을 함께 쓴다 — 하나만 쓰면 다른 자리로 새는 것을 못 본다.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { stripComments } from '@wirebound/test-support'
import Fastify, { type FastifyInstance } from 'fastify'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildLoggerOptions } from '../src/app'
import { createPool } from '../src/db/client'
import { errorMessage, errorText } from '../src/error-text'
import { TEST_DATABASE_URL, testConfig } from './helpers'

const VALUE = 'ROW-VALUE'
const LINK_SAMPLE = '/api/auth/invites/raw-link-token'
const errors: Record<'22P02' | '23514', Error> = {} as never

beforeAll(async () => {
  const client = new Client(TEST_DATABASE_URL)
  await client.connect()
  await client.query('create temp table t (id uuid, n text constraint short check (length(n) < 3))')
  const failed = (column: string) =>
    client.query(`insert into t (${column}) values ($1)`, [VALUE]).then(
      () => Promise.reject(new Error('안 떨어졌다')),
      (error: Error) => error,
    )
  errors['22P02'] = await failed('id')
  errors['23514'] = await failed('n')
  await client.end()
  // 판 카나리아 — 두 오류가 정말 다른 자리에 값을 들었다.
  expect(errors['22P02'].message).toContain(VALUE)
  expect((errors['23514'] as { detail?: string }).detail).toContain(VALUE)
})

describe('서버의 로그', () => {
  let app: FastifyInstance
  let text = ''
  beforeAll(() => {
    const stream = new Writable({
      write(chunk, _encoding, done) {
        text += String(chunk)
        done()
      },
    })
    app = Fastify({ logger: { ...buildLoggerOptions({ ...testConfig(), logLevel: 'info' }), stream } })
  })
  afterAll(() => app.close())

  it.each(['22P02', '23514'] as const)('%s — 어떤 모양으로 실어도 값이 없고 코드가 남는다', (code) => {
    const error = errors[code]
    const wrapped = new Error('쓰지 못했습니다', { cause: error })
    const calls: (() => void)[] = [
      () => app.log.error(error, '문장'),
      () => app.log.error({ err: error }, '문장'),
      () => app.log.error(error),
      () => app.log.error({ err: error }),
      // Fastify 의 기본 처리기가 이렇게 남긴다.
      () => app.log.error({ err: error }, error.message),
      () => app.log.error({ failure: error }, '문장'),
      () => app.log.error(wrapped, '문장'),
      () => app.log.child({ part: 1 }).error(error),
    ]
    for (const call of calls) {
      text = ''
      call()
      expect(text, call.toString()).toContain(code)
      expect(text, call.toString()).not.toContain(VALUE)
      expect(JSON.parse(text).msg, call.toString()).toEqual(expect.any(String))
    }
  })

  it('값이 없는 오류의 문구와 스택은 그대로 남고, 링크 원문은 전처럼 가린다', () => {
    text = ''
    app.log.error(new Error(`못 보냈다 ${LINK_SAMPLE}`))
    const line = JSON.parse(text)
    expect(line.err.message).toBe('못 보냈다 /api/auth/invites/[REDACTED]')
    expect(line.msg).toBe('못 보냈다 /api/auth/invites/[REDACTED]')
    expect(line.err.stack).toContain('log-values.test')
    expect(text).not.toContain('raw-link-token')
    text = ''
    app.log.error(new Error('묶었다', { cause: new Error(`못 보냈다 ${LINK_SAMPLE}`) }), '문장')
    expect(text).toContain('[REDACTED]')
    expect(text).not.toContain('raw-link-token')
  })
})

describe('콘솔', () => {
  it.each(['22P02', '23514'] as const)('%s — 문구 대신 코드를 말한다. 원인에 든 것도 같다', (code) => {
    for (const printed of [
      errorMessage(errors[code]),
      errorText(errors[code]),
      errorText(new Error('마이그레이션 실패', { cause: errors[code] })),
    ]) {
      expect(printed).toContain(code)
      expect(printed).not.toContain(VALUE)
    }
  })

  it('접속 주소를 못 읽거나 DB 에 못 붙어도 비밀번호와 주소가 안 남는다', async () => {
    const secret = 'db-secret-value'
    const broken = (() => {
      try {
        createPool(`postgres://wirebound:${secret}@[bad/wirebound`)
      } catch (error) {
        return error
      }
      throw new Error('안 떨어졌다')
    })()
    const url = new URL(TEST_DATABASE_URL)
    Object.assign(url, { username: 'nobody', password: secret })
    const pool = createPool(url.href, () => undefined)
    const refused = await pool.query('select 1').catch((error: unknown) => error)
    await pool.end()
    for (const error of [broken, refused]) {
      expect(error).toBeInstanceOf(Error)
      expect(errorText(error)).not.toMatch(new RegExp(`${secret}|postgres(ql)?://`))
    }
  })

  /** 오류를 그대로 넘기면 속성이 모두 찍힌다. 새로 더한 자리도 `errorText` 를 지나게 소스에서 센다. */
  it('`console.*` 에 오류를 그대로 넘기는 자리가 없다', () => {
    const root = join(import.meta.dirname, '../src')
    const raw = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts'))
      .flatMap((file) => {
        const source = stripComments(readFileSync(join(root, file), 'utf8'))
        return [...source.matchAll(/console\.(?:error|warn|log)\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g)]
          .filter(([, args]) =>
            /(?:^|[,:?]\s*|\s)(?:error|err|cause|caught)\s*(?:$|,)|String\((?:error|err)\)|\b(?:error|err)\.message/.test(args!),
          )
          .map(([call]) => `${file}: ${call}`)
      })
    // 앱이 스스로 지은 문장만 든 오류다(설정, 마이그레이션 상태).
    expect(raw.filter((line) => !line.includes('plain ? error.message : errorText(error)'))).toEqual([])
  })
})

/**
 * `/api/auth` 아래 이 앱이 갖는 것. 로그인 · 첫 설정 · 비밀번호 · 2단계 인증 · CLI 승인은 로그인 꾸러미가 단다(`auth/logins.ts`). 여기 남은 것은
 * 지금 누구인지(`/me`)와, **이미 나간 것이 부르는 주소**다 — 나간 CLI 의 `/login` · `/logout`, 열어 둔 0.3 의 화면이 부르는 `/login` ·
 * `/logout` · `/password`.
 *
 * 나간 CLI 는 이 답의 문장을 그대로 사람에게 보인다.
 */
import { toAuthRequest } from '@sillplate/auth/fastify'
import { HttpProblem } from '@sillplate/http'
import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { z } from 'zod'
import { CLI_COOKIE, closeCliSession, findCliSession, fromPage, openCliSession } from '../auth/old-cli'
import { touchActiveUser } from '../auth/session'
import type { ApiConfig } from '../config'
import { conflict, forbidden, rateLimited, unauthenticated } from '../errors'
import { parseBody } from '../http/parse'
import { isInstanceAdmin } from '../repos/users'

export const LOGIN_FAILED = '이메일 또는 비밀번호가 올바르지 않습니다'
export const RELOAD = '서버가 업데이트되었습니다. 새로고침한 뒤 다시 시도하세요.'
export const SECOND_FACTOR_ON =
  '2단계 인증을 켠 계정은 비밀번호만으로 로그인할 수 없습니다. @wirebound/cli를 업데이트한 뒤 터미널에서 wireb login을 실행하세요. 자동화에서는 그렇게 발급한 토큰을 WIREB_TOKEN에 설정하세요.'
export const SECOND_FACTOR_NEEDED =
  '이 서버에서는 2단계 인증이 필요합니다. 웹에 로그인해 2단계 인증을 등록하고, @wirebound/cli를 업데이트한 뒤 터미널에서 wireb login을 실행하세요.'

/** 길이를 따지지 않는다 — 짧은 비밀번호도 틀린 비밀번호와 같은 답이다. 상한은 본문을 통째로 해시하지 않게 하는 것이다. */
const LoginBody = z.strictObject({ email: z.string().min(1).max(254), password: z.string().min(1).max(1024) })

export function authRoutes(config: ApiConfig, pool: Pool) {
  const secure = config.publicUrl.startsWith('https:')

  return async function plugin(app: FastifyInstance): Promise<void> {
    app.post('/login', async (request, reply) => {
      const asked = toAuthRequest(request)
      // 브라우저에는 이 길을 열지 않는다. 비밀번호만으로 웹에 들어오는 길이 된다.
      if (fromPage(asked)) throw conflict(RELOAD)
      const body = parseBody(LoginBody, request.body)
      // 시도 제한은 웹의 로그인과 함께 센다(같은 꾸러미의 같은 기록).
      const user = await app.logins.passwordAlone(asked, { login: body.email, password: body.password }).catch((error: unknown) => {
        if (!(error instanceof HttpProblem)) throw error
        if (error.reason === 'second_factor_required') throw forbidden(SECOND_FACTOR_ON)
        if (error.reason === 'second_factor_setup_required') throw forbidden(SECOND_FACTOR_NEEDED)
        if (error.status === 401) throw unauthenticated(LOGIN_FAILED)
        if (error.status !== 429) throw error
        const seconds = Number(Object.entries(error.headers ?? {}).find(([name]) => name.toLowerCase() === 'retry-after')?.[1] ?? 60)
        reply.header('retry-after', String(seconds))
        throw rateLimited(`로그인 시도가 너무 많습니다. ${Math.ceil(seconds / 60)}분 뒤 다시 시도하세요.`)
      })
      const session = await openCliSession(pool, user.id, body.password)
      const account = session === null ? null : await touchActiveUser(app.db, user.id)
      if (session === null || account === null) throw unauthenticated(LOGIN_FAILED)
      reply.setCookie(CLI_COOKIE, session.secret, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: session.maxAge })
      return { ...account, isInstanceAdmin: await isInstanceAdmin(app.db, account.id) }
    })

    app.post('/logout', async (request, reply) => {
      const asked = toAuthRequest(request)
      const cli = await findCliSession(pool, asked)
      if (cli !== null) {
        await closeCliSession(pool, cli.id)
        return reply.clearCookie(CLI_COOKIE, { path: '/' }).code(204).send()
      }
      if (!request.currentUser) throw unauthenticated()
      const { cookies } = await app.logins.routes.find((route) => route.path === '/api/auth/sign-out')!.handle(asked)
      for (const cookie of cookies) void reply.header('set-cookie', cookie)
      return reply.code(204).send()
    })

    /** 열어 둔 0.3 의 화면만 부른다. 그 화면은 2단계 인증을 모른다. */
    app.post('/password', { preHandler: app.requireAuth }, async () => {
      throw conflict(RELOAD)
    })

    app.get('/me', { preHandler: app.requireAuth }, async (request) => {
      const user = request.currentUser
      if (!user) throw unauthenticated()
      return { id: user.id, email: user.email, name: user.name, isInstanceAdmin: await isInstanceAdmin(app.db, user.id) }
    })
  }
}

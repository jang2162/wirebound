/**
 * **쿠키 하나를 `request.currentUser` 로 바꾸는 훅**(`src/auth/plugin.ts`). 쿠키의 값을 읽는 것은 로그인 꾸러미이고, 여기서는 그 앞뒤를 본다.
 */
import { describe, expect, it } from 'vitest'
import { replyWithEnvelope } from '../src/http/error-handler'
import { ORIGIN, SESSION_COOKIE, signIn, signup, withApi } from './helpers'

describe('인증 훅', () => {
  it('쿠키가 없거나 쓰레기면 currentUser 가 null 이고 requireAuth 가 401 을 낸다', async () => {
    await withApi(async ({ app }) => {
      app.get('/api/__me', { preHandler: app.requireAuth, errorHandler: replyWithEnvelope }, async (request) => request.currentUser)
      app.get('/api/__open', async (request) => ({ user: request.currentUser }))
      for (const cookies of [{}, { [SESSION_COOKIE]: '!!!쓰레기!!!' }, { [SESSION_COOKIE]: 'a.b' }] as Record<string, string>[]) {
        const res = await app.inject({ url: '/api/__me', cookies })
        expect([res.statusCode, res.json().error.code]).toEqual([401, 'unauthenticated'])
        expect((await app.inject({ url: '/api/__open', cookies })).json()).toEqual({ user: null })
      }
    })
  })

  it('유효한 쿠키면 채워진다 — 비밀번호 해시는 싣지 않는다', async () => {
    await withApi(async (ctx) => {
      const { app } = ctx
      app.get('/api/__me', { preHandler: app.requireAuth, errorHandler: replyWithEnvelope }, async (request) => request.currentUser)
      const me = await signup(ctx)
      const res = await app.inject({ url: '/api/__me', cookies: me.cookie })
      expect(res.json()).toEqual({ id: me.user.id, email: me.user.email, name: me.user.name })
    })
  })

  /**
   * **401 을 잠그면 안 된다** — 훅이 조회의 예외를 삼켜 «자격이 없다»로 만들면, 이 조회가 던지는 것은 DB 오류뿐인데 401 은 웹에서 «세션 끝»이라
   * 멀쩡한 세션의 나가 있던 쓰기가 끊긴다(`src/auth/plugin.ts`의 머리말 「«자격이 없다»와 «확인하지 못했다»를 가른다」). 서버가 답한 오류(여기서는
   * `25P02`)는 500, 연결을 잃은 것은 503(`api-db-errors.test.ts`)이다.
   */
  it('세션 조회 자체가 실패하면 401이 아니다 — «확인하지 못했다»는 «자격이 없다»가 아니다', async () => {
    await withApi(async (ctx) => {
      const { app, db } = ctx
      app.get('/api/__me', { preHandler: app.requireAuth, errorHandler: replyWithEnvelope }, async (request) => request.currentUser)
      const me = await signup(ctx)
      // 세이브포인트 없이 유니크 위반을 낸다. 이 트랜잭션 위의 모든 질의가 그 뒤로 실패한다(`db.test.ts` 의 25P02 함정).
      await expect(db.insertInto('users').values({ email: me.user.email, name: '중복', password_hash: 'y' }).execute()).rejects.toThrow()
      const res = await app.inject({ url: '/api/__me', cookies: me.cookie })
      expect([res.statusCode, res.json().error.code]).toEqual([500, 'internal'])
    })
  })
})

describe('웹의 로그인', () => {
  it('쿠키는 HttpOnly 이고 SameSite=Lax 다 — 답에 비밀번호나 해시가 없다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const res = await signIn(ctx, me.user.email.toUpperCase(), me.password)
      expect(res.statusCode).toBe(200)
      expect(res.cookies.find((cookie) => cookie.name === SESSION_COOKIE)).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' })
      expect(res.body).not.toMatch(/scrypt|password/i)
    })
  })

  it('로그아웃은 그 세션만 끝낸다 — 같은 사람의 다른 로그인은 그대로다', async () => {
    await withApi(async (ctx) => {
      const me = await signup(ctx)
      const other = (await signIn(ctx, me.user.email, me.password)).cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value
      const out = await ctx.app.inject({ method: 'POST', url: '/api/auth/sign-out', headers: { origin: ORIGIN }, cookies: me.cookie })
      expect(out.statusCode).toBe(204)
      expect((await ctx.app.inject({ url: '/api/auth/me', cookies: me.cookie })).statusCode).toBe(401)
      expect((await ctx.app.inject({ url: '/api/auth/me', cookies: { [SESSION_COOKIE]: other } })).statusCode).toBe(200)
    })
  })

  it('링크 없이 가입하는 주소는 없다', async () => {
    await withApi(async (ctx) => {
      await signup(ctx)
      const payload = { email: 'new@example.com', name: '새 사람', password: 'orange-tray-4471' }
      for (const method of ['GET', 'POST', 'PUT'] as const)
        expect((await ctx.app.inject({ method, url: '/api/auth/signup', ...(method === 'GET' ? {} : { payload }) })).statusCode).toBe(404)
    })
  })
})

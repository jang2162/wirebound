/**
 * **초대 링크로 가입** — `/api/auth` 아래, 로그인하지 않은 요청이 부른다(spec `docs/superpowers/specs/2026-10-31-workspace-admin-design.md`
 * «가입 화면»). **웹 · API 에서 계정을 만드는 길은 첫 설정을 빼면 이것 하나다** — 링크 없이 만드는 라우트는 없다
 * (`test/user-creation-census.test.ts`).
 *
 * - `GET /invites/:token` — 쓸 수 있으면 200 `{ usable: true }`.
 * - `POST /invites/:token/signup` — 계정을 만든다. 201. 세션은 주지 않는다 — 2단계 인증이 필수인 서버에서는 등록까지 마쳐야 하므로 화면이
 *   이어서 로그인한다.
 *
 * **못 쓰는 링크 넷(없음 · 만료 · 거둠 · 다 씀)은 같은 404 · 같은 문장이다** — 링크가 있었는지를 바깥에 가르지 않는다. 링크는 잠그지 않고
 * 먼저 보고(`findUsableInvite`) 쓸 수 있을 때만 비밀번호를 해시한다.
 */
import { HttpProblem } from '@sillplate/http'
import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { z } from 'zod'
import { isNoEmail } from '../accounts/no-email'
import { DisplayName, NormalizedEmail } from '../auth/credentials'
import { badRequest, conflict, notFound, rateLimited } from '../errors'
import { parseBody, parseParams } from '../http/parse'
import { findUsableInvite, InviteUnusableError, signupWithInvite } from '../repos/invites'

/** 못 쓰는 링크 넷의 한 문장(계획 «공통 제약»). */
export const INVITE_UNUSABLE = '사용할 수 없는 초대 링크입니다. 관리자에게 새 링크를 요청하세요.'
export const EMAIL_TAKEN = '이미 가입한 이메일입니다. 로그인하세요.'

/** 링크 원문 — 길이만 막는다(꼴이 틀린 원문도 «없는 링크» 와 같은 404 다). */
export const LinkParams = z.object({ token: z.string().min(1).max(256) })

const SignupBody = z.strictObject({
  email: NormalizedEmail.refine((email) => !isNoEmail(email), { error: '사용할 수 없는 이메일입니다' }),
  name: DisplayName,
  password: z.string().min(1).max(1024),
})

/** 링크 하나로 «이미 가입한 이메일» 을 받을 수 있는 수. 링크를 가진 사람이 누가 가입했는지 하나씩 대 보지 못하게 한다. */
export const TAKEN_LIMIT = 20
const TAKEN_WINDOW_MS = 15 * 60_000

export function inviteSignupRoutes(pool: Pool) {
  const taken = new Map<string, number[]>()

  return async function plugin(app: FastifyInstance): Promise<void> {
    app.get('/invites/:token', async (request) => {
      const { token } = parseParams(LinkParams, request.params)
      if ((await findUsableInvite(app.db, token)) === null) throw notFound(INVITE_UNUSABLE)
      return { usable: true }
    })

    app.post('/invites/:token/signup', async (request, reply) => {
      const { token } = parseParams(LinkParams, request.params)
      const body = parseBody(SignupBody, request.body)
      const inviteId = await findUsableInvite(app.db, token)
      if (inviteId === null) throw notFound(INVITE_UNUSABLE)
      const recent = (taken.get(inviteId) ?? []).filter((at) => at > Date.now() - TAKEN_WINDOW_MS)
      if (recent.length >= TAKEN_LIMIT) {
        const seconds = Math.ceil((recent[0]! + TAKEN_WINDOW_MS - Date.now()) / 1000)
        reply.header('retry-after', String(seconds))
        throw rateLimited(`시도가 너무 많습니다. ${Math.ceil(seconds / 60)}분 뒤 다시 시도하세요.`)
      }

      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const { id } = await signupWithInvite(client, app.logins, { token, ...body })
        await client.query('COMMIT')
        return await reply.status(201).send({ id, email: body.email, name: body.name, isInstanceAdmin: false })
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {})
        if (error instanceof InviteUnusableError) throw notFound(INVITE_UNUSABLE)
        if (!(error instanceof HttpProblem)) throw error
        if (error.reason === 'email_taken') {
          taken.set(inviteId, [...recent, Date.now()])
          throw conflict(EMAIL_TAKEN)
        }
        const issues = error.errors?.map(({ path, code, message, userMessage }) => ({ path, code, message: userMessage ?? message }))
        throw issues?.[0] === undefined ? error : badRequest(issues[0].message, issues)
      } finally {
        client.release()
      }
    })
  }
}

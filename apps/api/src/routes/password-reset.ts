/**
 * **0.3 까지 보낸 재설정 링크(`/reset/<원문>`, 24시간)** — `/api/auth` 아래, 로그인하지 않은 요청이 부른다. 새 링크는 로그인 꾸러미의
 * `/recover` 이고, 여기서는 옛 링크를 그것으로 바꿔 준다. 올린 지 하루가 지나면 부를 것이 없다.
 *
 * **못 쓰는 링크(없음 · 만료 · 이미 씀 · 막힘)는 같은 404 · 같은 문장이다.** 원문은 무작위 256비트라 시도를 세지 않는다.
 */
import type { FastifyInstance } from 'fastify'
import { conflict, notFound } from '../errors'
import { parseParams } from '../http/parse'
import { findUsableReset } from '../repos/password-resets'
import { RELOAD } from './auth'
import { LinkParams } from './invite-signup'

export const RESET_UNUSABLE = '사용할 수 없는 재설정 링크입니다. 관리자에게 새 링크를 요청하세요.'

export function passwordResetRoutes() {
  return async function plugin(app: FastifyInstance): Promise<void> {
    app.post('/resets/:token/recovery', async (request) => {
      const { token } = parseParams(LinkParams, request.params)
      const userId = await findUsableReset(app.db, token)
      if (userId === null) throw notFound(RESET_UNUSABLE)
      // 비밀번호를 정할 때까지 옛 링크도 산다 — 화면을 닫았다가 다시 열 수 있다. 정하면 함께 막힌다(`repos/password-resets.ts` 의 `recordReset`).
      const { key } = await app.logins.createRecoveryLink(await app.logins.usernameOf(userId))
      return { key }
    })

    // 열어 둔 0.3 의 화면이 부른다.
    const reload = async () => {
      throw conflict(RELOAD)
    }
    app.get('/resets/:token', reload)
    app.post('/resets/:token', reload)
  }
}

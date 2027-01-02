import { type Auth, type AuthEvent, type AuthRequest, type AuthRoute, createAuth, readCookie } from '@sillplate/auth'
import { enterTenantClient, type DbMode, type QueryClient } from '@sillplate/db'
import { HttpProblem } from '@sillplate/http'
import type pg from 'pg'
import { z } from 'zod'
import { noEmail } from '../accounts/no-email'
import { keepingLock } from '../accounts/rollback'
import type { ApiConfig } from '../config'
import { DEFAULT_ORG_ID, type HoldSession } from '../tenant'
import { CLI_PREFIX, fromPage, holdCliSession } from './old-cli'
import { DEFAULT_SCRYPT_PARAMS, hashPassword, verifyPassword } from './password'
import { hashTokenValue, randomTokenValue } from './token-hash'

/** 사람에게 알리는 서버 명령의 앞부분 */
export const COMMAND = 'docker compose exec api wirebound-server'

/** 로그인 꾸러미의 세션 번호. 옛 웹 세션(sha256 hex)과 나간 CLI 의 것(`cli:`)은 이 꼴이 아니다. */
const SESSION_ID = /^[0-9a-f]{8}-/

const TOKEN_NAME_MAX = 60
const connectData = z.object({ projectId: z.uuid(), tokenName: z.string().trim().min(1).max(TOKEN_NAME_MAX).optional() })

const notMember = (): HttpProblem =>
  new HttpProblem({
    status: 404,
    code: 'not_found',
    title: 'Not found',
    reason: 'project_not_found',
    userMessage: '이 계정으로는 이 프로젝트를 볼 수 없습니다. 프로젝트의 멤버인 계정으로 로그인하세요.',
  })

const HTTPS_ONLY =
  '암호화되지 않은 연결로 온 로그인이라 거절했습니다. 주소가 https인데도 이 메시지가 나오면, 서버 관리자가 TRUSTED_PROXIES에 프록시의 주소를 설정해야 합니다.'
const PROXY_WARNING =
  'PUBLIC_URL은 https인데 CLI의 로그인이 http로 왔습니다. 앞의 프록시가 X-Forwarded-Proto를 전달하는지, TRUSTED_PROXIES에 그 프록시의 주소가 있는지 확인하세요.'
/** 같은 경고를 되풀이하지 않는 동안 */
const PROXY_WARNING_EVERY_MS = 10 * 60_000

export type Logins = Auth & {
  /** 아직 새 세션으로 바꾸지 않은 옛 쿠키의 세션 번호. 쿠키를 줄 수 없는 WebSocket 의 연결이 이것을 든다. */
  oldSessionId(request: AuthRequest): Promise<string | null>
  /** 새 세션 · 옛 웹 세션 · 나간 CLI 의 세션을 번호의 꼴로 가려 붙든다. */
  hold: HoldSession
  /** 그 가운데 지금도 통하는 세션. 옛 웹 세션까지 본다. */
  live(sessionIds: readonly string[]): Promise<Set<string>>
  withSecondFactor(userIds: readonly string[]): Promise<Set<string>>
  usernameOf(userId: string): Promise<string>
}

export interface LoginsDeps {
  pool: pg.Pool
  config: ApiConfig
  mode: DbMode
  onSessionsEnded?: (ids: string[]) => void
  onEvent?: (event: AuthEvent) => Promise<void> | void
  onWarning: (message: string) => void
}

/** 이 서버의 로그인. 규칙과 주소는 `@sillplate/auth` 가 갖고, 여기서는 이 앱의 표에 잇는다. */
export function createLogins({ pool, config, mode, onSessionsEnded, onEvent, onWarning }: LoginsDeps): Logins {
  const url = new URL(config.publicUrl)
  const secure = url.protocol === 'https:' ? '; Secure' : ''
  const scrypt = { ...DEFAULT_SCRYPT_PARAMS, N: config.passwordScryptN }

  const oldSession = async (request: AuthRequest): Promise<{ id: string; userId: string } | null> => {
    const value = readCookie(request, config.sessionCookieName)
    if (!value) return null
    const { rows } = await pool.query<{ id: string; userId: string }>(
      'SELECT id, user_id AS "userId" FROM public.sessions WHERE id = $1 AND expires_at > now()',
      [hashTokenValue(value)],
    )
    return rows[0] ?? null
  }

  const auth = createAuth({
    pool,
    config: {
      PUBLIC_URL: config.publicUrl,
      DEPLOYMENT_MODE: 'selfhost',
      AUTH_SECRET: config.authSecret,
      ...(config.trustProxy.length > 0 ? { TRUST_PROXY: config.trustProxy.join(',') } : {}),
    },
    // 쿠키의 이름이 여기서 나온다. 개발할 때는 포트를 붙인다 — 한 컴퓨터의 두 워크트리가 서로를 로그아웃시키지 않는다.
    service: { name: config.nodeEnv === 'production' || url.port === '' ? 'Wirebound' : `Wirebound ${url.port}`, command: COMMAND },
    // 하루보다 짧게 정한 서버에서는 하루에 한 번으로는 늘어날 때가 오지 않는다.
    session: { days: config.sessionTtlHours / 24, refreshAfterHours: Math.min(24, config.sessionTtlHours / 2) },
    secondFactor: { encryptionKeys: config.encryptionKeys },
    connect: {
      data: connectData,
      review: async ({ user, data }) => {
        const client = await pool.connect()
        try {
          await client.query('BEGIN')
          await enterTenantClient(client, DEFAULT_ORG_ID, mode)
          return { ...(await membership(client, data.projectId, user.id)), tokenName: data.tokenName ?? null }
        } finally {
          await client.query('ROLLBACK')
          client.release()
        }
      },
      issue: async (client, { user, name, data }) => {
        await enterTenantClient(client, DEFAULT_ORG_ID, mode)
        // 프로젝트 행 → 멤버 행 차례다(`routes/tokens.ts` 의 발급과 같다). 그사이 빠진 사람에게 토큰을 주지 않는다.
        await client.query('SELECT FROM public.projects WHERE id = $1 FOR KEY SHARE', [data.projectId])
        await client.query('SELECT FROM public.project_members WHERE project_id = $1 AND user_id = $2 FOR SHARE', [data.projectId, user.id])
        const { project } = await membership(client, data.projectId, user.id)
        const token = randomTokenValue()
        const shown = (data.tokenName ?? (name ? `wireb@${name}` : 'wireb')).slice(0, TOKEN_NAME_MAX)
        await client.query('INSERT INTO public.api_tokens (org_id, project_id, user_id, token_hash, name) VALUES ($1, $2, $3, $4, $5)', [
          DEFAULT_ORG_ID,
          data.projectId,
          user.id,
          hashTokenValue(token),
          shown,
        ])
        return { token, project, name: shown }
      },
    },
    previous: {
      password: { hash: (password) => hashPassword(password, scrypt), verify: (hash, password) => verifyPassword(password, hash) },
      savePassword: (client, { userId, hash }) =>
        client.query(`UPDATE public.users SET password_hash = ${keepingLock('$2::text')} WHERE id = $1`, [userId, hash]),
      sessions: {
        find: async (request) => (await oldSession(request))?.userId ?? null,
        revoke: async (request) => {
          const session = await oldSession(request)
          if (session !== null) {
            await pool.query('DELETE FROM public.sessions WHERE id = $1', [session.id])
            onSessionsEnded?.([session.id])
          }
          return [`${config.sessionCookieName}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${secure}`]
        },
        // 차례를 맞춘다 — 옛 쿠키로 온 쓰기도 세션을 붙든 채 계정을 기다릴 수 있다.
        revokeAll: (client, userId) =>
          client.query(
            'DELETE FROM public.sessions WHERE id IN (SELECT id FROM public.sessions WHERE user_id = $1 ORDER BY id FOR UPDATE)',
            [userId],
          ),
      },
    },
    blockSignIn: async ({ id }) => {
      const { rows } = await pool.query<{ off: boolean }>('SELECT deactivated_at IS NOT NULL AS off FROM public.users WHERE id = $1', [id])
      return rows[0]?.off === false ? null : { userMessage: '비활성화된 계정입니다. 관리자에게 문의하세요.' }
    },
    saveAccount: (client, { id, username, role, passwordHash }) =>
      client.query('INSERT INTO public.users (id, email, name, password_hash, is_instance_admin) VALUES ($1, $2, $3, $4, $5)', [
        id,
        noEmail(username),
        username,
        passwordHash,
        role === 'admin',
      ]),
    ...(onSessionsEnded === undefined ? {} : { onSessionsEnded }),
    ...(onEvent === undefined ? {} : { onEvent }),
    onWarning,
  })

  let warnedAt = -Infinity
  /**
   * 공개 주소가 https 인데 화면이 아닌 것(CLI)의 요청이 http 로 왔다. 앞의 프록시를 믿게 적지 않은 서버에서는 웹만 되고 CLI 는 여기서 막힌다 —
   * 사람이 까닭을 알 수 있게 글을 붙이고 서버에도 남긴다.
   */
  const explaining = async <T>(request: AuthRequest, work: Promise<T>): Promise<T> => {
    try {
      return await work
    } catch (error) {
      if (!(error instanceof HttpProblem) || error.reason !== 'https_required' || fromPage(request)) throw error
      if (Date.now() - warnedAt > PROXY_WARNING_EVERY_MS) {
        warnedAt = Date.now()
        onWarning(PROXY_WARNING)
      }
      throw new HttpProblem({ status: error.status, code: error.code, title: error.title, reason: error.reason, userMessage: HTTPS_ONLY })
    }
  }

  return {
    ...auth,
    routes: auth.routes.map((route): AuthRoute => ({ ...route, handle: (request) => explaining(request, route.handle(request)) })),
    passwordAlone: (request, input) => explaining(request, auth.passwordAlone(request, input)),
    oldSessionId: async (request) => (await oldSession(request))?.id ?? null,
    hold: (client, id) =>
      SESSION_ID.test(id)
        ? auth.holdSession(client, id)
        : id.startsWith(CLI_PREFIX)
          ? holdCliSession(client, id)
          : holdOldSession(client, id),
    async live(ids) {
      const live = await auth.liveSessions(ids)
      const old = ids.filter((id) => !SESSION_ID.test(id))
      if (old.length > 0) {
        const { rows } = await pool.query<{ id: string }>('SELECT id FROM public.sessions WHERE id = ANY($1) AND expires_at > now()', [old])
        for (const { id } of rows) live.add(id)
      }
      return live
    },
    async withSecondFactor(userIds) {
      const { rows } = await pool.query<{ id: string }>('SELECT id FROM core."user" WHERE id = ANY($1) AND second_factor', [userIds])
      return new Set(rows.map((row) => row.id))
    },
    async usernameOf(userId) {
      const { rows } = await pool.query<{ username: string }>('SELECT username FROM core."user" WHERE id = $1', [userId])
      if (rows[0] === undefined) throw new Error('로그인의 표에 없는 계정입니다. migrate를 다시 실행하세요.')
      return rows[0].username
    },
  }
}

async function holdOldSession(client: QueryClient, id: string): Promise<boolean> {
  const { rows } = await client.query('SELECT id FROM public.sessions WHERE id = $1 AND expires_at > clock_timestamp() FOR KEY SHARE', [id])
  return rows.length === 1
}

/** 조직으로 좁힌 연결에서 본다. 멤버가 아니면 프로젝트가 있는지도 알리지 않는다. */
async function membership(client: pg.ClientBase, projectId: string, userId: string): Promise<{ project: string; role: string }> {
  const { rows } = await client.query<{ project: string; role: string }>(
    `SELECT p.name AS project, m.role FROM public.project_members m JOIN public.projects p ON p.id = m.project_id
     WHERE m.project_id = $1 AND m.user_id = $2`,
    [projectId, userId],
  )
  if (rows[0] === undefined) throw notMember()
  return rows[0]
}

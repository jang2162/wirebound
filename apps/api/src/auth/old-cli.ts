import { type AuthRequest, readCookie } from '@sillplate/auth'
import type { QueryClient } from '@sillplate/db'
import type pg from 'pg'
import { withoutLock } from '../accounts/rollback'
import { verifyPassword } from './password'
import { hashTokenValue, randomTokenValue } from './token-hash'

/**
 * 나간 CLI(0.2.0 까지)의 로그인. 비밀번호를 보내 쿠키를 받고, 그것으로 토큰을 만든 뒤 로그아웃한다. 그 CLI 들은 받은 쿠키를 이름과 상관없이
 * 돌려준다. 새 CLI 도 사람이 없는 자리(환경 변수의 비밀번호)에서는 이 길로 온다.
 *
 * **이 쿠키로 되는 것은 셋뿐이다** — 로그인, 토큰 만들기, 로그아웃. 웹의 로그인으로는 쓰이지 않는다.
 */
export const CLI_COOKIE = 'wb_cli_session'
/** `sessions.id` 의 앞에 붙인다. 옛 웹 세션은 해시 그대로라, 이것이 웹의 로그인으로 이어지지 않고 되돌린 앞 버전에서도 통하지 않는다. */
export const CLI_PREFIX = 'cli:'
/** 토큰을 만들고 로그아웃할 때까지면 된다. */
const MINUTES = 10

/** 브라우저의 화면이 보낸 것인가. 브라우저는 POST 에 이 둘 가운데 하나를 늘 붙이고, 화면의 스크립트는 빼거나 바꾸지 못한다. */
export const fromPage = ({ headers }: Pick<AuthRequest, 'headers'>): boolean =>
  headers.origin !== undefined || headers['sec-fetch-site'] !== undefined

/**
 * 지금도 비밀번호만으로 들어올 수 있는 사람이면 그 해시, 아니면 null. **트랜잭션이 끝날 때까지 비밀번호 · 2단계 인증 · 비활성화를 바꾸지 못하게
 * 붙든다.** 바꾸는 쪽은 계정을 잠근 뒤에 세션과 토큰을 지운다. 여기서 먼저 기다리지 않으면, 지운 뒤에 만든 쿠키와 토큰이 살아남는다.
 */
async function holdPasswordAlone(client: QueryClient, userId: string): Promise<string | null> {
  // 로그인 꾸러미가 비밀번호를 바꿀 때와 같은 차례다(`core.user` → `users`). 비활성화는 `users` 만 잡는다.
  await client.query('SELECT FROM core."user" WHERE id = $1 FOR SHARE', [userId])
  await client.query('SELECT FROM public.users WHERE id = $1 FOR SHARE', [userId])
  // 잠그고 나서 따로 읽는다. 한 문장이면 기다리기 전의 값이 온다.
  const { rows } = await client.query(
    `SELECT o.password_hash AS hash FROM core."user" u JOIN public.users o ON o.id = u.id
     WHERE u.id = $1 AND o.deactivated_at IS NULL AND NOT u.second_factor
       AND NOT EXISTS (SELECT FROM core.instance WHERE sign_in_policy <> 'password')`,
    [userId],
  )
  return rows[0] ? withoutLock(rows[0].hash as string) : null
}

async function inTransaction<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

/** 새 쿠키의 값. 비밀번호를 확인한 뒤에 바뀌었거나, 2단계 인증이 켜졌거나, 비활성화됐으면 null. 만료된 세션도 함께 치운다. */
export async function openCliSession(pool: pg.Pool, userId: string, password: string): Promise<{ secret: string; maxAge: number } | null> {
  // 로그인 꾸러미는 무엇을 보고 맞다고 했는지 알려 주지 않는다. 여기서 본 해시에 한 번 더 견주고, 그것이 그대로일 때만 만든다.
  const seen = await inTransaction(pool, (client) => holdPasswordAlone(client, userId))
  if (seen === null || !(await verifyPassword(password, seen))) return null
  const secret = randomTokenValue()
  await pool.query('DELETE FROM public.sessions WHERE expires_at <= now()')
  return inTransaction(pool, async (client) => {
    if ((await holdPasswordAlone(client, userId)) !== seen) return null
    await client.query(`INSERT INTO public.sessions (id, user_id, expires_at) VALUES ($1, $2, now() + $3 * interval '1 minute')`, [
      CLI_PREFIX + hashTokenValue(secret),
      userId,
      MINUTES,
    ])
    return { secret, maxAge: MINUTES * 60 }
  })
}

/** 그 쿠키로 온 요청이면 세션과 주인. 부르는 자리는 토큰 만들기(`auth/plugin.ts`)와 로그아웃(`routes/auth.ts`)뿐이다. */
export async function findCliSession(pool: pg.Pool, request: AuthRequest): Promise<{ id: string; userId: string } | null> {
  const value = readCookie(request, CLI_COOKIE)
  if (!value || fromPage(request)) return null
  const { rows } = await pool.query<{ id: string; userId: string }>(
    'SELECT id, user_id AS "userId" FROM public.sessions WHERE id = $1 AND expires_at > now()',
    [CLI_PREFIX + hashTokenValue(value)],
  )
  return rows[0] ?? null
}

/** 토큰을 만드는 트랜잭션의 맨 앞에서 부른다(`tenant.ts` 의 `HoldSession`). 쿠키를 알아본 뒤에 끊겼거나 2단계 인증이 켜졌으면 false. */
export async function holdCliSession(client: QueryClient, id: string): Promise<boolean> {
  const { rows } = await client.query('SELECT user_id AS "userId" FROM public.sessions WHERE id = $1 AND expires_at > now()', [id])
  if (!rows[0] || (await holdPasswordAlone(client, rows[0].userId as string)) === null) return false
  const held = await client.query('SELECT id FROM public.sessions WHERE id = $1 AND expires_at > clock_timestamp() FOR KEY SHARE', [id])
  return held.rows.length === 1
}

export const closeCliSession = (pool: pg.Pool, id: string): Promise<unknown> =>
  pool.query('DELETE FROM public.sessions WHERE id = $1', [id])

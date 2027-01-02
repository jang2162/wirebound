import { adoptAccounts } from '@sillplate/auth'
import type pg from 'pg'
import { realEmail } from './no-email'
import { isLocked } from './rollback'

/**
 * `users` 의 계정을 로그인의 표(`core`)로 옮긴다. `migrate` 와 서버가 뜰 때마다 부르고, 여러 번 불러도 같다.
 *
 * `users` 에도 함께 쓰는 동안에는 그 표가 늘 맞다 — 앞 버전으로 되돌렸다가 다시 올린 서버에서 그사이 바뀐 비밀번호와 가입한 사람을 가져온다.
 * 계정이 하나라도 있으면 첫 설정이 끝난 것이 된다. 쓰던 서버에서 첫 설정이 다시 열리지 않는 것이 이 때문이다.
 */
export async function adoptUsers(pool: pg.Pool, log: (line: string) => void): Promise<void> {
  const { rows } = await pool.query<{ id: string; email: string; name: string; admin: boolean; hash: string }>(
    'SELECT id, email, name, is_instance_admin AS admin, password_hash AS hash FROM public.users ORDER BY created_at, id',
  )
  await adoptAccounts(pool, {
    organizationName: 'Wirebound',
    accounts: rows.map(({ id, email, name, admin, hash }) => ({
      id,
      email: realEmail(email),
      name,
      role: admin ? 'admin' : 'user',
      // 잠긴 것은 비밀번호가 아니다. 옮기면 그 사람이 이 버전에서도 로그인하지 못한다.
      passwordHash: isLocked(hash) ? null : hash,
    })),
    onWarning: log,
  })
}

/** 계정은 있는데 활성 관리자가 없는 서버인가 */
export async function lacksAdmin(pool: pg.Pool): Promise<boolean> {
  const { rows } = await pool.query<{ lacks: boolean }>(
    'SELECT count(*) > 0 AND count(*) FILTER (WHERE is_instance_admin AND deactivated_at IS NULL) = 0 AS lacks FROM public.users',
  )
  return rows[0]!.lacks
}

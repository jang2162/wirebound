import type pg from 'pg'

/**
 * 앞 버전(0.3)은 2단계 인증을 모르고 `users.password_hash` 만 보고 들인다. 되돌리기 전에 2단계 인증을 켠 사람의 것을 맞지 않는 값으로 바꾼다.
 *
 * **꼴은 지킨다.** 앞 버전은 모르는 꼴의 해시를 만나면 틀린 비밀번호(401)가 아니라 서버 오류(500)로 답한다. `scrypt$32768$…$<해시>` 를
 * `scrypt$032768$…$<뒤집은 해시>` 로 쓴다 — 앞 버전은 `032768` 을 같은 수로 읽고, 앞에 붙은 0 으로 잠긴 것을 알아본다.
 */
const PREFIX = 'scrypt$0'

const rest = (hash: string) =>
  [3, 4, 5].map((n) => `split_part(${hash}, '$', ${n}) || '$' || `).join('') + `reverse(split_part(${hash}, '$', 6))`
const locked = (hash: string) => `'${PREFIX}' || split_part(${hash}, '$', 2) || '$' || ${rest(hash)}`
const unlocked = (hash: string) => `'scrypt$' || substr(split_part(${hash}, '$', 2), 2) || '$' || ${rest(hash)}`
const lockedAlready = (hash: string) => `starts_with(${hash}, '${PREFIX}')`

export const isLocked = (hash: string): boolean => hash.startsWith(PREFIX)

export function withoutLock(hash: string): string {
  if (!isLocked(hash)) return hash
  const [name, n, r, p, salt, key] = hash.split('$') as [string, string, string, string, string, string]
  return [name, n.slice(1), r, p, salt, [...key].reverse().join('')].join('$')
}

/** `users.password_hash` 에 넣을 SQL 식. 잠근 뒤 되돌리기 전에 비밀번호를 바꿔도 잠긴 채다. */
export const keepingLock = (value: string): string => `CASE WHEN ${lockedAlready('password_hash')} THEN ${locked(value)} ELSE ${value} END`

/** 지금 2단계 인증을 켠 사람만 잠근다. 다시 부르면 그사이 끈 사람은 풀린다. `adminLeft` 는 앞 버전에 로그인할 수 있는 관리자가 남았는가. */
export async function lockForRollback(pool: pg.Pool): Promise<{ locked: string[]; adminLeft: boolean }> {
  await pool.query(
    `UPDATE public.users o
     SET password_hash = CASE WHEN u.second_factor THEN ${locked('o.password_hash')} ELSE ${unlocked('o.password_hash')} END
     FROM core."user" u WHERE u.id = o.id AND u.second_factor <> ${lockedAlready('o.password_hash')}`,
  )
  const { rows } = await pool.query<{ username: string; locked: boolean; admin: boolean }>(
    `SELECT u.username, ${lockedAlready('o.password_hash')} AS locked, o.is_instance_admin AND o.deactivated_at IS NULL AS admin
     FROM core."user" u JOIN public.users o ON o.id = u.id ORDER BY u.username`,
  )
  return { locked: rows.filter((row) => row.locked).map((row) => row.username), adminLeft: rows.some((row) => row.admin && !row.locked) }
}

/** `migrate` 가 아니라 새 서버가 뜰 때 부른다. 앞 버전이 떠 있는 동안 풀면 그사이 비밀번호만으로 들어온다. */
export async function unlockAfterUpgrade(pool: pg.Pool): Promise<void> {
  await pool.query(`UPDATE public.users SET password_hash = ${unlocked('password_hash')} WHERE ${lockedAlready('password_hash')}`)
}

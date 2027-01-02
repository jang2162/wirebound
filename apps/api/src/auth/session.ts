/**
 * 세션 저장소. HTTP도 쿠키도 모르는 순수 DB 계층이다 — 쿠키를 읽고 쓰는 일은
 * `auth/plugin.ts`(인증 훅)와 `routes/auth.ts`가 담당한다.
 *
 * **토큰 원문을 저장하지 않는다(설계서 「테이블 정의」).** 쿠키에 실리는 값은
 * `randomBytes(32).toString('base64url')`이고, `sessions.id`에는 그 sha256 hex만
 * 들어간다. DB가 유출돼도 그 자체로는 세션을 탈취할 수 없다 — 공격자가 원문 토큰을
 * 별도로 얻지 못하는 한 해시만으로는 로그인 상태를 재현할 수 없다.
 */
import { sql } from 'kysely'
import { assertLocking } from '../db/locking'
import { withTransaction, type LoginDb } from '../db/tx'
import type { HoldSession } from '../tenant'
import { hashTokenValue, randomTokenValue } from './token-hash'

export interface SessionUser {
  id: string
  email: string
  name: string
}

export interface CreatedSession {
  token: string
  expiresAt: Date
}

/**
 * 토큰 원문의 sha256 hex. `sessions.id`(PK)로 쓰는 값과 같은 함수로 만든다 — 쓰기·읽기가
 * 다른 해시를 쓰면 영영 못 찾는다.
 *
 * **몸통은 `auth/token-hash.ts`에 있다.** API 토큰이 같은 성질(*"원문은 저장하지
 * 않는다"*)을 가지므로 따로 두면 그 성질을 만드는 코드가 두 벌이 된다. **수명 정책은
 * 거기 없다** — 그것은 아래 `resolveSession`의 SQL 조건이고 토큰에는 그 조건이
 * 없다(그쪽 파일의 표에 근거가 있다).
 */
export function hashSessionToken(token: string): string {
  return hashTokenValue(token)
}

/**
 * 세션을 만든다. 토큰 원문은 반환값에만 담고 DB에는 해시만 넣는다.
 *
 * `sessions.id`가 sha256 hex(PK)이므로 이론상 해시 충돌이 나면 유니크 위반이 난다.
 * `withTransaction`으로 감싸 그 실패가(있다면) 이 삽입 하나로 격리되게 한다 —
 * 감싸지 않으면 이 호출을 둘러싼 트랜잭션(테스트 하네스 포함) 전체가 오염된다.
 */
export async function createSession(db: LoginDb, userId: string, ttlHours: number): Promise<CreatedSession> {
  const token = randomTokenValue()
  const expiresAt = new Date(Date.now() + ttlHours * 3600_000)

  await withTransaction(db, async (trx) => {
    await trx
      .insertInto('sessions')
      .values({ id: hashSessionToken(token), user_id: userId, expires_at: expiresAt })
      .execute()
  })

  return { token, expiresAt }
}

/**
 * **로그인의 세션 — 견준 해시가 아직 그 사람의 해시일 때만 만든다.** 0 행이면(그새 비밀번호가 바뀌었다) `null` 이고 아무것도 안 넣는다.
 *
 * 로그인은 트랜잭션 밖에서 해시를 읽어 견준다(scrypt — 그동안 행을 안 쥔다). 그 사이 비밀번호 바꾸기 · 재설정이 커밋되면 그 쓰기의
 * 세션 `DELETE` 는 커밋 순간 있던 행만 지우므로, 옛 비밀번호로 견준 로그인이 뒤에 넣은 세션이 «다른 기기는 끊었다» 뒤에 산다([api]
 * `auth-password-review.test.ts` «옛 비밀번호로 견준 로그인»). 그래서 삽입과 해시 확인을 한 문장(`INSERT … SELECT … FOR SHARE`)으로 한다.
 *
 * **`FOR SHARE` 다(`KEY SHARE` 가 아니다).** 바꾸기 · 재설정의 `UPDATE`(`FOR NO KEY UPDATE`)와 부딪혀야 한다 — `KEY SHARE` 면 커밋 안 된
 * `UPDATE` 를 지나 옛 해시를 읽고 넣어, 그 쓰기가 세션 `DELETE` 를 마친 뒤 · 커밋 앞에 이 삽입이 커밋되면 남는다. `FOR SHARE` 는 그
 * 커밋을 기다린 뒤 바뀐 행으로 조건을 다시 보고 0 행이 된다. 이 문장이 먼저 잡으면 그 `UPDATE` 가 이 커밋을 기다리고, 그 뒤의 `DELETE`
 * 가 이 세션을 본다. 잠그는 것은 사용자 행 하나이고 기존 세션 행은 안 잡는다 — 고리가 설 짝이 없다.
 *
 * **비활성 표시도 같은 문장에서 본다**(`deactivated_at IS NULL`) — 비활성화(`repos/users.ts` 의 `deactivateUser`)는 사용자 행을 고친 뒤 세션을
 * 지우므로, 견준 뒤 · 넣기 전의 로그인이 그 커밋 뒤에 세션을 남기는 판을 해시와 같은 까닭으로 닫는다. 비활성 계정의 로그인은 그래서 0 행이고
 * 틀린 비밀번호와 같은 401 이다(`routes/auth.ts`).
 */
export async function createLoginSession(
  db: LoginDb,
  userId: string,
  comparedHash: string,
  ttlHours: number,
): Promise<CreatedSession | null> {
  const token = randomTokenValue()
  const expiresAt = new Date(Date.now() + ttlHours * 3600_000)

  const inserted = await withTransaction(db, (trx) =>
    trx
      .insertInto('sessions')
      .columns(['id', 'user_id', 'expires_at'])
      .expression((eb) =>
        eb
          .selectFrom('users')
          .select([
            sql<string>`${hashSessionToken(token)}::text`.as('id'),
            'users.id as user_id',
            sql<Date>`${expiresAt}::timestamptz`.as('expires_at'),
          ])
          .where('users.id', '=', userId)
          .where('users.password_hash', '=', comparedHash)
          .where('users.deactivated_at', 'is', null)
          .forShare(),
      )
      .returning('id')
      .executeTakeFirst(),
  )

  return inserted === undefined ? null : { token, expiresAt }
}

/**
 * 토큰으로 세션을 찾아 그 사용자를 돌려준다. 없거나 만료됐으면 `null`이다.
 *
 * 만료 판정은 `expires_at > now()`로 **SQL에** 넣는다 — JS에서 가져온 뒤 비교하면
 * 애플리케이션 서버와 DB의 시계가 어긋날 때 결과가 갈릴 수 있고, 이 조건 하나가
 * "만료된 세션은 존재하지 않는 것과 같다"는 성질을 DB 쿼리 자체에 고정해 둔다.
 *
 * `password_hash`는 select하지 않는다 — `users`에서 `id`·`email`·`name`만 명시적으로
 * 골라 온다. `selectAll()`로 다 가져온 뒤 필드를 지우는 방식은 나중에 `users`에
 * 컬럼이 늘어나면 실수로 민감한 값을 새어 보낼 수 있어 쓰지 않는다.
 *
 * **`last_seen_at` 갱신이 0 행이면 사용자를 내지 않는다.** 앞의 `SELECT`와 갱신 사이에 로그아웃 · 세션 삭제가 커밋되면 갱신은
 * 지워진 행에 0 행으로 끝난다 — 그 결과를 안 보면 지워진 세션으로 인증이 서고, 읽기에는 커밋 순간의 재확인이 없어 그 요청이
 * 답한다. 토큰 인증(`repos/api-tokens.ts`의 `findApiTokenByValue`)과 같은 자리다. [api] `session-logout-race.test.ts`.
 */
export async function resolveSession(db: LoginDb, token: string): Promise<SessionUser | null> {
  const id = hashSessionToken(token)

  const row = await db
    .selectFrom('sessions')
    .innerJoin('users', 'users.id', 'sessions.user_id')
    .select(['users.id as id', 'users.email as email', 'users.name as name'])
    .where('sessions.id', '=', id)
    .where('sessions.expires_at', '>', sql<Date>`now()`)
    .executeTakeFirst()

  if (!row) {
    return null
  }

  const touched = await db.updateTable('sessions').set({ last_seen_at: new Date() }).where('id', '=', id).returning('id').executeTakeFirst()
  if (!touched) {
    return null
  }
  await touchUserLastSeen(db, row.id)

  return { id: row.id, email: row.email, name: row.name }
}

/**
 * **사용자의 «마지막 접속»(`users.last_seen_at`)을 고친다 — 1 분에 한 번, 기다리지 않고.** 세션이 지워져도(비활성화 · 재설정) 남는 값이다
 * (관리자 › 사용자의 «마지막 접속» — `repos/users.ts` 의 `AdminUserRecord`).
 *
 * **사용자 행을 기다리지 않는다(`SKIP LOCKED`)** — 사용자 행은 관리자 재확인 · 로그인(`FOR SHARE`) · 비밀번호 바꾸기 · 비활성화(`FOR NO KEY
 * UPDATE`)가 잡는 행이다. 요청마다 그 행을 고치며 기다리면 그 쓰기가 도는 동안 같은 사람의 모든 요청이 인증에서 선다. 잡혀 있으면 건너뛴다
 * — 다음 요청이 고친다. **1 분에 한 번인 까닭** — 요청마다 사용자 행을 새로 쓰지 않게(세션 행은 요청마다 쓴다). 그 사이의 값은 세션
 * 행이 들고, 화면이 둘 중 늦은 것을 읽는다.
 */
async function touchUserLastSeen(db: LoginDb, userId: string): Promise<void> {
  await db
    .updateTable('users')
    .set({ last_seen_at: sql<Date>`clock_timestamp()` })
    .where('id', 'in', (eb) =>
      eb
        .selectFrom('users')
        .select('id')
        .where('id', '=', userId)
        .where((w) => w.or([w('last_seen_at', 'is', null), w('last_seen_at', '<', sql<Date>`clock_timestamp() - interval '1 minute'`)]))
        .forNoKeyUpdate()
        .skipLocked(),
    )
    .execute()
}

/**
 * 세션 행이 아직 살아 있는지만 본다. **토큰 원문이 아니라 그 해시(=`sessions.id`)를 받는다.**
 *
 * 열려 있는 WebSocket 연결이 설계서 「권한 모델」의 *"세션 행을 지우면 권한도 즉시 회수된다"*를 지키려면
 * 그 연결이 자기 세션을 다시 확인할 수 있어야 하는데, **원문 토큰을 프로세스 메모리에
 * 연결 수명만큼 들고 있지 않으려고** 해시만 들고 이 함수를 부른다(`ws/routes.ts`).
 *
 * `resolveSession`과 달리 `last_seen_at`을 건드리지 않는다 — 브로드캐스트가 나가는 것은
 * 사용자의 활동이 아니다. 그것을 활동으로 세면 아무도 안 만지는 화면의 세션이 남의 편집만으로
 * 계속 살아난다.
 */
export async function sessionIsLive(db: LoginDb, sessionId: string): Promise<boolean> {
  const row = await db
    .selectFrom('sessions')
    .select('id')
    .where('id', '=', sessionId)
    .where('expires_at', '>', sql<Date>`now()`)
    .executeTakeFirst()
  return row !== undefined
}

/**
 * 통하는 세션이면 트랜잭션이 끝날 때까지 지우지 못하게 붙든다(`tenant.ts` 의 `HoldSession`). 지우는 중이면 그 결과를 기다려 답한다.
 * `FOR KEY SHARE` 라 로그아웃의 `DELETE` 와만 부딪히고, 요청마다 도는 `last_seen_at` 갱신과는 안 부딪힌다. 여럿이 함께 붙들 수 있다.
 */
export const holdSession: HoldSession = async (client, sessionId) => {
  const { rows } = await client.query('SELECT id FROM sessions WHERE id = $1 AND expires_at > clock_timestamp() FOR KEY SHARE', [sessionId])
  return rows.length === 1
}

/**
 * 그 사람의 세션을 모두 잡는다. **세션을 지우는 트랜잭션이 맨 앞에서 부른다** — 세션으로 온 쓰기는 세션을 붙든 채 사용자 행을 기다릴 수
 * 있어(관리자 쓰기), 사용자 행을 먼저 잡으면 둘이 서로 기다린다. id 순으로 잡는다 — 두 기기에서 함께 바꿔도 줄을 선다. 잡은 id 를 낸다.
 */
export async function lockUserSessions(trx: LoginDb, userId: string): Promise<Set<string>> {
  assertLocking(trx, 'lockUserSessions')
  const rows = await trx
    .selectFrom('sessions')
    .select('id')
    .where('user_id', '=', userId)
    .where('expires_at', '>', sql<Date>`clock_timestamp()`)
    .orderBy('id')
    .forUpdate()
    .execute()
  return new Set(rows.map((row) => row.id))
}

/** 세션 하나를 폐기한다(로그아웃). 존재하지 않는 토큰이어도 조용히 끝난다. */
export async function destroySession(db: LoginDb, token: string): Promise<void> {
  await db.deleteFrom('sessions').where('id', '=', hashSessionToken(token)).execute()
}

/** 한 사용자의 세션을 전부 폐기한다(재설정 · 비활성화). 지운 행의 id 를 낸다. 다른 행을 함께 고치면 먼저 `lockUserSessions` 로 잡는다. */
export async function destroyUserSessions(db: LoginDb, userId: string): Promise<string[]> {
  const rows = await db.deleteFrom('sessions').where('user_id', '=', userId).returning('id').execute()
  return rows.map((row) => row.id)
}

/**
 * 한 사용자의 세션을 `keep` 하나만 남기고 지운다(비밀번호 바꾸기 — 바꾼 세션만 남는다). 지운 행의 id 를 낸다 — 부르는 쪽이 그
 * 세션들의 WS 연결을 닫는다(`ws/notify.ts` 의 `closeSessionConnections`).
 */
export async function destroyOtherSessions(db: LoginDb, userId: string, keep: string): Promise<string[]> {
  const rows = await db.deleteFrom('sessions').where('user_id', '=', userId).where('id', '<>', keep).returning('id').execute()
  return rows.map((row) => row.id)
}

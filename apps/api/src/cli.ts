import { pathToFileURL } from 'node:url'
import { ConfigError, formatConfigCheck } from '@sillplate/config'
import { getDbMode, getMigrationStatus, MigrationError } from '@sillplate/db'
import type { Pool } from 'pg'
import { type ApiConfig, checkServerConfig, loadConfig, schema } from './config'
import { createDb, createPool } from './db/client'
import { authUsage, parseAuthCommand, runAuthCommand } from '@sillplate/auth'
import { COMMAND, createLogins, type Logins } from './auth/logins'
import { assertRolesPossible, CORE_SOURCES, grantAppLogin, main as migrate, pendingMigrations } from './db/migrate'
import type { DbHandle } from './db/tx'
import { lockForRollback } from './accounts/rollback'
import { listAccounts, setInstanceAdmin } from './repos/users'
import { readDbMode } from './tenant'
import { errorText } from './error-text'

const USAGE = `사용법: wirebound-server [명령]
  serve                      서버를 시작합니다(기본)
  migrate [--require-roles]  DB 마이그레이션을 실행합니다. --require-roles를 주면 앱의 로그인을 분리할 수 없는
                             DB(single 모드)에서 아무것도 변경하지 않고 중단합니다
  migrate status             적용한 것과 적용하지 않은 것을 표시합니다. 아무것도 변경하지 않습니다
  config check               설정을 검사하고 최종 값을 표시합니다(비밀 값은 가립니다)
  grant-app-login <로그인>    앱 전용 DB 로그인에 필요한 권한을 부여합니다. migrate를 실행한 로그인으로 실행하세요.
                             DATABASE_URL에 비밀번호가 없으면 로그인을 만들고 비밀번호를 PGPASSWORD로 설정합니다
  admin revoke <이메일이나 사용자 이름>
                             서비스 관리자를 해제합니다
  admin lock-for-rollback    이전 버전으로 되돌리기 직전에 실행합니다. 이전 버전에는 2단계 인증이 없으므로, 켠 사람이
                             비밀번호만으로 로그인하지 못하게 잠급니다. 다시 업데이트하면 풀립니다
${authUsage.map((line) => `  ${line}`).join('\n')}`

/** 없어진 명령. 안내 문서를 보고 친 사람에게 대신할 것을 알린다. */
const GONE: Readonly<Record<string, string>> = {
  'unlock-login':
    'unlock-login은 없어졌습니다. 로그인에 성공했던 브라우저는 시도 횟수를 따로 세므로 다른 사람의 실패로 제한되지 않습니다. 제한은 15분 뒤 저절로 풀리고, 바로 풀려면 api를 다시 시작하세요: docker compose restart api',
  'reset-password': `reset-password는 없어졌습니다. 재설정 링크를 만드세요: ${COMMAND} admin reset-link <이메일이나 사용자 이름>`,
}

async function withDatabase<T>(work: (db: DbHandle, pool: Pool, config: ApiConfig) => Promise<T>): Promise<T> {
  const config = loadConfig()
  const pool = createPool(config.databaseUrl, undefined, config.dbTimeLimits)
  const db = createDb(pool)
  try {
    return await work(db, pool, config)
  } finally {
    await db.destroy()
    // kysely 는 자기가 질의한 적이 없으면 풀을 닫지 않는다. 남은 연결이 프로세스를 10초 붙잡는다.
    if (!pool.ending) await pool.end()
  }
}

const withLogins = (work: (logins: Logins, db: DbHandle, pool: Pool) => Promise<number>): Promise<number> =>
  withDatabase(async (db, pool, config) => {
    const mode = await readDbMode(db)
    if (mode === null) throw new MigrationError('DB 모드가 정해지지 않았습니다. migrate를 먼저 실행하세요.')
    return work(createLogins({ pool, config, mode, onWarning: (line) => console.error(line) }), db, pool)
  })

/** 이 앱이 갖는 `admin …`. 로그인 꾸러미의 것과 이름이 같으면 이쪽이 먼저다. 여기 없는 것이면 `null`. */
async function admin(args: string[]): Promise<number | null> {
  const [verb, login, ...extra] = args
  if ((verb === 'grant' || verb === 'revoke') && login !== undefined && extra.length === 0) {
    const grant = verb === 'grant'
    return withLogins(async (logins, db) => {
      const { outcome, resetsOf } = await setInstanceAdmin(db, login.trim().toLowerCase(), grant)
      for (const userId of resetsOf) await logins.revokeRecoveryLink(userId)
      if (outcome === 'changed') {
        console.log(grant ? `관리자로 지정했습니다: ${login}` : `관리자를 해제했습니다: ${login}`)
        return 0
      }
      console.error(
        {
          missing: `이 이메일이나 사용자 이름의 계정이 없습니다(${login}). 변경한 것은 없습니다.`,
          inactive: `비활성 계정입니다(${login}). 관리자 화면에서 먼저 다시 활성화하세요. 변경한 것은 없습니다.`,
          unchanged: `${grant ? '이미 관리자입니다' : '관리자가 아닙니다'}(${login}). 변경한 것은 없습니다.`,
        }[outcome],
      )
      return 1
    })
  }
  if (verb === 'list' && login === undefined) {
    return withLogins(async (_logins, db) => {
      const accounts = await listAccounts(db)
      if (accounts.length === 0) console.log('계정이 없습니다')
      const width = Math.max(0, ...accounts.map((account) => account.username.length))
      for (const { username, email, admin: isAdmin, active } of accounts)
        console.log(`${username.padEnd(width)}  ${isAdmin ? '관리자' : '사용자'}  ${email ?? '-'}${active ? '' : '  (비활성)'}`)
      return 0
    })
  }
  if (verb === 'lock-for-rollback' && login === undefined) {
    return withDatabase(async (_db, pool) => {
      const { locked, adminLeft } = await lockForRollback(pool)
      console.log(
        locked.length > 0
          ? `이전 버전에서 로그인하지 못하게 잠갔습니다: ${locked.join(', ')}`
          : '2단계 인증을 켠 사람이 없어 잠글 것이 없습니다.',
      )
      if (adminLeft) return 0
      console.error('이전 버전에서 로그인할 수 있는 관리자가 없습니다. 되돌리기 전에 관리자 한 명의 2단계 인증을 끄고 다시 실행하세요.')
      return 1
    })
  }
  return null
}

const migrationStatus = () =>
  withDatabase(async (db, pool) => {
    const { applied, pending, ahead } = await getMigrationStatus({ pool, sources: CORE_SOURCES })
    const names = (entries: { name: string }[]) => entries.map((entry) => entry.name).join(', ') || '없음'
    console.log(`DB 모드: ${(await getDbMode(pool)) ?? '정해지지 않음(마이그레이션 전)'}`)
    console.log(`core 적용됨: ${names(applied)}`)
    console.log(`core 미적용: ${names(pending)}`)
    if (ahead.length > 0) console.log(`더 새로운 버전이 적용한 core: ${names(ahead)}. 이 버전의 migrate는 거절됩니다.`)
    console.log(`wirebound 미적용: ${(await pendingMigrations(db)).join(', ') || '없음'}`)
  })

async function configCheck(): Promise<number> {
  const result = checkServerConfig(process.env)
  const { text, exitCode } = formatConfigCheck(result, schema)
  ;(exitCode === 0 ? process.stdout : process.stderr).write(text)
  if (!result.ok) return exitCode
  const config = loadConfig(process.env, () => {})
  const pool = createPool(config.databaseUrl, () => {}, config.dbTimeLimits)
  // DB 에 닿지 못해도 설정은 맞을 수 있어 종료 코드를 바꾸지 않는다.
  const mode = await getDbMode(pool).catch(() => undefined)
  await pool.end()
  console.log(`DB 모드: ${mode === undefined ? '확인하지 못했습니다(연결 실패)' : (mode ?? '정해지지 않음(마이그레이션 전)')}`)
  return exitCode
}

/** 서버를 띄웠으면 `false`. 나머지는 끝난 뒤에 돌아온다. */
async function run(args: string[], afterStop: () => Promise<void>): Promise<boolean> {
  const [name = 'serve', ...rest] = args
  const command = [name, ...rest].join(' ')
  // 명령마다 쓰는 것만 불러온다. 서버는 Fastify 와 테마까지 끌고 온다.
  if (command === 'serve') {
    await (await import('./main')).main(afterStop)
    return false
  }
  if (command === 'migrate') await migrate('latest')
  else if (command === 'migrate --require-roles') {
    await withDatabase((db) => assertRolesPossible(db))
    await migrate('latest')
  } else if (command === 'migrate status') await migrationStatus()
  else if (command === 'config check') process.exitCode = await configCheck()
  else if (name === 'grant-app-login' && rest.length === 1) {
    await withDatabase(async (_db, pool, config) => {
      // 비밀번호를 주소로 준 설치는 로그인마다 비밀번호가 따로다. 사람이 만든 로그인을 건드리지 않는다.
      const shared = new URL(config.databaseUrl).password === '' ? process.env.PGPASSWORD : undefined
      await grantAppLogin(pool, rest[0]!, shared)
    })
    console.log(`앱 로그인에 권한을 부여했습니다: ${rest[0]}`)
  } else if (GONE[name] !== undefined) {
    console.error(GONE[name])
    process.exitCode = 1
  } else {
    const own = name === 'admin' ? await admin(rest) : null
    const shared = own === null ? parseAuthCommand(args) : null
    if (own !== null) process.exitCode = own
    else if (shared !== null)
      process.exitCode = await withLogins((logins) => runAuthCommand(logins, shared, { out: console.log, err: console.error }))
    else {
      console.error(USAGE)
      process.exitCode = 2
    }
  }
  return true
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // `--import` 로 이미 돈 것과 같은 모듈이다. 끝날 때 남은 트레이스를 보내려고 가져온다.
  const { telemetry } = await import('./instrument')
  const stop = () => telemetry.shutdown()
  try {
    if (await run(process.argv.slice(2), stop)) await stop()
  } catch (error) {
    const plain = error instanceof ConfigError || error instanceof MigrationError
    console.error(plain ? error.message : errorText(error))
    process.exitCode = 1
    await stop()
  }
}

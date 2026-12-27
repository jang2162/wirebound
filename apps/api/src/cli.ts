import { pathToFileURL } from 'node:url'
import { ConfigError, formatConfigCheck } from '@sillplate/config'
import { getDbMode, getMigrationStatus, MigrationError } from '@sillplate/db'
import type { Pool } from 'pg'
import { type ApiConfig, checkServerConfig, loadConfig, schema } from './config'
import { createDb, createPool } from './db/client'
import { assertRolesPossible, CORE_SOURCES, grantAppLogin, main as migrate, pendingMigrations } from './db/migrate'
import type { DbHandle } from './db/tx'
import { errorText } from './error-text'

const USAGE = `사용법: wirebound-server [명령]
  serve                      서버를 시작합니다(기본)
  migrate [--require-roles]  DB 마이그레이션을 실행하고 최초 계정을 만듭니다. --require-roles를 주면 앱의 로그인을 분리할 수 없는
                             DB(single 모드)에서 아무것도 변경하지 않고 중단합니다
  migrate status             적용한 것과 적용하지 않은 것을 표시합니다. 아무것도 변경하지 않습니다
  config check               설정을 검사하고 최종 값을 표시합니다(비밀 값은 가립니다)
  grant-app-login <로그인>    앱 전용 DB 로그인에 필요한 권한을 부여합니다. migrate를 실행한 로그인으로 실행하세요.
                             DATABASE_URL에 비밀번호가 없으면 로그인을 만들고 비밀번호를 PGPASSWORD로 설정합니다
  admin grant <이메일> | revoke <이메일> | list
  reset-password <이메일>     비밀번호는 터미널에서 입력합니다
  unlock-login [<이메일>] [--address <주소>]`

async function withDatabase(work: (db: DbHandle, pool: Pool, config: ApiConfig) => Promise<void>): Promise<void> {
  const config = loadConfig()
  const pool = createPool(config.databaseUrl, undefined, config.dbTimeLimits)
  const db = createDb(pool)
  try {
    await work(db, pool, config)
  } finally {
    await db.destroy()
    // kysely 는 자기가 질의한 적이 없으면 풀을 닫지 않는다. 남은 연결이 프로세스를 10초 붙잡는다.
    if (!pool.ending) await pool.end()
  }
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
  } else if (name === 'admin') await (await import('./db/admin')).main(rest)
  else if (name === 'reset-password') await (await import('./db/reset-password')).main(rest)
  else if (name === 'unlock-login') await (await import('./auth/unlock-login')).main(rest)
  else {
    console.error(USAGE)
    process.exitCode = 2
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

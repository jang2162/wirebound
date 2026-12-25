/**
 * **`.env.example` 과 설정 문서가 스키마(`src/config.ts`)에서 나온 그대로인가.** 두 파일은 `pnpm gen:config` 가 짓는다 — 스키마만 고치고 다시
 * 안 지으면 여기서 죽는다. 나머지는 사람이 기대는 줄이 살아 있는지다.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { RENAMED, schema } from '../src/config'

const API = fileURLToPath(new URL('..', import.meta.url))
const EXAMPLE = readFileSync(new URL('../.env.example', import.meta.url), 'utf8')

function keysInExample(): string[] {
  return [...EXAMPLE.matchAll(/^#?([A-Z][A-Z0-9_]*)=/gm)].map((match) => match[1] as string).sort()
}

describe('.env.example', () => {
  it('스키마에서 다시 지어도 같다 — 설정 문서도', () => {
    execFileSync('pnpm', ['exec', 'tsx', 'scripts/gen-config.ts', '--check'], { cwd: API, stdio: 'pipe' })
  })

  it('스키마의 변수를 다 들고, 더 드는 것은 시험이 읽는 `TEST_DATABASE_URL` 하나다', () => {
    expect(keysInExample()).toEqual([...Object.keys(schema.shape), 'TEST_DATABASE_URL'].sort())
  })

  it('비밀의 값을 적지 않는다', () => {
    expect(EXAMPLE).toMatch(/^#WIREBOUND_SEED_USER_PASSWORD=$/m)
  })

  it('워크트리마다 갈라야 하는 값이 있고 `POSTGRES_PORT` 는 주석이 아니다 — compose 가 그 줄을 읽는다', () => {
    for (const key of ['POSTGRES_PORT', 'DATABASE_URL', 'PORT', 'WIREBOUND_SESSION_COOKIE_NAME']) {
      expect(EXAMPLE).toMatch(new RegExp(`^${key}=.+`, 'm'))
    }
    expect(EXAMPLE).toMatch(/^#TEST_DATABASE_URL=/m)
    expect(EXAMPLE).toContain('pnpm db up -d')
  })

  it('바뀐 이름의 표에 0.1.2 의 이름이 다 있다', () => {
    expect(Object.keys(RENAMED).sort()).toEqual([
      'ASSET_FILE_MAX_BYTES',
      'ASSET_PERSONAL_MAX_BYTES',
      'ASSET_PROJECT_MAX_BYTES',
      'DB_IDLE_IN_TRANSACTION_TIMEOUT_MS',
      'DB_KEEPALIVE_IDLE_MS',
      'DB_POOL_WAIT_TIMEOUT_MS',
      'EXPORT_RENDER_LIMIT',
      'PASSWORD_SCRYPT_N',
      'SCREEN_CHROMIUM_PATH',
      'SEED_USER_ADMIN',
      'SEED_USER_EMAIL',
      'SEED_USER_NAME',
      'SEED_USER_PASSWORD',
      'SESSION_COOKIE_NAME',
      'SESSION_TTL_HOURS',
      'SYSTEM_THEMES_DIR',
      'THEME_TEMPLATE_ZIP',
    ])
  })
})

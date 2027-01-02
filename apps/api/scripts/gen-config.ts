/**
 * `apps/api/.env.example` 과 `docs/guides/configuration.md` 를 설정 스키마(`apps/api/src/config.ts`)에서 만든다. 손으로 고치지 않는다.
 *
 *   pnpm gen:config            다시 쓴다
 *   pnpm gen:config --check    저장소의 파일과 다르면 종료 1
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getEnvMeta, renderConfigDocs } from '@sillplate/config'
import { schema } from '../src/config'

/** 개발에서 쓰는 값. 나머지는 주석으로 두어 기본값을 따른다. */
const DEV: Record<string, string> = {
  POSTGRES_PORT: '5433',
  DATABASE_URL: 'postgres://wirebound:wirebound@127.0.0.1:5433/wirebound',
  HOST: '127.0.0.1',
  PORT: '3001',
  NODE_ENV: 'development',
  LOG_LEVEL: 'info',
  // 에디터를 띄운 주소다. 로그인은 이 주소의 화면에서 온 것만 받는다.
  PUBLIC_URL: 'http://localhost:5173',
  // 비운 채 둔다. 예시를 적어 두면 그대로 쓰는 사람이 생긴다.
  AUTH_SECRET: '',
  SECRET_ENCRYPTION_KEYS: '',
}

const HEAD = `# 이 파일은 pnpm gen:config 가 apps/api/src/config.ts 에서 만든다 — 손으로 고치지 않는다.
# 개발 서버의 설정이다. cp apps/api/.env.example apps/api/.env 로 옮겨 값을 바꾼다(.env 는 커밋되지 않는다).
# 배포는 이 파일을 쓰지 않는다 — 저장소 뿌리의 .env.example 이다.
#
# 비워 둔 AUTH_SECRET 과 SECRET_ENCRYPTION_KEYS 를 채워야 뜬다.
#
# 워크트리를 여럿 쓰면 다섯 값을 워크트리마다 다르게 한다 — POSTGRES_PORT, DATABASE_URL, TEST_DATABASE_URL, PORT,
# PUBLIC_URL. 방법과 까닭은 docs/guides/development.md 「워크트리를 여럿 띄울 때」 에 있다.
#
# 개발 DB 는 저장소 루트에서 pnpm db up -d 로 띄운다. 그 스크립트가 이 파일의 POSTGRES_PORT 를 compose 에 준다.
# DATABASE_URL 의 포트를 그 수와 같게 맞춘다. 자기 Postgres 를 쓰면 POSTGRES_PORT 줄을 지운다.
`

const TEST_DB = `
# 테스트가 붙을 DB. 비워 두면 POSTGRES_PORT 의 포트에 붙는 wirebound_test 다. 서버는 읽지 않는다(apps/api/test/test-database-url.ts).
#TEST_DATABASE_URL=postgres://wirebound:wirebound@127.0.0.1:5433/wirebound_test
`

function envExample(): string {
  const out = [HEAD]
  // 사람이 바꾸는 값을 앞에 모은다.
  const keys = [...Object.keys(DEV), ...Object.keys(schema.shape).filter((key) => !(key in DEV))]
  for (const key of keys) {
    const field = schema.shape[key]!
    const meta = getEnvMeta(field)
    const { type, defaultValue } = (field as unknown as { def: { type: string; defaultValue?: unknown } }).def
    const shown = meta?.selfhostDefault ?? (type === 'default' ? String(defaultValue) : (meta?.example ?? ''))
    out.push(`# ${meta?.description ?? ''}${meta?.secret ? ` 비밀이다 — ${key}_FILE 로도 준다.` : ''}`)
    // 비밀의 예시를 적어 두면 그대로 쓰는 사람이 생긴다.
    out.push(DEV[key] === undefined ? `#${key}=${meta?.secret ? '' : shown}` : `${key}=${DEV[key]}`)
    if (key === 'DATABASE_URL') out.push(TEST_DB.trim())
    out.push('')
  }
  return out.join('\n')
}

function docs(): string {
  const table = renderConfigDocs(schema, '서버 설정')
  const intro = `# 서버 설정

> 이 파일은 \`pnpm gen:config\` 가 \`apps/api/src/config.ts\` 에서 만든다. 손으로 고치지 않는다.

서버(\`apps/api\`)가 읽는 환경 변수다. 비운 값(\`KEY=\`)은 없는 것으로 읽는다. 시크릿은 \`<이름>_FILE\` 에 파일 경로로도 줄 수 있다. 배포 compose 가 받는 값은 [Docker 로 배포하기](deploy-docker.md)에 있다.

이름은 하나만 받는다. \`WIREBOUND_\` 가 붙은 변수의 앞 이름(예: \`SESSION_TTL_HOURS\`)이 있으면 서버가 바뀐 이름을 말하고 뜨지 않는다.
`
  return table.replace('# 서버 설정\n', intro)
}

const files = { '../.env.example': envExample(), '../../../docs/guides/configuration.md': docs() }
let stale = false
for (const [path, text] of Object.entries(files)) {
  const file = fileURLToPath(new URL(path, import.meta.url))
  if (!process.argv.includes('--check')) writeFileSync(file, text)
  else if (readFileSync(file, 'utf8') !== text) {
    stale = true
    console.error(`${file} 이 설정 스키마와 다릅니다 — pnpm gen:config 를 돌립니다`)
  }
}
if (stale) process.exit(1)

import { createRequire } from 'node:module'
import { isIP } from 'node:net'
import { fileURLToPath } from 'node:url'
import {
  ConfigError,
  checkConfig,
  coreBase,
  env,
  extendFragment,
  mergeFragments,
  publicConfig,
  type CheckResult,
  type ConfigFragment,
  type ConfigIssue,
} from '@sillplate/config'
import { dbConfig } from '@sillplate/db'
import { telemetryConfig } from '@sillplate/telemetry/config'
import { z } from 'zod'
import { DEFAULT_DB_TIME_LIMITS, type DbTimeLimits } from './db/client'
import { portAgreementError } from './db/port-agreement'
import { EXPORT_RENDER_LIMIT } from './services/export-worker'

/**
 * API 서버 설정. env에서 읽어 검증한 값만 이 형태로 존재한다 —
 * 이후 코드는 문자열 env를 다시 파싱할 필요가 없다.
 */
export interface ApiConfig {
  nodeEnv: 'development' | 'test' | 'production'
  host: string
  port: number
  /** 사람들이 여는 주소. 끝의 `/` 는 뗀 값이다. */
  publicUrl: string
  databaseUrl: string
  databasePoolMax: number
  /** 뜨면서 마이그레이션을 먼저 돌린다. DB 로그인을 나눈 배포에서는 못 쓴다 — 앱의 로그인에는 그 권한이 없다. */
  migrateOnStart: boolean
  sessionCookieName: string
  sessionTtlHours: number
  passwordScryptN: number
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent'
  /**
   * PPTX 화면 이미지를 그릴 브라우저 실행 파일. **비면 `undefined`다** —
   * 그때 `playwright-core`가 자기 캐시(`~/.cache/ms-playwright` 부류)에서 찾는다.
   *
   * **이 값이 있어야 기계에 이미 있는 브라우저를 쓸 수 있다.** `playwright-core`는
   * 실행 파일을 가리키는 환경변수를 **안 낸다**(1.62.1에서 쟀다 — `PLAYWRIGHT_BROWSERS_PATH`는
   * *캐시 디렉터리*라 그 안이 playwright의 `chromium_headless_shell-<리비전>/…` 배치여야
   * 한다). 그래서 배포판 chromium(`/usr/bin/chromium` 부류)을 쓰는 길이 이것뿐이다.
   */
  screenChromiumPath: string | undefined
  /** 풀과 연결의 시간 제한 — 뜻과 기본값의 근거는 `db/client.ts`의 `createPool` 머리말 «네트워크 분할». */
  dbTimeLimits: DbTimeLimits
  /**
   * **믿는 앞단의 주소**(IP · CIDR). 비면 아무도 안 믿는다 — 요청의 주소(`request.ip`)는 소켓 주소다. 차 있으면 그 주소에서 온 요청은
   * `X-Forwarded-For` 가 적은 주소를 쓴다(Fastify 의 `trustProxy`). 읽는 자는 로그인 제한의 주소 키다(`auth/login-limit.ts` 머리말).
   */
  trustProxy: string[]
  /**
   * **동시에 뜨는 화면 그리기 브라우저 수** — 내보내기 풀의 그리기 칸(`services/export-worker.ts` 의 «칸이 둘이다»). 브라우저 하나가
   * 수백 MB 를 먹어 이 수가 곧 그리기의 메모리 상한이다 — 값을 고르는 법은 docs/guides/development.md 「배포하려면」의 「화면 그리기 상한」.
   */
  exportRenderLimit: number
  /**
   * 시스템 테마 산출물(`<이 디렉터리>/*\/dist/*.wbtheme` — `package.json` 이 있는 테마 디렉터리만)을 찾는 곳 — 기동 시딩
   * (`services/system-themes.ts`)이 읽는다. 기본은 저장소의 `system-themes` 다(`DEFAULT_SYSTEM_THEMES_DIR`).
   */
  systemThemesDir: string
  /** 관리자가 내려받는 스타터 템플릿 zip(`routes/admin-themes.ts`). 기본은 kit 이 짓는 자리다(`DEFAULT_THEME_TEMPLATE_ZIP`). */
  themeTemplateZip: string
  /** 그림 한도(바이트) — 파일 하나 · 프로젝트 전체 · 사람 하나(`routes/assets.ts`). 기본값은 `DEFAULT_ASSET_LIMITS`. */
  assetLimits: AssetLimits
  /** `GET /api/config` 가 내는 것 — 스키마에서 `public` 으로 적은 것뿐이다. */
  publicValues: Record<string, unknown>
}

export interface AssetLimits {
  fileBytes: number
  projectBytes: number
  personalBytes: number
}

const MB = 1024 * 1024

/**
 * 그림 한도의 기본값 — 파일 5 MB · 프로젝트 200 MB · 사람 100 MB(설계 spec `2026-10-24-compose-input-design.md` «한도»). 파일 하나는 테마 패키지
 * 상한(10 MB)보다 작게 둔다. 그림은 DB 에 산다 — 이 셋이 DB 볼륨 · 백업이 그림 때문에 자라는 폭을 묶는다.
 */
export const DEFAULT_ASSET_LIMITS: AssetLimits = { fileBytes: 5 * MB, projectBytes: 200 * MB, personalBytes: 100 * MB }

/** 저장소의 `system-themes` — 이 파일(`apps/api/src/config.ts`)에서 세 단계 위. 운영 이미지도 저장소를 통째로 싣는다(`Dockerfile`). */
export const DEFAULT_SYSTEM_THEMES_DIR = fileURLToPath(new URL('../../../system-themes', import.meta.url))

/** 저장소 빌드(`pnpm build:template`)가 짓는 템플릿 zip — kit 의 `pack-template` 기본 출력이다. */
export const DEFAULT_THEME_TEMPLATE_ZIP = fileURLToPath(
  new URL('../../../packages/theme-kit/dist/wirebound-theme-starter.zip', import.meta.url),
)

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const

/**
 * 숫자 문자열 env를 검증하며 숫자로 바꾸는 zod 스키마.
 * `z.coerce.number()`는 빈 문자열이나 "포트" 같은 비숫자도 NaN 없이 통과시키므로 쓰지 않는다.
 */
function numericEnv(fieldName: string) {
  return z
    .string()
    .regex(/^\d+$/, `${fieldName}은 숫자여야 합니다`)
    .transform((value) => Number.parseInt(value, 10))
}

/** 1 이상의 정수 env. */
function atLeastOneEnv(fieldName: string, fallback: number) {
  return numericEnv(fieldName)
    .refine((limit) => limit >= 1, `${fieldName}은 1 이상이어야 합니다`)
    .default(fallback)
}

/**
 * **DB 시간 제한 env**(`db/client.ts`의 `DbTimeLimits`).
 *
 * - **빈 값(`KEY=`)은 기본값이다** — `.env.example`이 «비우면 기본값»이라 적었고 사람이 주석만 풀고 값을 비우는 자리다.
 *   그것을 `…은 숫자여야 합니다`로 기동 거절하면 문서와 동작이 갈린다.
 * - **0 은 싣지 않는다** — 서버·DB 설정(idle) · pg 기본(풀 대기는 끝없음 · keepalive 는 OS 기본)을 따른다.
 * - **상한을 넘으면 기동 거절**이다 — 넘긴 값이 조용히 다른 뜻이 된다: 풀 대기는 Node 타이머가 2^31−1 을 넘으면 1ms 로 걸어
 *   **모든 연결이 1ms 에 시간 제한**(«연결을 잃었습니다»로 죽어 설정 탓이라는 말이 없다), idle 은 서버가
 *   `22023 … exceeds integer range`로 모든 연결을 거절한다.
 * - keepalive 는 Node 가 **초로 내려** 건다(`setKeepAlive` → `~~(ms / 1000)`) — 1–999 는 0초라 첫 탐침이 조용히 OS 기본으로
 *   간다(코드 읽기). 리눅스 `TCP_KEEPIDLE` 상한은 32767초다.
 */
const DB_TIME_LIMIT_MAX_MS = 2_147_483_647
const DB_KEEPALIVE_IDLE_MIN_MS = 1_000
const DB_KEEPALIVE_IDLE_MAX_MS = 32_767_000

function dbTimeLimitEnv(fieldName: string, fallback: number, min: number, max: number) {
  const range = min === 1 ? `${max} 이하` : `${min} 이상 ${max} 이하`
  return numericEnv(fieldName)
    .refine((ms) => ms === 0 || (ms >= min && ms <= max), `${fieldName}은 0(사용 안 함) 또는 ${range}의 ms여야 합니다`)
    .default(fallback)
}

/**
 * `TRUST_PROXY` — 쉼표로 가른 IP 또는 CIDR. **빈 값은 «안 믿는다»다.** 받는 것을 주소 · CIDR 로 묶은 까닭: Fastify 는 `true`(모두 믿음) ·
 * 홉 수도 받는데, 둘 다 api 에 바로 닿는 사람이 `X-Forwarded-For` 를 지어 적으면 그 주소가 된다 — 로그인 제한의 주소 키를 아무 주소로나
 * 바꿔 비켜 간다. 앞단이 어디서 오는지를 적게 해야 그 앞단이 적은 것만 믿는다.
 *
 * 같은 까닭으로 **모두를 믿는 대역도 거절한다**(`trustProxyItemError`) — 접두 0, 그리고 IPv4 클라이언트 전부를 믿는 IPv6 대역.
 * Fastify 는 IPv4 클라이언트를 매핑 꼴(`::ffff:a.b.c.d`)로 바꿔 IPv6 대역과 견주므로 그 매핑 대역(`::ffff:0:0/96`)을 덮는 IPv6 대역은
 * IPv4 전부를 믿는다 — `::ffff:10.0.0.0/8` 은 10/8 이 아니라 `::/8` 이고, 글자 `::0.0.0.0/96` 은 Fastify 가 매핑 꼴로 읽어 IPv4 전부다
 * (값이 같은 `0:0:0:0:0:0:0.0.0.0/96` 은 IPv6 대역이다). 글자마다 읽는 법이 갈려 **그 판독기로 잰다**(`fastifyTrust` · `trustsAllIPv4`).
 * **항목 하나하나는 좁아도 합이 IPv4 전부인 목록**(`0.0.0.0/1,128.0.0.0/1`)도 거절한다 — 목록째 그 판독기에 물려 잰다.
 * «거의 전부»(빈 칸이 주소 하나)는 받는다 — 문턱을 둘 근거가 없다. `.env.example` 의 `TRUST_PROXY` 줄이 «클라이언트가 닿는 대역을 적지 않는다»로
 * 사람에게 맡긴다.
 */
const TrustProxyEnv = z.preprocess(
  (value) => (value === undefined ? '' : value),
  z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== ''),
    )
    .superRefine((items, ctx) => {
      let refused = 0
      for (const item of items) {
        const message = trustProxyItemError(item)
        if (message === undefined) continue
        refused += 1
        ctx.addIssue({ code: 'custom', message })
      }
      // 합은 항목이 다 받는 값일 때만 잰다 — 못 읽는 항목이 있으면 판독기가 목록째 던진다.
      if (refused === 0 && items.length > 1 && trustsAllIPv4(items)) {
        ctx.addIssue({
          code: 'custom',
          message: `항목을 합치면 모든 IPv4 주소를 신뢰하게 됩니다: "${items.join(',')}". 앞단 프록시의 주소만 입력하세요`,
        })
      }
    }),
)

/** `TRUST_PROXY` 의 항목 하나를 잰다 — 받으면 `undefined`, 아니면 사람에게 보일 문장. */
function trustProxyItemError(item: string): string | undefined {
  const invalid = 'TRUST_PROXY는 쉼표로 구분한 IP 또는 CIDR(예: 10.0.0.2,172.16.0.0/12)이어야 합니다'
  const [address, prefixText, extra] = item.split('/')
  if (extra !== undefined || address === undefined) return invalid
  const version = isIP(address)
  if (version === 0) return invalid
  if (prefixText !== undefined && !/^\d+$/.test(prefixText)) return invalid
  const prefix = prefixText === undefined ? undefined : Number(prefixText)
  if (prefix !== undefined && prefix > (version === 4 ? 32 : 128)) return invalid
  if (prefix === 0) return `접두 길이가 0이라 모든 주소를 신뢰하게 됩니다: "${item}". 앞단 프록시의 주소만 입력하세요`
  // 판독기가 못 읽는 항목은 여기서 거절한다 — 받은 항목은 목록째 물려도(`trustsAllIPv4`) 판독기가 던지지 않는다.
  try {
    fastifyTrust([item])
  } catch {
    return invalid
  }
  if (prefix !== undefined && trustsAllIPv4([item])) {
    return `모든 IPv4 주소를 신뢰하게 됩니다: "${item}". IPv4 대역은 IPv4 형식(예: 10.0.0.0/8)으로, IPv4 매핑 IPv6은 접두 길이 97 이상으로 입력하세요`
  }
  return undefined
}

/**
 * 받은 목록이 **IPv4 전부**를 믿는가 — 목록째 Fastify 의 판독기(`fastifyTrust`)에 물려 잰다. 판독기가 믿는 IPv4 는 항목마다 이어진 구간의
 * 합이라, 합에 빈 칸이 있으면 가장 작은 빈 칸은 `0` 이거나 어느 구간의 끝 + 1 이다 — 그 점들만 물어도 빈 칸을 놓치지 않는다. 구간의 끝은
 * 판독기가 쓰는 ipaddr.js 로 읽는다(`ipv4Span`).
 *
 * **실패 방향이 한쪽이다.** 판정은 판독기의 답이라, 모든 점을 믿는 목록만 거절한다 — IPv4 전부를 믿는 목록은 끝을 잘못 읽어도 모든 점을
 * 믿으므로 늘 거절된다(거짓 초록이 없다). 끝을 잘못 읽으면 빈 칸이 있는 목록을 거절할 수 있다(거짓 빨강 — 기동이 문장으로 멈춘다).
 * IPv4 클라이언트는 두 꼴로 오지만(`a.b.c.d` · 이중 스택 소켓의 `::ffff:a.b.c.d`) 판독기가 둘을 같은 IPv4 로 바꿔 견주므로 한 꼴만 묻는다 —
 * 받은 목록의 빈 칸이 두 꼴 모두 제 주소인지는 `test/login-limit.test.ts` «항목의 합에 빈 칸이 있으면 …»이 실물 Fastify 로 잰다.
 */
function trustsAllIPv4(items: string[]): boolean {
  const trusts = fastifyTrust(items)
  const probes = [0]
  for (const item of items) {
    const end = ipv4Span(item)?.[1]
    if (end !== undefined && end < IPV4_LAST) probes.push(end + 1)
  }
  const dotted = probes.map((n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'))
  return dotted.every((address) => trusts(address, 0))
}

const IPV4_LAST = 0xffffffff

/**
 * 항목 하나가 판독기에서 덮는 IPv4 구간(`[처음, 끝]` — 32비트 수) — 없으면 `undefined`. 판독기(`@fastify/proxy-addr` 의 `parseipNotation`)와
 * 같게 읽는다: 접두 없는 IPv4 매핑 IPv6 은 IPv4 주소 하나고, 그 밖의 IPv6 대역은 IPv4 매핑 대역(`::ffff:0:0/96`)과 겹치는 만큼 IPv4 를 덮는다
 * (IPv4 클라이언트를 매핑 꼴로 바꿔 견준다). 이 읽기가 틀려도 거짓 빨강 쪽으로만 틀린다(`trustsAllIPv4`).
 */
function ipv4Span(item: string): [number, number] | undefined {
  const slash = item.lastIndexOf('/')
  let ip = ipaddr.parse(slash === -1 ? item : item.slice(0, slash))
  if (slash === -1 && ip.kind() === 'ipv6' && ip.isIPv4MappedAddress()) ip = ip.toIPv4Address()
  const bits = slash === -1 ? (ip.kind() === 'ipv4' ? 32 : 128) : Number(item.slice(slash + 1))
  if (ip.kind() === 'ipv4') {
    const [a = 0, b = 0, c = 0, d = 0] = ip.toByteArray()
    return ipv4Block(((a << 24) | (b << 16) | (c << 8) | d) >>> 0, bits)
  }
  if (bits <= 96) return IPV4_MAPPED.match(ip, bits) ? [0, IPV4_LAST] : undefined
  if (!ip.match(IPV4_MAPPED, 96)) return undefined
  const [, , , , , , high = 0, low = 0] = ip.parts
  return ipv4Block(((high << 16) | low) >>> 0, bits - 96)
}

function ipv4Block(address: number, bits: number): [number, number] {
  const mask = bits === 0 ? 0 : (IPV4_LAST << (32 - bits)) >>> 0
  const start = (address & mask) >>> 0
  return [start, (start | (~mask >>> 0)) >>> 0]
}

/**
 * Fastify 가 `trustProxy` 배열로 믿을 주소를 가르는 함수를 짓는다 — Fastify 가 부르는 바로 그 모듈(`@fastify/proxy-addr` 의
 * `compile`)이다. 이 저장소의 의존이 아니라 Fastify 의 의존이라 Fastify 의 자리에서 찾는다(판이 갈리지 않게). 그 모듈이 주소를 읽는
 * ipaddr.js 도 그 모듈의 자리에서 찾는다 — 설치 배치에 따라 다른 판(1.x)이 이 저장소 쪽에 올라와 있을 수 있다.
 */
const fastifyRequire = createRequire(createRequire(import.meta.url).resolve('fastify'))
const fastifyTrust = fastifyRequire('@fastify/proxy-addr').compile as (value: string[]) => (address: string, hop: number) => boolean

/** 판독기가 쓰는 ipaddr.js 에서 여기서 부르는 것만. */
interface IpAddress {
  kind(): 'ipv4' | 'ipv6'
  match(range: IpAddress, bits: number): boolean
  isIPv4MappedAddress(): boolean
  toIPv4Address(): IpAddress
  toByteArray(): number[]
  parts: number[]
}
const ipaddr = createRequire(fastifyRequire.resolve('@fastify/proxy-addr'))('ipaddr.js') as { parse(text: string): IpAddress }
const IPV4_MAPPED = ipaddr.parse('::ffff:0:0')

/**
 * 비운 값(`KEY=`)은 없는 것으로 읽는다 — `@sillplate/config` 가 검증 앞에서 뺀다. 그래서 아래 어디도 빈 글자를 따로 다루지 않는다.
 *
 * core 의 조각에서 셋을 빼고 여기서 다시 선언한다. `TRUST_PROXY` 는 합쳐서 모든 IPv4 가 되는 목록까지 거절하고(core 는 항목마다만 본다),
 * `LOG_LEVEL` 은 시험이 쓰는 `silent` 를 받고, `DEPLOYMENT_MODE` 는 `cloud` 를 거절한다.
 */
const core: ConfigFragment[] = [
  extendFragment(coreBase.omit({ TRUST_PROXY: true, LOG_LEVEL: true, DEPLOYMENT_MODE: true }), {
    // core 의 기본값(0.0.0.0 · 3000)은 새 서비스의 것이다. 이미 설치한 서버의 자리가 말없이 바뀌지 않게 한다.
    HOST: { selfhostDefault: '127.0.0.1' },
    PORT: { selfhostDefault: '3001' },
    PUBLIC_URL: { selfhostDefault: 'http://localhost:3001' },
  }),
  dbConfig,
  telemetryConfig,
]

const service = z.object({
  DEPLOYMENT_MODE: env(
    z
      .enum(['selfhost', 'cloud'])
      // 조직 기능이 없어 모두의 데이터가 기본 조직 하나에 모인다.
      .refine((mode) => mode !== 'cloud', '이 버전은 cloud를 지원하지 않습니다. selfhost로 설정하세요')
      .default('selfhost'),
    { description: '배포 형태. 이 버전은 selfhost 만 된다.', public: 'deploymentMode' },
  ),
  NODE_ENV: env(z.enum(['development', 'test', 'production']).default('development'), {
    description: 'production 이면 세션 쿠키에 Secure 가 붙는다(development, test, production). 배포 이미지는 production 이다.',
  }),
  LOG_LEVEL: env(z.enum(LOG_LEVELS).optional(), {
    description: '로그 수준(fatal, error, warn, info, debug, trace, silent). 비우면 info 다.',
    example: 'info',
  }),
  TRUST_PROXY: env(TrustProxyEnv, {
    description:
      '믿는 앞단(리버스 프록시)의 주소 — 쉼표로 가른 IP 또는 CIDR. 비우면 아무도 안 믿는다. 클라이언트가 닿는 대역을 적지 않는다. 모든 주소(접두 0, true, 홉 수)는 받지 않는다.',
    example: '10.0.0.2',
  }),
  POSTGRES_PORT: env(z.string().optional(), {
    description: '개발 DB(pnpm db)가 여는 호스트 포트. 있으면 DATABASE_URL 의 포트와 견주고, 어긋나면 뜨지 않는다.',
    example: '5433',
  }),
  WIREBOUND_SESSION_COOKIE_NAME: env(z.string().default('wb_session'), { description: '세션 쿠키의 이름.' }),
  WIREBOUND_SESSION_TTL_HOURS: env(numericEnv('WIREBOUND_SESSION_TTL_HOURS').default(720), {
    description: '로그인이 유지되는 시간(시간 단위).',
  }),
  WIREBOUND_PASSWORD_SCRYPT_N: env(numericEnv('WIREBOUND_PASSWORD_SCRYPT_N').default(32768), {
    description: '비밀번호 해시(scrypt)의 비용 N.',
  }),
  WIREBOUND_SEED_USER_EMAIL: env(z.string().optional(), {
    description: '최초 계정의 이메일. migrate 가 만들고, 이미 있으면 그대로 둔다. 비밀번호와 함께 준다.',
    example: 'me@example.com',
  }),
  WIREBOUND_SEED_USER_NAME: env(z.string().optional(), { description: '최초 계정의 이름. 비우면 이메일의 앞부분을 쓴다.' }),
  WIREBOUND_SEED_USER_PASSWORD: env(z.string().optional(), { description: '최초 계정의 비밀번호(8–200자).', secret: true }),
  WIREBOUND_SEED_USER_ADMIN: env(z.string().optional(), {
    description:
      '1 이면 새로 만드는 계정을 서비스 관리자로 만든다. 새로 세운 서버의 첫 계정에는 1 을 적는다. 이미 있는 계정은 바꾸지 않는다.',
    example: '1',
  }),
  WIREBOUND_ASSET_FILE_MAX_BYTES: env(atLeastOneEnv('WIREBOUND_ASSET_FILE_MAX_BYTES', DEFAULT_ASSET_LIMITS.fileBytes), {
    description: '올리는 이미지 하나의 한도(바이트). 이미지는 DB 에 저장된다.',
  }),
  WIREBOUND_ASSET_PROJECT_MAX_BYTES: env(atLeastOneEnv('WIREBOUND_ASSET_PROJECT_MAX_BYTES', DEFAULT_ASSET_LIMITS.projectBytes), {
    description: '프로젝트 하나가 갖는 이미지의 한도(바이트).',
  }),
  WIREBOUND_ASSET_PERSONAL_MAX_BYTES: env(atLeastOneEnv('WIREBOUND_ASSET_PERSONAL_MAX_BYTES', DEFAULT_ASSET_LIMITS.personalBytes), {
    description: '사람 하나의 개인 모듈이 갖는 이미지의 한도(바이트).',
  }),
  WIREBOUND_EXPORT_RENDER_LIMIT: env(atLeastOneEnv('WIREBOUND_EXPORT_RENDER_LIMIT', EXPORT_RENDER_LIMIT), {
    description: '동시에 뜨는 화면 그리기 브라우저 수(pptx). 하나가 수백 MB 를 먹는다.',
  }),
  WIREBOUND_SCREEN_CHROMIUM_PATH: env(z.string().optional(), {
    description: 'pptx 의 화면을 그릴 브라우저 실행 파일. 비우면 Playwright 의 캐시에서 찾는다.',
    example: '/usr/bin/chromium',
  }),
  WIREBOUND_SYSTEM_THEMES_DIR: env(z.string().optional(), {
    description: '시스템 테마 산출물(<디렉터리>/*/dist/*.wbtheme)을 찾는 곳. 비우면 저장소의 system-themes. 산출물이 없으면 뜨지 않는다.',
  }),
  WIREBOUND_THEME_TEMPLATE_ZIP: env(z.string().optional(), {
    description: '관리자가 내려받는 테마 스타터 zip. 비우면 pnpm build:template 이 만드는 위치.',
  }),
  WIREBOUND_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS: env(
    dbTimeLimitEnv('WIREBOUND_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS', DEFAULT_DB_TIME_LIMITS.idleInTransactionMs, 1, DB_TIME_LIMIT_MAX_MS),
    { description: '서버가 트랜잭션 안에서 이만큼 쉰 DB 세션을 끝낸다(ms). 0 은 싣지 않는다. 풀러(pgbouncer 등) 뒤라면 0 으로 둔다.' },
  ),
  WIREBOUND_DB_POOL_WAIT_TIMEOUT_MS: env(
    dbTimeLimitEnv('WIREBOUND_DB_POOL_WAIT_TIMEOUT_MS', DEFAULT_DB_TIME_LIMITS.poolWaitMs, 1, DB_TIME_LIMIT_MAX_MS),
    { description: '풀에서 DB 연결을 이만큼 못 얻으면 503 으로 답한다(ms). 0 은 끝없이 기다린다.' },
  ),
  WIREBOUND_DB_KEEPALIVE_IDLE_MS: env(
    dbTimeLimitEnv(
      'WIREBOUND_DB_KEEPALIVE_IDLE_MS',
      DEFAULT_DB_TIME_LIMITS.keepAliveIdleMs,
      DB_KEEPALIVE_IDLE_MIN_MS,
      DB_KEEPALIVE_IDLE_MAX_MS,
    ),
    { description: 'DB 소켓의 TCP keepalive 첫 탐침까지(ms). 0 은 싣지 않는다.' },
  ),
})

/** `.env.example` · 설정 문서 · `config check` 의 원본 */
export const schema: ConfigFragment = mergeFragments(core, service)

/** 이름이 바뀐 변수. **옛 이름은 받지 않는다** — 있으면 조용히 기본값으로 뜨지 않고 멈춘다. 1.0.0 에서 걷는다. */
export const RENAMED: Readonly<Record<string, string>> = Object.fromEntries(
  Object.keys(service.shape)
    .filter((key) => key.startsWith('WIREBOUND_'))
    .map((key) => [key.slice('WIREBOUND_'.length), key]),
)

type Env = Readonly<Record<string, string | undefined>>
type Warn = (message: string) => void
const warnToStderr: Warn = (message) => console.warn(`경고: ${message}`)

/** 던지지 않고 틀린 것을 모두 모아 돌려준다 — `config check` 와 아래 둘이 쓴다. */
export function checkServerConfig(source: Env): CheckResult<typeof service> {
  const result = checkConfig({ core, service, env: source })
  const extra: ConfigIssue[] = Object.entries(RENAMED)
    .filter(([old]) => source[old])
    .map(([old, now]) => ({ key: old, message: `환경 변수의 이름이 변경되었습니다: ${old} → ${now}. 새 이름으로 수정하세요` }))
  if (result.ok) {
    const disagreement = portAgreementError({
      postgresPort: result.values.POSTGRES_PORT,
      urls: { DATABASE_URL: String(result.values.DATABASE_URL) },
    })
    if (disagreement !== undefined) extra.push({ key: 'POSTGRES_PORT', message: disagreement })
  }
  if (extra.length === 0) return result
  return { ok: false, issues: [...extra, ...(result.ok ? [] : result.issues)], warnings: result.warnings }
}

/** core 조각은 값의 타입을 지워 내보낸다. 위에서 고른 조각과 같은 모양을 여기서만 적는다. */
type Values = z.output<typeof service> & {
  DATABASE_URL: string
  DATABASE_POOL_MAX: number
  MIGRATE_ON_START: boolean
  PUBLIC_URL: string
  HOST: string
  PORT: number
}

function checked(source: Env, onWarning: Warn): Values {
  const result = checkServerConfig(source)
  for (const warning of result.warnings) onWarning(warning)
  if (!result.ok) throw new ConfigError(result.issues)
  return result.values as unknown as Values
}

/** 서버의 설정. 환경 변수의 문자열을 다루는 것은 여기까지다. */
export function loadConfig(source: Env = process.env, onWarning: Warn = warnToStderr): ApiConfig {
  const data = checked(source, onWarning)
  return {
    nodeEnv: data.NODE_ENV,
    host: data.HOST,
    port: data.PORT,
    publicUrl: data.PUBLIC_URL,
    databaseUrl: data.DATABASE_URL,
    databasePoolMax: data.DATABASE_POOL_MAX,
    migrateOnStart: data.MIGRATE_ON_START,
    sessionCookieName: data.WIREBOUND_SESSION_COOKIE_NAME,
    sessionTtlHours: data.WIREBOUND_SESSION_TTL_HOURS,
    passwordScryptN: data.WIREBOUND_PASSWORD_SCRYPT_N,
    // 테스트 중에는 의도적으로 실패시키는 요청이 많아 info로 두면 출력이 묻힌다.
    logLevel: data.LOG_LEVEL ?? (data.NODE_ENV === 'test' ? 'silent' : 'info'),
    screenChromiumPath: data.WIREBOUND_SCREEN_CHROMIUM_PATH,
    dbTimeLimits: {
      idleInTransactionMs: data.WIREBOUND_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS,
      poolWaitMs: data.WIREBOUND_DB_POOL_WAIT_TIMEOUT_MS,
      keepAliveIdleMs: data.WIREBOUND_DB_KEEPALIVE_IDLE_MS,
    },
    trustProxy: data.TRUST_PROXY,
    exportRenderLimit: data.WIREBOUND_EXPORT_RENDER_LIMIT,
    systemThemesDir: data.WIREBOUND_SYSTEM_THEMES_DIR ?? DEFAULT_SYSTEM_THEMES_DIR,
    themeTemplateZip: data.WIREBOUND_THEME_TEMPLATE_ZIP ?? DEFAULT_THEME_TEMPLATE_ZIP,
    assetLimits: {
      fileBytes: data.WIREBOUND_ASSET_FILE_MAX_BYTES,
      projectBytes: data.WIREBOUND_ASSET_PROJECT_MAX_BYTES,
      personalBytes: data.WIREBOUND_ASSET_PERSONAL_MAX_BYTES,
    },
    publicValues: publicConfig(data, schema),
  }
}

/** 최초 계정의 네 값(`db/seed-user.ts` 의 `readSeedUserEnv` 가 읽는 꼴). `migrate` 만 부른다 — 비밀번호가 서버의 설정에 실리지 않는다. */
export function loadSeedEnv(source: Env = process.env): Record<string, string | undefined> {
  const data = checked(source, () => {})
  return Object.fromEntries(Object.entries(data).filter(([key]) => key.startsWith('WIREBOUND_SEED_USER_'))) as Record<
    string,
    string | undefined
  >
}

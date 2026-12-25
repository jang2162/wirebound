# SaaS 준비 구조: 조사와 계획

wirebound 를 sillplate(`@sillplate/*`) 규칙에 맞춰, 직접 설치해 쓰는 지금의 기능과 데이터를 지키면서 나중에 SaaS 로도 운영할 수 있는 구조로 바꾸는 계획이다. 이 문서는 1단계(조사와 계획)의 결과이고 코드는 바꾸지 않았다.

기준: wirebound `7ffe8925`, sillplate `4de84ce`(config 0.2.0, db 0.2.0, http 0.2.1, telemetry 0.1.1, testing 0.1.2). sillplate 의 ADR 이 이 문서보다 앞선다.

같은 일을 먼저 한 두 서비스(PostgreSQL 을 쓰던 Fastify 앱, SQLite 를 쓰던 Hono 앱)의 방식을 본보기로 삼았다. 까닭이 같은 것은 되풀이하지 않고, 다르게 하는 것만 「본보기와 다르게 하는 것」 에 모았다.

## 판정

**일부 바꿈이다. 재작성 수준의 차이는 없다.** Node 24, TypeScript ESM, Fastify 5, PostgreSQL 16, Kysely 가 모두 sillplate 가 요구하는 것 안에 있다. 큰 일은 넷이다.

1. **조직 데이터의 질의를 모두 `withTenant` 안으로 옮긴다.** 테이블 25개 가운데 20개가 조직 데이터다. 라우트, 서비스, 실시간 층에서 풀을 직접 쓰는 줄이 138개다.
2. **DB 를 다루는 특별한 장치 넷이 `withTenant` 와 그대로는 맞지 않는다.** 커밋의 답을 잃었을 때의 확인, 로그인 줄 잠그기, 한 시점 읽기, 바깥 트랜잭션에서 도는 시험이다. 「`withTenant` 와 부딪히는 네 자리」 에 푸는 법을 적었다. 이것이 이 저장소에만 있는 가장 큰 위험이다.
3. **조직 라우트 76개를 새 주소와 새 모양으로도 낸다.** 옛 주소는 지금의 답을 그대로 준다.
4. **앱을 권한이 적은 DB 로그인으로 띄운다.** 배포 compose 가 이 로그인을 만들고, 이미 데이터가 있는 볼륨에서도 되어야 한다.

**tRPC 는 쓰지 않는다.** API 는 REST 와 WebSocket 이다. ADR-0006 「적용 범위」 가 tRPC 앱에 준 「화면 전용 내부 API 는 자유」 는 여기서 WebSocket 에만 해당한다. REST 는 공개한 CLI, MCP, `/llms.txt` 가 토큰으로 부르는 외부 공개 API 라 규칙이 필수다.

릴리스는 둘이다. 0.2.0 이 구조를 바꾸고 0.3.0 이 격리를 켠다.

## 확정된 규칙

주인이 확정했다(2026-12-25).

| 규칙 | 값 |
| --- | --- |
| 기본 조직 | `00000000-0000-7000-8000-000000000001`. 코드는 `DEFAULT_ORG_ID`, `DEFAULT_ORG_SLUG` 를 쓴다. 마이그레이션 파일에는 글자로 적는다 |
| 주소의 `{orgSlug}` | `default` 만 받고 나머지는 404. 로그인하지 않았으면 slug 와 상관없이 401 |
| 옛 API 주소 | 다음 메이저 버전(1.0.0)까지 함께 받는다 |
| DB 모드 | `roles` |
| 환경 변수 | 이름 하나만 쓴다. 옛 이름을 함께 받지 않는다. 옛 이름이 있으면 바뀐 이름을 모두 모아 알리고 뜨지 않는다. 서버의 이름은 주인이 배포 전에 맞춘다 |
| DB 비밀번호 | `POSTGRES_PASSWORD` 하나다. DB 로그인은 둘로 나누고 같은 비밀번호를 쓴다 |
| 하지 않는 것 | 결제, 요금제, 클라우드 인프라, 새 로그인, 조직과 멤버, 권한, 감사 로그. 지금 로그인은 그대로 둔다 |

## 조사 결과

### 기술 구성

| 항목 | 지금 | 할 일 |
| --- | --- | --- |
| 런타임 | Node 24.21.0(`mise.toml`, `Dockerfile`), pnpm 10.0.0. 루트의 `engines` 는 22.18 이상 | api 의 `engines` 만 24 이상으로 올린다. 공개 패키지는 22.18 이상 그대로다 |
| 실행 | 서버는 `node --import tsx` 로 소스를 바로 돈다 | 그대로 |
| 웹 프레임워크 | Fastify 5.11.2, `@fastify/websocket` | 그대로 |
| DB | PostgreSQL 16(배포와 개발), pg 8.22.0 | pg 를 8.23.1 이상으로 |
| 쿼리 | Kysely 0.28.17 | **0.29.9 이상으로 올려야 한다.** `@sillplate/db` 가 요구한다. `Migrator` 를 `kysely/migration` 에서 가져온다 |
| 마이그레이션 | Kysely `Migrator`, 파일 39개, 기록은 `kysely_migration`. `down` 이 있다 | 새 파일은 0040 부터. `down` 을 만들지 않는다(ADR-0005) |
| 검증 | zod 4.4.3 | 4.6.7 이상으로. 공개 패키지의 범위(`^4.0.0`)는 그대로다 |
| 로그인 | 이메일과 비밀번호(scrypt), 세션 쿠키, 프로젝트에 묶인 API 토큰, 초대 링크, 재설정 링크, 인스턴스 관리자 | 그대로 |
| 화면 | React. 입구(Caddy) 컨테이너가 정적 파일을 내고 `/api` 를 넘긴다 | 그대로. API 서버는 화면을 내지 않는다 |
| CLI, MCP | `@wirebound/cli`, `@wirebound/mcp` 0.1.2 를 npm 에 공개했다 | 새 주소로 옮긴다. `@sillplate/*` 에 기대지 않는다 |
| CI | npm 게시 워크플로만 있다. api 시험과 이미지를 확인하는 것이 없다 | 9단계에서 더한다 |

### 환경 변수

서버의 정본은 `apps/api/src/config.ts` 다. 계정 시딩만 `apps/api/src/db/seed-user.ts` 가 따로 읽는다.

| 지금 이름 | 기본값 | 바꾼 뒤 |
| --- | --- | --- |
| `DATABASE_URL` | 필수 | 그대로(core). 비밀이라 `_FILE` 도 받는다 |
| `HOST`, `PORT` | `127.0.0.1`, `3001` | 이름은 그대로(core). core 의 기본값은 `0.0.0.0`, `3000` 이라 `selfhostDefault` 로 지금 값을 지킨다 |
| `TRUST_PROXY` | 없음 | 이름은 그대로. 지금의 더 엄격한 검증을 그대로 둔다(「설정에서 다르게 하는 것」) |
| `LOG_LEVEL` | `info`, 시험은 `silent` | 이름은 그대로. core 에 없는 `silent` 를 받도록 다시 선언한다 |
| `NODE_ENV` | `development` | 그대로. 쿠키의 `Secure` 가 이것으로 정해진다 |
| `SESSION_COOKIE_NAME`, `SESSION_TTL_HOURS`, `PASSWORD_SCRYPT_N` | `wb_session`, `720`, `32768` | `WIREBOUND_` 를 붙인다. 옛 이름은 받지 않는다 |
| `ASSET_FILE_MAX_BYTES`, `ASSET_PROJECT_MAX_BYTES`, `ASSET_PERSONAL_MAX_BYTES` | 5 MB, 200 MB, 100 MB | 위와 같다 |
| `EXPORT_RENDER_LIMIT`, `SCREEN_CHROMIUM_PATH`, `SYSTEM_THEMES_DIR`, `THEME_TEMPLATE_ZIP` | `2`, 없음, 저장소 안의 자리 | 위와 같다 |
| `DB_IDLE_IN_TRANSACTION_TIMEOUT_MS`, `DB_POOL_WAIT_TIMEOUT_MS`, `DB_KEEPALIVE_IDLE_MS` | `10000`, `5000`, `10000` | 위와 같다 |
| `SEED_USER_EMAIL`, `SEED_USER_NAME`, `SEED_USER_PASSWORD`, `SEED_USER_ADMIN` | 없음 | 위와 같다. `migrate` 만 읽는다. 비밀번호는 비밀로 선언한다. core 의 `INITIAL_ADMIN_*` 은 core 의 로그인이 나온 뒤에 쓴다 |
| `POSTGRES_PORT` | 없음 | 그대로. 개발 compose 의 값이고 서버는 접속 주소와 견주기만 한다 |
| (없음) | | core 에서 온다: `DEPLOYMENT_MODE`(`cloud` 면 뜨지 않는다), `PUBLIC_URL`, `DATABASE_POOL_MAX`(10, 지금과 같다), `MIGRATE_ON_START`, `LOG_FORMAT`, `TELEMETRY_DISABLED`, `OTEL_*` |

- **`PUBLIC_URL` 은 core 에서 필수인데 지금의 설치에는 없다.** `selfhostDefault` 로 `http://localhost:3001` 을 두고, compose 는 `${PUBLIC_URL:-http://localhost:${APP_PORT:-8080}}` 을 준다. 지금은 이 값을 쓰는 기능이 없어 틀려도 고장 나지 않는다.
- **프론트엔드 빌드 시점 값은 없다.** `VITE_*` 와 `import.meta.env` 를 쓰지 않는다. `apps/web/vite.config.ts` 가 읽는 것은 개발 서버의 프록시뿐이다.
- compose 만 쓰는 값: `WIREBOUND_DEPLOY`, `WIREBOUND_TAG`, `POSTGRES_PASSWORD`, `APP_PORT`, `TRUSTED_PROXIES`, `BACKEND_SUBNET`, `BACKEND_IP_RANGE`, `EDGE_IP`, `PROXY_NETWORK`. 이름은 그대로 둔다. 비밀번호 변수를 더하지 않는다.
- 사용자 기계의 값: CLI 와 MCP 의 `WIREB_TOKEN`, `WIREB_CREDENTIALS`. 바꾸지 않는다.
- 시험과 게시: `TEST_DATABASE_URL`, `RELEASE_VIEW_TIMEOUT_MS`, `RELEASE_VIEW_POLL_MS`. 바꾸지 않는다.
- 그 밖에 서버가 읽는 것: 로그인 막힘을 푸는 소켓의 자리를 정하는 `XDG_RUNTIME_DIR`, 워커 스레드에 넘기는 `TSX_TSCONFIG_PATH`. 바꾸지 않는다.

### 테이블

25개다. 정본은 `apps/api/src/db/types.ts` 의 `Database` 다.

| 테이블 | 조직 데이터 | 까닭 |
| --- | --- | --- |
| `projects` | 예 | 조직이 갖는 최상위. `slug` 가 지금은 서버 전체에서 하나다 |
| `project_members` | 예 | 프로젝트의 역할이다. 조직의 멤버가 아니라 ADR-0002 「리소스 단위 권한」 이다 |
| `menu_nodes`, `pages`, `revisions`, `page_seq_floors`, `project_menu_revs` | 예 | 프로젝트 아래의 설계서와 그 순번 |
| `comments`, `comment_tombstones` | 예 | 페이지 아래의 것 |
| `snapshots`, `modules`, `code_groups`, `code_items` | 예 | 프로젝트 아래의 것 |
| `project_view_prefs` | 예 | 사람과 프로젝트의 짝이다. 프로젝트가 조직의 것이다 |
| `personal_modules`, `personal_assets` | 예 | 주인은 사람이지만 내용은 조직의 설계서에서 온다. 한 사람이 두 조직에 속하면 조직마다 따로 가진다 |
| `project_assets`, `asset_blobs` | 예 | 올린 그림. `asset_blobs` 는 내용의 해시로 한 줄을 나눠 쓴다. 조직끼리는 나누지 않는다 |
| `theme_packages` | 예 | 관리자가 올린 테마는 고객의 것이다. 시스템 테마도 조직마다 한 벌을 둔다(「테마의 주인」) |
| `api_tokens` | 예 | 프로젝트 하나에 묶인다. 프로젝트가 조직의 것이므로 토큰도 그렇다 |
| `users`, `sessions`, `invites`, `password_resets` | 아니오 | 로그인과 계정. 초대 링크는 조직이 아니라 서버에 들어오는 길이다 |
| `admin_audit` | 아니오 | 인스턴스 관리자의 기록. core 의 감사 로그가 나오면 옮긴다 |

### DB 밖의 데이터

| 종류 | 있는가 | 지금의 자리와 할 일 |
| --- | --- | --- |
| 파일, 오브젝트 스토리지 | 없다 | 올린 그림과 테마도 DB 에 있다. 앱은 디스크에 쓰지 않는다. 폴더를 옮기는 단계가 없다 |
| 실시간 채널 | 있다 | `apps/api/src/ws/rooms.ts` 의 메모리 룸. 열쇠가 프로젝트 ID 다. `org:{orgId}:project:{projectId}` 로 바꾼다. 방송할 때마다 세션과 멤버십을 다시 보고 끊는 지금의 동작은 ADR-0002 의 요구와 같다 |
| 편집 잠금 | 있다 | `apps/api/src/lock/store.ts` 의 메모리 저장소. 룸과 같은 열쇠를 쓴다 |
| 늦은 커밋 지켜보기 | 있다 | `apps/api/src/services/lost-commit.ts`. 등록할 때 조직을 함께 담는다 |
| 백그라운드 작업 | 큐는 없다 | 내보내기는 요청 안에서 워커 스레드가 돈다. 필요한 줄을 DB 에서 다 읽어 넘기므로 워커는 DB 를 모른다. 작업에 `orgId` 를 함께 넘겨 로그에 남긴다 |
| 화면 캡처용 브라우저 | 있다 | 그리는 일마다 Chromium 을 새로 띄우고 닫는다. 밖으로 나가는 요청을 막아 두었다. 조직끼리 나눠 쓰는 상태가 없어 바꿀 것이 없다 |
| 그 밖의 메모리 | 있다 | 로그인 시도 횟수(이메일과 주소 기준). 조직과 무관하다. 내보내기 런타임 파일은 코드라 모두가 같은 것을 쓴다 |
| 외부 호출 | 없다 | |
| 사용자 기계 | 있다 | CLI 의 `credentials.json`, 저장소의 `.wirebound.json`, 브라우저 저장소. 서버의 조직 격리와 무관하다 |

실시간 채널과 편집 잠금이 메모리에 있어 **서버는 한 프로세스만 띄운다.** 지금도 그렇고 이 계획은 바꾸지 않는다. 여러 대로 늘리는 것은 클라우드의 일이다.

### API 주소와 부르는 쪽

메서드와 주소의 짝으로 세어 99개다. 76개가 조직 데이터다.

| 지금 주소 | 수 | 새 주소(`/api/v1/orgs/{orgSlug}` 아래) | 부르는 쪽 |
| --- | --- | --- | --- |
| `/api/projects/**`(WebSocket 1개 포함) | 62 | `projects/**` | 웹, CLI, MCP, 에이전트 |
| `/api/me/modules/**` | 5 | `personal-modules/**` | 웹 |
| `/api/me/assets/**` | 2 | `personal-assets/**` | 웹 |
| `/api/theme-packages/**` | 3 | `theme-packages/**` | 웹 |
| `POST·PATCH /api/admin/theme-packages/**` | 2 | `theme-packages/**` | 웹(인스턴스 관리자) |
| `/api/admin/projects/**` | 2 | `admin-projects/**` | 웹(인스턴스 관리자) |
| `/api/auth/tokens/**` | 3 | 없음 | 웹. 조직 데이터지만 core 의 `api-tokens` 가 대신할 자리라 옮기지 않는다 |
| `/api/auth/**`(로그인, 비밀번호, 초대, 재설정) | 8 | 없음 | 웹, CLI 의 `login` |
| `/api/admin/**`(사용자, 초대, 기록, 템플릿) | 11 | 없음 | 웹(인스턴스 관리자) |
| `/health` | 1 | 없음 | 컨테이너의 상태 확인, 앞단의 감시 |

- **`me`, `members`, `api-tokens` 는 `{orgSlug}` 바로 아래에서 core 가 예약한 이름이다.** 그래서 `me/modules` 가 아니라 `personal-modules` 로 둔다. `projects/{projectId}/members` 처럼 더 아래에 있는 이름은 걸리지 않는다.
- 로그인은 `/api/auth/*` 를 쓰므로 `registerCore` 의 `allowReserved` 에 적는다. `/api/admin/*` 은 예약 경로(`/api/v1/admin`)가 아니다.
- **공개한 CLI 와 MCP 0.1.2 가 기대는 것**
  - 주소: `POST /api/auth/login`, `POST /api/auth/logout`, `POST …/tokens`, `GET …/snapshot`, `GET …/theme`, `GET …/export`, `…/codes` 아래의 아홉 가지, `PATCH …/ops`, `POST …/comments`.
  - 오류의 `{ error: { message } }`, 상태 코드, `Retry-After`, 내보내기의 헤더(`x-wb-screen-failures`, `x-wb-screenless`, `content-disposition`).
  - 로그인의 `Set-Cookie`. 쿠키 이름은 가리지 않는다.
- 저장소 밖에서 부르는 것은 공개한 CLI 와 MCP, 에이전트다. 정본 안내는 `packages/mcp/src/rest-summary.ts` 에서 만드는 `/llms.txt` 다. 웹훅이나 밖으로 나가는 연동은 없다.

## sillplate 요구와 다른 점

| 요구 | 지금 | 할 일 |
| --- | --- | --- |
| 설정을 스키마로 검증, 문서 생성 | 손으로 쓴 zod 스키마와 `.env.example` | 1단계 |
| `serve`, `migrate`, `migrate status`, `config check` | 명령마다 파일이 따로다(`main.ts`, `db/migrate.ts`, `db/admin.ts`, `db/reset-password.ts`, `auth/unlock-login.ts`) | 2단계 |
| core 마이그레이션 다음에 서비스 마이그레이션 | 서비스 것만 있다 | 2단계 |
| 앱은 밀린 마이그레이션이 있으면 뜨지 않는다 | 이미 그렇다(`db/schema-version.ts`) | core 의 것도 함께 본다 |
| `/health` 는 살아 있음, `/ready` 는 준비됨 | `/health` 만 있고 DB 를 보지 않는다. 답의 모양은 sillplate 와 같다 | 3단계 |
| `org_id`, RLS, `withTenant` | 없다 | 4, 5, 10단계 |
| 채널 이름에 조직 | 없다 | 6단계 |
| `/api/v1/orgs/{orgSlug}/…`, RFC 9457, `{ data, nextCursor }` | `/api/…`, `{ error }`, 배열 | 7, 8단계 |
| 앱은 슈퍼유저가 아닌 로그인 | 하나의 로그인을 함께 쓴다 | 9단계 |

ADR 과 일부러 다르게 두는 것이다.

- **ID 를 UUIDv7 로 바꾸지 않는다.** 지금은 DB 가 만든 UUIDv4 다. 이미 있는 값은 바꿀 수 없고, 정렬은 ID 가 아니라 시각과 순번으로 한다.
- **OpenAPI 문서는 만들지 않는다.** 답의 스키마가 코드에 없어 76개를 새로 적어야 한다. core 가 도구를 준 뒤에 한다.
- **`Idempotency-Key`, `If-Match`, 요청 한도 헤더는 넣지 않는다.** core 가 줄 것이다. 동시 수정은 지금의 `baseSeq` 와 `base` 가 막는다.
- **컨테이너 안의 포트는 3001 그대로다.** 이미지가 `PORT` 로 정하고 밖에는 입구만 열린다. 바꾸면 입구 설정과 개발 문서를 함께 고쳐야 하고 얻는 것이 없다.
- **`GET /projects/{projectId}/snapshot`, `/tree` 같은 단수 이름을 그대로 둔다.** 새 주소는 앞부분만 달라진다.

서비스 모델은 팀 모델(`personalOrg: none`)로 본다. 프로젝트 구성원과 역할, 코멘트, 실시간 공동 편집이 제품의 중심이다. 지금 만드는 것은 어느 모델이든 같으므로 답을 기다리지 않는다.

## 본보기와 다르게 하는 것

| 본보기 | 여기 | 까닭 |
| --- | --- | --- |
| 조직 폴더로 파일을 옮긴다 | 단계가 없다 | 파일이 모두 DB 에 있다. 백업도 DB 하나면 된다 |
| 토큰은 조직과 무관한 테이블이다 | 조직 데이터다 | 여기 토큰은 사람만이 아니라 프로젝트에 묶인다 |
| 로그인 테이블은 `SELECT` 만 열 단위로 준다 | `UPDATE` 도 해롭지 않은 열 하나에 준다 | 조직 트랜잭션이 세션과 사용자 줄을 잠근다. 잠금에는 `UPDATE` 권한이 필요하다 |
| `withSystem` 을 거의 쓰지 않는다 | 관리자의 사용자 화면이 쓴다 | 사람을 비활성화하면 모든 조직의 토큰을 거둔다 |
| 시험이 모두 앱 로그인으로 뜬다 | 둘로 나눈다 | 시험 파일 98개가 되돌릴 바깥 트랜잭션 안에서 앱을 띄운다. `withTenant` 는 트랜잭션 안에서 부를 수 없다 |
| 새 볼륨의 초기화 스크립트가 앱 로그인을 만든다 | 배포마다 도는 `grant` 가 만든다 | 운영 볼륨에는 이미 데이터가 있어 초기화 스크립트가 돌지 않는다 |
| 핸들러가 새 모양을 주고 옛 주소가 감싼다 | 핸들러는 지금 모양을 주고 새 주소가 옮긴다 | 옛 답이 봉투 없는 객체라 대부분 두 주소가 같다. 고칠 핸들러가 줄고 옛 주소가 달라질 위험이 없다 |
| 화면을 같은 서버에서 내느라 404 처리기를 따로 단다 | 필요 없다 | 화면은 입구 컨테이너가 낸다. 404 처리기는 옛 주소의 모양 때문에 직접 단다 |
| `deploy/compose/` 에 둔다 | 루트의 `compose.yaml` 을 고친다 | 운영의 배포 설정과 서버마다의 override 파일이 이 자리와 서비스 이름을 가리킨다 |
| sillplate 의 `createDb` 를 쓴다 | 지금의 `createPool`, `createDb` 를 남긴다 | 끊긴 연결을 가려내고 커밋의 답을 잃은 것을 구별한다. 클라이언트 쪽 질의 제한은 일부러 거절한다 |
| 버전 태그로 서버와 CLI 를 함께 낸다 | 게시 워크플로를 먼저 고친다 | 지금은 낼 npm 패키지가 없는 태그가 실패한다. 0.3.0 은 서버만 바뀐다 |

## 결정과 까닭

### `withTenant` 의 모양

```ts
export type Tenant = {
  orgId: string
  run<T>(work: (trx: OrgTrx) => Promise<T>): Promise<T>
}
```

- 요청에 `request.tenant` 를 둔다. 라우트는 `app.db` 대신 `request.tenant.run` 을 부르고 `repos/` 에는 그 `trx` 를 넘긴다.
- `repos/` 의 `withTransaction` 은 트랜잭션 안에서 불리면 SAVEPOINT 를 쓴다. `run` 이 준 `trx` 를 받으면 그대로 동작하므로 `repos/` 는 거의 고치지 않는다.
- **DB 타입을 둘로 나눈다.** 풀은 로그인 테이블 다섯만 아는 타입이고, 조직 테이블은 `run` 의 `trx` 에만 있다. 감싸지 않은 조직 질의는 타입 검사에서 걸린다.
- **`run` 안에서 DB 가 아닌 일을 기다리지 않는다.** 서버가 트랜잭션 안에서 10초 쉬는 세션을 끊는다. 내보내기는 줄을 다 읽은 뒤 `run` 을 닫고 그린다. 비밀번호 해시, 요청 본문, 브라우저도 밖이다.
- **`run` 안에서 풀이나 다른 `run` 을 부르지 않는다.** 연결 둘을 쥐면 풀이 찼을 때 서로 기다린다.
- 로그인 확인(`onRequest`)과 역할 확인(`preHandler`)은 지금의 자리에 둔다. 토큰은 기본 조직의 `run` 안에서 해시로 찾는다.
- 모드는 뜰 때 `getDbMode` 로 읽는다. 코드에 적지 않는다.

`withSystem` 은 `apps/api/src/system.ts` 한 파일에만 둔다. 쓰는 곳은 셋이고 시험이 이 목록을 지킨다.

| 쓰는 곳 | 까닭 |
| --- | --- |
| 관리자의 사용자 목록과 상태 바꾸기 | 프로젝트 수를 세고, 비활성화할 때 모든 조직의 토큰을 거두고, owner 없는 프로젝트를 센다 |
| 관리자 기록 읽기 | 프로젝트 이름을 붙인다 |
| `reset-password` 명령 | 남은 토큰을 프로젝트별로 보여 준다 |

### `withTenant` 와 부딪히는 네 자리

**1. 커밋의 답을 잃었을 때의 확인.** `runConfirmedTransaction` 은 커밋 중에 연결이 끊기면 새 연결로 결과를 확인한다. 그 조회(`readWithin`)는 트랜잭션 없이 풀의 연결로 바로 읽는다.

- 앱 로그인에서는 `revisions` 와 `project_menu_revs` 를 읽지 못하고 권한 오류가 난다. **`readWithin` 은 오류를 「모른다」 로 삼키므로 시험도 로그도 조용한 채 확인 기능만 사라진다.**
- 시간 안에 끝내고 넘으면 연결을 버리는 성질을 지켜야 한다. 빌린 연결 하나를 감싼 Kysely 로 `withTenant` 를 부르고, 그 전체에 지금의 제한을 건다.
- `pg_xact_status` 만 보는 조회는 테이블을 읽지 않는다. 앱 로그인으로도 되는 것을 확인했다.
- 지금의 끊김 시험(`edit-lost-commit`, `lost-commit-writes`, `late-commit-watch`)을 **앱 로그인으로** 돌린다. 슈퍼유저로 돌리면 이 고장이 보이지 않는다.

**2. 로그인 줄 잠그기.** 쓰기는 커밋 앞에서 자격을 다시 본다. `recheckCredential` 이 `sessions` 를 `FOR KEY SHARE` 로, 관리자의 일이 `users` 를 `FOR SHARE` 로 잠근다. 로그아웃이나 비활성화와 겹치는 것을 막는 장치라 없앨 수 없다.

- 열 단위 `SELECT` 만 있으면 권한 오류가 난다. **아무 열 하나에 `UPDATE` 가 있으면 되는 것을 PostgreSQL 16 에서 확인했다.**
- `app_user` 에 주는 권한은 이것이 전부다. 비밀번호 해시는 읽지도 쓰지도 못한다.

  | 테이블 | 권한 |
  | --- | --- |
  | `users` | `SELECT (id, email, name, is_instance_admin, deactivated_at)`, `UPDATE (last_seen_at)` |
  | `sessions` | `SELECT (id, expires_at)`, `UPDATE (last_seen_at)` |
  | `admin_audit` | `INSERT` |

- `sessions.id` 는 무작위 토큰의 해시다. 이것으로 토큰을 되찾을 수 없어 열어도 된다.

**3. 한 시점 읽기.** `GET …/tree` 는 메뉴, 페이지, 판 번호를 `repeatable read` 로 함께 읽는다. `withTenant` 가 먼저 질의를 하나 하므로 그 안에서는 격리 수준을 바꿀 수 없다(PostgreSQL 이 거절하는 것을 확인했다).

- 셋을 **문장 하나**로 읽는다. 한 문장은 한 시점을 본다. 메뉴를 고치는 요청과 겹쳐도 판 번호와 내용이 맞는지 보는 시험을 새로 둔다.

**4. 바깥 트랜잭션에서 도는 시험.** `withApi` 는 앱을 트랜잭션 안에서 띄우고 끝나면 되돌린다. 시험 파일 98개가 쓴다. Kysely 는 트랜잭션 안에서 `transaction()` 을 부르면 던진다.

- `buildApp` 이 `Tenant` 를 만드는 함수를 받는다. `withApi` 는 SAVEPOINT 로 도는 것을 넣고 `app.org_id` 를 한 번 정해 둔다. 역할은 바꾸지 않는다. 한 연결을 함께 쓰는 다른 질의까지 권한이 바뀌기 때문이다.
- 그래서 **`withApi` 의 시험은 `withTenant` 를 빠뜨린 것을 잡지 못한다.** 셋이 대신한다: DB 타입 나누기, 앱 로그인으로 뜨는 `withRealApi`(파일 80개), 모든 라우트를 앱 로그인으로 한 번씩 부르는 새 시험.

### `app_user` 가 아닌 앱 로그인의 권한

`wirebound_app` 은 `core.grant_app_login` 에 더해 이것만 갖는다. 조직 테이블은 주지 않는다.

- `kysely_migration` 의 `SELECT`
- `users`, `invites`, `password_resets` 의 `SELECT`, `INSERT`, `UPDATE`
- `sessions` 의 `SELECT`, `INSERT`, `UPDATE`, `DELETE`
- `admin_audit` 의 `SELECT`, `INSERT`

`app_system` 에는 `withSystem` 이 읽고 쓰는 로그인 테이블의 권한을 마이그레이션에서 준다. RLS 우회와 테이블 권한은 별개다.

### 테마의 주인

`theme_packages` 에는 시스템 테마와 관리자가 올린 테마가 함께 있고, 프로젝트가 `(theme_id, version)` 으로 가리킨다.

**모두 조직의 것으로 두고 시스템 테마도 조직마다 한 벌을 넣는다.** 기본 키는 `(org_id, theme_id, version)` 이다.

- 올린 테마는 고객의 코드다. 다른 조직에 보이면 안 되고, 같은 이름을 두 조직이 쓸 수 있어야 한다.
- 시스템 테마만 조직 없는 테이블로 떼면 프로젝트의 외래 키가 두 테이블을 가리켜야 한다. 하나로 두면 외래 키와 RLS 가 다른 테이블과 같다.
- 드는 값이 작다. 시스템 테마는 하나이고 파일이 약 10 KB 다.
- 뜰 때의 시딩은 기본 조직의 `run` 안에서 한다. 조직이 생기면 만들 때도 넣는다.

**테마의 코드는 화면과 같은 출처에서 돈다.** 지금은 인스턴스 관리자만 올려서 괜찮다(`2026-09-27-code-themes-design.md` 의 「신뢰 경계」). 고객이 올리게 되면 이 전제가 깨진다. 이 계획은 풀지 않고 「범위 밖으로 남는 일」 에 둔다.

### 그림의 주인

`asset_blobs` 의 기본 키를 `(org_id, sha256)` 으로 바꾼다. 같은 그림도 조직마다 따로 둔다.

- 마지막으로 쓰는 곳이 없어지면 덩이를 지우는 트리거(`wb_release_asset_blob`)가 있다. 정책이 걸리면 자기 조직만 보고 판단하는 것을 확인했다. **정책을 우회하는 역할에서는 다른 조직의 사용을 보고 지우지 않는다.** 함수의 조건에 `org_id` 를 적어 역할과 상관없이 맞게 한다.
- 첫째 릴리스에서는 기본 키가 `sha256` 그대로라 조직이 하나일 때만 맞다. ADR-0010 이 둘째 릴리스 전에 조직을 만들지 못하게 하는 까닭과 같다.

### 새 주소와 옛 주소

같은 라우트 함수를 두 앞부분에 등록한다. 핸들러는 지금의 모양을 돌려주고, 새 앞부분의 플러그인이 옮긴다.

| | 옛 주소 | 새 주소 |
| --- | --- | --- |
| 하나, 묶음 | 지금 그대로 | 같다 |
| 배열로 주던 목록 | `[…]` | `{ "data": […], "nextCursor": null }` |
| 이름이 있던 목록 | `{ "modules": […] }`, `{ "assets": […], "usedBytes": … }` | `{ "data": […], "nextCursor": null, "usedBytes": … }` |
| 오류 | `{ "error": { code, message, issues } }` | `application/problem+json` |
| 헤더 | `Deprecation`, `Link: …; rel="successor-version"` 을 더한다 | |

- **조직 확인은 새 앞부분의 플러그인에 `onRequest` 훅으로 한 번 건다.** 로그인 확인이 먼저다. 토큰은 지금처럼 `:projectId` 가 있는 라우트에서만 사람으로 읽힌다. 새 주소에도 그 이름을 그대로 쓴다.
- 목록을 옮기는 규칙은 라우트 목록 하나(`apps/api/src/http/org-shape.ts`)에 모은다. 규칙이 없는 배열 답이 나오면 시험이 실패한다.
- **계속 쌓이는 목록 셋은 새 주소에서 처음부터 나눠 준다:** 편집 이력(지금의 `beforeSeq`), 스냅샷, 페이지의 코멘트. 옛 주소는 지금처럼 준다. 나머지는 `nextCursor` 가 언제나 `null` 이고 그렇다고 문서에 적는다.
- 404 처리기도 주소의 앞부분을 보고 모양을 고른다.
- 1.0.0 에서는 옛 앞부분의 등록과 옮기는 파일을 지우고, 핸들러가 새 모양을 바로 주게 한다.

오류 코드는 이렇게 옮긴다.

| 옛 상태와 코드 | 새 상태와 `code` | `reason` |
| --- | --- | --- |
| 400 `bad-request` | 400 `validation_failed` | `invalid_request` |
| 422 `validation-failed` | 400 `validation_failed` | `invalid_document` |
| 401 `unauthenticated` | 401 `unauthenticated` | |
| 403 `forbidden` | 403 `permission_denied` | |
| 404 `not-found` | 404 `not_found` | |
| 404 `snapshot-gone` | 404 `not_found` | `snapshot_gone` |
| 409 `conflict` | 409 `conflict` | 칸의 코드가 있으면 그것(`code-key-taken` → `code_key_taken`) |
| 409 `asset-quota` | 409 `conflict` | `asset_quota` |
| 413 `too-large` | 413 `bad_request` | `too_large` |
| 415 `unsupported-media` | 415 `bad_request` | `unsupported_media` |
| 423 `locked` | 423 `locked` | |
| 429 `rate-limited` | 429 `rate_limited` | |
| 500 `internal` | 500 `internal_error` | |
| 503 `internal`(DB 끊김, 내보내기 붐빔) | 503 `unavailable` | `result_unknown`, `db_unreachable`, `export_busy` |

- 지금의 한국어 문구는 `userMessage` 에 싣는다. CLI 와 MCP 가 이것을 보여 준다.
- 칸마다의 정보(`issues`)는 확장 필드로 그대로 싣는다. 노드 ID, 심각도, 지금 값이 들어 있어 ADR 의 `errors[]` 로는 잃는다. `errors[]` 에는 `path`, `code`, 영어 `message` 를 함께 싣는다.
- **`not_found` 는 프로젝트가 없는 것과 멤버가 아닌 것의 답이 같아야 한다.** 지금도 같고, 새 필드에서도 같은지 시험한다.

**WebSocket 의 프레임은 화면 전용이다.** 모양은 그대로 두고 새 주소로 붙은 연결의 `patch-error` 만 새 `code` 와 `reason` 을 싣는다. ADR-0006 이 내부 API 에 요구하는 것이 오류 코드와 권한 확인이다.

### 방송의 질의 수

지금은 방송 한 번에 연결마다 세션과 멤버십을 따로 읽는다. 그대로 `run` 에 넣으면 연결마다 트랜잭션이 하나씩 생긴다. 한 룸의 연결을 `run` 하나와 질의 하나로 함께 확인하도록 바꾼다. 확인하지 못한 연결을 건너뛰고, 회수된 연결만 끊는 지금의 동작은 지킨다.

### 설정에서 다르게 하는 것

- **`TRUST_PROXY` 는 core 의 것을 빼고 지금의 검증을 그대로 선언한다.** core 는 항목마다 보고, 지금의 코드는 `0.0.0.0/1,128.0.0.0/1` 처럼 합쳐서 모든 IPv4 가 되는 목록도 거절한다. 사람에게 보이는 거절의 문구도 지금 것이 더 자세하다.
- **`SECRET_ENCRYPTION_KEYS` 와 `AUTH_SECRET` 은 넣지 않는다.** 원문이 다시 필요한 비밀을 DB 에 저장하지 않는다. 쓰지 않는 필수 변수가 생기면 지금의 설치가 뜨지 않는다.
- **`DEPLOYMENT_MODE=cloud` 면 뜨지 않는다.** 조직 기능 없이 띄우면 모든 고객이 기본 조직 하나에 모인다.
- **`apps/api/.env.example` 과 설정 문서는 스키마에서 만든다.** 루트의 `.env.example` 은 compose 의 값 목록이라 손으로 쓴 채 둔다.

### 이미지와 compose

- **서버 명령의 이름은 `wirebound-server` 다.** `wireb` 는 사용자가 까는 CLI 다. 명령은 `serve`, `migrate`, `migrate status`, `config check`, `grant-app-login`, `admin`, `reset-password`, `unlock-login` 이다. 문서에 적힌 옛 실행법(`node --import tsx src/db/reset-password.ts` 등)은 1.0.0 까지 얇은 껍데기로 남긴다.
- **`migrate:down` 은 없앤다.** 새 파일에 `down` 이 없어, 내리면 기록만 지워지고 스키마가 남는다.
- **`grant` 서비스를 더한다.** `migrate` 다음, `api` 앞에 돈다. 슈퍼유저로 접속해 `wirebound_app` 이 없으면 만들고, 비밀번호를 `POSTGRES_PASSWORD` 와 맞추고, 권한을 준다. 몇 번 돌려도 같다. 초기화 스크립트와 달리 이미 있는 볼륨에서도 된다.
- **`env_file: .env` 를 없애고 컨테이너마다 필요한 값만 적는다.** 지금은 `.env` 전체가 api 에 실린다. 그대로 두면 로그인을 나눠도 슈퍼유저의 비밀번호가 api 의 환경에 남는다.
- **새 이름만 읽는다.** compose 가 넘기지 않는 옛 이름은 앱이 볼 수 없으므로, 배포 문서 맨 위의 「바꿀 환경 변수」 표에 적는다.
- 비밀번호는 접속 주소에 끼우지 않고 `PGPASSWORD` 로 준다.
- `api` 의 상태 확인을 `/ready` 로 바꾸고, 입구가 `/ready` 도 넘기게 한다. `/ready` 는 요청의 풀이 아닌 자기 연결로 본다.
- 프로젝트 이름(`wirebound-prod`), 볼륨 이름, 서비스 이름, 입구의 포트, PostgreSQL 16 은 그대로 둔다.

### CLI 와 MCP 의 호환

| | 0.1.2 서버 | 0.2.0 서버 |
| --- | --- | --- |
| 0.1.2 CLI, MCP | 된다 | 된다. 옛 주소를 쓴다 |
| 0.2.0 CLI, MCP | 안 된다. 서버를 올리라고 말한다 | 된다. 새 주소를 쓴다 |

- 새 CLI 가 옛 서버를 만나면 새 주소에 옛 모양의 404 가 온다. `application/problem+json` 이 아닌 404 로 구별해 「서버를 0.2.0 이상으로 올린다」 고 말한다.
- **서버를 먼저 올리고 CLI 를 나중에 낸다.** 배포는 `main` 의 코드로 하고 npm 은 태그로 내므로 순서를 나눌 수 있다.
- `.wirebound.json`, `credentials.json`, 명령, 종료 코드, MCP 도구의 이름과 인자는 바뀌지 않는다. `@wirebound/schema` 를 비롯한 다른 공개 패키지는 이 일로 바뀌지 않는다.

## 단계

단계마다 `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` 를 통과하고 따로 커밋한다. 실행된 시험과 건너뛴 시험의 수를 함께 적는다. 살아 있는 설계서(`2026-08-03-wirebound-design.md`)를 고친 단계는 `pnpm test:build` 까지 돌린다.

옛 주소를 부르는 지금의 api 시험은 주소를 고치지 않고 남긴다. 옛 주소의 계약이 그대로인지 보는 시험이 된다.

### 0. 0.1.2 의 표본

- **하는 일:** 지어낸 데이터로 0.1.2 의 DB 덤프를 만든다. 메뉴, 페이지, 이력, 코멘트와 지운 자국, 스냅샷, 모듈, 공통 코드, 두 프로젝트가 나눠 쓰는 그림, 올린 테마, 토큰, 초대, 비활성 사용자를 담는다. 서버 주소를 받아 옛 주소로 핵심 흐름을 도는 스크립트를 만든다. npm 의 `@wirebound/cli@0.1.2` 와 `@wirebound/mcp@0.1.2` 로 도는 것도 함께 둔다.
- **파일:** `apps/api/test/fixtures/0.1.2/`, `scripts/core-loop.mjs`, `scripts/published-clients.mjs`(모두 새 파일)
- **위험:** 뒤로 미루면 옛 스키마의 표본을 다시 만들기 번거롭다. 운영 데이터를 쓰지 않는다.
- **검증:** 표본을 빈 DB 에 넣고 0.1.2 서버에서 두 스크립트가 끝까지 돈다.

### 1. 의존성과 설정

- **하는 일:** Kysely, pg, zod 를 올린다(이것만 먼저 커밋한다). `loadConfig` 를 `@sillplate/config` 로 바꾼다. 옛 이름이 있으면 바뀐 이름을 모두 알리고 멈춘다. `apps/api/.env.example` 과 설정 문서를 스키마에서 만든다.
- **파일:** `apps/api/package.json`, `pnpm-lock.yaml`, `apps/api/src/config.ts`, `apps/api/src/db/seed-user.ts`, `apps/api/src/db/migrate.ts`, `apps/api/src/db/migrations/`(타입의 가져오는 자리만), `apps/api/scripts/gen-config.ts`(새 파일), `apps/api/.env.example`, `docs/guides/configuration.md`(새 파일), `apps/api/test/env-example-census.test.ts`, `apps/api/test/helpers.ts`
- **위험**
  - Kysely 0.29 에서 커밋 문장의 글자가 달라지면 커밋의 답을 잃은 것을 가려내지 못한다. 0.29.10 의 소스에서 `commit` 그대로인 것을 확인했다. 시험이 이미 지킨다.
  - zod 가 올라가며 공개 패키지의 오류 문구가 달라지는 것.
  - 지금 뜨던 설치가 안 뜨는 것. 빈 값, `LOG_LEVEL=silent`, `PUBLIC_URL` 없음, 합쳐서 모든 주소가 되는 프록시 목록을 본다.
- **검증:** 옛 이름이 있으면 바뀐 이름을 모두 말하고 뜨지 않는다. 틀린 값 여럿이 한 번에 나온다. 문서를 다시 만들어도 차이가 없다.

### 2. core 마이그레이션과 서버 명령

- **하는 일:** `runMigrations` 에 지금의 `Migrator` 를 잇는다. `wirebound-server` 를 만들고 텔레메트리와 로그의 진입점을 넣는다. 뜰 때 core 의 밀린 것도 본다.
- **파일:** `apps/api/src/cli.ts`, `apps/api/src/instrument.ts`(새 파일), `apps/api/src/main.ts`, `apps/api/src/db/migrate.ts`, `apps/api/src/db/schema-version.ts`, `apps/api/src/db/admin.ts`, `apps/api/src/db/reset-password.ts`, `apps/api/src/auth/unlock-login.ts`, `apps/api/package.json`, `apps/api/test/global-setup.ts`, `apps/api/test/schema-version.test.ts`, 새 `apps/api/test/cli.test.ts`
- **위험**
  - 기록 테이블을 못 찾아 0001 을 다시 돌리는 것. `migrationTableSchema` 를 `public` 으로 적는다.
  - 로그의 가림(`http/log-mask.ts`)과 디스크가 찼을 때의 동작(`log-destination.ts`)을 잃는 것. sillplate 의 로거로 바꾸지 않고 지금 것을 남긴다.
  - 시딩이 건너뛰어지는 것. 마이그레이션이 없어도 `migrate` 마다 돈다.
- **검증:** 빈 DB 와 표본에서 `migrate` 가 되고 두 번째는 할 일이 없다. DB 모드가 `roles` 다. 0.1.2 서버가 이 DB 에서 핵심 흐름을 돈다. 종료 시험이 그대로 통과한다.

### 3. 상태 확인과 공개 설정

- **하는 일:** `registerCore` 로 `/health`, `/ready`, `/api/config`, 요청 ID, 예약 경로 검사를 넣는다. 오류 처리기와 404 처리기는 지금 것을 남긴다.
- **파일:** `apps/api/src/app.ts`, `apps/api/src/routes/health.ts`(지운다), `apps/api/src/http/error-handler.ts`, `apps/api/src/http/log-mask.ts`, `docker/web/Caddyfile`, `apps/api/test/health.test.ts`, `apps/api/test/guarded-routes.ts`
- **위험:** 오류 처리기를 같은 자리에 두 번 다는 것을 Fastify 5 는 경고와 함께 받아들인다. 경고가 남지 않게, 라우트를 모두 하위 플러그인에 넣고 거기에 지금의 처리기를 단다. 404 처리기는 `notFoundHandler: false` 로 끄고 단다.
- **검증:** DB 가 멈추면 `/ready` 가 몇 초 안에 503 이고 돌아오면 200 이다. 풀이 가득 차도 `/ready` 가 답한다. 옛 주소의 오류 모양이 그대로다.

### 4. `org_id` 넣기

- **하는 일:** 마이그레이션 `0040`. 20개 테이블에 기본값이 있는 `org_id` 를 넣고 `core.grant_tenant_access` 를 부른다. 부모가 되는 `projects`, `menu_nodes`, `pages`, `code_groups` 에 `UNIQUE (org_id, id)` 를 만든다. `project_view_prefs` 에 `UNIQUE (org_id, user_id, project_id)` 를 만든다. `app_user` 와 `app_system` 에 로그인 테이블의 권한을 준다. `grant-app-login` 명령을 만든다.
- **파일:** `apps/api/src/db/migrations/0040-org-id.ts`(새 파일), `apps/api/src/db/migrations/index.ts`, `apps/api/src/db/types.ts`, `apps/api/src/db/migrate.ts`, `apps/api/src/cli.ts`, 새 `apps/api/test/upgrade.test.ts`, 마이그레이션 시험 17개
- **위험**
  - **`theme_packages` 와 `asset_blobs` 의 `(org_id, …)` 고유 인덱스를 여기서 만들면 안 된다.** 0.1.2 는 `ON CONFLICT (sha256)` 로 넣는다. 곁에 다른 고유 인덱스가 있으면 동시에 올린 둘 가운데 하나가 오류가 된다. 0041 에서 만든다.
  - 도는 서버와 `ALTER TABLE` 이 서로 잠그는 것. 한 트랜잭션이 20개 테이블을 잠근다. 서버를 멈추고 한다. `lock_timeout` 을 걸어, 멈추지 않았으면 오래 기다리지 않고 실패하게 한다.
  - 지금의 마이그레이션 시험은 끝까지 올린 DB 를 내리며 돈다. 0040 에 `down` 이 없으므로 빈 DB 에서 필요한 판까지 올리는 방식으로 바꾼다.
- **검증:** 표본을 올린 뒤 줄 수와 내용이 같고 `org_id` 가 빈 줄이 없다. `roles` 와 `single` 에서 다 된다. 0.1.2 서버와 공개한 CLI 가 이 스키마에서 돈다.

### 5. 모든 질의를 `withTenant` 로

- **하는 일:** 「`withTenant` 의 모양」 과 「부딪히는 네 자리」 를 만든다. 넣는 줄에 `org_id` 를 적는다. `asset_blobs` 의 `ON CONFLICT` 에서 대상을 빼고, `project_view_prefs` 의 대상은 0040 이 만든 인덱스로 바꾼다. 그래야 0.3.0 이 옛 기본 키를 없애도 돈다. 시험의 앱을 `wirebound_app` 과 같은 권한의 로그인으로 띄운다.
- **나눠서 커밋한다:** ① `Tenant`, 타입 나누기, 시험 도구 ② 읽기 라우트 ③ 쓰기 라우트와 `lost-commit` ④ 실시간 층 ⑤ 관리자와 `withSystem`, 뜰 때의 시딩. 타입 나누기는 ⑤ 에서 닫는다.
- **파일:** `apps/api/src/tenant.ts`, `apps/api/src/system.ts`(새 파일), `apps/api/src/db/types.ts`, `apps/api/src/db/client.ts`, `apps/api/src/db/tx.ts`, `apps/api/src/app.ts`, `apps/api/src/auth/plugin.ts`, `apps/api/src/auth/roles.ts`, `apps/api/src/repos/`(넣는 자리), `apps/api/src/routes/`(로그인, 초대, 재설정 밖의 모두), `apps/api/src/services/lost-commit.ts`, `tree-write.ts`, `system-themes.ts`, `apps/api/src/ws/`, `apps/api/src/lock/check.ts`, `apps/api/test/helpers.ts`, 새 `apps/api/test/app-login.test.ts`
- **위험:** 가장 크다.
  - 잠그는 순서가 바뀌어 교착이 나는 것. 순서를 바꾸지 않고, 한 트랜잭션이던 것은 `run` 하나에 둔다.
  - 스냅샷 뜨기를 `run` 하나에 넣는 것은 괜찮다. 시점은 지금처럼 지문으로 확인한다.
  - 요청마다 왕복이 느는 것. `run` 하나에 넷(시작, 역할, 조직, 커밋)이 더 든다. 한 핸들러의 읽기는 `run` 하나로 묶는다.
  - 질의 수를 세는 시험(`ws-lock-cost`, `menu-changed-cost`)이 실패하는 것. 새 수를 재고 까닭을 적어 고친다.
- **검증:** 지금의 api 시험이 통과한다. 모든 라우트를 앱 로그인으로 불러 권한 오류가 없다. 끊김 시험이 앱 로그인으로 통과한다. `run` 을 일부러 뺀 라우트를 시험이 잡는다. 페이지 열기, 트리, 편집의 시간을 앞뒤로 잰다.

### 6. 실시간 채널과 메모리의 조직

- **하는 일:** 룸과 잠금의 열쇠를 `org:{orgId}:project:{projectId}` 로 바꾼다. 방송의 권한 확인을 룸마다 질의 하나로 묶는다. 내보내기 작업에 `orgId` 를 싣는다.
- **파일:** `apps/api/src/ws/rooms.ts`, `broadcast.ts`, `routes.ts`, `notify.ts`, `lock.ts`, `apps/api/src/lock/store.ts`, `apps/api/src/services/export-worker.ts`, `apps/api/test/ws-*.test.ts`
- **위험:** 묶어서 확인하다 하나가 실패하면 모두 건너뛰는 것. 질의가 실패하면 그 룸의 이번 방송을 건너뛰고 지금처럼 로그에 남긴다. 끊지는 않는다.
- **검증:** 다른 조직의 같은 프로젝트 ID 로는 룸에 들어가지도 잠금을 보지도 못한다. 회수된 사람만 끊긴다. 연결 50개에 방송할 때의 질의 수를 앞뒤로 적는다.

### 7. 새 API 주소

- **하는 일:** 「새 주소와 옛 주소」 를 만든다. 라우트 등록을 조직 리소스의 목록 하나로 모아 두 앞부분에 붙인다.
- **파일:** `apps/api/src/app.ts`, `apps/api/src/http/org-scope.ts`, `org-shape.ts`, `problem.ts`(새 파일), `apps/api/src/http/error-handler.ts`, `apps/api/src/errors.ts`, `apps/api/src/routes/assets.ts`, `admin-themes.ts`, `tokens.ts`(앞부분이 다른 라우트를 가른다), `apps/api/src/repos/snapshots.ts`, `comments.ts`(나눠 주기), `apps/api/src/ws/patch.ts`, 새 `apps/api/test/orgs.test.ts`, `apps/api/README.md`
- **위험**
  - 앞부분이나 주소의 끝을 보는 코드가 새 주소를 놓치는 것. `auth/plugin.ts` 의 `KNOWN_USER_EXEMPT` 와 `/ws` 확인, 그림을 받는 자리의 본문 해석기, 시험의 라우트 목록이 그렇다.
  - 파일을 내려 주는 답(그림, 내보내기, 테마 파일)까지 모양을 옮기려 드는 것.
- **검증:** 76개를 표로 두고 두 주소의 답을 견준다. 시험이 앱에서 라우트를 뽑아 수와 짝을 확인한다. `other` 로 부르면 모두 같은 404 이고 로그인하지 않으면 401 이다. 공개한 CLI 와 MCP 0.1.2 가 끝까지 돈다.

### 8. 웹, CLI, MCP, 안내

- **하는 일:** 새 주소를 쓴다. 웹은 오류를 읽는 자리 한 곳에서 새 `code` 와 `reason` 을 지금의 이름으로 바꿔, 오류로 갈라지는 화면을 고치지 않는다. CLI 와 MCP 의 버전을 0.2.0 으로 올린다.
- **파일:** `apps/web/src/api/http-client.ts`, `asset-url.ts`, `apps/web/src/theme/bundle-loader.ts`, `apps/web/src/realtime/protocol.ts`, `apps/web/src/realtime/edit-channel.ts`, `packages/cli/src/client.ts`, `project.ts`, `codes.ts`, `commands/export.ts`, `login.ts`, `pull.ts`, `packages/mcp/src/handlers.ts`, `rest-summary.ts`, `apps/web/public/llms.txt`(생성), `packages/cli/README.md`, `packages/mcp/README.md`, `docs/manual/`, 주소를 적은 시험
- **위험**
  - 화면 시안과 `@develma/ui` 의 일이 같은 웹을 고친다. 이 단계는 `apps/web/src/api/` 와 주소를 만드는 네 파일만 건드리고, 화면의 일과 섞지 않는다.
  - 웹 시험은 주소를 많이 적고 있다. 가로채는 주소가 틀리면 헛돌며 통과한다. 가로챈 요청이 있었는지 함께 본다.
- **검증:** 웹과 CLI, MCP 의 소스에 옛 조직 주소가 남지 않는다. 새 CLI 가 0.1.2 서버에서 서버를 올리라고 말한다. 브라우저 시험과 `pnpm test:build` 를 돌린다.

### 9. 이미지, compose, CI, 배포 문서

- **하는 일:** 「이미지와 compose」 를 만든다. api 시험, 린트, 이미지 빌드를 도는 CI 를 더한다. 낼 npm 패키지가 없는 태그도 성공하게 게시 스크립트를 고친다. 적용과 되돌리기의 명령을 `docs/ops/saas-cutover.md` 에 적는다. 끝나면 지운다.
- **파일:** `Dockerfile`, `compose.yaml`, `.env.example`, `docker/web/Caddyfile`, `.github/workflows/ci.yml`(새 파일), `.github/workflows/publish.yml`, `scripts/release/publish.mjs`, `docs/guides/deploy-docker.md`, `docs/guides/npm-release.md`, `docs/guides/development.md`, `docs/ops/saas-cutover.md`(새 파일), `apps/api/build-test/deploy-compose.test.ts`, `CHANGELOG.md`
- **위험**
  - compose 에 적지 않은 변수가 조용히 기본값이 되는 것. compose 가 넘기는 이름과 스키마의 이름을 시험으로 견준다.
  - 서버마다의 override 파일이 깨지는 것. 서비스 이름과 네트워크를 바꾸지 않는다. 문서의 두 예를 실제로 합쳐 본다.
  - 비밀번호에 든 `@`, `/`, `'`, `$`.
- **검증:** 빈 볼륨과, 0.1.2 의 compose 로 띄워 표본을 넣은 볼륨에서 각각 올라간다. api 의 접속 사용자가 슈퍼유저도 `BYPASSRLS` 도 아니다. api 의 환경에 `POSTGRES_PASSWORD` 가 없다. 「되돌리기」 를 그대로 해 본다. 그리던 PPTX 가 종료 중에 끝까지 나간다.

**여기까지가 0.2.0 이다.**

### 10. 제약과 RLS

- **하는 일:** 마이그레이션 `0041`. `org_id` 의 기본값을 없애고 `NOT NULL` 을 건다. 아래 표의 제약과 외래 키를 바꾼다. 그림 트리거에 `org_id` 를 넣는다. 20개 테이블에 `core.enable_tenant_rls` 를 부른다.
- **파일:** `apps/api/src/db/migrations/0041-tenant-rls.ts`(새 파일), `apps/api/src/db/types.ts`, 새 `apps/api/test/isolation.test.ts`, 조직 테이블에 직접 넣는 시험의 도우미, `docs/guides/tenancy.md`(새 파일), `docs/guides/change-checklists.md`, `.ruler/90-reference.md`
- **위험**
  - 0.1.2 로는 백업을 복원해야만 돌아간다.
  - 같은 제약의 이름으로 오류를 가려내는 코드가 있다(`projects_slug_key`, `theme_packages_pkey`, `project_members` 의 기본 키, 메뉴와 페이지의 외래 키). **새 제약에 옛 이름을 그대로 쓴다.** 그래야 0.2.0 도 이 스키마에서 409 를 제대로 낸다.
  - **이 뒤의 문서 마이그레이션이 `single` 모드에서 조용히 0줄을 고친다.** 이 저장소는 저장된 페이지를 고치는 마이그레이션이 잦다. 고치기 전후에 줄 수를 확인하는 도우미를 여기서 만들고, 체크리스트에 적는다.
- **검증:** 「격리 시험」 전체. 빈 DB, 표본에서 바로, 0.2.0 을 거쳐 올린 스키마가 같다. 0.2.0 서버가 이 스키마에서 핵심 흐름을 돈다. 페이지 수백 장의 트리와 스냅샷의 시간을 앞뒤로 잰다.

**여기까지가 0.3.0 이다.**

### 바꾸는 제약

| 테이블 | 지금 | 0.3.0 |
| --- | --- | --- |
| `projects` | `unique (slug)` | `unique (org_id, slug)` |
| `projects` → `theme_packages` | `(theme_id, theme_version)` | `(org_id, theme_id, theme_version)` |
| `project_members` | 기본 키 `(project_id, user_id)` | 기본 키 `(org_id, project_id, user_id)` |
| `revisions` | `unique (page_id, seq)` | `unique (org_id, page_id, seq)` |
| `comments` | `unique (page_id, author_id, idempotency_key)` | 앞에 `org_id` |
| `comment_tombstones` | 같은 꼴의 고유 인덱스 | 앞에 `org_id` |
| `snapshots` | `unique (project_id, tag)` | `unique (org_id, project_id, tag)` |
| `code_groups`, `code_items` | `unique (project_id, key)`, `unique (group_id, value)` | 앞에 `org_id` |
| `project_view_prefs` | 기본 키 `(user_id, project_id)` | 기본 키 `(org_id, user_id, project_id)` |
| `theme_packages` | 기본 키 `(theme_id, version)` | 기본 키 `(org_id, theme_id, version)` |
| `asset_blobs` | 기본 키 `(sha256)` | 기본 키 `(org_id, sha256)` |
| `project_assets`, `personal_assets` | 기본 키 `(project_id, sha256)`, `(owner_id, sha256)` | 앞에 `org_id` |
| `api_tokens` | `unique (token_hash)` | `unique (org_id, token_hash)` |

- 조직 테이블을 가리키는 외래 키는 모두 `(org_id, …)` 로 바꾼다. 외래 키 검사는 정책을 거치지 않는다. 다른 조직의 부모를 가리키면 거절되는 것을 확인했다.
- `users` 를 가리키는 외래 키는 그대로 둔다.
- ID 하나짜리 기본 키(`page_seq_floors`, `project_menu_revs` 의 것 포함)는 그대로 둔다. 이 둘에 `ON CONFLICT` 로 쓰는 코드가 두 릴리스에서 같게 돈다.
- 나머지 인덱스도 `org_id` 를 앞에 붙인다.

## 격리 시험

- **정책 없는 테이블 찾기:** `org_id` 가 있는데 정책이나 `FORCE` 가 없는 테이블이 있으면 실패한다.
- **분류하지 않은 테이블 찾기:** `org_id` 가 없는 테이블은 허용 목록(로그인 다섯과 Kysely 의 기록 둘)에 있어야 한다.
- **조직 둘:** 20개 테이블마다 조직 A 에서 B 의 줄을 읽기, 고치기, 지우기는 0줄이고 넣기와 옮기기는 거절된다. `roles` 와 `single` 에서 돈다.
- **외래 키:** A 의 줄이 B 의 부모를 가리키면 거절된다.
- **그림:** 두 조직이 같은 그림을 올리고 하나가 지워도 다른 쪽이 남는다. `app_user` 와 `app_system` 에서 다 본다.
- **테마:** 두 조직이 같은 이름과 판을 따로 올린다. 서로의 파일을 받지 못한다.
- **실시간:** 조직 B 의 맥락으로 A 의 룸, 잠금, 방송에 닿지 못한다.
- **API:** 조직이 하나라 주소로는 오갈 수 없다. 시험이 `Tenant` 에 다른 조직을 넣어 기본 조직의 것이 모두 404 인지 본다.
- **내보내기:** 다른 조직의 그림과 테마가 HTML 과 PPTX 에 들어가지 않는다.

## 운영 중인 자료를 올리고 되돌리기

이 작업에서 운영 DB 와 서버에는 접근하지 않았다. 아래는 9단계의 `docs/ops/saas-cutover.md` 에서 명령까지 적는다. 배포는 봇이 한다.

### 올리기 전에

1. 운영의 접속 사용자가 슈퍼유저인지 본다. 이것이 DB 모드를 정하고 **한 번 정하면 바꿀 수 없다.** compose 의 `POSTGRES_USER` 는 슈퍼유저라 `roles` 가 될 것이다.
2. 떠 있는 이미지에 `0.1.2` 태그를 더 붙인다. 이미지를 저장소의 코드로 만들고 같은 태그(`local`)를 덮어써서, 붙여 두지 않으면 되돌릴 이미지가 없다.
3. `web` 과 `api` 를 멈춘다. `postgres` 는 둔다.
4. `pg_dump -Fc` 로 DB 를, `pg_dumpall --roles-only` 로 역할을 백업한다. 그림과 테마도 DB 에 들어 있다.
5. 백업을 다른 DB 에 풀어 새 버전의 `migrate` 를 돌려 본다. 걸린 시간을 적는다.

### 0.2.0

1. 아래 「Komodo 에서 바꿀 것」 을 먼저 넣는다.
2. 배포한다. `migrate`, `grant`, `api`, `web` 의 순서로 뜬다. 앞의 둘은 끝난 것으로 보이는 것이 정상이다.
3. `/ready`, 로그인, 오래된 페이지 열기, 편집 하나, 다른 브라우저의 실시간 반영, 그림이 든 PPTX, 공개한 CLI 0.1.2 의 `wireb pull` 을 본다.
4. 앱의 로그인이 RLS 를 우회하지 않는지 본다.
5. 문제가 없으면 `v0.2.0` 태그로 CLI 와 MCP 를 낸다.

### 0.3.0

0.2.0 이 며칠 문제없이 돈 뒤에 올린다. 앞의 2~5번을 다시 하고 배포한다. 0.1.2 에서 0.3.0 으로 바로 올려도 되지만, 되돌리는 길이 백업 복원뿐이다.

**0.3.0 전에는 두 번째 조직을 만들지 않는다.**

### 되돌리기

| 길 | DB | 방법 |
| --- | --- | --- |
| 0.2.0 → 0.1.2 | 그대로 둔다. 0.1.2 는 모르는 마이그레이션을 경고하고 뜬다 | 0.1.2 의 코드와 이미지로 `api` 와 `web` 만 띄운다 |
| 0.3.0 → 0.2.0 | 그대로 둔다 | 같다. `migrate` 와 `grant` 를 건너뛴다 |
| 0.3.0 → 0.1.2 | 백업을 복원한다. 그 뒤에 쌓인 것은 잃는다 | 볼륨을 비우고 역할을 먼저 만든 뒤 복원한다 |

- **옛 버전으로 그냥 다시 배포하면 되돌아가지 않는다.** 옛 `migrate` 가 모르는 기록이 있다며 실패하고, `api` 가 그것을 기다려 뜨지 않는다. `docker compose up -d --no-deps --no-build api web` 으로 둘만 띄운다.
- **0.1.2 로 되돌릴 때는 환경 변수의 옛 이름을 다시 적는다.** 0.1.2 는 새 이름을 모른다.

### Komodo 에서 바꿀 것

| 항목 | 0.2.0 | 0.3.0 |
| --- | --- | --- |
| Name, Project Name(`wirebound-prod`), Source, Run Directory, File Paths, Env File Path | 그대로 | 그대로 |
| Environment | `SEED_USER_EMAIL`, `SEED_USER_NAME`, `SEED_USER_PASSWORD`, `SESSION_COOKIE_NAME`, `SESSION_TTL_HOURS` 앞에 `WIREBOUND_` 를 붙인다. `PUBLIC_URL=<사람들이 여는 주소>` 를 더한다(없어도 뜬다). 나머지는 그대로 둔다 | 그대로 |
| Webhook | 끔 그대로 | 그대로 |
| `compose.override.yaml` | 고칠 것이 없다 | 그대로 |

**`WIREBOUND_SESSION_COOKIE_NAME` 을 빠뜨리면 기본 이름으로 돌아가 모두가 다시 로그인한다.** compose 가 옛 이름을 넘기지 않아 서버는 알려 줄 수 없다.

`/health` 를 보는 앞단의 감시는 그대로 두어도 된다. DB 까지 보려면 `/ready` 로 바꾼다.

## 주인이 정할 것

**답이 있어야 시작할 수 있는 것은 없다.** 아래는 추천대로 가고, 바꾸려면 적힌 때까지 말하면 된다.

| 질문 | 추천 | 언제까지 |
| --- | --- | --- |
| 테마를 조직마다 따로 둘까 | 예. 시스템 테마도 조직마다 한 벌 넣는다. 0.3.0 뒤에 바꾸려면 마이그레이션이 하나 더 든다 | 0.3.0 을 만들기 전(10단계) |
| 개인 모듈과 개인 그림을 조직마다 따로 둘까 | 예. 여러 조직에 속한 사람이 한 조직의 설계 조각을 다른 조직으로 말없이 옮기지 않는다 | 위와 같다 |
| CLI 와 MCP 0.2.0 을 언제 낼까 | 운영 서버가 0.2.0 으로 돈 바로 뒤. 옛 서버를 직접 띄운 사람이 CLI 만 올리면 서버를 올리라는 말을 본다 | `v0.2.0` 태그를 달기 전 |

## sillplate 에 필요한 것

막힌 것은 없다. 앞의 것이 급하다.

| # | 필요한 것 | 까닭 | 그때까지의 길 |
| --- | --- | --- | --- |
| 1 | RLS 를 켠 뒤 마이그레이션이 모든 조직의 줄을 고치는 공식 방법 | `single` 모드에서 `UPDATE` 가 오류 없이 0줄을 고친다. 이 저장소는 저장된 문서를 고치는 마이그레이션이 잦다 | 고친 줄 수를 확인하고 다르면 실패한다 |
| 2 | `withTenant` 의 격리 수준 선택지 | 안에서는 `repeatable read` 로 바꿀 수 없다. 여러 테이블을 한 시점으로 읽을 길이 없다 | 문장 하나로 읽는다 |
| 3 | ADR-0010 「조직과 무관한 테이블」 에 잠금이 필요한 경우 | `FOR SHARE` 를 쓸 수 없다고만 적혀 있다. 해롭지 않은 열 하나에 `UPDATE` 를 주면 된다 | 이 문서를 따른다 |
| 4 | 이미 열린 트랜잭션에서 도는 시험용 `withTenant` | 시험마다 되돌리는 저장소가 같은 것을 만든다 | 시험 도구에 직접 둔다 |
| 5 | 이미 있는 볼륨에서도 앱 로그인을 만드는 compose 의 본보기 | 초기화 스크립트는 빈 볼륨에서만 돈다 | `grant` 서비스를 직접 둔다 |
| 6 | `TRUST_PROXY` 에서 합쳐서 모든 주소가 되는 목록 거절 | `0.0.0.0/1,128.0.0.0/1` 을 받는다 | 앱에서 한 번 더 본다 |
| 7 | `LOG_LEVEL` 의 `silent` | 시험과 조용히 띄우는 곳이 쓴다. pino 의 이름이다 | 다시 선언한다 |
| 8 | 칸마다의 현지어 문구를 실을 자리 | `errors[].message` 는 영어다 | 확장 필드 `issues` |
| 9 | core 의 마이그레이션이나 `grant_app_login` 이 스키마 `public` 의 `USAGE` 를 주는 것 | 모두에게 열어 두지 않은 설치에서 `app_user` 가 표를 찾지 못해 앱이 뜨지 않는다 | 0040 과 `grant-app-login` 이 직접 준다 |
| 10 | 공식 Node 이미지의 `NODE_VERSION` 을 모르는 변수로 경고하지 않는 것 | `NODE_ENV` 를 선언한 서비스는 컨테이너의 명령마다 경고 한 줄이 나온다 | 그대로 둔다. 해가 없다 |

## 나중에 사람이나 봇이 확인할 것

- 운영의 접속 사용자가 슈퍼유저인지, `wirebound-prod_pgdata` 의 크기와 남은 디스크.
- 같은 PostgreSQL 서버를 다른 서비스가 함께 쓰는지. 역할은 서버 전체에 하나다.
- 옛 주소를 직접 부르는 스크립트와 에이전트 설정이 어디에 있는지. 1.0.0 전에 옮긴다.
- 백업 복원을 실제로 해 보았는지.

## 범위 밖으로 남는 일

sillplate 의 인증과 조직이 나온 뒤에 한다.

- `core.organization` 에 기본 조직을 넣고 `org_id` 에 외래 키를 건다. 지금의 사용자를 그 조직의 멤버로 넣는다.
- 로그인, 토큰, 초대, 관리자 기록을 core 로 옮긴다. 토큰을 해시로 찾기 전에 조직을 아는 방법을 정한다.
- 인스턴스 관리자의 일(테마 올리기, 모든 프로젝트 보기)을 조직 관리자와 서버 운영자로 나눈다.
- **고객이 올린 테마의 코드를 화면의 출처에서 떼어 낸다.** 조직 둘을 여는 조건이다.
- `{orgSlug}` 를 실제 조직으로 풀고 웹 주소, `.wirebound.json`, 브라우저 저장소의 열쇠에 조직을 더한다.
- `registerTenantData` 로 내보내기, 가져오기, 삭제, 사용량을 등록한다. 그림의 한도를 조직 단위로 옮긴다.
- 실시간 채널과 잠금을 여러 프로세스가 나누게 한다.

## 확인한 것과 추정한 것

**읽고 확인했다**

- 이 저장소의 설정, 스키마, 라우트, 저장소 계층, 실시간 층, 배포 파일, CLI 와 MCP, 시험 도구의 소스.
- sillplate 의 ADR 0002, 0004, 0005, 0006, 0010, 템플릿, 다섯 패키지의 소스. npm 에 있는 `@sillplate/*` 와 `@wirebound/*` 의 버전.
- Kysely 0.29 의 바뀐 점과 0.29.10 의 커밋 문장, 마이그레이션을 가져오는 자리.

**PostgreSQL 16 을 일회용으로 띄워 확인했다.** sillplate 의 core 마이그레이션과 이 저장소의 모양을 줄인 테이블을 썼다.

- 열 단위 `SELECT` 만으로는 잠글 수 없고, 다른 열 하나에 `UPDATE` 를 주면 `FOR KEY SHARE`, `FOR SHARE`, `FOR NO KEY UPDATE` 가 된다. 비밀번호 열은 여전히 고칠 수 없다.
- `withTenant` 처럼 질의를 하나 한 뒤에는 격리 수준을 바꿀 수 없다.
- 앱 로그인은 `pg_xact_status` 를 부를 수 있고 조직 테이블은 권한 오류다.
- 프로젝트를 지울 때 연쇄로 도는 그림 트리거는 부른 역할로 돈다. 정책이 걸리면 자기 조직만 본다. 우회하는 역할에서는 다른 조직의 사용을 보고 덩이를 남긴다.
- 다른 조직의 프로젝트를 가리키는 줄은 복합 외래 키가 거절한다.
- SAVEPOINT 안에서 바꾼 역할은 그것을 풀어도 남는다. 시험 도구에서 역할을 바꾸지 않는 까닭이다.

**추정이다. 해당 단계에서 확인한다**

- 라우트를 하위 플러그인에 넣어도 전역 훅과 실시간 층이 그대로 도는 것(3단계).
- 빌린 연결 하나로 `withTenant` 를 돌리며 시간 제한과 버리기를 지키는 것(5단계).
- RLS 가 속도에 주는 영향(10단계). `withTenant` 의 왕복은 아래 「앞뒤 시간」 에 쟀다.
- 텔레메트리의 진입점이 `tsx` 와 함께 도는 것(2단계).
- 운영 환경에 관한 모든 것.

## 구현하며 달라진 것

단계를 만들며 계획과 달라진 것이다. 위의 본문과 다르면 여기가 맞다.

- **1단계.** zod 4.6 은 글자 수를 코드 포인트로 센다. 이모지가 든 비밀번호가 짧다고 거절될 수 있어, 비밀번호의 길이만 직접 UTF-16 단위로 잰다. 이미 정한 비밀번호로 로그인이 막히지 않는다. 다른 상한은 이모지가 든 글에서 조금 넉넉해진다.
- **2단계.** `src/main.ts` 와 옛 명령의 파일을 모두 남긴다. `wirebound-server` 는 그것을 부르는 입구다. 0.1.2 의 문서와 compose 가 적은 명령이 그대로 된다. 이미지 안의 자리(`/usr/local/bin`)는 9단계에서 만든다.
- **3단계.** 데코레이터와 로그인 확인은 루트에 두고 라우트와 오류 처리기만 하위 플러그인에 넣는다. `/ready` 의 연결은 `@sillplate/db` 의 `createDb` 대신 직접 만든다. 거기의 시간 제한은 기동 인자로 실려, 풀러 뒤의 설치에서 `/ready` 가 늘 503 이 될 수 있다.
- **4단계.** `migrate:down` 은 0040 을 만나면 까닭을 말하고 실패한다. Kysely 는 `down` 이 없으면 아무것도 하지 않고 성공으로 끝난다. 시험의 왕복은 빈 DB 에서 0039 까지 올렸다 내린 뒤 끝까지 올리는 것으로 바꿨다. `app_system` 에 줄 로그인 테이블의 권한은 `withSystem` 이 읽는 열이 정해지는 5단계에서 0040 에 넣는다(0.2.0 을 내기 전이라 고칠 수 있다).
- **5단계**
  - **읽기 라우트와 쓰기 라우트를 한 커밋에 넣었다.** 한 파일에 섞여 있어 나누면 같은 파일을 두 번 고친다. 그래서 커밋은 넷이다: 기반, 라우트와 `lost-commit`, 실시간 층, 관리자와 `org_id` 를 적는 자리와 시험의 로그인.
  - **방송이 권한을 확인하지 못하면 그 룸의 모두가 그 프레임을 건너뛴다.** 전에는 확인하지 못한 연결 하나만 건너뛰었다. 룸의 연결을 질의 하나로 확인하므로 결과도 함께 난다. 확인하지 못한 연결에 보내지 않고 끊지도 않는 것은 그대로다.
  - **`reset-password` 는 비밀번호를 바꾼 뒤에 남은 토큰을 읽는다.** 토큰을 읽는 역할(`app_system`)에 비밀번호 해시의 권한을 주지 않으려고 트랜잭션을 나눴다. 토큰을 읽지 못하면 그렇다고 말하고 0 으로 끝난다.
  - **`app_system` 에 준 로그인 테이블의 권한**은 `users` 의 해시 밖의 열과 `is_instance_admin`, `deactivated_at` 고치기, `sessions` 읽기와 지우기, `invites` 와 `password_resets` 의 해시 밖의 열과 거두기, `admin_audit` 읽기와 넣기다.
  - **되돌리는 시험 하네스에서는 `run` 이 차례로 돈다.** 앱 전체가 트랜잭션 하나를 나눠 써서, 동시에 온 요청의 SAVEPOINT 가 엇갈린다. 실제 서버는 연결이 따로라 해당하지 않는다.
- **6단계.** 내보내기 작업에 `orgId` 를 싣지 않았다. 작업 스레드는 요청이 이미 읽은 줄만 받고 DB 나 파일에 닿지 않아, 실어도 읽는 곳이 없다. 룸의 열쇠는 글자가 아닌 전용 타입(`RoomKey`)이라 프로젝트 ID 를 그대로 넘기면 타입 검사에서 걸린다. 방송 하나의 권한 확인은 연결 50개에서 질의 100개(세션과 멤버십을 연결마다)이던 것이 트랜잭션 하나와 질의 하나가 됐다.
- **7단계.** 목록의 표와 앞부분의 훅을 `http/org-scope.ts` 한 파일에 두고 `org-shape.ts` 를 만들지 않았다. 개인 모듈과 그림의 새 이름은 `me/…` 가 아니라 `personal-modules`, `personal-assets` 다. `{orgSlug}` 바로 아래의 `me` 는 sillplate 가 쓴다. 관리자의 프로젝트 목록은 `admin-projects` 다. 프로젝트 목록과 답이 다르기 때문이다.
- **8단계.** 웹은 새 오류를 `apps/web/src/api/org-api.ts` 한 자리에서 지금의 이름과 상태로 되돌린다. REST 와 `patch-error` 가 함께 쓴다. 나눠 주는 목록 가운데 코멘트와 스냅샷은 끝까지 읽는다. MCP 도구의 결과에 실리는 `status` 는 문서 검증에 걸렸을 때 422 가 아니라 400 이다.
- **1단계의 뒤늦은 고침.** zod 4.6 이 커서, 내보내기 워커의 힙 한도를 64 MB 로 좁힌 시험이 시험 프로세스째 죽었다. 운영과 같은 실행(`node --import tsx`)에서는 올린 뒤의 코드로 110번 되풀이해 모두 한도를 넘긴 워커만 죽었다. 시험의 한도만 128 MB 로 올렸다.
- **9단계**
  - 이미지를 짓는 서비스를 `migrate` 하나로 줄였다. 셋이 같은 태그를 동시에 내보내면 실패할 수 있다(capturebound 의 결과).
  - **올리기 전 백업을 compose 가 뜬다.** 본보기는 ERDD 다. 올리기 전에 사람이 할 일은 Komodo 의 이름 바꾸기만 남는다. 되돌릴 때는 옛 코드를 git 에서 받아 짓는다. 올리기 전에 이미지와 `.env` 를 따로 두지 않아도 된다.
  - **옛 이름만 남은 환경은 compose 가 값을 풀 때 멈춘다.** 옛 이름을 받는 것은 아니다. 떠 있는 서비스를 건드리기 전이다. 하는 일이 없는 `SEED_USER_*` 는 막지 않는다.
  - compose 의 `migrate` 는 `--require-roles` 로 부른다. 슈퍼유저가 아니면 DB 모드를 정하기 전에 멈춘다. 직접 부르는 `migrate` 는 지금처럼 `single` 로도 올라간다.
  - `grant-app-login` 은 접속 주소에 비밀번호가 없을 때만 로그인을 만들고 비밀번호를 맞춘다. 로그인마다 비밀번호를 따로 둔 설치를 건드리지 않는다.
  - **`public` 스키마의 사용 권한을 0040 과 `grant-app-login` 이 직접 준다.** 모두에게 열어 두지 않은 설치와 스키마를 다시 만든 DB 에서 api 가 뜨지 못했다. 배포를 연습하다 찾았다.
  - 서버를 멈추지 않고 올려도 된다. `postgres` 컨테이너가 새 설정으로 다시 떠 옛 연결이 모두 끊긴다. `migrate` 가 실패하면 DB 는 그대로이고 `api` 와 `web` 은 내려가 있다.
  - `--no-build` 로 옛 이미지를 띄우는 것과 백업에서 되돌리는 것을 문서에 적은 그대로 확인했다.
  - CI 에 실브라우저 시험은 넣지 않았다. `ci.yml` 은 아직 GitHub 에서 돌려 보지 않았다.
- **앞뒤 시간.** 한 기계에서 0.1.2 와 0.2.0 의 서버를 번갈아 불렀다. 페이지 300장의 프로젝트, 요청 150번씩, 앱 로그인, RLS 없음. 요청마다 `withTenant` 의 왕복이 더 든다.

  | 요청 | 0.1.2 중앙값 | 0.2.0 중앙값 |
  | --- | --- | --- |
  | 페이지 열기 | 3.1 ms | 5.8 ms |
  | 트리 | 4.5 ms | 7.0 ms |
  | 프로젝트 목록 | 2.8 ms | 4.4 ms |
  | 편집 | 7.8 ms | 10.7 ms |

- **10단계**
  - **외래 키를 처음 만들어진 차례로 다시 만든다.** PostgreSQL 은 한 부모의 연쇄를 외래 키가 만들어진 차례로 돈다. 거꾸로 만들면 지운 결과가 달라지는 것을 시험이 잡는다(`apps/api/test/delete-cascade.test.ts`).
  - **마이그레이션의 도우미는 줄 수를 확인하는 대신 모든 조직의 줄을 보게 한다**(`withAllOrgs`). `roles` 에서는 `app_system` 으로, `single` 에서는 `app.system` 으로 돈다.
  - 다른 조직의 앱은 `buildApp` 의 시험 전용 `orgId` 로 세운다. 시스템 테마도 그때 그 조직에 들어간다. 조직을 만드는 코드가 생기면 같은 일을 해야 한다.
  - **owner 행을 잠그는 순서를 `user_id` 로 정했다**(`lockOwnerIds`). 전에는 순서를 적지 않아 실행 계획이 정했고, 새 기본 키 뒤로 계획이 바뀌어 잠금 시험의 판이 절반쯤 서지 않았다. 제품에서 교착이 난 것은 아니다.
  - `backup` 서비스가 0041 앞에서도 한 번 뜬다. 파일은 `before-0.3.0.dump` 다. 새 환경 변수는 없다.
  - **0.2.0 으로 되돌릴 때는 `build migrate web` 을 먼저 한다.** 9단계에서 api 이미지를 `migrate` 만 짓게 바꿔, `up --build api web` 은 새 이미지를 그대로 띄운다.
- **RLS 의 앞뒤 시간.** 한 기계에서 0.2.0 과 0.3.0 의 서버를 번갈아 불렀다. DB 에 페이지 6천 장과 리비전 24만 개, 부르는 프로젝트에 페이지 300장, 요청 150번씩(스냅샷은 10번), 앱 로그인.

  | 요청 | 0.2.0 중앙값 | 0.3.0 중앙값 |
  | --- | --- | --- |
  | 페이지 열기 | 4.6 ms | 4.7 ms |
  | 트리 | 5.6 ms | 5.7 ms |
  | 프로젝트 목록 | 6.1 ms | 5.6 ms |
  | 스냅샷 뜨기 | 60.8 ms | 64.0 ms |

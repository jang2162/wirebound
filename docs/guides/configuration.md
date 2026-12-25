# 서버 설정

> 이 파일은 `pnpm gen:config` 가 `apps/api/src/config.ts` 에서 만든다. 손으로 고치지 않는다.

서버(`apps/api`)가 읽는 환경 변수다. 비운 값(`KEY=`)은 없는 것으로 읽는다. 시크릿은 `<이름>_FILE` 에 파일 경로로도 줄 수 있다. 배포 compose 가 받는 값은 [Docker 로 배포하기](deploy-docker.md)에 있다.

이름은 하나만 받는다. `WIREBOUND_` 가 붙은 변수의 앞 이름(예: `SESSION_TTL_HOURS`)이 있으면 서버가 바뀐 이름을 말하고 뜨지 않는다.

| 변수 | 필수 | 기본값 | 시크릿 | 공개 | 설명 |
| --- | --- | --- | --- | --- | --- |
| `PUBLIC_URL` | 아니오 | `http://localhost:3001` (cloud: 필수) | 아니오 | `publicUrl` | 외부에서 접속하는 주소. 링크·쿠키·OIDC 콜백·웹훅 생성에 쓴다. |
| `HOST` | 아니오 | `127.0.0.1` (cloud: 0.0.0.0) | 아니오 | 아니오 | 서버가 바인딩할 주소. |
| `PORT` | 아니오 | `3001` (cloud: 3000) | 아니오 | 아니오 | 서버가 듣는 포트(1~65535). |
| `LOG_FORMAT` | 아니오 | `json` | 아니오 | 아니오 | 로그 형식(json 또는 pretty). |
| `TELEMETRY_DISABLED` | 아니오 | `false` | 아니오 | 아니오 | true면 익명 사용 통계 전송을 끈다. |
| `DATABASE_URL` | 예 | - | 예 | 아니오 | PostgreSQL 접속 URL. 비밀번호를 담는다. |
| `DATABASE_POOL_MAX` | 아니오 | `10` | 아니오 | 아니오 | DB 연결 풀의 최대 연결 수. |
| `MIGRATE_ON_START` | 아니오 | `false` | 아니오 | 아니오 | true면 시작할 때 마이그레이션을 먼저 실행한다. 기본은 별도 migrate 단계. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | 아니오 | - | 아니오 | 아니오 | OTLP 수집기 주소. 비우면 트레이스를 내보내지 않는다. |
| `OTEL_SERVICE_NAME` | 아니오 | - | 아니오 | 아니오 | 트레이스에 표시할 서비스 이름. |
| `DEPLOYMENT_MODE` | 아니오 | `selfhost` | 아니오 | `deploymentMode` | 배포 형태. 이 버전은 selfhost 만 된다. |
| `NODE_ENV` | 아니오 | `development` | 아니오 | 아니오 | production 이면 세션 쿠키에 Secure 가 붙는다(development, test, production). 배포 이미지는 production 이다. |
| `LOG_LEVEL` | 아니오 | - | 아니오 | 아니오 | 로그 수준(fatal, error, warn, info, debug, trace, silent). 비우면 info 다. |
| `TRUST_PROXY` | 아니오 | - | 아니오 | 아니오 | 믿는 앞단(리버스 프록시)의 주소 — 쉼표로 가른 IP 또는 CIDR. 비우면 아무도 안 믿는다. 클라이언트가 닿는 대역을 적지 않는다. 모든 주소(접두 0, true, 홉 수)는 받지 않는다. |
| `POSTGRES_PORT` | 아니오 | - | 아니오 | 아니오 | 개발 DB(pnpm db)가 여는 호스트 포트. 있으면 DATABASE_URL 의 포트와 견주고, 어긋나면 뜨지 않는다. |
| `WIREBOUND_SESSION_COOKIE_NAME` | 아니오 | `wb_session` | 아니오 | 아니오 | 세션 쿠키의 이름. |
| `WIREBOUND_SESSION_TTL_HOURS` | 아니오 | `720` | 아니오 | 아니오 | 로그인이 유지되는 시간(시간 단위). |
| `WIREBOUND_PASSWORD_SCRYPT_N` | 아니오 | `32768` | 아니오 | 아니오 | 비밀번호 해시(scrypt)의 비용 N. |
| `WIREBOUND_SEED_USER_EMAIL` | 아니오 | - | 아니오 | 아니오 | 최초 계정의 이메일. migrate 가 만들고, 이미 있으면 그대로 둔다. 비밀번호와 함께 준다. |
| `WIREBOUND_SEED_USER_NAME` | 아니오 | - | 아니오 | 아니오 | 최초 계정의 이름. 비우면 이메일의 앞부분을 쓴다. |
| `WIREBOUND_SEED_USER_PASSWORD` | 아니오 | - | 예 | 아니오 | 최초 계정의 비밀번호(8–200자). |
| `WIREBOUND_SEED_USER_ADMIN` | 아니오 | - | 아니오 | 아니오 | 1 이면 새로 만드는 계정을 서비스 관리자로 만든다. 새로 세운 서버의 첫 계정에는 1 을 적는다. 이미 있는 계정은 바꾸지 않는다. |
| `WIREBOUND_ASSET_FILE_MAX_BYTES` | 아니오 | `5242880` | 아니오 | 아니오 | 올리는 이미지 하나의 한도(바이트). 이미지는 DB 에 저장된다. |
| `WIREBOUND_ASSET_PROJECT_MAX_BYTES` | 아니오 | `209715200` | 아니오 | 아니오 | 프로젝트 하나가 갖는 이미지의 한도(바이트). |
| `WIREBOUND_ASSET_PERSONAL_MAX_BYTES` | 아니오 | `104857600` | 아니오 | 아니오 | 사람 하나의 개인 모듈이 갖는 이미지의 한도(바이트). |
| `WIREBOUND_EXPORT_RENDER_LIMIT` | 아니오 | `2` | 아니오 | 아니오 | 동시에 뜨는 화면 그리기 브라우저 수(pptx). 하나가 수백 MB 를 먹는다. |
| `WIREBOUND_SCREEN_CHROMIUM_PATH` | 아니오 | - | 아니오 | 아니오 | pptx 의 화면을 그릴 브라우저 실행 파일. 비우면 Playwright 의 캐시에서 찾는다. |
| `WIREBOUND_SYSTEM_THEMES_DIR` | 아니오 | - | 아니오 | 아니오 | 시스템 테마 산출물(<디렉터리>/*/dist/*.wbtheme)을 찾는 곳. 비우면 저장소의 system-themes. 산출물이 없으면 뜨지 않는다. |
| `WIREBOUND_THEME_TEMPLATE_ZIP` | 아니오 | - | 아니오 | 아니오 | 관리자가 내려받는 테마 스타터 zip. 비우면 pnpm build:template 이 만드는 위치. |
| `WIREBOUND_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS` | 아니오 | `10000` | 아니오 | 아니오 | 서버가 트랜잭션 안에서 이만큼 쉰 DB 세션을 끝낸다(ms). 0 은 싣지 않는다. 풀러(pgbouncer 등) 뒤라면 0 으로 둔다. |
| `WIREBOUND_DB_POOL_WAIT_TIMEOUT_MS` | 아니오 | `5000` | 아니오 | 아니오 | 풀에서 DB 연결을 이만큼 못 얻으면 503 으로 답한다(ms). 0 은 끝없이 기다린다. |
| `WIREBOUND_DB_KEEPALIVE_IDLE_MS` | 아니오 | `10000` | 아니오 | 아니오 | DB 소켓의 TCP keepalive 첫 탐침까지(ms). 0 은 싣지 않는다. |

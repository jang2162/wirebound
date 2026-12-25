# 0.1.2 의 서버를 0.2.0 으로 올리기

0.1.2 로 쓰던 서버를 0.2.0 으로 올리고, 필요하면 되돌리는 절차다. 옮기기가 끝나면 이 문서를 지운다. 띄우는 법과 변수의 뜻은 [Docker 로 배포하기](../guides/deploy-docker.md)에 있다.

**배포 봇은 Komodo 의 Deploy 와 로그만 쓴다. 서버의 셸과 Stack 설정은 주인이 다룬다.** 아래 표제마다 누가 하는지 적었다.

## 바꿀 환경 변수 (주인, Komodo 의 Stack Environment)

배포하기 **전에** 바꾼다. 옛 이름은 읽지 않고, compose 가 넘기지 않아 서버가 알려 줄 수도 없다.

| 지금 | 바꾼 뒤 | 빠뜨리면 |
| --- | --- | --- |
| `SESSION_COOKIE_NAME` | `WIREBOUND_SESSION_COOKIE_NAME` | **모두가 다시 로그인한다** |
| `SESSION_TTL_HOURS` | `WIREBOUND_SESSION_TTL_HOURS` | 720시간이 된다 |
| `SEED_USER_EMAIL`, `SEED_USER_NAME`, `SEED_USER_PASSWORD`, `SEED_USER_ADMIN` | 앞에 `WIREBOUND_` | 있는 계정은 그대로다. 최초 계정을 만들지 않을 뿐이다 |
| `EXPORT_RENDER_LIMIT`, `ASSET_FILE_MAX_BYTES`, `ASSET_PROJECT_MAX_BYTES`, `ASSET_PERSONAL_MAX_BYTES`, `PASSWORD_SCRYPT_N`, `DB_IDLE_IN_TRANSACTION_TIMEOUT_MS`, `DB_POOL_WAIT_TIMEOUT_MS`, `DB_KEEPALIVE_IDLE_MS` | 앞에 `WIREBOUND_` | 기본값이 된다. 적어 둔 것만 바꾼다 |
| (없음) | `PUBLIC_URL=<사람들이 여는 주소>` | `http://localhost:8080` 이 된다. 지금은 이 값을 쓰는 기능이 없다 |

값은 그대로 둔다. `WIREBOUND_SEED_USER_PASSWORD` 가 Komodo Variable 을 가리키면 그대로 가리킨다. 나머지 변수와 Name, Project Name(`wirebound-prod`), Run Directory, File Paths, `compose.override.yaml` 은 바꾸지 않는다. 새 비밀번호 변수는 없다.

## 올리기 전에 (주인, 서버)

저장소를 clone 한 디렉터리에서 친다.

1. DB 로그인이 슈퍼유저인지 본다. `t` 여야 한다. 첫 `migrate` 가 이것으로 DB 모드를 정하고 **바꿀 수 없다.**

   ```bash
   docker compose exec -T postgres psql -U wirebound -Atc 'select rolsuper from pg_roles where rolname = current_user'
   ```

2. **지금 이미지에 태그를 더 붙인다.** 배포가 같은 태그(`local`)를 덮어써서, 붙여 두지 않으면 되돌릴 이미지가 없다. `WIREBOUND_TAG` 를 쓰면 `local` 대신 그 값이다.

   ```bash
   docker tag wirebound-api:local wirebound-api:0.1.2
   docker tag wirebound-web:local wirebound-web:0.1.2
   ```

3. 지금의 compose 파일과 `.env` 를 따로 둔다. 되돌릴 때 옛 이름의 값이 필요하다. `.env` 에는 비밀번호가 들어 있다.

   ```bash
   mkdir -p ~/wirebound-0.1.2 && chmod 700 ~/wirebound-0.1.2
   cp compose.yaml .env ~/wirebound-0.1.2/ && cp compose.override.yaml ~/wirebound-0.1.2/ 2>/dev/null
   ```

4. 백업한다. 그림과 테마도 DB 에 들어 있다. 파일이 비어 있지 않은지 본다.

   ```bash
   docker compose exec -T postgres pg_dump -U wirebound -Fc wirebound > ~/wirebound-0.1.2/wirebound.dump
   docker compose exec -T postgres pg_dumpall -U wirebound --roles-only > ~/wirebound-0.1.2/roles.sql
   ls -l ~/wirebound-0.1.2
   ```

5. 위 「바꿀 환경 변수」 를 Komodo 에서 고친다.

## 배포 (봇, Komodo)

1. Deploy 한다. 서버를 미리 멈추지 않아도 된다. `postgres` 가 새 설정으로 다시 뜨고 `migrate`, `grant`, `api`, `web` 의 순서로 뜬다. 연습에서 화면이 끊긴 시간은 이미지를 짓고 난 뒤 약 15초였다. 데이터가 많으면 더 걸린다.
2. 로그를 본다.

   | 서비스 | 정상 |
   | --- | --- |
   | `migrate` | `DB 모드: roles`, `✓ Up 0040-org-id`, `마이그레이션 완료` 뒤에 종료 0 |
   | `grant` | `앱 로그인에 권한을 주었다: wirebound_app` 뒤에 종료 0 |
   | `api` | healthy. `/ready` 까지 본 것이다 |

   `migrate` 와 `grant` 가 끝난 것(Exited 0)으로 보이는 것은 정상이다. 다음 배포에서는 `✓ Up` 줄이 없다.
3. **`migrate` 가 실패하면 DB 는 바뀌지 않았고 `api` 와 `web` 은 내려가 있다.** `lock timeout` 이면 다시 Deploy 한다. 다른 오류이거나 또 실패하면 로그를 주인에게 보내고, 주인이 아래 「되돌리기」 를 한다.

## 배포한 뒤 (사람)

- 이미 로그인해 둔 브라우저가 그대로 열린다. 다시 로그인하라고 하면 쿠키 이름을 빠뜨린 것이다.
- 오래된 페이지를 열고, 하나를 고치고, 다른 브라우저에 바로 보이는지 본다.
- 그림이 든 프로젝트를 PPTX 로 내보낸다.
- 이미 쓰던 CLI 0.1.2 로 `wireb pull` 을 한다.

문제가 없으면 `v0.2.0` 태그를 달아 CLI 와 MCP 를 낸다. **서버보다 먼저 내지 않는다.** 새 CLI 와 MCP 는 0.1.2 서버에서 되지 않는다.

감시가 `/health` 를 보면 그대로 두어도 된다. DB 까지 보려면 `/ready` 로 바꾼다.

## 되돌리기 (주인, 서버)

**0.1.2 의 코드로 그냥 다시 Deploy 하면 되돌아가지 않는다.** 옛 `migrate` 가 모르는 기록이 있다며 실패하고 `api` 가 뜨지 않는다. 그래서 봇은 되돌릴 수 없다.

DB 는 그대로 둔다. 0.1.2 는 0.2.0 의 스키마에서 그대로 돌고, 그사이 쌓인 것도 남는다.

```bash
docker tag wirebound-api:0.1.2 wirebound-api:local
docker tag wirebound-web:0.1.2 wirebound-web:local
cd ~/wirebound-0.1.2
docker compose -p wirebound-prod up -d --no-deps --no-build api web   # migrate 를 건너뛴다
```

`docker compose` 는 그 디렉터리의 `compose.yaml`, `compose.override.yaml`, `.env` 를 함께 읽는다. 뒤에 다시 0.2.0 으로 올 때는 Deploy 하면 된다.

### 백업에서 되돌리기

DB 가 망가졌을 때만 쓴다. **백업 뒤에 쌓인 것은 잃는다.**

```bash
cd ~/wirebound-0.1.2
docker compose -p wirebound-prod stop web api
docker compose -p wirebound-prod exec -T postgres dropdb -U wirebound --force wirebound
docker compose -p wirebound-prod exec -T postgres createdb -U wirebound wirebound
docker compose -p wirebound-prod exec -T postgres pg_restore -U wirebound -d wirebound --exit-on-error < wirebound.dump
docker compose -p wirebound-prod up -d --no-deps --no-build api web
```

`roles.sql` 은 볼륨까지 새로 만들었을 때만 먼저 넣는다.

## 연습한 것과 안 한 것

2026-12-25 에 한 기계(linux/arm64)에서 0.1.2 의 compose 로 띄운 표본으로 위 절차를 모두 해 봤다. 요청이 오가는 중에 올리기, 0.1.2 로 되돌리기, 백업에서 되돌리기, 다시 올리기, `migrate` 의 실패와 재시도다. 앞뒤로 핵심 흐름과 공개한 CLI, MCP 0.1.2 가 끝까지 돌았다.

운영 서버, Komodo, 운영 데이터의 크기에서는 해 보지 않았다.

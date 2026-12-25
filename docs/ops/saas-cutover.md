# 0.1.2 의 서버를 0.2.0 으로 올리기

0.1.2 로 쓰던 서버를 0.2.0 으로 올리고, 필요하면 되돌리는 절차다. 옮기기가 끝나면 이 문서를 지운다. 띄우는 법과 변수의 뜻은 [Docker 로 배포하기](../guides/deploy-docker.md)에 있다.

**주인이 미리 할 것은 Komodo 의 이름 바꾸기 하나다.** 백업은 배포가 스스로 뜬다. 되돌릴 준비도 필요 없다.

## 올리기 전에 (주인, Komodo 의 Stack Environment)

지금 있는 아홉 개를 이렇게 한다. **값은 그대로 둔다.**

| 지금 이름 | 할 일 |
| --- | --- |
| `SESSION_COOKIE_NAME` | 이름을 `WIREBOUND_SESSION_COOKIE_NAME` 으로 바꾼다 |
| `SESSION_TTL_HOURS` | 이름을 `WIREBOUND_SESSION_TTL_HOURS` 로 바꾼다 |
| `SEED_USER_EMAIL`, `SEED_USER_NAME`, `SEED_USER_PASSWORD` | 지운다. 최초 계정이 이미 있어 하는 일이 없다. 남겨 두어도 된다 |
| `WIREBOUND_DEPLOY`, `POSTGRES_PASSWORD`, `LOG_LEVEL`, `TRUSTED_PROXIES` | 그대로 둔다 |

앞의 둘을 빠뜨리면 Deploy 가 바꿀 이름을 말하고 바로 멈춘다. 서비스를 건드리기 전이라 옛 서버는 그대로 돈다.

Stack 의 다른 설정과 서버의 override 파일은 바꾸지 않는다.

## 배포 (봇, Komodo)

1. Deploy 한다. `backup`, `migrate`, `grant`, `api`, `web` 의 순서로 돈다. 이미지를 짓고 나면 옛 `api` 가 내려가고, 그때부터 화면이 끊긴다. 연습에서는 약 6초였다. 데이터가 많으면 백업하는 만큼 더 걸린다.
2. 로그를 본다.

   | 서비스 | 정상 |
   | --- | --- |
   | `backup` | `떠 두었습니다: /backups/before-0.2.0.dump (…바이트)` 뒤에 종료 0 |
   | `migrate` | `DB 모드: roles`, `✓ Up 0040-org-id`, `마이그레이션 완료` 뒤에 종료 0 |
   | `grant` | `앱 로그인에 권한을 주었다: wirebound_app` 뒤에 종료 0 |
   | `api` | healthy. `/ready` 까지 본 것이다 |

   앞의 셋이 끝난 것(Exited 0)으로 보이는 것은 정상이다.
3. 실패하면 이렇게 한다.

   | 어디서 | DB 와 서비스 | 할 일 |
   | --- | --- | --- |
   | `이름이 … 로 바뀌었다` | 둘 다 그대로다 | 주인이 이름을 고치고 다시 Deploy 한다 |
   | `backup` 의 `No space left on device` | DB 는 그대로, `api` 와 `web` 은 내려가 있다 | 주인이 디스크를 비우고 다시 Deploy 한다. 반쪽 파일은 스스로 지운다 |
   | `migrate` 의 `슈퍼유저가 아니라` | 위와 같다 | 주인에게 로그를 보낸다. 아래 「되돌리기」 로 옛 서버를 먼저 띄운다 |
   | `migrate` 의 `lock timeout` | 위와 같다 | 다시 Deploy 한다 |
   | 다른 오류 | 위와 같다 | 주인에게 로그를 보내고, 주인이 「되돌리기」 를 한다 |

## 배포한 뒤 (사람)

- 이미 로그인해 둔 브라우저가 그대로 열린다.
- 오래된 페이지를 열고, 하나를 고치고, 다른 브라우저에 바로 보이는지 본다.
- 그림이 든 프로젝트를 PPTX 로 내보낸다.
- 이미 쓰던 CLI 0.1.2 로 `wireb pull` 을 한다.

문제가 없으면 `v0.2.0` 태그를 달아 CLI 와 MCP 를 낸다. **서버보다 먼저 내지 않는다.** 새 CLI 와 MCP 는 0.1.2 서버에서 되지 않는다.

감시가 `/health` 를 보면 그대로 두어도 된다. DB 까지 보려면 `/ready` 로 바꾼다.

## 되돌리기 (주인, 서버)

**옛 코드로 그냥 다시 Deploy 하면 되돌아가지 않는다.** 옛 `migrate` 가 모르는 기록이 있다며 실패하고 `api` 가 뜨지 않는다. 그래서 봇은 되돌릴 수 없다.

DB 는 그대로 둔다. 옛 서버는 0.2.0 의 스키마에서 그대로 돌고, 그사이 쌓인 것과 로그인도 남는다. 옛 코드(`4331456a`)를 받아 이미지를 짓고 `api` 와 `web` 만 띄운다. 짓는 동안에는 지금 서버가 계속 돈다.

```bash
STACK=<Komodo 가 clone 한 디렉터리>        # .env 가 있는 자리
OVERRIDE=<File Paths 에 적은 override 파일의 절대 경로>

git clone https://github.com/jang2162/wirebound.git ~/wirebound-rollback
cd ~/wirebound-rollback && git checkout 4331456a

# 옛 코드는 옛 이름만 읽는다. 지금의 .env 에서 이름만 되돌려 적는다. 비밀번호가 들어 있어 나만 읽게 한다
(umask 077; sed -E 's/^WIREBOUND_(SESSION_|SEED_USER_|EXPORT_RENDER_|ASSET_|PASSWORD_SCRYPT_|DB_)/\1/' "$STACK/.env" > .env)

docker compose -p wirebound-prod -f compose.yaml -f "$OVERRIDE" up -d --no-deps --build api web
```

- 되돌려 적는 것은 `SESSION_COOKIE_NAME` 과 `SESSION_TTL_HOURS` 다. 다른 변수를 더 적어 두었으면 위 명령이 함께 바꾼다. Komodo 의 이름은 새 이름 그대로 둔다.
- `--no-deps` 를 빼면 옛 `migrate` 가 돌아 실패한다.
- 다시 0.2.0 으로 올 때는 Deploy 하면 된다. 그 뒤 `~/wirebound-rollback` 을 지운다. `.env` 에 비밀번호가 있다.

### 백업에서 되돌리기

DB 가 망가졌을 때만 쓴다. **백업 뒤에 쌓인 것은 모두 잃는다.** 위의 되돌리기를 먼저 해서 옛 서버를 띄운 뒤, 같은 디렉터리에서 한다.

```bash
C=(docker compose -p wirebound-prod -f compose.yaml -f "$OVERRIDE")
"${C[@]}" stop web api
"${C[@]}" exec -T postgres dropdb -U wirebound --force wirebound
"${C[@]}" exec -T postgres createdb -U wirebound wirebound
docker run --rm -v wirebound-prod_backups:/backups:ro postgres:16-alpine cat /backups/before-0.2.0.dump |
  "${C[@]}" exec -T postgres pg_restore -U wirebound -d wirebound --exit-on-error
"${C[@]}" up -d --no-deps --no-build api web
```

복원한 뒤 쓰다가 다시 0.2.0 으로 올리려면 먼저 옛 백업의 이름을 바꾼다. 파일이 있으면 새로 뜨지 않는다.

```bash
docker run --rm -v wirebound-prod_backups:/backups postgres:16-alpine mv /backups/before-0.2.0.dump /backups/before-0.2.0-first.dump
```

## 연습한 것과 안 한 것

2026-12-25 에 한 기계(linux/arm64)에서 `4331456a` 의 compose 로 띄운 표본으로 해 봤다. 옛 이름이 남은 채 배포하기, 한 번에 올리기, 백업을 새 DB 에 복원하기, 다시 `up` 하기, 옛 코드를 받아 되돌리기, 백업에서 되돌리기, 다시 올리기, 디스크가 모자란 백업, 새 설치다. 걸음마다 표 25개의 행 수와 내용을 옛 스키마의 열로 견줬고 같았다. 로그인을 확인하느라 바뀐 마지막 접속 시각만 달랐다.

운영 서버, Komodo, 서버의 실제 override 파일, 운영 데이터의 크기에서는 해 보지 않았다.

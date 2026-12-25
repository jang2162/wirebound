# 0.2.0 의 서버를 0.3.0 으로 업데이트하기

0.2.0 으로 쓰던 서버를 0.3.0 으로 업데이트하고, 필요하면 되돌리는 절차다. 업데이트가 끝나면 이 문서를 삭제한다. 실행하는 법과 변수의 뜻은 [Docker 로 배포하기](../guides/deploy-docker.md)에 있다.

0.3.0 은 DB 의 제약을 조직으로 시작하게 바꾸고 행 수준 보안을 켠다. 화면과 API 는 그대로다. **0.2.0 을 며칠 문제없이 쓴 뒤에 업데이트한다. 그 전에는 두 번째 조직을 만들지 않는다.**

## 업데이트하기 전에

**환경 변수와 Komodo 의 설정, 서버의 override 파일은 변경할 것이 없다.** 볼 것은 디스크 하나다. 백업이 DB 크기만큼 공간을 쓴다. 0.2.0 으로 업데이트할 때 만든 `before-0.2.0.dump` 도 아직 남아 있다. 모자라면 그것을 먼저 다른 곳으로 옮기거나 삭제한다([「업데이트 전 백업」](../guides/deploy-docker.md#업데이트-전-백업)). 0.1.2 로 돌아갈 길은 그 파일뿐이다.

## 배포 (봇, Komodo)

1. Deploy 한다. `backup`, `migrate`, `grant`, `api`, `web` 의 순서로 돈다. 이미지를 빌드하고 나면 이전 `api` 가 내려가고, 그때부터 화면이 끊긴다. 연습에서는 약 5초였다. 데이터가 많으면 백업하고 외래 키를 다시 확인하는 만큼 더 걸린다.
2. 로그를 본다.

   | 서비스 | 정상 |
   | --- | --- |
   | `backup` | `백업했습니다: /backups/before-0.3.0.dump (…바이트)` 뒤에 종료 0 |
   | `migrate` | `✓ Up 0041-tenant-rls` 뒤에 종료 0 |
   | `grant` | 종료 0 |
   | `api` | healthy. `/ready` 까지 본 것이다 |

   앞의 셋이 끝난 것(Exited 0)으로 보이는 것은 정상이다.
3. 실패하면 이렇게 한다. DB 는 모두 그대로이고 `api` 와 `web` 은 내려가 있다.

   | 어디서 | 할 일 |
   | --- | --- |
   | `backup` 의 `No space left on device` | 주인이 디스크를 비우고 다시 Deploy 한다. 덜 만든 파일은 스스로 삭제한다 |
   | `migrate` 의 `lock timeout` | 다시 Deploy 한다 |
   | 다른 오류 | 주인에게 로그를 보내고, 주인이 아래 「되돌리기」 를 한다 |

## 배포한 뒤 (사람)

- 이미 로그인해 둔 브라우저가 그대로 열린다.
- 오래된 페이지를 열고, 하나를 수정하고, 다른 브라우저에 바로 보이는지 본다.
- 개인 모듈과 이미지가 그대로 있는지 보고, 이미지가 든 프로젝트를 PPTX 로 내보낸다.
- 새 프로젝트를 하나 만들어 테마가 적용되는지 본다.

## 되돌리기 (주인, 서버)

**이전 코드로 그냥 다시 Deploy 하면 되돌아가지 않는다.** 이전 `migrate` 가 모르는 기록이 있다며 실패하고 `api` 가 뜨지 않는다. 그래서 봇은 되돌릴 수 없다.

DB 는 그대로 둔다. 0.2.0 의 서버는 이 스키마에서 그대로 돌고, 그사이 쌓인 것과 로그인도 남는다. 빌드하는 동안에는 현재 서버가 계속 돈다.

```bash
STACK=<Komodo 가 clone 한 디렉터리>        # .env 가 있는 위치
OVERRIDE=<File Paths 에 적은 override 파일의 절대 경로>

git clone https://github.com/jang2162/wirebound.git ~/wirebound-rollback
cd ~/wirebound-rollback && git checkout v0.2.0
(umask 077; cp "$STACK/.env" .env)         # 비밀번호가 들어 있어 나만 읽게 한다

C=(docker compose -p wirebound-prod -f compose.yaml -f "$OVERRIDE")
"${C[@]}" build migrate web
"${C[@]}" up -d --no-deps --no-build api web
```

- **`build migrate` 를 빼면 되돌아가지 않는다.** api 의 이미지는 `migrate` 서비스가 빌드한다. `up --build api web` 은 `web` 만 다시 빌드하고, `api` 는 0.3.0 의 이미지로 뜬다.
- `--no-deps` 를 빼면 이전 `migrate` 가 돌아 실패한다.
- 다시 0.3.0 으로 올 때는 Deploy 하면 된다. 그 뒤 `~/wirebound-rollback` 을 삭제한다.

**0.1.2 로는 이렇게 돌아가지 못한다.** 0.1.2 는 조직을 적지 않아 저장이 모두 실패한다. 아래처럼 `before-0.2.0.dump` 를 복원해야 하고, 그 뒤에 쌓인 것은 모두 잃는다.

### 백업에서 되돌리기

DB 가 망가졌을 때만 쓴다. **백업 뒤에 쌓인 것은 모두 잃는다.** 위의 되돌리기를 먼저 해서 이전 서버를 실행한 뒤, 같은 디렉터리에서 한다.

```bash
"${C[@]}" stop web api
"${C[@]}" exec -T postgres dropdb -U wirebound --force wirebound
"${C[@]}" exec -T postgres createdb -U wirebound wirebound
docker run --rm -v wirebound-prod_backups:/backups:ro postgres:16-alpine cat /backups/before-0.3.0.dump |
  "${C[@]}" exec -T postgres pg_restore -U wirebound -d wirebound --exit-on-error
"${C[@]}" up -d --no-deps --no-build api web
```

복원한 뒤 쓰다가 다시 0.3.0 으로 업데이트하려면 먼저 이전 백업의 이름을 바꾼다. 파일이 있으면 새로 만들지 않는다.

```bash
docker run --rm -v wirebound-prod_backups:/backups postgres:16-alpine mv /backups/before-0.3.0.dump /backups/before-0.3.0-first.dump
```

## 연습한 것과 안 한 것

2026-12-25 에 한 기계(linux/arm64)에서 `v0.2.0` 의 compose 로 실행한 표본으로 해 봤다. 위의 명령을 적힌 그대로 썼다. 업데이트하기, 백업을 새 DB 에 복원하기, 이전 코드를 받아 되돌리기, 다시 업데이트하기, 백업에서 되돌리기다. 0.1.2 의 표본에서 바로 업데이트하기, 다시 `up` 하기, 새 설치도 봤다. 걸음마다 표 25개의 행 수와 내용을 `org_id` 를 빼고 비교했고 같았다. 앞서 한 로그인도 이어졌다.

페이지 6천 장, 리비전 24만 개(79 MB)의 DB 에서 `migrate` 는 1.5초였다.

운영 서버, Komodo, 서버의 실제 override 파일, 운영 데이터에서는 해 보지 않았다. 디스크가 모자란 백업은 0.2.0 때 확인했고 다시 하지 않았다.

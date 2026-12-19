# api 케이스 — 목 · 겹침 · 교착을 재는 법

`apps/api/test` 의 케이스를 쓰거나 고치고, 요청이 겹치는 판 · 잠금 · 교착을 잴 때 지킬 것이다.

## 목 · 계측은 불린 수를 값으로 확인하고, 재는 요청이 잴 대상을 건드리지 않게 한다

- 목 팩토리 · 감싼 함수가 **한 번도 안 불려도** 테스트는 오류 없이 돈다 — 그 목이 세는 수는 초기값에 머물러 «0 건»이 통과로 읽힌다. 재는 요청(폴링 · 헬스 체크 · 탐침)이 잴 대상과 연결 · 캐시 · 잠금을 나눠 쓰면 잴 현상을 스스로 없앤다.
- **Why:** api 프로젝트의 `setupFiles` 가 앱 모듈 그래프를 테스트 파일보다 먼저 적재하므로 테스트 파일의 `vi.mock` 은 이미 적재된 모듈에 닿지 않는다 — 잠금 경주의 «정확 표지 0»이 그렇게 나왔다. keep-alive 로 남은 연결이 `close()` 를 붙잡는 현상은 폴링이 같은 연결을 재사용하자 닫는 중인 서버가 그 연결을 끊어 사라졌다.
- **How to apply:** api 테스트에서 모듈 목이 필요하면 `vi.resetModules()` 뒤 `helpers` 를 동적으로 다시 적재한다(지금 그 꼴을 쓰는 파일은 없다 — 옛 예는 `git show 74528d6b:apps/api/test/theme-choose-gone.test.ts` 의 `vi.resetModules()` · `await import('./helpers')`. 그 꼴로 받은 `signup` 을 픽스처로 세는 자는 `apps/api/test/user-creation-census.test.ts`).
  - 목 · 계측을 쓴 값은 **호출 수를 함께 적고**, 계측이 가르는지 **없애야 할 것을 되살린 변조**로 한 번 센다(0 이 아니게 나와야 한다).
  - 세는 자에는 «재는 동안 0 이면 죽는» 카나리아를 둔다 — 세는 도구가 없는 기계에서 자가 0 과 0 을 견주게 된다(`ps` 가 없는 `node:22-slim` 에서 프로세스 수가 늘 0 이라 수명 케이스가 초록이었다).
  - 탐침은 잴 대상과 **다른 연결 · 다른 세션**으로 보낸다.
  - 스크래치 탐침이 체크아웃의 패키지를 직접 부르면(`kysely` 등) 맨 이름 `import` 는 스크래치에서 안 풀린다 — 체크아웃의 `apps/api/node_modules/<패키지>` 절대 경로로 동적 `import` 한다. 실브라우저 · 렌더러 탐침도 같다 — `fflate` 는 `apps/web/node_modules/fflate/esm/index.mjs`, `@testing-library/react` 는 `packages/renderer/node_modules/@testing-library/react` 의 절대 경로로 싣고, 스크래치 `.tsx` 의 JSX 는 `react/jsx-dev-runtime` 을 못 찾아 수집에서 죽으니 `.ts` 로 두고 `createElement` 로 지은 요소를 넘긴다.
- **스크래치 탐침을 테스트 글롭에 안 넣고 api 하네스로 돌리려면** 스크래치에 vitest 설정을 두고 `root` 를 체크아웃, `test.dir` 을 스크래치로, `globalSetup` · `setupFiles` 를 api 프로젝트의 것으로 준다(`resolve.alias` 는 루트 설정에서 읽어 싣는다) — 전량 게이트가 도는 중에도 그 실행이 탐침을 줍지 않는다.
  - 하네스 없이 제 DB 를 만드는 스크래치 탐침은 테스트 DB 주소를 `.env` 글자로 읽지 말고 `apps/api/test/test-database-url.ts` 의 `resolveTestDatabaseUrl({ shellEnv: process.env, fileEnv: readApiEnvFile() })` 로 짓는다 — 워크트리의 `.env` 에는 `TEST_DATABASE_URL` 줄이 없을 수 있다(`POSTGRES_PORT` 에서 짓는다).
  - 실브라우저 탐침(`editor-stack`)도 같다 — 스크래치 설정의 `root` 를 체크아웃으로 두고 루트 설정의 `build` 프로젝트에서 `esbuild` · `resolve` 를 실으며(`vitest.browser.config.ts` 와 같은 꼴), `editor-stack` 은 체크아웃의 절대 경로로 `import` 한다. 가장 짧은 꼴은 `import base from '<체크아웃>/vitest.browser.config.ts'` 뒤 `defineConfig({ ...base, root: '<체크아웃>', test: { ...base.test, dir: '<스크래치>', include: ['**/*.probe.ts'], exclude: ['**/node_modules/**'], maxWorkers: 1 } })` 다.
- **`editor-stack` 의 사용자는 인스턴스 관리자가 아니다** — 관리자 API(`/admin/*` — 초대 · 재설정 링크)로 판을 짓는 탐침은 `apps/web/build-test/theme-fixtures.ts` 의 `makeAdmin(stack, user)` 를 `login` 전에 부른다. 안 부르면 403 이 오류 없이 픽스처의 `token` 을 `undefined` 로 두고 탐침이 칸을 기다리다 시간 초과로 죽는다. 고치기 전 사본에 돌릴 때는 그 경로를 사본으로 바꾼 사본 파일을 쓴다. 고치기 **전** 값이 예상과 다르면 먼저 재는 자가 대상을 건드리는지 본다.
- **호출자를 스택으로 세는 계측은 `Error.stackTraceLimit` 를 올리고 센다**(기본 10 이 테스트 프레임을 자른다) — 서버 요청 안처럼 스택에 테스트 프레임이 안 남는 자리는 값(노드 id)으로 가르고, «프레임 없음» 이 남으면 그 수를 함께 적는다.

## 하네스

- **api 케이스의 `inject` 를 감싸는 도우미는 `payload` 를 `unknown` 으로 받지 않는다** — `inject` 오버로드 셋 어디에도 안 맞아 호출부의 `.statusCode` · `.json()` 이 전부 타입 오류인데, vitest 는 타입을 안 보아 케이스는 초록이다(`apps/api/test/snapshots.test.ts` 머리말). `Record<string, unknown>` 으로 받고, 공용 도우미를 세운 커밋에서 `pnpm typecheck` 를 한 번 돈다.
- **`withApi` 는 케이스 전체가 한 트랜잭션이라 `now()` 가 문장마다 같다** — 쓰기가 고치는 시각(`updated_at` 등)을 «앞보다 늦다» 로 재는 단언은 늘 거짓이라, 그 케이스는 `withRealApi` + `resetRealData` 로 세운다(`apps/api/test/project-list-fields.test.ts` 머리말). 목록의 **차례**를 단언하는 케이스도 같다 — `created_at` 으로 정렬하는 목록은 롤백 하네스에서 둘째 열쇠(`id` · 무작위 uuid)가 차례를 정해 만든 차례가 아니다. 둘째 열쇠가 없으면 차례가 질의 계획에 달려 전량에서만 흔들린다. 기대값을 그 정렬 열쇠로 늘어놓아 짓거나(`apps/api/test/rv-ws-project-list.test.ts` 의 `byId`) 행을 직접 넣어 차례를 세운다(`apps/api/test/project-list-order.test.ts`).
- **Fastify `inject` 는 요청 경로의 점 구간(`..` · `./` · `%2e`)을 라우팅 전에 WHATWG 규칙으로 풀어 서버가 받지 않는다** — 경로 우회를 재는 케이스는 `withRealApi` 위 원시 `node:http` 요청으로 보내고, 같은 길로 정확한 이름이 200 인 카나리아를 함께 둔다(`apps/api/test/theme-packages-read.test.ts`).
- **스킬 문서의 예를 케이스가 표지로 읽을 때 새 묶음은 새 표지 이름을 쓴다** — `apps/api/test/view-states-skill.test.ts` 가 `wirebound:example` 표지의 예 목록을 글자로 견주어, 같은 표지로 예를 더하면 그 케이스가 죽는다(레이아웃 예는 `wirebound:layout-example` — `apps/api/test/page-layout-skill.test.ts`).
- **`withRealApi` 케이스는 `beforeEach/afterEach(resetRealData)` 를 둔다** — 안 두면 같은 실행의 `withApi` 파일의 `signup` 이 `already-exists` 로 죽는다. 청소는 글자 그대로 `beforeEach(resetRealData)` · `afterEach(resetRealData)` 로 건다 — 인구조사(`apps/api/test/real-api-harness.test.ts`)가 그 글자를 센다. `withProxiedRealApi` 파일의 `afterEach(async () => …)` 꼴을 베끼면 `withRealApi` 를 쓰는 순간 전량에서 빨강이다.

## 시간 · 시계

- `setInterval` 은 **다음에 불릴 때** 간격을 적는다.
- **Why:** 일의 **맨 끝**에 선 멈춤은 `clearInterval` 이 먼저 와서 적히지 않는다 — 그 자리를 멈추게 하는 변조가 살아남는다.
- **How to apply:** 재는 구간이 끝나는 자리에서 마지막 간격을 한 번 더 재서 최댓값에 넣는다.
- **가짜 시계로 재는 코드는 시계를 부를 때마다 찾게 둔다** — 기본 인자 `now = Date.now` 는 만든 순간의 진짜 함수를 쥐어, 앱을 세운 뒤 건 `vi.useFakeTimers({ toFake: ['Date'] })` 를 못 본다. `() => Date.now()` 로 둔다(`apps/api/src/auth/login-limit.ts` 의 `createLoginLimiter`).
- **일마다 따로 서는 시계(쉬는 시간 · 만료)를 재는 케이스는 일 여럿이 같은 때 끝난다고 기대지 않는다** — 붐빌 때 두 일의 끝이 그 시간보다 벌어져 앞 것이 먼저 만료된다. 그 시계만 가짜로 둔다 — `toFake` 에 `setImmediate` 를 넣지 않는다(일 경로의 양보가 그것이면 안 풀린다 · `apps/api/test/export-worker.test.ts` «쉬는 워커»).
- **목록의 수로 «끝냈다»를 재면 목록에서 빼고 안 끝내는 변조가 산다** — 끝내는 호출을 함께 센다.

## 신호 · 프레임

- **«줄을 안 선다» 를 재는 케이스는 줄 섰는지의 값을 먼저 읽고, 붙잡은 쪽을 놓은 뒤에 답을 기다린다** — 놓기 전에 답을 기다리면 줄을 서게 만든 변조가 값(`'queued'`)이 아니라 시간 초과로 죽는다(`apps/api/test/rv-ac-deactivate-inflight.test.ts` 의 `settledOrQueued`). `pg_stat_activity` 로 다른 연결을 기다릴 때는 `pid <> pg_backend_pid()` 를 걸고, 트리거 · 함수 안의 잠은 `query` 글자가 아니라 `wait_event = 'PgSleep'` 으로 본다(`query` 는 최상위 문장이고 자기 조회문에 걸려 늘 1 을 센다). «읽은 값으로 뒤에 행동하는» 창을 넓힐 때는 그 질의의 **응답 바이트만** 늦춘다 — 잠금으로 읽기를 막으면 스냅숏이 대기 뒤에 잡혀 창이 사라진다. COMMIT 만 느리게 하려면 `DEFERRABLE INITIALLY DEFERRED` 제약 트리거에서 `pg_sleep` 을 부른다.
- **이벤트로 풀리는 상태를 잴 때는 판을 세우기 전에 앞 동작의 이벤트까지 받는다** — 결과가 보이는 것(파일의 글자 · 응답 본문)은 그 동작의 콜백이 돈 것이 아니다. 늦게 온 앞 이벤트가 재려던 장치 대신 상태를 풀면 그 장치를 뗀 변조에도 초록이다(`apps/api/test/log-destination.test.ts` 의 «공간이 차면»).
- **`WsProbe.waitForCount` 처럼 프레임이 N 개까지 안 찼다고 던지는 기다림으로 «신호가 안 간다» 를 재지 않는다** — 그 신호를 끈 변조가 값이 아니라 시간 초과로 죽는다. 커밋 같은 앞선 사건은 DB 값으로 기다리고, 프레임 목록은 던지지 않는 짧은 기다림 뒤 `toEqual` 로 견준다(`apps/api/test/late-commit-stale.test.ts` 의 `expectStale`).
- **`WsProbe.quiet()` 는 부른 뒤에 온 프레임만 낸다** — 방송은 응답을 안 기다려 응답보다 먼저 닿을 수 있다. 걸음 **앞에** `received.length` 를 적어 두고 창 뒤에 그 뒤를 센다(`apps/api/test/comments-changed.test.ts` 의 `mark`).
- **비멤버의 요청은 가드에서 끝나 재확인까지 못 간다** — 멤버십이 바뀌는 순간의 겹침은 가드의 멤버 조회(잠그지 않는 판) 앞에 세운다(`apps/api/test/guard-in-lock.test.ts` 의 `GUARD_MEMBERSHIP`).
- **늦은 커밋 지켜보기의 꼬리를 붙잡을 때는 `holdQuery` 가 아니라 `swallowQueries('pg_xact_status(x)')` 다** — 지켜보기는 한 번 묻기에 1s 한도를 두고 연결째 버린 뒤 다시 묻는다. 붙잡기는 첫 묻기 하나만 잡아 꼬리가 1.5s 안에 나간다. 그 조각은 요청 안의 확인(`pg_xact_status($1::xid8)`)에 안 맞아 503 은 그대로 난다(`apps/api/test/late-commit-stale.test.ts` 의 `LATE_PROBE`).

## 디스크 · 로그

- **가득 찬 디스크를 `/dev/full` 로 흉내 내지 않는다** — `/dev/full` 은 0 바이트 쓰기도 ENOSPC 로 거절하지만 가득 찬 파일시스템은 0 바이트를 받고 1 바이트만 거절한다. 0 바이트로 살아 있는지 확인하는 코드는 두 판에서 다른 길로 간다(되풀이 멈춤은 tmpfs 로만 선다). tmpfs 판은 `apps/api/build-test/log-destination-full-disk.test.ts` 가 잰다(자식을 한 파일로 묶어 `docker cp` — 이미지는 받지 않고, 없으면 건너뛴다).
- **pino 로그에서 값을 가리는 장치는 칸마다 센다** — 요청은 `req`, 오류는 `err`, 문장은 `msg` 시리얼라이저다. 문장 칸을 `hooks.logMethod` 로 덮지 않는다 — pino 가 문장 없이 오류만 실은 줄(`log.warn({ err })`)에 옮겨 적는 오류 문장은 메서드 인자가 아니라 그 훅을 지난다. `msg` 시리얼라이저는 `%s` 를 채운 뒤의 글자와 그 옮긴 문장을 다 받는다(`apps/api/src/http/log-mask.ts` 머리말). 스크래치 디렉터리의 vitest 설정 · 탐침이 `vitest` 를 맨 이름으로 못 찾아 `ERR_MODULE_NOT_FOUND` 로 죽으면 스크래치에 체크아웃의 `node_modules` 심링크(`ln -sfn <체크아웃>/node_modules <스크래치>/node_modules`)를 둔다.

## 겹친 판 세우기

- **경주를 재는 케이스는 두 요청이 겹친 판만 센다.** `Promise.all` 로 던지기만 하면 붐빌 때 앞 요청이 커밋한 뒤 뒤 요청이 읽어 옳은 결과가 빨강이 된다. 테스트 트랜잭션으로 행을 쥐고, 쥔 백엔드의 pid 에서 `pg_blocking_pids` 를 사슬로 따라가 두 요청이 그 행에 줄 선 것을 본 뒤 놓는다(`withPageRowHeld`) — 줄이 안 서면 던진다. DB 전체의 못 받은 잠금을 세면 다른 행의 대기자까지 줄로 읽고, 사슬을 끊으면 첫 요청 뒤에 선 둘째를 못 센다. 흔들림을 재현하려면 기계가 아니라 **DB 컨테이너**를 붐비게 하되 **자기 컨테이너를 묶는다**(`docker update --cpus <n> <자기 컨테이너>` — 도커 VM 의 CPU 는 모든 워크트리 · 사용자 컨테이너가 나눠 쓴다. 되돌릴 때 `--cpus 0` 은 제한을 안 푼다 — VM 의 CPU 수를 준다).
- **인증이 요청마다 고치는 행(세션 `last_seen_at` · 토큰 `last_used_at`)은 문으로 쓰지 않는다** — 그 행을 쥐면 요청이 인증에서 서서 재려던 자리까지 안 간다. 트랜잭션 안의 한 질의 앞에서 세우려면 `apps/api/test/pg-fault-proxy.ts` 의 `holdQuery`(질의 글자로 붙잡고 푼다)를 쓴다.
- **재확인 자리의 순서를 재는 케이스는 요청을 먼저 쏘아 그 재확인 질의에 세운 뒤 상대를 쏜다** — 상대가 자격 행을 먼저 쥐면 요청은 인증에서 선다(`apps/api/test/guard-in-lock.test.ts` 의 `roleChangeAgainst`). 끝의 상태 코드가 가드의 것(404)인지 재확인의 것(401 · 403)인지로 닿았는지 가른다.
- **겹침의 문은 재려는 장치 앞의 다른 잠금(그 요청이 먼저 지나는 행)으로 세운다** — 재려는 장치(한도 자물쇠)를 문으로 쓰면 그 장치를 뗀 변조가 값이 아니라 판 카나리아(«줄 서지 않았다»)로 죽는다. 문을 놓은 뒤 둘이 함께 읽는 창은 그 쓰기의 커밋을 늦춰(`DEFERRABLE INITIALLY DEFERRED` 제약 트리거의 `pg_sleep`) 넓힌다(`apps/api/test/assets-race.test.ts`).
- **경주 창이 도구 안에 있으면 지연을 창 밖으로 크게 두거나 도구의 메서드를 감싸 창 안에 끼운다** — 몇 ms 지연으로 재현한 판은 같은 소스에서 통과와 거절이 섞여 자가 못 된다(`apps/api/build-test/screen-chromium.test.ts` 「잰 크기와 찍는 크기」 — `Page.prototype.screenshot` 을 감싸 잰 직후에 키움).
- **캡처 전에 크기를 재는 가드는 캡처가 크기를 다시 정하는 도구와 같은 상태에서 잰다** — 그 사이에 자라는 것은 페이지가 스스로 시작한 움직임(시트를 뒤에 얹으면 모든 값이 전이로 들어온다)과 늦은 글꼴이다. 잰 크기로 묶어 찍고, 찍은 뒤 다시 재서 커졌으면 실패로 낸다(묶기만 하면 위쪽만 잘린 그림이 «멀쩡한 한 장»으로 나간다).
- **두 사람의 겹침을 세울 때 한 사람이 조상(상태 영역 등)을 고른 채 남이 그 안을 고치는 판은 겹치지 않는다** — 고른 것의 잠금이 서브트리를 쥐어 남의 편집이 그 잠금이 풀릴 때까지(29.3s) 기다린다. 열어 둔 확인 상자 아래의 문서 변경은 같은 사람의 다른 탭(REST)으로 세운다.

## 교착

- **교착을 잴 때는 누가 먼저 잡느냐를 뒤집은 판과 옛 판을 함께 세운다.** `ORDER BY` 없는 `FOR UPDATE` 는 행을 넣은 순서로 잡으므로 역할(먼저 만든 사람 · 나중 사람)을 한 방향으로만 세운 경주는 고리를 못 만들고 0 을 낸다 — 0 은 «고리 없음»이 아니라 «그 순서만 쟀다»다. 교착을 새 장치의 탓으로 적기 전에 **같은 경주를 그 장치를 뗀 판으로 한 번 더** 돌리고 장치와 무관한 대조군(owner 대신 editor 등)을 세운다 — 대조군의 수가 옛 · 새 같으면 고리는 원래 있던 것이다. 테스트 트랜잭션으로 행을 쥐는 결정론 판은 재려는 잠금 말고 다른 잠금까지 멈춰 세워 옛 판에서도 고리를 만들 수 있다 — 그 판의 대조군이 죽으면 판정에 쓰지 않는다. 대조군은 교착 수만이 아니라 **«줄에 섰는가»** 도 함께 적는다 — 새 장치를 뗀 판에서 줄이 안 서면 그 판이 장치에 닿았다는 증거이고, 둘 다 서거나 둘 다 안 서면 그 판은 장치를 안 쟀다.
- **고리가 셋 이상이면 하나를 붙잡고 나머지를 하나씩 보낸 판은 «정렬된 차례가 고리를 막는다» 를 못 잰다** — 뒤 요청이 앞 요청 뒤에 줄 서 첫 행을 함께 쥐지 못한다(`apps/api/test/pg-fault-proxy.ts` 의 붙잡기 칸이 하나다). 정렬을 떼는 변조가 사는지 한 번 돌려 적고, 살면 그 성질은 «못 잰 것» 으로 보고에 넘긴다.

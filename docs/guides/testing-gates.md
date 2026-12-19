# 게이트와 긴 실행 — 돌리고 멈추고 읽는 법

트랙 게이트 · 전량 시험 · 긴 배경 실행을 띄우거나 그 결과를 읽을 때 지킬 것이다. 무엇을 돌리는지의 표는 [development.md](development.md) 「트랙 게이트 — 건드린 영역만 돌린다」 가 갖는다.

## 띄우기 전 — 런타임과 부하

- **게이트 · 변조 스크립트는 판의 런타임을 스스로 증명한다.** `cd` 뒤 `eval "$(mise env -s zsh)"` 를 두고 첫 줄에 `node -v` 를 상태 파일에 적는다 — 런타임이 다른 판은 결과와 무관하게 버린다. 신뢰 안 된 워크트리는 `mise` 가 설정을 거절해 PATH 의 다른 Node 가 잡히고(세팅 자체는 `worktrees.md` 「생성 직후 세팅」 의 `mise trust && mise install`), Node 22 에서는 jsdom `Blob` 판정 넷(`apps/web/test/api/http-client.test.ts` · `theme-client.test.ts`)이 빨강이다. 판의 Node 를 안 적은 판은 뒤에서 못 가른다. **워커가 시작할 때 재는 `node -v` 도 같다** — 에이전트 셸은 `mise` 활성화를 안 거칠 수 있어 맨 셸의 다른 Node(v26)가 잡힌 판이 있었다. 명령마다 `eval "$(mise env -s zsh)"` 를 앞에 두고 그 뒤에 잰다.
- **변이마다 전량을 돌리게 하지 않는다 — 그 변이가 겨누는 파일만 돌리고, 전량은 변이 집합 전체에 한 번.** 변이 N 종마다 web 전량을 돌리면 기계가 포화되고, 붐빔은 **타임아웃으로 죽는 거짓 빨강**까지 만든다. `vitest related` 는 대안이 못 된다 — 모듈 그래프가 촘촘해 web 파일의 절반가량을 고른다(다시 재는 법: `pnpm vitest related <파일> --run --reporter=json` 의 파일 수). 루트 `maxWorkers: '50%'` 는 **한 실행의 몫만** 묶으므로 워커 여럿이 동시에 전량을 돌리면 그 수만큼 다시 쌓인다 — 그런 라운드면 브리프에 `--maxWorkers=25%` 를 적는다.
- **전량 게이트는 한 기계에서 동시에 둘까지만 띄운다**(영역 게이트는 셈에 안 든다 — 표는 `docs/guides/development.md` 「트랙 게이트」).
- **띄우기 전과 끝난 뒤 `uptime` 의 load 를 상태 파일에 적는다** — 코어 수의 세 배를 넘으면 띄우지 않고 기다린다(다른 저장소의 부하 시험 · 빌드도 같은 기계를 쓴다).
  - web 프로젝트 하나(`pnpm vitest run --project web`)도 같다 — 영역 게이트라 전량 슬롯에는 안 들지만, load 가 높으면 같은 파일이 한 일꾼 · 긴 한도로는 초록인데 시간 한도(`STACK_TRACE_ERROR`)로 죽는다. 혼자 다시 돌린 판도 load 가 높으면 기본 한도(web 프로젝트는 vitest 기본 5s)에 또 걸린다 — 그때는 `--testTimeout=30000` 으로 한 번 더 돌려 케이스 시간을 적고, 그 시간이 한도의 몇 분의 일인지로 «부하» 와 «느려진 코드» 를 가른다.
  - 끝난 판의 파일 수를 프로젝트마다 기준선과 견주고, 한 프로젝트가 통째로 빠졌으면 그 판은 «안 잰 것» 이다 — unit · web 일꾼 하나의 RPC 시간 초과(`Timeout calling "onTaskUpdate"`)가 forks 풀을 끊어 `singleFork` 인 api 는 시작도 안 한다(로그의 `|api|` 줄 0 · 끝 줄은 «Errors N» 뿐).
  - `pnpm test:build:serial` 도 같은 시간 초과로 첫 파일 뒤에 멈춘다 — 종료 1 · 실패 케이스 0 · `Errors 1` 로 끝나 실패 목록만 보면 «실패 없음» 이다. 파일 수를 기준선과 견주고, 모자라면 그 판은 안 잰 것이라 load 가 내려간 뒤 다시 돈다.
  - 끝 줄의 `Test Files` 에서 통과 + 실패가 괄호 안 분모보다 적고 `Errors N` 이 붙으면 그 차이만큼의 파일은 안 돈 것이다 — 실행 중에 vitest 임시 SSR 파일이 사라진 `ENOENT … /ssr/…` 도 그 꼴이다(실패 셋만 보면 «셋이 빨강» 으로 읽힌다). 그 판의 실패를 결함으로 세지 말고 그 갈래를 다시 돈다.
  - 끊긴 판에서 «남은 파일» 만 골라 다시 돌릴 때는 그 판의 json 이 아니라 그 프로젝트의 include 글롭(`vitest.config.ts`)에 맞는 `git ls-files` 로 목록을 짓는다 — 끊긴 판의 json 은 모은 파일 일부만 실어, 그것으로 지은 «나머지» 에서 파일이 경고 없이 빠진다.
  - `pnpm test:build:serial`(`test:build` 의 첫째 갈래)은 build 프로젝트가 파일을 차례로 돌리므로(`vitest.config.ts` — 파일마다 `packages/*` 를 재빌드해 나란히 돌면 서로의 dist 를 지운다) 워커 수를 안 적어도 된다. 둘째 갈래 `pnpm test:browser` 는 파일 병렬 워커 3 이 기본이고 `--maxWorkers` 로 덮는다.

## 함께 돌리면 안 되는 것

- **한 워크트리 안에서 api 를 도는 vitest 는 한 번에 하나다** — 실행마다 global-setup 이 테스트 DB 의 마이그레이션을 내렸다 올려, 겹친 실행은 `relation "users" does not exist` 로 죽는다. 배경 탐침을 띄운 채 케이스를 돌리지 않는다.
- **부하판은 api 를 뺀 프로젝트로 겹친다**(`pnpm vitest run --project unit --project web …`) — `pnpm test` 셋을 겹치면 한 워크트리의 테스트 DB 를 셋이 내렸다 올려 api 가 깨진다.
- **전량 게이트가 도는 동안 탐침 파일을 테스트 글롭 안에 두지 않는다** — 수집이 끝나기 전이면 그 실행이 주워 가 수가 틀린다. 탐침은 스크래치패드에 쓰고 게이트가 끝난 뒤 들여놓는다. 탐침의 로그로 값을 읽는 변이는 `--reporter=default --reporter=json --outputFile.json=<경로>` 로 둘을 함께 준다 — json 만 주면 `console.log` 가 사라져 값 없는 초록이 된다. 변조가 죽인 칸을 보고에 옮길 때도 둘을 함께 준다 — json 보고서의 `failureMessages` 는 첫 줄만 실어 어느 칸이 바뀌었는지가 안 남는다.
- **`pnpm test` 가 도는 동안 같은 기계에서 `editor-stack` 탐침(Chrome · vite · api 를 띄운다)을 겹치지 않는다** — 겹친 판에서 `edit-lost-commit` «503 이 한도 안에 난다»가 빨강이었다. 겹쳤으면 그것을 보고에 적고 전량을 다시 돈다.
- **실브라우저 전량이 도는 동안 `apps/web/src` 를 고치지 않는다** — vite dev 가 뒤에 도는 파일에 고친 소스를 내줘 섞인 판이 된다.

## 체인을 띄우고 멈추기 · 잠듦

- **긴 게이트는 `caffeinate -i` 아래에서 돌린다** — 배터리에서 덮개가 닫히면 기계가 잠들어 케이스가 시간 초과로 죽고, 그 판은 «실패»가 아니라 «안 잰 것»이다(`pmset -g log` 의 Sleep 줄로 가른다).
- **`caffeinate` 는 덮개를 닫은 잠듦(`Clamshell Sleep`)을 못 막는다** — 긴 게이트 · 변조 묶음이 끝나면 `pmset -g log | grep ' Sleep '` 의 시각을 실행 시각과 맞춰 보고, 겹친 판은 결과와 무관하게 다시 돌린다.
- **«잠듦 없음»도 그 시각을 맞춰 본 뒤에 적는다** — 확인 없이 적은 «잠듦 없음» 구간(376s → 3416s)에 덮개 · 열 비상 잠듦이 여섯 번 있었고, 그 판의 시간 초과 넷을 «부하»로 적었다. 변조 한 판의 시간이 다른 판의 몇 배면 먼저 잠듦을 본다.
- **게이트 체인은 스크립트 하나로 쓰고 `nohup nice -n 10 caffeinate -i <스크립트> & disown` 으로 띄운다** — `( … ) &` 로 띄우면 호출한 셸이 끝날 때 체인이 반쯤 죽은 채 남고, 다시 띄운 체인과 같은 테스트 DB 를 겹쳐 써 «데이터베이스와의 연결을 잃었습니다» 같은 거짓 빨강이 난다. 띄우기 전에 `ps` 로 같은 워크트리의 앞 체인이 없는지 세고, 상태 파일에 같은 줄이 두 번 쌓이면 체인이 둘이다.
- **멈출 때는 스크립트가 아니라 그 프로세스 그룹을 내린다**(띄울 때 `echo "$(ps -o pgid= -p $$ | tr -d ' ')" > <상태>` 로 **그룹 id** 를 적고 `kill -- -<pgid>` — `$$` 는 스크립트 셸의 pid 라, 띄운 셸이 만든 그룹의 id 와 다르다. 내린 뒤 `ps -eo pid,pgid,command | awk '$2==<pgid>'` 가 비었는지 본다) — 스크립트 셸만 내리면 돌던 갈래가 launchd 아래 고아로 남아 다음 판과 겹친다. 그룹째 내려도 vitest 일꾼이 그룹 밖(ppid 1)에 남는 판이 있다 — 내린 뒤 남았는지를 경로가 아니라 cwd 로 센다(`lsof -p <pid> -a -d cwd`).

## 빨강 · 빠진 판을 읽기

- **실브라우저 전량의 PPTX 판이 한꺼번에 «화면 그림 0» 으로 죽으면 먼저 Playwright 캐시를 본다** — api 의 화면 캡처는 `~/Library/Caches/ms-playwright/chromium_headless_shell-<판>` 을 띄우고, 그 캐시는 이 기계의 모든 저장소가 나눠 써 다른 일이 비울 수 있다. 실패 값은 단언의 수(0)가 아니라 `screenFailures` 의 «Executable doesn't exist» 에 있다 — 그 판은 결함이 아니라 안 잰 것이다. 다시 까는 것은 코디네이터 몫이다(`docs/guides/development.md` 「넣는 법」 — `node apps/api/node_modules/playwright-core/cli.js install chromium`).
- **`pnpm test:build` 에 vitest 인자를 붙이지 않는다** — 그 스크립트는 `pnpm test:build:serial; …; pnpm test:browser; …; exit $b` 라 덧붙인 인자(`--reporter` · `--outputFile.json`)가 마지막 `exit` 로 간다. json 보고가 필요하면 두 갈래(`test:build:serial` · `test:browser`)를 따로 부른다.
- **게이트가 시간 상한 케이스 하나(`ws-lock-cost` 의 max < 100ms 등)로 빨강이면** 그 파일을 혼자 세 번 돌려 값을 적고 게이트를 한 번 다시 돈다 — 두 판 다 보고에 적는다.
- **합친 판의 실브라우저 빨강이 혼자 돌린 판에서 초록이면 같은 파일 넷을 동시에 두 번 띄워 다시 센다** — 부하에서만 서는 판은 대개 한 트랙이 다른 트랙 케이스의 판(첫 렌더 · 조회 차례)을 바꾼 것이다. 동시 판에서 재현되면 부하로 적지 말고 기전을 결정론 판(조회를 `page.route` 로 늦춤)으로 세운다(혼자 3/3 초록 · 동시 3/8 빨강).
- **긴 트랙의 기준선 · 변조 결과는 잰 그 턴에 보고 파일(`docs/superpowers/plans/…-report.md`)로 옮긴다** — 스크래치패드는 `/private/tmp` 아래라 재부팅에 지워진다(기준선 json · 변조 표를 잃어 다시 재야 했다).

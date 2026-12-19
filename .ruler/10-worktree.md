# 워크트리 작업

공용 규칙(`base` 스택 「Git 과 워크트리」·「워커에게 일을 맡길 때」, `orca` 스택, `orca-worker` 스킬) 위에 wirebound 가 더하는 것이다. **코드 변경은 예외 없이 워크트리에서 한다** — `.ruler/base/override.md` 가 `base` 의 「코드 변경 작업의 기본값은 워크트리다」 를 그렇게 바꾼다.

두 줄 요약:

1. **메인 세션은 브랜치를 갈아타지 않는다.** `checkout`/`switch` 대신 워크트리를 만든다.
2. **메인 세션은 워크트리를 만들고, 그 안의 실제 작업은 Orca로 띄운 Claude 세션이 한다.** 메인 세션은 디스패치·판정·병합만 한다 — 여기서 "리뷰"는 리뷰어를 띄우는 것이지 메인 세션이 코드를 뜯어보는 것이 아니다.

## 최상위에서 허용되는 것

`base` 스택 「최상위 체크아웃에서는 브랜치를 갈아타지 않는다」 의 읽기 작업(`status`·`log`·`diff`·`show`·`fetch`)에 더해, 워크트리 관리(`worktree add`·`list`·`remove`)도 최상위에서 한다.

## 만들기 · 지우기 · 워커의 생사는 `docs/guides/worktrees.md` 를 먼저 읽는다

- **세팅은 워커를 띄우기 전에 메인 세션이 끝낸다** — 런타임 · `pnpm install` · `pnpm build` · 그 워크트리 몫의 `apps/api/.env`. 워크트리마다 자기 DB 컨테이너(`pnpm db up -d`)를 띄운다.
- **워크트리를 지우기 전에 그 컨테이너 · 볼륨과 dev 서버를 먼저 내린다.** 볼륨 이름은 확인하고 지운다 — 사용자의 설계서가 든 볼륨과 한 글자 다르다.
- **디스패치 기록이 `failed` 여도 그 에이전트는 살아 있을 수 있다.** `orca terminal list` 로 생존을 보기 전에 재개 워커를 띄우지 않는다.

## 워크트리 안의 작업은 Orca 세션이 한다

워크트리를 만들었으면 **그 워크트리에서 돌 Claude 세션을 Orca 로 띄운다.** 병렬 작업일 때만이 아니라 **워크트리를 쓰는 모든 작업**이 그렇다 — 백그라운드 서브에이전트(Agent 도구)보다 Orca 터미널 워커가 우선이다. 판단 지점과 절차는 `orca-worker` 스킬이 갖는다.

- **Why:** Orca 터미널 워커는 앱에 독립 터미널로 떠서 진행을 직접 보고 개입할 수 있고, Orca 태스크·디스패치 이력(provenance)이 남는다. 서브에이전트는 컨텍스트가 코디네이터 안에 숨어 안 보인다.
- **How to apply:**
  - CLI 실행자: `ORCA_CLI_COMMAND` 가 있으면 그 값, 없으면 macOS·일반은 `orca`, Linux 는 `orca-ide` — 리눅스에서 bare `orca` 는 GNOME 스크린리더로 붙는다. 오케스트레이션 experimental 기능이 켜져 있어야 한다.
  - **감독(supervised) vs 완전 위임(handoff):** 완료를 기다려 리뷰어를 띄우고 판정·병합하면 supervised(`task-create` + `worker-start` + `check --wait`). 소유권을 넘기고 안 지켜보면 full handoff(`terminal send` 또는 `worktree create --prompt`, lifecycle 프리앰블 안 붙임).

# 검증 — wirebound

공용 「검증」(`base` 스택 `05-verification.md`) 위에 wirebound 가 더하는 것 가운데 늘 지킬 것만 적는다. 케이스를 쓰거나 재는 법은 주제마다 `docs/guides/` 에 있다 — 시작하기 전에 「wirebound 참조 문서」 의 표에서 골라 읽는다.

## 「통과」를 보기 전에 몇 개가 실행됐는지 확인한다 — 덧붙임

- **정본 설계서(`docs/superpowers/specs/2026-08-03-wirebound-design.md`)를 고친 트랙의 게이트는 영역과 무관하게 전량 넷이다** — 그 문서를 읽는 케이스(`git grep -l "wirebound-design.md" -- '*.test.ts'`)가 `packages/mcp` · `packages/schema` 에 있다. web 트랙도 정본을 «지금 참인 것» 으로 고치므로 늘 놓친다(docs/guides/development.md 「트랙 게이트」 표).
- **건너뛴(skipped) 수도 적는다.** «없으면 건너뛰는» 자는 건너뛸 전제를 **실물로** 정한다 — 경로가 있는지가 아니라 띄워 보고(`apps/api/build-test/screen-chromium.test.ts` 의 `browserLaunches`). 경로로 정하면 문서대로 세운 기계에서 대부분을 건너뛴 채 통과로 끝난다.
- **셸은 zsh 다.** 따옴표 없는 `$VAR` 는 공백에서 안 쪼개져 테스트 경로 여럿이 한 경로로 읽히고 아무것도 안 돈다 — 배열(`"${T[@]}"`)을 쓴다.
- **명령 앞에 `eval "$(mise env -s zsh)"` 를 두고 `node -v` 를 잰다** — 에이전트 셸은 `mise` 활성화를 안 거쳐 다른 Node 로 돌 수 있고, 그 판의 결과는 버린다.

## 재는 것과 잰 척하는 것을 가른다

- **변조는 백업하고 바이트 비교로 되돌린다** — `git checkout` 은 커밋 전의 내 고침까지 지운다(`docs/guides/testing-mutation.md`).
- **변조가 케이스를 죽였으면 실패 값을 본다** — 시간 초과나 판 만들기에서 죽은 것은 구분력이 아니다.
- **포커스 · blur · 배치 · 좌표에 관한 값은 실브라우저로 잰 것만 근거로 쓴다** — jsdom 값이면 그렇다고 적는다(`docs/guides/testing-browser.md`).

## `apps/*`·`packages/*`·`system-themes/*` 바로 밑에 `tsconfig*.json` 을 새로 두지 않는다

루트 `pnpm typecheck` 는 `tsc --build --force packages/*/tsconfig*.json apps/*/tsconfig*.json system-themes/*/tsconfig*.json` 이다 — **그 글롭에 걸리는 파일은 전부 빌드된다.**

- **Why:** 도구가 읽으려고 둔 설정(워커 로더용 tsconfig 등)이 그 이름이면 `pnpm typecheck` 가 그것까지 `tsc --build` 하고, `outDir` 이 없으면 **소스 옆에 `.js`·`.d.ts`·`.map` 을 수백 개 흘린다.** `git status` 에 뜨지만 수백 줄에 묻힌다.
- **How to apply:** 타입검사 · 빌드용이 아닌 tsconfig 는 그 글롭에 안 걸리는 이름(예: `export-worker.tsconfig.json`)으로 두고 `noEmit` 을 건다. **한 앱의 케이스가 다른 앱의 소스를 쓰려면 정적 `import` 대신 실행 때 경로로 싣는다**(`await import(fileURLToPath(new URL(…, import.meta.url)))` — `apps/web/build-test/form-primary-button.test.ts`). 정적 `import` 는 그 파일을 이 프로젝트의 빌드에 끌어들여 타입검사가 실패하면서도 소스 옆에 산출물을 흘린다 — `git status` 에 `.js` 가 뜨면 지우고 게이트를 다시 돈다.

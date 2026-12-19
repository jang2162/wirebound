# 실브라우저 · jsdom 케이스

`apps/web/test` · `apps/web/build-test` 의 케이스를 쓰거나 고치고, 화면을 Chrome 으로 잴 때 지킬 것이다.

## jsdom 이 못 재는 것

- **jsdom 값은 실브라우저 값이 아니다 — 포커스·blur·클릭 순서에 관한 결함은 실브라우저로 재기 전에는 결함이 아니다.** **`getByRole` 은 `display: none` 으로 감춰진 요소를 못 찾는다 — 접힘 · 숨김 결함을 재는 실브라우저 케이스는 CSS 로 찾아 `waitFor({ state: 'attached' })` 뒤 가시성을 값으로 단언한다.** `getByRole(…).waitFor()` 는 감춰진 채 열린 입력을 «값 없는 시간 초과» 로 죽여 변조가 구분력이 아니다(`apps/web/build-test/n2-notices.test.ts` 의 접힌 좌측 F2).
- **jsdom 의 `fireEvent.click` 은 포커스를 옮기지 않아 blur 가 안 난다** — jsdom 에서 «탭을 누르면 친 글을 잃는다»로 보인 것이 실브라우저에서는 커밋되기도 하고, 실제 결함이기도 하다.
- **둘을 가르는 것은 실브라우저 측정뿐이다.** 워커에게 **jsdom 값과 실브라우저 값을 구분해 적게** 하고, 실브라우저를 흉내 내는 테스트 헬퍼를 세우면 **그 흉내를 실브라우저 표와 칸마다 대조**하게 한다(흉내도 거짓 초록을 낸다).
- **jsdom 은 포커스가 선 요소에 `disabled` 를 걸어도 포커스를 떨구지 않는다** — Chrome 은 `body` 로 떨군다. 잠긴 요소의 `blur()` 도 jsdom 에서는 아무 일도 안 해, 흉내는 잠기기 전(요청을 보내는 자리)에 `blur` 하고 잠긴 동안 `activeElement === body` 를 카나리아로 둔다(`apps/web/test/routes/project-crud.test.tsx` 의 `failWhileFocusLost`).
- **가짜 api 로 세운 판의 «시간 한도가 없다»는 실물 클라이언트로 다시 잰다** — 한도는 인터페이스(`api/client.ts`)가 아니라 구현(`api/http-client.ts` 의 `READ_DEADLINE_MS`)에 있어 가짜 api 판에서는 늘 «한도 없음»이다. 실물 `createHttpClient` 에 답하지 않는 `fetch` 를 물리고 가짜 시계로 잰다.
- **jsdom 흉내 이벤트는 흉내 낸 필드만 나른다** — `test/pointer-events.ts` 의 `PointerEvent` 가 `pointerId` 를 버리면 모든 이벤트가 같은 포인터로 보여 «다른 포인터» 가드를 뗀 변조가 산다. 가드가 새 필드를 읽으면 흉내에 그 필드를 브라우저 기본값으로 더한다.
- **web 프로젝트(jsdom)의 케이스에서 `import.meta.url` 로 파일 경로를 짓지 않는다** — `existsSync(new URL(…, import.meta.url))` 는 있는 파일에 오류 없이 `false` 이고 `fileURLToPath` 는 file 이 아니라고 던진다. 디스크를 읽는 케이스는 `// @vitest-environment node` 로 둔다(`apps/web/test/llms-txt.test.ts`).
- **jsdom 은 그림을 싣지 않는다** — `img.complete` 가 거짓인 채 `load` · `error` 가 오지 않아, 그림을 기다리는 준비 신호(`packages/exporter/src/browser/ready.ts` 의 `imagesSettled`)를 타는 jsdom 케이스는 한도까지 멈춘다. 그 케이스는 `HTMLImageElement.prototype.complete` 를 참으로 세워 돌리고, 기다림 자체는 그 함수에 직접 단 케이스로 잰다(`packages/exporter/test/bundle-images.test.ts`). 실 Chrome 에서도 `viewBox` 만 든 SVG 의 `naturalWidth` 는 기본 크기 300×150 에 맞춘 값이다 — 그림이 실렸는지는 `> 0` 으로 재고 크기는 서버가 잰 값(`asset_blobs.width`)과 견준다.
- **캔버스 iframe 문서의 요소(다른 realm)를 `toHaveLength` · `toEqual` 로 견주지 않는다** — 실패하면 chai 가 그 요소를 찍다 `TypeError`(`inspectClass`)를 던져 실패 값이 사라진다. 수 · 글로 바꿔 견준다(`expect(list.length).toBe(0)`).
- **브라우저 저장소에 쓰는 장치의 jsdom 케이스는 끝에 그 키를 `localStorage` · `sessionStorage` 둘 다에서 지운다** — 저장소를 바꾸는 변조가 앞 케이스의 값을 남겨 뒤 케이스를 다른 까닭으로 죽인다. 저장소 선택(탭 사이에 나뉘는가)은 jsdom 이 아니라 실브라우저의 다른 탭 판으로 잰다.
- **jsdom 도 폼 제약(`required` · `min` · `max` · `pattern`)으로 제출을 막는다** — 제약이 제출을 먼저 막아 화면의 검사 문장이 안 선다(Chrome 은 말풍선을 띄운다). 화면이 범위를 문장으로 말하려면 폼에 `noValidate` 를 두고, 그 케이스는 범위 밖 값으로 «보내지 않고 문장» 을 함께 단언한다(`apps/web/src/admin/invites-section.tsx` 의 만들기 상자).
- **jsdom 하네스(`renderEditor` · `openPage`)의 `apiOverrides` 스텁은 여는 때의 함수가 쥐인다** — 연 뒤 `board.api.x = …` 로 갈아 끼운 스텁은 안 불린다. 답을 바꾸려면 함수를 갈아 끼우지 말고 스텁이 읽는 변수(깃발 · 큐)를 바꾼다(`apps/web/test/codes/codes-screen.test.tsx` «사용처 조회가 실패하면 …» 의 `failing`).
- **jsdom 은 좌표 · 상속 계산도 없다.** 확인 단추를 첫 단추 자리에 바꿔 그리는 화면은 **실브라우저 더블클릭**으로 재고, 첫 누름 뒤 그 좌표에 무엇이 서는지(`elementFromPoint`)를 폭마다 **왼끝 · 가운데 · 오른끝과 긴 문안**으로 적는다 — 가운데 한 점이 «취소가 선다»여도 가장자리에서는 확정이 섰다(«API 토큰» 전부 폐기가 연타 한 번에 지워졌다). `event.detail > 1` 을 버리는 가드는 따로 누른 두 번(각 `detail` 1)을 못 막으므로 배치와 가드를 각각 혼자 잰다.
- **jsdom 의 CSS 파서는 `@layer` 를 못 읽어 그 시트를 통째로 버린다** — 케이스는 초록이고 콘솔에 `Could not parse CSS stylesheet` 한 줄만 남는다. jsdom 이 읽는 CSS(SDK 기본 뷰 CSS · 캔버스 시트)에 `@layer` 를 두지 않는다 — 층이 필요한 시트는 따로 싣거나(`@wirebound/theme-sdk/capture` 의 `CAPTURE_CSS`) `insertRule` 로 넣는다(`apps/web/src/canvas/canvas-iframe.tsx` 의 `HOLD_CSS`). 기본 뷰 CSS 를 jsdom 시트로 읽어 규칙 수를 맨 위 블록 수와 견주는 케이스가 잠근다(`packages/renderer/test/default-view-props.test.tsx`).
- **jsdom 은 UA 기본 `display` 도 없다** — 접근 이름 계산이 안쪽 요소 앞뒤에 공백을 끼워, 이름이 든 단추 안에 새 인라인 요소를 넣으면 jsdom 이름만 Chrome 과 갈린다(`Flex ( 머리 줄 ) 가로`). 그 요소의 UA 기본값을 `apps/web/test/setup.ts` 에 둔다(지금 `bdi`) — node 환경 파일에는 `document` 가 없으니 가드한다.
- **`waitFor` 콜백 안에 DOM 을 바꾸는 읽기(메뉴를 열고 닫는 도우미)를 두지 않는다** — 단언이 끝내 안 서면 그 변경이 관찰자를 다시 깨워 마이크로태스크가 끝없이 돌고 시간 한도도 못 와 값 없이 멈춘다. DOM 을 안 바꾸는 값(불린 수)을 기다린 뒤 한 번 읽는다(`apps/web/test/panels/menu-crud.test.tsx` 의 `sent`).
- **`HTMLElement.prototype.addEventListener` 를 엿보면 React 가 뿌리 · portal 컨테이너에 거는 모든 이벤트(캡처 포함)가 함께 잡힌다** — 그 요소에 건 것만 `mock.contexts[i] === 요소` 로 거른다(`apps/web/test/drag/drag-debug.test.tsx` «꺼진 판»). jsdom 의 `window.addEventListener` 를 `mockImplementation` 으로 감싸 `EventTarget.prototype.addEventListener.apply(window, …)` 로 넘기면 `not a valid instance of EventTarget` 으로 던진다 — 감싸지 말고 엿보기만 한다.

## 바깥 요청 차단

- **가짜 origin(https)에서 바깥 요청 차단을 잴 때는 서버 적중만 세지 않는다** — 브라우저가 루프백 http 하위 요청을 스스로 막아(혼합 콘텐츠 · Local Network Access) 차단을 뗀 변조에도 초록이다. 차단이 끊은 주소(`Route.abort` 를 감싼 수)를 함께 세고, **`context.route` 가 아예 안 보는 채널**(WebSocket · WebRTC STUN/TURN · WebTransport · 공유 워커 · 서비스 워커)은 채널마다 다른 127.0.0.1 포트의 리스너가 받은 연결 · UDP 바이트로 센다(`apps/api/build-test/screen-sandbox-review.test.ts`). 헤드리스 셸과 전체 Chromium 은 같은 인자에 다르게 선다 — 운영 갈래 바이너리로도 잰다.

## 어디에 잠그나 — `editor-stack`

- **실브라우저 판은 `apps/web/build-test/` 에 케이스로 잠근다** — `editor-stack.ts` 가 일회용 DB · api · vite · Chrome 을 빈 포트로 띄우고 거둔다(`pnpm test:browser`). 스크래치 스크립트로 잰 Chrome 값은 다음 차수가 다시 못 잰다 — 결함을 Chrome 으로 찾았으면 그 판을 이 자리로 옮기고, 고치기 전 소스를 끼워(백업 · 바이트 비교 복원) 빨강을 한 번 보인다.
- **리뷰가 스크래치 탐침으로 잰 판을 보고에 옮길 때는 값과 함께 탐침 원문(픽스처 · 좌표 · 점을 고른 식)을 옮긴다** — 다음 차수가 그 판을 케이스로 잠근다. 원문 없이 «칸 왼아래 점» 만 남은 판은 다시 지은 점이 다른 자리에 떨어져 카나리아가 먼저 죽었다.
  - 트랙 게이트는 `docs/guides/development.md` 「게이트 — 무엇을 돌려 확인하나」 절의 «트랙 게이트» 표를 따른다 — `pnpm test:build` 의 둘째 갈래가 이 파일들이라(`export-bundle.test.ts` 만 첫째 갈래 `test:build:serial`) `test:browser` 를 함께 적지 않는다(Postgres 컨테이너가 떠 있어야 한다 — 없으면 건너뛰고 그 수를 적는다).
  - 새 무거운 판을 새 vitest 프로젝트로 만들지 않는다 — `pnpm test` 는 `--project '!build'` 하나로 빼는데, 부정 패턴을 둘 주면 서로를 포함해 아무것도 안 빠진다.
  - 끊김은 `startCutProxy`(고른 연결만 버림 · RST), 요청 둘 사이에 줄을 끼우려면 `queueRow` 로 판을 세운다.
  - 이펙트 · 마운트 순서를 바꾼 트랙은 `EDITOR_STACK_BUNDLE=build pnpm test:browser`(운영 번들)도 돈다 — dev 는 `StrictMode` 로 이펙트가 두 번 돈다.
- **dev 번들의 실브라우저 판은 `StrictMode` 라 ref 콜백 · 이펙트가 두 번 돈다** — 그 자리에서 내는 줄 · 수(콘솔 줄 · 계측 호출)를 세는 케이스는 dev 판에서 두 배를 본다. 누름마다 한 번이어야 하는 것은 가드(`apps/web/src/drag/drag-debug.ts` 의 `once`)로 막고 수를 단언한다.
- **조회 실패 판을 `page.route` 로 세울 때 첫 요청만 끊지 않는다** — dev 번들은 마운트 이펙트가 두 번 돌아 둘째 요청이 판을 메운다. 그 경로 · 메서드의 요청을 전부 끊고 끊은 수 > 0 을 카나리아로 적는다(`apps/web/build-test/project-cards.test.ts` «… 목록 조회가 끊긴 판에서도 …»).
- **고치기 전(main)과 같은 조작으로 견줄 때는** `git archive main | tar -x -C <스크래치>/main` 뒤 `pnpm install --frozen-lockfile --prefer-offline` · `pnpm build` 로 사본을 세우고 `apps/api/.env` 는 워크트리 것을 심링크한다 — 사본에는 `.git` 이 없어 `editorStackPrerequisite` 의 워크트리 가드가 서지 않으니, 심링크 대상이 워크트리 자기 포트인지 먼저 본다. 그 사본의 웹을 `editor-stack` 밖에서 띄우면 `vite --host 127.0.0.1` 을 준다 — 안 주면 `localhost`(IPv6)에만 떠 `127.0.0.1` 로 붙는 탐침 · 프록시가 못 닿는다. 케이스 파일은 문서 노드를 «iframe 이 있으면 그 안, 없으면 호스트» 에서 찾게 짜 두 트리에 같은 파일을 돌린다.
- **스크래치 탐침을 `tsx` 로 돌리면 esbuild 가 이름 붙은 함수에 `__name(…)` 을 끼워** `page.evaluate` · `addInitScript` 에 넘긴 함수가 페이지에서 `ReferenceError: __name is not defined` 로 죽는다(`addInitScript` 에서 죽으면 앱의 첫 렌더가 깨져 다른 판을 잰다) — 초기화 스크립트는 파일(`{ path }`)이나 문자열로 넘기고, `evaluate` 를 쓰는 탭에는 `globalThis.__name = globalThis.__name || ((f) => f)` 를 먼저 심는다.
- **`addInitScript` 는 문서 뿌리가 서기 전에 돈다** — `document.documentElement` 가 `null` 이라 뿌리에 속성 · 시트를 다는 초기화는 오류 없이 아무것도 안 한다. 뿌리가 서는 대로(`DOMContentLoaded`) 다시 달고, 그 줄만 뗀 변조로 잰다(`apps/api/src/services/screen-render-chromium.ts` 의 `CAPTURE_INIT`).
- **vitest 케이스에서 `page.evaluate` 에 넘긴 함수 안의 `import()` 는 `__vite_ssr_dynamic_import__` 로 바뀌어 페이지에서 죽는다** — 글로 넘긴다(`apps/web/build-test/layout-guides.test.ts` «자식 수백»). 글로 넘기는 함수(템플릿 문자열)의 정규식 · 문자열 이스케이프는 두 번 쓴다(`/\\s+/`) — 템플릿 문자열이 `\s` 를 `s` 로 풀어 오류 없이 다른 식이 된다. 넘긴 함수가 세는 값에 카나리아(알려진 글의 낱말 수)를 둔다.
- **실브라우저 케이스가 응답 URL 의 부분 글자로 요청을 센다면 `apps/web/src` 에 새 파일을 더할 때 그 글자가 든 이름을 피한다** — Vite dev 가 소스 경로를 응답으로 내 가짜 요청 한 줄이 끼어 순서 단언이 빨강이 된다(`editor-restore-signal-order` 의 `/restore`). 새 파일을 더한 트랙은 URL 로 거르는 케이스의 응답 목록을 `git grep "url().includes"` 로 센다.
- **실브라우저 케이스의 playwright 타입은 `playwright-core` 에서 가져온다**(`import type { Page } from 'playwright-core'`) — `playwright` 는 타입 검사에서만 «모듈 없음» 이고 vitest 는 타입 전용 import 를 지워 초록이다. 새 케이스 파일을 더한 커밋에서 `pnpm typecheck` 를 돈다.
- **이름으로 가르는 훑기는 이름이 같은 형제를 한 칸으로 센다** — 한 무리의 라디오 · 체크박스는 이름이 같고 글이 없어, 접근 이름을 열쇠로 쓴 훑기가 첫 하나만 누르고 나머지 칸에 안 닿았다(`apps/web/test/routes/viewer-readonly-harness.tsx` 의 `keyOf` — `value` 를 열쇠에 넣는다). 훑기를 새 입력 꼴에 대면 그 꼴의 칸 수를 카나리아로 단언한다.

## 찾기 — 이름 · 역할

- **`getByText` 는 요소의 제 글 노드만 견준다** — 화면 글을 꾸미려고 `<span>` 여럿으로 가르면 그 글 전체로 찾던 케이스가 값 없이 «찾을 수 없음» 으로 죽는다. 글자로 찾는 줄은 한 글 노드로 두고 꾸밈은 그 요소 하나에 건다(`apps/web/src/settings/theme-section.tsx` 의 `CurrentTheme`).
- **Playwright `getByLabel` 은 `aria-labelledby` 로 이름을 받은 그릇(`tabpanel` · `role=group`)에도 맞는다** — 칸 이름과 탭 · 무리 이름이 같으면 판 자신이 함께 잡혀 `strict mode violation` 이다. 탭으로 가른 폼의 칸은 고른 판(`[role="tabpanel"]:not([hidden])`) 안에서 찾는다(`apps/web/build-test/theme-system-review.test.ts` «… 토큰 칸마다 …»).
- **사람 글을 `isolate`(`apps/web/src/shell/isolate.ts`)로 감싼 자리는 기대값도 같은 함수로 짓는다** — testing-library `getByText` 의 기본 정규화와 Playwright `getByText(…, { exact: true })` · `getByRole({ name })` 는 FSI · PDI 를 공백으로 안 봐 글자 그대로의 이름 · 문장이 안 맞는다. 판을 세우는 찾기(줄 · 단추)는 감싼 글이 아니라 감싸지 않는 값(이메일 칸의 `includes` · 끝 글 `/제외$/`)으로 찾아, 감싸기를 뗀 변조가 판 만들기가 아니라 단언 값으로 죽게 한다(`apps/web/test/admin/fx-ad-bidi.test.tsx` «프로젝트 설정 › 멤버 …»).
- **playwright 의 `getByRole(…, { name })` 은 부분 일치다** — 같은 낱말을 이름에 품는 단추가 새로 서면(줄 행동 «… 더 보기») 기존 판이 `strict mode violation` 으로 판 만들기에서 죽는다. 셸의 고정 단추는 `exact: true` 로 찾는다.
- **`getByLabel` 도 부분 일치이고 `aria-label` 로 이름을 받은 단추에도 맞는다** — 칸 곁에 «<칸 라벨> 보기» 같은 단추를 세우면 그 라벨로 칸을 찾던 판이 `strict mode violation` 으로 판 만들기에서 죽는다. 칸은 `getByLabel(…, { exact: true })` 로 찾는다(`apps/web/build-test/ui-login.test.ts`).
- **단추는 보이는 글자가 아니라 접근 이름으로 찾는다** — 아이콘만 남은 단추는 글자가 없어 `textContent` 로 가르는 도우미가 이름은 그대로인데 죽는다(트리 줄 `+` · `…` 를 글리프로 가르던 `apps/web/test/panels/tree-row.ts` 의 `rowToggle` — 316 케이스). 셸의 아이콘 단추는 `aria-label` = `title` = 아이콘을 얹기 전의 글이다(`apps/web/src/shell/icons.ts` 머리말). 탭 단추에 수 배지를 다는 변경도 같다 — 고른 탭을 `textContent` 로 읽던 도우미가 «코멘트2» 를 읽는다. 배지는 `aria-hidden` 으로 이름에서 빼고, 고른 탭은 `aria-selected` 인 탭의 접근 이름으로 읽는다. 접근 이름을 새로 짓는 트랙은 그 이름을 조각으로 품는 기존 찾기를 `git grep` 으로 세고, 실브라우저 전량을 그 커밋에서 돈다.
- **에디터 밖 화면의 케이스는 역할로 찾을 때 내용 칸(`.wb-shell-workspace-main`)이나 이름 있는 `nav`(«작업 공간» · «관리자»)로 좁힌다** — 뼈대 사이드바의 칸 목록이 같은 역할(`list` · `listitem` · `link`) · 같은 이름(«프로젝트»)을 가져, 범위 없이 찾던 케이스가 사이드바 칸을 제 줄로 읽는다.
- **픽스처 노드를 id 접두로 가르지 않는다** — 서버 · 에디터가 짓는 노드 id 도 `n_` 로 시작한다. 구역(`data-wb-zone`)이나 픽스처 id 목록으로 가른다(`apps/web/build-test/popup-layer.test.ts` 의 `focusedInPopup`). 
- **카드 열쇠가 타입이라고 기대는 자는 프리셋 카드(«타입:프리셋 키»)를 빈 카드로 센다** — 축소판 셈(`apps/web/build-test/palette.test.ts` 의 `CARD_THUMBS`)이 카드 키를 `data-wb-component` 와 그대로 견줘 `DataGrid:repeatRows` 의 표본(`DataGrid` 노드)을 못 찾았다. 카드 키(`data-wb-palette-card` · `data-wb-palette-window` · `data-wb-palette-thumb`)를 타입과 견주는 자를 `git grep` 으로 세고 키의 `:` 앞으로 견주게 한다.
- **접근성 트리(`Accessibility.getFullAXTree`)의 노드 차례는 DOM 차례가 아니다** — 이름 · 역할을 견주는 케이스는 (역할 · 이름)으로 늘어놓고 견주거나 `backendDOMNodeId` 로 DOM 과 짝짓는다(`packages/theme-kit/build-test/field-a11y.test.ts`).

## 기다리기 · 카나리아

- **서버에 닿기를 기다리는 폴은 실패 쪽 신호(건너뜀 · 거절 통지)도 끝 조건에 넣는다** — 번호만 기다리면 «10s 안에 안 섰다»로 죽어 무엇이 틀렸는지 값이 안 남는다(`editor-undo-restore.test.ts` 의 `landedOrSkipped`). 그 신호의 기준 수는 누르기 전에 센다 — 거절 프레임은 폴을 부르기 전에 닿을 수 있다(`apps/web/build-test/palette-preset.test.ts` 의 `landed`).
- **폴의 끝 조건에 누르는 순간 잠깐 서는 상태(답을 기다리며 닫혔다가 다시 서는 상자)를 넣지 않는다** — 고친 판도 변조 판도 같은 틈에서 끝나 «죽었다»가 구분력이 아니다. 답 뒤에만 서는 표지 · 서버 값으로 끝낸다(`apps/web/build-test/menu-cascade-delete.test.ts` «같은 수 · 다른 페이지»).
- **폴의 끝 조건에 단언할 값을 넣지 않는다** — 그 값을 깨는 변조가 단언 값이 아니라 시간 초과로 죽어 구분력이 안 남는다. 판이 섰다는 것(창 폭이 바뀌었다 · 줌이 실렸다)만 기다리고, 재는 값은 한 번 그린 뒤(두 프레임) 읽는다(`apps/web/build-test/editor-narrow-canvas.test.ts` 의 `settled`).
- **서버 문서를 글자로 견주는 폴 · 단언은 키 차례를 맞춘 뒤 견준다** — 서버는 JSONB 라 객체 키를 제 차례로 내, 보낸 값과 같은 문서가 `JSON.stringify` 로는 다르다. 키를 정렬해 짓는 글자(`apps/web/build-test/tree-items.test.ts` 의 `canon`)로 견주거나 `toEqual` 로 견준다.
- **빈 페이지의 캔버스 노드는 크기가 0 이라 `waitFor()`(기본 «보임»)가 안 선다** — 여는 판을 기다릴 때 `waitFor({ state: 'attached' })` 를 쓴다(같은 파일의 `openBob`).
- **섰다가 곧 거둬지는 통지를 판 카나리아로 쓸 때는 끝 화면이 아니라 DOM 에 선 횟수로 센다**(MutationObserver — `editor-marker-diverged.test.ts`) — 끝 화면만 보면 «판이 안 섰다»와 «섰다가 거뒀다»가 같은 값이다.
- **모달이 열린 동안 셸의 단추를 누르는 판은 상자를 닫는 걸음을 먼저 둔다** — 뒤 화면이 막혀 playwright 가 «다른 요소가 누름을 받는다»로 멈춘다(`apps/web/build-test/editor-restore-unanswered.test.ts`).
- **한 판에서 같은 자리의 행동 메뉴 항목을 다시 누르면 앞 누름에서 `DOUBLE_CLICK_MS`(500ms)를 넘겨 누른다** — 포인터로 고른 항목 뒤 같은 자리(`DOUBLE_CLICK_SLOP` 안)의 클릭은 더블클릭의 둘째로 보고 삼켜(`apps/web/src/shell/action-menu.tsx`) 판 만들기가 다음 `waitFor` 의 시간 초과로 멈춘다 — 단언 값이 아니라 판이 안 선 것이다.
- **«잰 수 0» 을 문제로 세우는 자는 0 이 옳은 판과 대상을 못 찾은 판을 가른다** — 대상을 꼴 없이 한 번 더 찾아(가장 가까운 노드가 그 부모인 요소) 꼴로 찾은 수와 견주고, 둘이 다를 때만 문제로 낸다. «0 이면 문제» 는 좁은 창에서 라벨이 위로 가 잴 쌍이 없는 기본테마 390 판을 죽였다.
- **키를 여러 포커스 자리에서 훑는 탐침은 자리마다 판을 되돌린다** — 앞 자리의 키가 뒤 자리의 판을 바꾼다(검색 칸의 Cmd+V 가 복사한 노드 JSON 을 검색어로 받아 카드가 0 이 되고 다음 자리의 `focus` 가 시간 초과로 죽었다). 자리를 옮기기 전에 칸을 비우고, 자리마다 그 판이 섰는지(카드 수)를 카나리아로 적는다.
- **행동 메뉴 항목의 끔과 꺼진 까닭이 다른 값에서 지어지면 케이스는 둘 다 단언한다** — 까닭 글(`apps/web/test/panels/tree-row.ts` 의 `rowReason`)만 보면 끔을 뗀 변조가 산다. `isOff` 를 함께 둔다(`apps/web/test/panels/grid-row-actions.test.tsx`).
- **대조군은 옳은 갈래와 그른 갈래가 다른 값을 내게 짓는다** — 되돌리기 판의 두 편집이 같은 수(열 수)를 바꾸면 «되돌리기 revision 을 되돌림» 과 «처음 편집을 되돌림» 이 같은 값이 되어 대조가 아무것도 안 가른다. 두 편집은 서로 다른 노드 · 다른 칸을 바꾼다.
- **기대값을 페이지에서 읽는 단언은 그 기대값이 잰 값에서 지어지지 않는지 본다** — 자식에 맞춰 줄어드는 그릇(덮개 틀 `[data-wb-popup-frame]`)의 폭은 늘 자식 폭이라 «폭 = min(크기, 그릇 폭)» 이 늘 참이다. 설 자리는 줄지 않는 조상(`[data-wb-popup-level]` 폭 − 여백)에서 읽고, 기대값을 바꾸는 변조(크기 480 → 500)로 한 번 죽인다(`apps/web/build-test/popup-attach.test.ts`).
- **화면 px 문턱을 단언하는 실브라우저 카나리아는 열린 배율(폭 맞춤)을 따른다** — 우측 패널 기본 폭 · 캔버스 칸 폭을 바꾸면 창 1440 에서 열린 배율이 63 → 60% 로 옮겨, 경계에 둔 문턱(밀림 > 40px · 간격 ≥ 8px)을 넘나들었다. 문턱은 문서 px 로 짓거나 배율에서 짓는다.

## 입력 — 키 · 포인터 · 터치 · 한글 조합

- **한글 조합 중의 키는 CDP `Input.imeSetComposition` 으로 조합을 세워 잰다** — Chrome 은 조합 중의 Escape 를 `isComposing: true` 로 내고 모달 `<dialog>` 에 `cancel` 도 낸다(`cancel` 에는 `isComposing` 이 없다). jsdom 의 `compositionstart` 스텁은 그 차례를 흉내 내지 못한다(`apps/web/build-test/editor-shell-modal.test.ts`).
- **모달이 열린 동안 뒤 화면의 막힘은 `[inert]` 속성으로 재지 않는다** — `showModal` 의 inert 는 암묵이라 `closest('[inert]')` 가 늘 거짓이다. 누름은 `elementFromPoint`(배경막이면 `DIALOG`)와 실클릭 뒤의 상태로 잰다.
- **헤드리스 Chrome 은 창을 잃는 판을 못 낸다** — 다른 탭을 앞으로 해도 `document.hasFocus()` 가 참이다.
- **CDP 터치(`Input.dispatchTouchEvent`)는 `touch-action` 기본값에서 첫 움직임에 `pointercancel` 을 낸다** — 터치 끌기 판은 그 값부터 적는다. 포인터 여럿은 마우스로 끄는 중 CDP 터치를 한 번 쳐서 잰다(`apps/web/build-test/tree-drag-review.test.ts`).
- **모달 `<dialog>` 안의 키 이벤트도 React 트리를 따라 그 상자를 그린 컴포넌트의 조상 `onKeyDown` 으로 버블된다** — 모달은 뒤 화면의 누름 · 포커스만 막는다. 단축키를 받는 상자 안에서 모달을 그리면 상자 단추에서 친 `Delete` 가 뒤 트리의 삭제 확인을 건다(Chrome · jsdom 같은 값). 모달은 단축키 상자의 형제로 그린다(`apps/web/src/shell/shell-dialog.tsx` 머리말 «상자 안의 키는 React 트리를 따라 버블된다»).
- **OS 파일 놓기는 CDP `Input.dispatchDragEvent`(`files`)로 잰다** — Chrome 은 핸들러 없는 자리에 놓인 파일을 현재 탭이 아니라 새 탭으로 연다. «에디터를 떠나는가»는 주소가 아니라 `context.pages()` 수로 센다(Firefox · Safari 는 현재 탭을 옮길 수 있다 — 이 기계에서 안 잰다).
- **클립보드 이벤트(`copy` · `cut` · `paste`)의 대상은 포커스가 아니라 고른 자리(캐럿)의 시작 요소다** — 캔버스 본문을 누른 뒤의 Cmd+V 대상은 테마의 `div` 다. 포커스로 가르는 거름은 대상이 아니라 그 문서의 `activeElement` 를 본다(`apps/web/src/edit/editor-shortcuts.ts` 의 `shortcutsBlocked`).
- **전역 키 리스너를 새로 걸면 키를 쓰는 위젯마다 그 위젯이 쓰는 키와 안 쓰는 키를 센다** — 열린 메뉴의 ← → 가 전역 명령이 되어 그 메뉴가 쥔 대상(«고른 노드»)을 바꿨고, 반대로 위젯이 모든 키를 쥐면 탭을 누른 뒤의 Delete 가 죽었다(`keyHeldByWidget`).
- **지운 뒤 다른 것을 고르는 명령은 키 반복 · 두 번 치기로 잰다** — 트리 상자 키는 포커스가 빠져 한 번에서 멈췄지만 전역 리스너는 막 골라진 부모를 이어 지운다(`apps/web/src/shell/editor-keys.tsx` 의 `run` — 키보드 삭제는 선택을 비운다).
- **스크롤바를 누르는 판은 이 기계(macOS)의 헤드리스 Chrome 에서 기본으로 못 잰다** — 오버레이 스크롤바라 폭이 0 이다. `chromium.launch` 에 `ignoreDefaultArgs: ['--hide-scrollbars']` 를 주고 그 상자에 `::-webkit-scrollbar { width: … }` 를 얹으면 고전 스크롤바가 선다. OS 의 고전 스크롤바와 같은 이벤트를 내는지는 그 OS 에서 잰다.
- **브라우저 확대(페이지 줌)는 뷰포트 흉내로 못 잰다** — 프로필의 `Default/Preferences` 에 `partition.default_zoom_level`(단계 = log(배율) ÷ log(1.2))을 적고 `launchPersistentContext(…, { viewport: null })` 로 띄운다. 확대가 실렸는지는 `devicePixelRatio` 와 `innerWidth` 로 확인한다(안 실리면 둘 다 그대로다). CDP 마우스 좌표는 확대 뒤에도 CSS px 이다. 그 판을 세우는 도우미는 `apps/web/build-test/rv-ws-workspace.test.ts` 의 `zoomedContext` 다(로그인은 `context.request.post` · `viewport: null` · `--window-size` — 첫 페이지는 `context.pages()[0]`).
- **`Input.dispatchMouseEvent` 의 `pointerType: 'pen'` 은 포인터 캡처가 iframe 경계를 못 넘는다** — `hasPointerCapture` 가 참이어도 iframe 위의 move · up 이 iframe 문서로 간다. 펜 판은 호스트가 받은 `pointerup` 수와 iframe 이 받은 수를 함께 센다. 끄는 장치는 끄는 동안 캔버스 iframe 을 `pointer-events: none` 으로 막는다(`apps/web/src/drag/use-pointer-drag.ts`) — **인라인 style** 이다. `shell.css` 의 누수 검사(`apps/web/test/shell-css.test.ts`)가 결합자 선택자(`.a .b`)를 막는다.
- **터치 끌기는 길게 눌러 선다**(300ms · 8px) — window 의 `touchmove` 는 기본이 passive 라 스크롤을 막으려면 `{ passive: false }` 로 **누른 때부터** 건다. `touch-action` 은 이미 시작한 제스처에는 못 바꾼다. 터치 판은 `Input.dispatchTouchEvent` + `hasTouch` 컨텍스트로 재고 호스트 `pointercancel` 수를 함께 센다.
- **주소 질의를 값으로 쓰는 입력 칸은 실브라우저에서 한글 조합(CDP `Input.imeSetComposition`)으로 잰다** — `apps/web/src/main.tsx` 의 `BrowserRouter` 는 위치 갱신을 전이(`startTransition`)로 해, `value` 를 주소에서 읽는 칸은 입력 이벤트 뒤 옛 값으로 되돌려져 조합이 걸음마다 굳고 빠른 입력의 글자를 잃는다. jsdom 의 `fireEvent.change` 한 번은 이것을 못 낸다. 글은 컴포넌트 상태로 들고 주소에는 싣기만 하며, 위치가 바뀔 때마다 주소의 글을 칸에 넣고, 조합 중(`compositionstart` ~ `compositionend`)에는 주소를 안 고친다 — 제 `replace` 가 늦게 닿아 칸을 되돌리는 판은 같은 전이 줄의 위치 갱신이 묶여 Chrome 에서 안 서므로, 그 판을 막는 거름은 재현되지 않는 장치다(`apps/web/src/routes/project-list.tsx` 의 `ProjectCards` · `apps/web/build-test/rv-ws-workspace.test.ts` «검색 칸에 한글을 …»).
- **`editor-stack` 의 Chrome 은 bfcache 가 꺼져 있다** — Playwright 가 `--disable-back-forward-cache` 를 기본 인자로 준다. 다른 문서로 떠났다 «뒤로» 오는 판(지운 줄 안 화면 상태가 되살아나는가)은 `chromium.launch({ ignoreDefaultArgs: ['--disable-back-forward-cache'] })` 로 따로 띄운 브라우저에서 재고, bfcache 로 되살면 `load` 가 다시 안 오니 `goBack({ waitUntil: 'commit' })` 로 기다린다(`apps/web/build-test/rv-ad-admin.test.ts` «H3»).
- **쓰기를 내는 메뉴 · 단추는 키 반복으로도 잰다** — 고른 항목이 닫히며 포커스를 «…» 로 돌리면 누른 채인 Enter 가 단추를 다시 눌러 메뉴를 열고 첫 항목을 고른다(`apps/web/build-test/rv-ad-admin.test.ts` «H2»). playwright 의 `keyboard.down` 을 거듭 부르면 반복(`autoRepeat`)으로 나간다. 서버 기록 수에 더해 **누른 동안 메뉴가 다시 선 수**(`role="menu"` 가 DOM 에 새로 선 횟수 — `MutationObserver`)를 센다 — 사슬이 고르는 첫 항목이 서버 편집을 안 내면(입력을 여는 항목) 서버 값은 그대로다(`apps/web/build-test/fx-ad-repeat.test.ts` «아래로»).

## 캔버스 · 트리 · 끌기를 겨누기

- **캔버스 가장자리 자동 스크롤을 재는 판은 스크롤 그릇 `.wb-shell-canvas` 의 상자로 끝 띠를 잡고 판마다 그 `scrollTop` 변화를 카나리아로 센다** — iframe · `.wb-shell-canvas-surface` 의 상자는 문서 높이라 아래 끝이 창 밖이어서, 그 상자로 잡은 띠에 머문 판은 스크롤 0 인 채 «어긋남 0» 으로 끝났다. 띠를 잡는 꼴은 `apps/web/build-test/palette.test.ts` «판 위에서 카드를 쥐고 머뭇거려도 …» 의 `pane` 이다.
- **놓은 뒤 · 끌기를 그만둔 뒤 화면이 튀는지는 `scrollTop` 이 아니라 그 노드의 화면 자리로 잰다** — 문서 위쪽 높이가 줄면 `scrollTop` 은 그대로인 채 노드가 뛰고, `scrollTop` 이 바뀌는 것은 바닥에서 잘린 판뿐이다. 손 떼기 직전 미리보기의 화면 위 끝과 놓은 뒤 새 노드의 위 끝을 견주고, 구역 없는 대조군을 함께 둔다(`apps/web/build-test/zone-editor-review.test.ts` «L1»).
- **놓기 뒤의 화면 장치는 «놓기 없이 끝난 끌기» 를 끝마다 잰다 — Escape 만이 아니라 미리보기가 선 채 편집 없이 끝난 뗌도** — 뗌이 마지막 움직임에서 문턱 밖이면(CDP `Input.dispatchMouseEvent` 의 `mouseReleased` 를 움직임 없이 다른 좌표에) 다시 물은 답이 `null` 이라 편집 0 인데 미리보기는 서 있다. 옮기기 · 넣기를 따로 세운다 — 옮기기는 미리보기가 베낀 원래 노드가 늘 문서에 있어 «놓인 노드» 로 읽힌다.
- **스크롤 장치가 «한 번» 굴리는지는 `scroll` 이벤트가 아니라 그 스크롤 요소에 건 `scrollTop` setter 로 센다** — 이벤트는 프레임마다 합쳐진다. 요소에 `Object.defineProperty(el, 'scrollTop', { get, set })` 로 `Element.prototype` 의 서술자를 감싸 쓰기마다의 변화량을 모으고, 0 쓰기(다른 자리가 같은 값을 다시 씀)는 장치를 뗀 판에도 서는지로 가른다.
- **누름 · 키가 판을 바꾸는 판의 «튐» 은 끝 값이 아니라 그 사이의 최댓값으로 잰다** — 바뀐 판이 짧으면 `scrollTop` 이 잘려 끝 값은 늘 그대로다. 스크롤 상자에 `scroll` 리스너를 걸어 최댓값을 모으고(`apps/web/build-test/rv-ws-workspace.test.ts` 의 `verticalScroll`), 판에 구를 자리가 있는지(`scrollHeight − clientHeight > 0`)를 카나리아로 둔다 — 짧은 화면은 좁은 창에서도 구를 자리가 0 일 수 있다.
- **캔버스 노드를 누르는 실브라우저 판은 누를 점을 훑어 고른다** — 셸의 맨 위가 캔버스 iframe 이고(고른 노드 왼쪽 위 손잡이 · 오른쪽 패널이 안 덮음 — 창 1440 의 캔버스 칸은 페이지 폭 1280 보다 좁다) iframe 문서의 그 점의 가장 가까운 노드가 그 노드인 점이다(`apps/web/build-test/palette-chain.test.ts`). 이미 고른 노드를 다시 누르는 판은 «고름이 섰다» 를 기다림으로 못 가른다 — 점이 없으면 카나리아로 죽인다.
- **훑기 전에 대상을 `scrollIntoView` 로 들인다** — 창 밖의 칸은 `elementFromPoint` 가 `null` 이라 점이 없고, 카나리아가 결함 대신 «점 없음» 으로 죽는다(`apps/web/build-test/grid-row-pick.test.ts` 의 `pointOf`).
- **끄는 동안에는 훑기가 안 된다** — 끄는 장치가 캔버스 iframe 을 `pointer-events: none` 으로 막아 호스트의 `elementFromPoint` 가 iframe 을 못 본다(`apps/web/src/drag/use-pointer-drag.ts`). 겨눌 점은 쥐기 전에 훑고, 쥔 뒤 그 상자가 안 밀렸는지(`dragLayoutSettled` 뒤 같은 상자)를 카나리아로 둔다(`apps/web/build-test/page-layout-canvas.test.ts` «틀(GNB 링크) 위에 …»).
- **캔버스 사각형 판은 문서를 좁혀(뷰포트 폭 375) 덮을 상자 전체가 캔버스 칸 안에 서게 한다** — 1280 폭 문서의 전폭 노드(그리드 행 줄 · 글)를 덮는 사각형은 끝이 칸 밖이라 누름이 셸 겹(사이드바 · 칸 사이 손잡이)에 나 사각형이 안 선다(`apps/web/build-test/grid-marquee.test.ts`).
- **더블클릭으로 동작하는 장치는 끌기 뒤 누름을 `clickCount: 2` 로 낸 판으로 잰다** — CDP 마우스의 누름 수는 부르는 쪽이 정하고 브라우저는 그 값대로 `dblclick` 을 낸다. 끌기 장치가 끈 누름의 `click` 을 삼켜도 `dblclick` 은 서므로, `dblclick` 을 듣는 장치는 끌기 뒤 한 번 누른 손을 더블클릭으로 받는다. 몸통에 닿은 `click` 둘을 짝짓고 그 판을 케이스로 둔다(`apps/web/build-test/palette-double-click.test.ts` «끈 뒤의 누름»).
- **트리 줄이 다른 부모로 옮겨졌는지는 화면 차례로 재지 않는다** — 메뉴의 하위 메뉴는 그 메뉴의 페이지들 뒤에 서서, «나» 뒤의 «다»를 «나» 밑으로 옮겨도 화면 차례가 같다. 줄을 품은 메뉴 줄로 잰다(`apps/web/build-test/menu-realtime.test.ts` 의 `parentRow`).
- **구조 트리 줄을 셀 때는 구조 트리 칸으로 좁힌다**(`.wb-shell-region[aria-label="구조 트리"] [data-tree-row]`) — `[data-tree-row]` 는 메뉴 트리 줄에도 붙는다.
- **`shownDrops` 의 `parent` · `prev` · `next` 는 캔버스 DOM 의 이웃이다** — 탭 패널의 몸통은 탭 아래로 읽히고, 구역 안의 노드는 그 부모의 모든 구역 · 몸통을 화면 차례로 이은 줄에서 이웃을 잡는다. 서버 문서와 견주는 자는 그 차례로 펴서 견준다(`apps/web/build-test/canvas-drop-review.test.ts` 의 `domOrder`).
- **긴 문서에서 «칸의 이 높이»를 겨눈 점은 노드 사이의 틈일 수 있다** — 틈은 문서 안의 바탕이라 페이지 끝으로 읽힌다. 노드 곁을 재려면 노드 상자의 띠(위 · 아래 25%)를 겨눈다.
- **캔버스 문서는 same-origin iframe 이다 — 호스트 `document` · `window` 에 건 리스너는 캔버스 안의 `mousedown` · `keydown` · `pointermove` 를 못 받는다**(React 합성 이벤트는 portal 로 호스트 트리에 닿지만 네이티브 전역 리스너는 아니다). 전역 리스너를 새로 걸면 캔버스 문서에도 건다(`apps/web/src/canvas/canvas-document.tsx` 의 `useCanvasDocument` — 페이지를 옮기면 iframe 이 새로 서므로 이펙트의 의존에 둔다), 드래그는 `setPointerCapture` 로 붙잡는다. iframe 안 이벤트 대상은 그 창의 `Node` 라 호스트의 `instanceof Node` 가 거짓이다 — `nodeType` 으로 가른다.
- **에디터 뷰 모드의 «페이지 이동»(`navigate`)은 페이지를 안 옮긴다** — 알림 한 줄(«… 이 화면에서는 페이지를 옮기지 않습니다.»)만 선다. 뷰 모드 안에서 다른 페이지로 가는 판은 메뉴 트리 링크(`getByRole('link', { name, exact: true })`)로 세운다 — 번들은 그 단추가 다른 장 파일로 옮긴다.
- **에디터는 페이지를 열 때 캔버스 폭에 맞춘 배율(1 이하)로 연다** — 배율 100% 를 전제로 좌표 · 스크롤 · 배율 줄을 짓는 판은 시작에 `apps/web/build-test/editor-stack.ts` 의 `zoomToFull` 로 맞춘다. 축소 · 확대는 25% 눈금에 붙으므로 맞춘 배율(예: 63%)에서 한 번 누른 값은 ±25% 가 아니다(50% · 75%).

## 누름 뒤의 자리 · 겹침

- **뒤따르는 클릭을 삼키는 장치는 시간만으로 가르지 않는다** — 고른 항목이 연 확인 · 대화 상자를 곧바로 누르는 판을 먹는다. 첫 누름 자리를 함께 본다(`apps/web/src/shell/action-menu.tsx` 의 `DOUBLE_CLICK_SLOP`). `getComputedStyle` 은 상속 속성을 자식에게 물려 계산하지 않는다(`white-space` — 자식에서 빈 문자열) — 상속으로 덮인다는 주장은 실브라우저 값으로만 적는다.
- **판을 다시 싣거나 상태를 갈아 끼우는 단추를 새로 세우면, 그 클릭이 blur 로 내는 커밋과 단추의 요청이 서로 다른 연결로 겨룬다** — blur 커밋 칸에 친 채 눌러 두 요청의 앞섬(ms)을 재고, 한쪽 연결만 늦춘 판으로 뒤집히는지 본다(복원 배너 «다시 불러오기»: WS patch 가 GET 보다 8ms 앞 · WS 10ms 지연에 3/3 뒤집혀 «취소됐다»는 편집이 서버에 반영돼 있었다).

## 넘침 · 줄 수 · 그림으로 재기

- **잴 대상을 그 성질을 만드는 표지(클래스 · 속성)로 고르지 않는다** — 꺾임을 막는 `-nowrap` 조각으로 시각 칸을 고른 줄 셈은 그 클래스를 뗀 조각을 안 센다. 성질과 무관한 표지(그 값 전체를 감싼 상자 `.wb-shell-admin-when`)로 고르고, 표지를 뗀 변조로 한 번 센다(`apps/web/build-test/admin-screens.test.ts` 의 `measure`).
- **화면 넘침은 요소 상자로만 세지 않는다** — 끊을 자리 없는 낱말은 제 요소 상자 안에 선 채 글자만 넘치고(`overflow-wrap: normal`), `overflow: hidden` 조상은 넘친 글자를 잘라 숨겨 문서 `scrollWidth` 에도 안 뜬다. 글자 노드의 `Range.getClientRects()` 오른끝으로 잰다(`apps/web/build-test/theme-system-review.test.ts` 의 `TEXT_PAST_ROOT`). 넘침을 보일 표본 낱말은 끊을 자리 없는 영문으로 짓고 하이픈을 넣지 않는다 — Chrome 은 띄어 쓰지 않은 한글도 음절 사이에서 꺾어 한글 긴 낱말은 `overflow-wrap` 을 뗀 변조에도 안 넘치고, 하이픈이 있으면 그 뒤에서 줄을 바꿔 넘침이 사라진다(`apps/web/build-test/project-cards.test.ts` 의 `LONG_NAME`).
- **에디터 밖 화면의 넘침은 문서가 아니라 뼈대 상자(`.wb-shell-workspace`)의 `scrollWidth` 로도 잰다** — 뼈대가 창을 덮는 고정 상자라 안이 넘쳐도 문서는 안 넓어져 문서로 잰 넘침은 늘 0 이다(`apps/web/build-test/workspace-layout.test.ts` 의 `overflow`).
- **넘침을 일으키는 변조(최소 폭 · 고정 폭을 키움)는 넘칠 양을 그 판의 안쪽 여백보다 크게 짓는다** — 넘친 양이 여백 안에 떨어지면 창 · 뼈대 넘침이 0 이라 자가 아니라 변조가 약해서 산다(좁은 창의 내용 칸 `.wb-shell-workspace-main` 여백은 16px 이라, 카드 격자 최소 칸 260px 을 300px 으로 키운 변조는 창 320 에서 그 안에 떨어져 살았다 — `apps/web/build-test/rv-cd-cards.test.ts`).
- **글자 노드 `Range` 의 오른끝은 일부러 자른 글(`overflow: hidden` + `text-overflow: ellipsis` — 카드 슬러그)도 넘침으로 센다** — `getClientRects` 는 잘리기 전 글의 상자를 낸다. 줄임표로 자르는 요소를 빼고 세거나 걸린 글을 그림으로 열어 본다.
- **열을 두는 배치(쌍 격자 · `Grid` · 열을 정한 조회 폼)의 넘침은 좁은 창 문턱 바로 위 폭과 PPTX 캡처 폭(720 — `apps/api/src/services/screen-render-chromium.ts` 의 뷰포트)에서도 잰다** — 문턱 위에서는 열 수가 그대로라 칸이 가장 좁다. 1280 · 390 만 잰 판은 2열 폼 표의 세그먼트가 옆 쌍으로 넘치는 것을 못 봤고, 그 꼴이 PPTX 에 그대로 실렸다.
- **«보이는 구간» 은 스크롤 상자와 창(뷰포트)이 겹친 곳으로 셈하고, 그 장치는 창보다 긴 상자 판과 창이 상자를 다 담는 높은 창 판(1280×1500 · 세로 모니터 1080×1920)을 둘 다 잰다** — 상자만 보면 상자가 창 아래로 뻗은 판에서 팝업이 창 밖(상자 가운데)에 서고, playwright 의 누름이 «… intercepts pointer events» 로 한도까지 돈다. 구름 · 창 크기 바뀜에만 다시 재는 장치는 아무것도 안 구르는 높은 창에서 내용 높이가 바뀌면(같은 iframe 에 다른 문서를 실음) 다시 안 재 낡은 구간에 선다 — 짧은 창 판은 상자가 늘 굴러 다시 재므로 이것을 못 본다(`apps/web/src/canvas/canvas-popups.tsx` 의 `usePopupArea` · `apps/web/build-test/theme-preview.test.ts` «팝업이 보이는 구간에 선다 …» · `apps/web/build-test/rv-pv-preview.test.ts` «H1 …»).
- **내보낸 번들에서 테마의 좁은 창 media 를 잴 때는 화면 모드(`#wb-screen`)로 연다** — 번들의 문서는 iframe 이 아니라 media 가 창 폭을 보는데, 뷰어 셸이 서면 창 390 에서 문서 칸이 0 으로 눌려 «한 줄에 하나» 가 폭 0 상자로 늘 참이다. 문서 폭 · 칸 폭 하한을 카나리아로 둔다(`apps/web/build-test/layout-bundle.ts` 의 `openBundlePage` 의 `screen`).
- **번들 페이지에서 그린 글은 목업 칸(`.wb-export-canvas`)의 글로만 잰다** — 몸 전체는 페이지 데이터 JSON(`<script type="application/json">`)을 품어 문서 · 표의 글자가 그려지지 않아도 맞는다(`apps/api/build-test/screen-chromium.test.ts` «공통코드»).
- **표 칸의 글은 넘침과 함께 꺾인 줄 수로 잰다** — 자동 배치 표는 열을 글의 최소 폭(한글 한 음절)까지 줄인 뒤에야 굴러가, 칸 밖 글 0 인 채 «2026-07-04» 가 열 줄로 선다. 글자 노드 하나의 `Range.getClientRects()` 서로 다른 `top` 수를 칸마다 세고, 넓은 표의 표본은 자리표시자 고정 폭이 아니라 글 칸으로 짓는다. 표본에 띄어 쓰지 않은 한글 낱말과 붙임표가 든 날짜(«2026-07-04»)를 함께 둔다 — 낱말 단위 꺾기(`keep-all`)를 두어도 Chrome 은 `-` 뒤에서 끊는다.
- **새 컴포넌트는 좁은 칸(격자 배치 2열 · 폼 표 값 칸 · 카드) 안에 넣은 판으로도 잰다** — 테마의 접기(`@media`)는 창 폭을 보고 칸 폭을 모른다. 창 720 · 1000 에서 문서 `scrollWidth` 와 넘친 요소를 센다.
- **«접히지 않는다» 는 «보인다» 가 아니다** — 통지 · 알림을 숨기지 않는 설계는 접힘(`scrollHeight`)만이 아니라 **창 안에 닿는지**(`scrollIntoView` 뒤 창 안 · 실브라우저)도 잰다. 그릇이 `overflow: visible` 인 채 창을 넘으면 접힘 0 이어도 마지막 항목이 닿을 길이 없다(`apps/web/build-test/n36-notice-floor.test.ts`). **잘리지 않는다도 «보인다» 가 아니다** — 넘친 조각은 뒤에 그려지는 형제의 바탕(격자의 다음 칸)에 덮일 수 있다. 그 조각의 가운데에서 `elementFromPoint` 가 그 조각(의 자손)인지를 함께 잰다(`apps/web/build-test/admin-look.test.ts` 의 `CLIPPED`)
- **«창 안에 선다» 를 재는 판은 새 페이지에서 그 걸음만으로 세운다** — 한 탭에서 걸음을 이어 재면 앞 걸음이 굴려 둔 자리를 물려받아 창 밖에 서는 답을 창 안으로 읽는다(`apps/web/build-test/rv-pv-preview.test.ts` «M2b …»).
- **글자가 몇 줄인지는 글자 노드 하나의 `Range.getClientRects()` 서로 다른 `top` 수로 센다** — 요소의 `getClientRects()` 는 블록 상자 하나를 내 접힘을 0 으로 세고, 컨트롤을 품은 요소의 범위는 그 컨트롤의 상자가 섞여 거짓 두 줄을 낸다.
- **테두리 · 그림자로 그린 금은 상자 좌표로 못 잰다 — 찍은 그림의 픽셀 띠로 센다.** `page.screenshot({ clip })` 의 PNG 를 `page.evaluate` 안에서 `Image` → `canvas` 로 풀고(저장소에 PNG 디코더가 없다) 금이 설 1px 띠에서 그 색인 픽셀 수를 띠 폭과 견준다. 색은 그 요소의 `getComputedStyle` 로 읽는다 — 셸 토큰(`--wb-shell-*`)은 `:root` 가 아니라 `.wb-shell` 에 있어 `document.documentElement` 에서 읽으면 빈 글자다(`apps/web/build-test/tab-head-rows.test.ts` 의 `measure`).

## 연결을 늦추고 끊기

- **서로 다른 연결로 가는 두 메시지의 도착 순서에 기대는 판정은 앞섬(ms)을 재서 적는다.** localhost 는 두 연결의 지연 차가 0 이라 순서가 늘 보내는 순서다 — «대개 WS 프레임이 게시 응답보다 먼저»의 앞섬은 4–8ms 였고 WS 를 5ms 늦추자 뒤집혀 번호가 남의 노드에 붙었다. 한쪽 연결에 지연 프록시를 두고 뒤집히는 지연을 찾는다. 앞섬이 망의 흔들림(수 ms)보다 작으면 «대개»가 아니다. 방송(WS)과 그 쓰기의 REST 응답도 두 연결이다 — 방송은 연결마다 권한을 물은 뒤 보내 응답보다 늦을 수 있다(응답을 받은 순간 시작한 일이 그 방송보다 앞선다고 셈하지 않는다). 서버 → 브라우저 방향만 늦추는 도구는 `editor-stack.ts` 의 `startDownDelay` 다.
- **방송에서 제 연결을 빼는 판을 잴 때는 `joined`(연결 id)를 받은 뒤에 보낸다** — 그 전의 쓰기는 연결 id 없이 나가 제 방송을 받아 다른 판이 된다.
- **WS 를 늦춘 탭(`startWsDelay`)도 `joined` 를 받은 뒤에 누른다** — 그 전의 편집은 실시간 채널이 없어 REST 로 나가 늦춘 판을 안 잰다. 받은 프레임에서 `joined` 를 확인하고, 판이 섰는지는 `patch-error` → `patch-ack` 차례로 적는다.
- **«뒤에 줄 선 편집도 버려진다» 를 재는 판은 앞 편집과 다음 편집 사이의 기다림(통지 · 화면 `settle`)의 합을 늦춘 지연보다 짧게 둔다** — 길면 고치기 전 판에서도 거절 · 되싣기가 먼저 끝나 다음 편집이 줄 서지 않고, 케이스는 다른 값으로 죽어 그 판이 안 선 것이 안 보인다. 고침을 뗀 판에서 다음 편집이 실제로 버려지는지(서버 값)를 한 번 본다(`apps/web/build-test/zone-editor-review.test.ts` «H1» — 지연 2s · 통지 300ms).
- **REST 로 서버 값을 기다린 뒤 키를 누르는 케이스는 ack(WS)가 아직 안 닿은 판을 낸다** — 되돌리기 단추 · 화면 같은 상태를 기다린 뒤 누르거나, `startDownDelay` 판을 따로 세운다.
- **문서 편집 묶음에 `test` 를 더하는 고침의 경주 케이스는 `test` 만 막는 꼴(`replace` · `remove`)을 세운다** — 서버는 낡은 `baseSeq` 를 늘 `stale` 로 거절하고, `test` 를 돌리는 것은 남의 판 위로 다시 얹는 리베이스다. 칸을 만드는 `add` 는 리베이스의 전제(`store/anchored-ops.ts` 의 `premise.had`)가 따로 막아 `add` 판만 재면 `test` 를 뗀 변조가 산다(`apps/web/build-test/state-tree.test.ts` «남의 설명이 내 화면에 닿기 전에 …»).
- **전제를 칸 하나로 세우면 그 묶음이 읽어 베끼는 칸을 전부 센다** — 묶음이 노드를 통째로 베끼면(떼어 내기의 뒤 행 · 복제) 그 노드의 모든 칸이 전제다. 재현한 칸 하나만 `test` 로 묶으면 같은 판의 다른 칸(행 꼴 · 제 칸 글 · 보임)이 남의 고침을 말없이 걷는다. 칸마다 `test` 를 늘리지 말고 노드 값 하나를 `test` 한다 — 남이 없던 칸을 처음 단 판(보임 · 별칭을 처음 닮)은 없는 경로라 칸마다의 `test` 로 못 가르고, 노드 값 `test` 는 리베이스가 노드 id 로 경로를 다시 지어 남이 옮겨도 맞는다. 닿기 전 판은 칸마다 하나씩 세우고 **있던 칸을 바꾸는** 픽스처로 짓는다 — 그래야 칸 하나만 전제에서 뺀 변조가 그 판만 죽인다.
- **리베이스가 끼는 겹침 판은 «서버에 닿음» 이 아니라 «그때의 서버 = 화면 · 늦춘 시간 뒤에도 서버 그대로» 로 기다린다** — 남의 쓰기가 먼저 서버에 서고 내 묶음은 그 프레임을 받은 뒤 리베이스되어 나가, 첫 «닿음» 은 내 묶음이 얹히기 전이다. 서버를 매번 다시 읽어 견주고, 걸음의 값을 그 기다림 뒤의 서버로 적는다(`apps/web/build-test/grid-row-actions.test.ts` «닿기 전»).
- **실브라우저로 끊김을 잴 때는 api 연결만 골라 끊는다.** 브라우저와 개발 서버 사이에 TCP 프록시를 두고 요청 줄(`GET /api/…/ws` · `PATCH …/ops`)이나 WS 프레임으로 골라 RST 한다 — 모든 소켓을 끊으면 HMR 이 페이지를 새로고침해 측정이 사라진다. `context.setOffline` 은 열린 WebSocket 을 안 끊어 끊김 판이 못 된다. **에디터의 편집은 WS(`patch` 프레임)로 나간다** — `page.route` 로 `…/ops` 를 가로채 편집 실패를 흉내 내면 가로챈 수 0 인 채 편집이 서버에 닿는다(REST 는 실시간 채널이 없을 때의 길이다 — `apps/web/src/edit/use-edit-commit.tsx`). 편집 실패는 `page.routeWebSocket` 으로 `patch` 프레임을 받아 `patch-error` 를 돌려주는 판으로 세우고, 가로챈 수를 카나리아로 적는다.

## CSS 를 읽는 판

- 루트 `vitest.config.ts` 의 `css.include` 는 unit 프로젝트에만 있어 `--project build` 에서 `theme.css?raw` 는 빈 글자로 읽힌다.
- **Why:** 빈 글자와 견주는 단언(`toContain(css.slice(0, 200))`)은 `toContain('')` 이 되어 늘 참이다 — system-admin build-test 가 그렇게 아무것도 안 쟀다.
- **How to apply:** build-test 에서 소스 CSS 가 필요하면 `readFileSync` 로 읽고 `length > 0` 카나리아를 함께 둔다. 빌드된 `theme.css` 는 줄인 글자라 소스와 글자로 견주지 않는다 — 토큰 기본값(`--wb-<키>: <값>;`)처럼 뜻이 같은 조각으로 잰다.
- **스크래치 탐침 설정도 같다** — 루트 설정에서 `resolve` · `esbuild` 만 실은 스크래치 설정은 `css.include` 가 없어 `ADMIN_V0_CSS` 같은 `?raw` CSS 가 빈 글자다(기본테마 CSS 없이 잰 판이 «세그먼트 규칙이 안 먹는다» 로 읽혔다). 탐침은 테마 CSS 를 `readFileSync` 로 읽고 `length > 0` 카나리아를 둔다.
- **테마 CSS 만 실은 정적 판은 토큰이 비어 크기가 실제와 다르다** — 테마 규칙은 `var(--wb-…)` 로 크기를 읽어, 토큰이 없으면 브라우저 기본값(16px)으로 잰다. `@wirebound/themes` 의 `tokensCss(manifest)` 를 먼저 싣고 잰다.
- **내보낸 번들(file://)의 시트는 CSSOM 으로 못 읽는다** — 번들 페이지에서 `document.styleSheets[…].cssRules` 는 file:// 시트에 `SecurityError` 를 던지고, 감싼 `try` 가 조용히 넘겨 «규칙 0 개 걷음» 인 채 원래 테마로 잰다(1.7.0 근사 판이 두 번 그렇게 섰다). 테마 규칙을 걷거나 바꾼 판은 번들의 `assets/theme/theme.css` 를 열기 전에 파일째 고치고(postcss), 걷은 규칙 수 · 남은 셀렉터 수를 카나리아로 적는다.
- **셸 시트에서 모양을 바꾸는 새 규칙은 같은 요소에 걸린 공용 꼴(`.wb-shell-control` 등)보다 앞에 놓이면 같은 특이도에 진다** — jsdom 은 계산된 스타일이 없어 못 본다. 실브라우저에서 그 요소의 계산된 값(크기 · 모서리)을 단언한다(`apps/web/build-test/right-panel.test.ts` «칸 배치» 의 스위치).

## 번들 · 소스를 바꾼 판

- **한 워크트리에서 한 에이전트가 소스를 고치는 동안 탐침을 돌리면 반쯤 고친 소스를 읽는다** — 탐침은 재는 경로의 diff 가 비었는지 보고 재거나 `git show HEAD:<파일>` 사본으로 재고, 어느 소스로 쟀는지 적는다.

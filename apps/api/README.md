# @wirebound/api

Fastify 5 기반 REST + WebSocket 서버. 설계서 편집을 지원하는 백엔드다.

필요한 것: Docker, Node ≥ 22.18, pnpm(까닭은 docs/guides/development.md 「필요한 것」 절).

## 기동 절차

**저장소를 세우는 순서는 [`docs/guides/development.md`](../../docs/guides/development.md)에 있다** — Postgres·설치·
빌드·`.env`·마이그레이션까지 한 자리다. **여기 두 벌로 적지 않는다.** 이 문서가 소유하는
것은 **이 서버의 계약**(아래 *"API 개요"* 이하)이고, 아래 두 절은 그 계약에 붙는
서버만의 사정이다.

```bash
pnpm --filter @wirebound/api dev            # tsx watch 로 띄운다
pnpm --filter @wirebound/api migrate        # 마이그레이션 최신화 + 계정 시딩 (아래)
pnpm --filter @wirebound/api migrate:down   # 가장 최근 것 하나만 내린다 (0040 부터는 내릴 수 없다)
pnpm --filter @wirebound/api reset-password <이메일>   # 비밀번호를 바꾼다 — 터미널에서 숨겨 묻는다 (docs/guides/development.md 「비밀번호를 잊었다」)
pnpm --filter @wirebound/api unlock-login <이메일>     # 로그인 막힘을 푼다 — 떠 있는 api 에 보낸다 (docs/guides/development.md 「에디터가 뜨는데 로그인이 안 된다」의 ⓓ)
pnpm --filter @wirebound/api admin grant|revoke <이메일> · admin list   # 인스턴스 관리자를 주고 거둔다 (아래 «인스턴스 관리자»)
```

### `migrate` 가 첫 계정을 만든다 — **링크 없는 가입 라우트가 없기 때문이다**

서버의 명령은 `bin/wirebound-server` 하나에 모여 있다(`serve` · `migrate` · `migrate status` · `config check` · `grant-app-login` · `admin` · `reset-password` ·
`unlock-login`). 개발에서는 `.env` 를 함께 읽는 `pnpm --filter @wirebound/api server <명령>` 으로 부른다. `migrate` 는 sillplate 의
core 마이그레이션을 먼저 올리고 이 앱의 것을 올린다. `serve` 는 둘 중 하나라도 밀렸으면 뜨지 않는다. `MIGRATE_ON_START=true` 면 뜨기 전에
`migrate` 와 같은 일을 한다.

`migrate` 는 마이그레이션을 **다 올린 뒤** `WIREBOUND_SEED_USER_EMAIL`·`WIREBOUND_SEED_USER_PASSWORD` 가
있으면 계정 하나를 만든다. **계정이 생기는 길은 이것과 인스턴스 관리자가 만든 초대 링크로 하는 가입(아래 «계정 — 초대 · 비활성화 ·
재설정 · 기록») 둘이다** — 새로 세운 서버의 첫 관리자는 이 길로만 선다(`WIREBOUND_SEED_USER_ADMIN`). 값 넷의 설명은 `.env.example` 이 소유한다
— 여기 두 벌로 적지 않는다.

| 무엇이 있나 | 무엇을 하나 | 종료 코드 |
|---|---|---|
| 아무것도 없다 | 마이그레이션만 올리고 **건너뛴다고 한 줄 말한다** | 0 |
| 이메일·비밀번호 | 만든다. **만들었다고 말한다**(이메일까지) | 0 |
| 그 이메일이 이미 있다 | **그대로 둔다 — 비밀번호를 안 덮는다.** 그렇다고 말한다 | 0 |
| 하나만 줬다 / 값이 나쁘다 | **안 만든다.** *"최초 계정을 만들지 못했습니다. 마이그레이션은 적용했습니다"* 를 이유와 함께 찍는다 | **1** |

**비밀번호는 어느 갈래에서도 안 찍힌다** — 이메일은 찍는다. 그 성질은
`test/seed-user.test.ts` 가 출력 전문을 읽어 잰다.

**`migrate:down` 은 내린 마이그레이션이 만든 표 · 칸의 데이터를 버린다 — 되돌리기는 데이터를 잃는다.** 다시 올려도
돌아오지 않는다. 눈에 안 띄게 잃는 것이 묘비다: `0013-comment-tombstones` 까지 내렸다 올리면 지운 게시의 키가
사라져 같은 키 재전송이 **201**(지운 말이 되살아남)이다 — 내리기 전에는 409 `idempotency-key-deleted`(아래 «멱등 키»).
`0015-comment-revision-seq` 를 내리면 재생이 앞 게시의 번호 프레임을 다시 보내지 못한다.

**`0025-state-visibility` 는 되돌릴 수 없다.** 문서를 판 2(상태 영역 → 노드 보임)로 옮겼고 판 1 의 상태 영역을 다시 지을 수 없다 —
페이지 · 모듈 · 레이아웃이 하나라도 있는 DB 에서 `migrate:down` 은 그 마이그레이션에서 «백업에서 복원하세요» 로 멈춘다(셋 다 빈 DB 는
내려간다). 옛 판 서버로 돌아가려면 0025 앞에 뜬 백업을 쓴다. 테스트의 왕복(`test/global-setup.ts`)은 테스트 DB 의 프로젝트를 비운 뒤 돈다.

**`0028-node-zones` 도 되돌릴 수 없다.** 문서를 판 3(노드 구역 — 탭 이름 배열 → `TabPanel` 노드 · `switchTab` 의 탭 번호 → 패널 id ·
검색폼 · 입력폼의 기본 단추 둘 → `zones.actions`)으로 옮겼다. 옮기는 자리는 `pages` · `layouts` · `modules` · `personal_modules` ·
`snapshots.payload` 의 페이지 · 레이아웃 문서다(스냅샷의 판 1 문서는 먼저 판 1 → 2 를 탄다). `revisions` 는 안 옮긴다 — 옮기기 전
편집의 되돌리기는 옛 경로(`/props/tabs` 등)를 가리켜 건너뛰어진다. 판 2 → 3 단계는 이 파일에만 있어 런타임은 판 1 · 2 문서(가져오기 ·
클립보드 · 판 2 스냅샷의 복원)를 «버전 2에서 올릴 마이그레이션이 없습니다» 로 거절한다. 내리기는 0025 와 같다 — 페이지 · 모듈 ·
레이아웃 · 스냅샷이 하나라도 있으면 «백업에서 복원하세요» 로 멈춘다.

**`0029-compose-field` 도 되돌릴 수 없다.** 문서를 판 4(조합 입력 — `Field` 의 `control` · `placeholder` · `disabled` · `invalid` → 값 칸의
조각 노드)로 옮겼다. `control` 마다 조각이 서고(`text` · `number` → `Input` · `select` → `Select` · `date` → `DateInput` · `dateRange` →
`DateInput` · `Affix '~'` · `DateInput` · `checkbox` → `CheckboxGroup` · `radio` → `RadioGroup` + `variant: 'radio'` · `textarea` → `TextArea` ·
`file` → 읽기 전용 `Input` · `Button '파일 선택'`), 그 prop 이 있는 조각에만 안내 문구(빈 글은 빼고) · 비활성 · 오류를 옮긴다. 노드 id 는
그대로라 코멘트 · 번호가 안 끊긴다. 옮긴 prop 을 바꾸던 `setProp` 은 그 prop 을 가진 조각마다 하나씩 늘어난다(기간의 두 날짜 칸 · 파일의 입력과 단추). 옮기는 자리 · `revisions` ·
내리기는 `0028` 과 같다 — 스냅샷의 판 1 · 2 문서는 먼저 `0028` 의 얼린 판 2 → 3 을 탄다. 런타임은 판 3 문서를 «버전 3에서 올릴
마이그레이션이 없습니다» 로 거절한다.

**`0031-entry-form-table` 은 문서 판을 안 바꾼다(4 그대로).** 입력폼 몸통에서 잇단 `Field` 묶음마다 `FormTable`(props · 구역 없음 = 1 열)
하나로 감싼다 — 필드 노드는 id · props · 값 칸 · 몫 · 별칭 · 상태 보임 · 표지 · 상호작용째 옮겨 코멘트 · 번호가 안 끊긴다. 옮기는 자리는
`0028` 과 같다. 감싼 페이지의 `head_seq` · `structure_seq` 를 하나 올린다 — 감싼 뒤 옛 좌표(`…/children/1`)가 다른 노드를 가리키므로,
옮기기 전 판을 바탕으로 한 편집이 엉뚱한 노드를 고치지 않고 `stale` 로 거절된다(그 번호의 `revisions` 행은 없다). 내리기는 이 꼴의 폼 표
(노드 칸이 `id` · `type` · `children` 뿐이고 자식이 다 `Field`)를 풀고 푼 페이지의 번호를 또 올린다 — 사람이 지은 같은 꼴의 표도 풀린다.

**`0032-list-data-grid` 는 문서를 판 5 로 올린다.** 판 4 문서는 `List` 가 없어도 전부 판 5 가 된다(런타임에 판 4 → 5 단계가 없어 판 4
문서는 «지원하지 않는 문서 버전» 이다). `List` 는 같은 id 의 `DataGrid` 가 된다 — 열 이름마다 `GridColumn`(셀 틀 «—») · `items` 는
`GridRow` 의 `repeat`(50 에서 자른다) · `pagination` 은 바닥의 `Pagination` · `selectable` 은 `select`(`check` · `none`) · `selected` ·
`disabled` 는 행 꼴(`tone`). props 가 없던 `List` 는 옛 기본값(열 셋 · 5 줄 · 바)으로 짓는다. 별칭 · 표지 · 상태 보임 · 상호작용 · 머리
구역은 그대로라 코멘트 · 번호가 안 끊긴다. `selectable` 을 바꾸던 `setProp` 만 `select` 로 옮기고, 다른 옛 prop 을 바꾸던 액션은 남아
검증 경고(`invalid-interaction-prop`)가 그 자리를 말한다. 옮기는 자리는 `0028` 과 같다. `List` 를 옮긴 페이지만 `head_seq` ·
`structure_seq` 를 올린다(`0031` 과 같은 까닭). 내리기는 `DataGrid` 를 `List` 로 다시 짓고(셀 틀 · 제 칸 · 열 묶음 · 바의 props 는
버린다) 그리드 밖의 `Pagination` 을 걷는다.

**`0032` 앞에 저장된 기본테마(1.6.0 이하)에 고정된 프로젝트는 그리드를 SDK 기본 모양(테두리 없는 표)으로 그린다** — 그 판은
`DataGrid` 를 모른다. 프로젝트 설정에서 테마를 1.7.0 이상으로 올리면 기본테마 꼴이 된다. 그 판의 manifest 는 옛 `List` 를 선언하므로,
내보내기(HTML 번들 · PPTX)는 저장된 패키지를 다시 읽을 때 카탈로그에 기대는 검사(없는 컴포넌트 · 그 컴포넌트의 변형 · 숨길 prop)를 안
본다(`readWbtheme` 의 `stored`). 올리기 · 빌드 · 시딩은 그대로 엄격하다.

**`0033-modal-popup` 은 문서 판을 안 바꾼다(5 그대로).** «팝업 열기»(`openModal`)가 가리키는 페이지의 뿌리를 `Popup`(제목 = 페이지 제목)으로
바꾼다 — 몸통은 그대로이고 «바닥» 구역은 안 만든다. 대상은 프로젝트마다 그 프로젝트의 페이지 · 레이아웃 · 모듈 · 그 프로젝트 멤버의 개인 모듈에서
모아 그 프로젝트 트리로 풀고, **한 페이지로 풀리는 것만** 옮긴다(둘 이상 · 없는 대상 · 빈 대상은 그대로 — lint «대상이 팝업이 아님» 이
말한다). 스냅샷은 payload 의 메뉴 · 페이지 · 레이아웃으로 같은 셈을 한다. 좌표가 안 바뀌어 `head_seq` · `structure_seq` 는 그대로다.
옮긴 수를 `  · 0033-modal-popup: 팝업으로 변경한 페이지 N개 · 스냅샷 M개에서 변경한 페이지 K` 한 줄로 찍는다. 내리기는 `Popup` 뿌리를 **전부**
`Page` 로 — `props` 를 걷고 «바닥» 노드를 몸통 끝에 붙인다(사람이 새로 만든 팝업 페이지도 내려간다).

**`0035-tree-items` 는 문서를 판 6 으로 올린다.** 판 5 문서는 `Tree` 가 없어도 전부 판 6 이 된다. `Tree` 의 글 목록(`items`) · 깊이(`depth`)는
`{ label, open?, children? }` 계층이 된다 — 판 5 화면 그대로(항목 i 의 단 `i % depth` · 단 L 은 앞의 가장 가까운 단 L − 1 의 자식 · 자식을
가진 항목은 펼침 · `depth` 는 걷는다 · 항목이 없던 트리는 옛 기본값 · 101 째부터는 버린다). 규칙은 `@wirebound/schema` 의 `migrate-tree-items.ts`
가 갖고 이 마이그레이션은 그 함수를 부른다 — 같은 단계가 런타임 사슬에도 있어 판 5 문서를 보내는 입구(페이지 JSON · 클립보드 · REST)도 같은
값을 얻는다. 옮기는 자리는 `0028` 과 같다. 트리를 옮긴 페이지만 `head_seq` · `structure_seq` 를 올린다(`0031` 과 같은 까닭). 내리기는 항목을
위에서 아래로 편 글 목록과 가장 깊은 단(`depth`)으로 되돌린다 — 판 5 화면은 `i % depth` 로 단을 지어 계층을 다시 못 낸다(펼침도 버린다).

**`0037-page-layout` 은 문서를 판 7 로 올린다.** 페이지 문서에 레이아웃(`layout`)을 채운다 — 뿌리 `Popup` 이면 `popup`, 그 밖은 `blank`(판 6 의
화면 그대로). 규칙은 `@wirebound/schema` 의 `migrate-page-layout.ts` 가 갖고 런타임 사슬에도 있다. 옮기는 자리는 `pages` 와 `snapshots.payload` 의
`pages[]` 다. 있던 경로가 안 바뀌어 `head_seq` 를 안 올린다. 내리기는 `layout` 을 지우고 판 6 으로 — 빈 · 서브페이지의 구별을 잃는다. 편집 이력(`revisions`)의 `ops` · `inverse` 에서도
`/layout` 연산을 걷고(내린 판의 경로 검사가 모른다), 둘 다 빈 revision 은 지운다.

**`0038-drop-layouts` 는 레이아웃 표를 걷는다.** `projects.default_layout_id` 와 `layouts` 를 걷고 판 4 이하 스냅샷 payload 의 `layouts` 키를 뺀다 — 판 숫자는 그대로다(복원이 판 숫자로
테마 바인딩 · 공통코드 표의 갈래를 가른다 — `services/restore-plan.ts` 11 · 12단계). 내리기는 표 · 칼럼을 빈 채로 다시 세우고 판 5 payload 를 판 4 로
내리며 모든 payload 에 `layouts: []` 를 싣는다 — 레이아웃 행은 다시 짓지 않는다(옛 판의 복원은 빈 집합끼리
견줘 맞는다. 행을 지으면 그 복원이 409 로 막히고 그 아래 `down` 들이 레이아웃 수로 멈춘다).

**`migrate:down` 은 계정을 안 건드린다.** 시딩이 마이그레이션 **파일 안**이 아니라 CLI
진입점에 있기 때문이다 — 계정을 마이그레이션 파일로 만들면 롤백이 남의
계정을 지우게 된다(`src/db/seed-user.ts` 의 머리말이 그 판정을 든다).

### 인스턴스 관리자

테마 패키지를 올리고 숨기고 스타터 템플릿을 내려받고, 사람을 들이고 내보내는 사람이다(spec `docs/superpowers/specs/2026-09-27-code-themes-design.md`
「인스턴스 관리자」 · `docs/superpowers/specs/2026-10-31-workspace-admin-design.md`). 프로젝트 역할과 별개이고 프로젝트 권한을 넓히지 않는다
(아래 «계정 — 초대 · 비활성화 · 재설정 · 기록»). 관리자를 주는 길은 셋이다 — **관리자가 아닌 사람이 요청으로 관리자가 되는 길은 없다.**

| 길 | 무엇 |
|---|---|
| `WIREBOUND_SEED_USER_ADMIN=1` (시딩과 함께) | **새로 만든** 계정을 관리자로 만든다. 이미 있는 계정은 바꾸지 않고 `admin grant` 명령을 말한다(비밀번호를 덮어쓰지 않는 것과 같은 판정) |
| `admin grant <이메일>` · `admin revoke <이메일>` · `admin list` | 대상 DB 를 먼저 말한다. 0 바꿨다 · 1 바꾸지 않았다(이미 그렇다 · 계정 없음 · 비활성 계정의 지정 · 이메일 형식 아님) · 2 인자가 어긋났다. 관리자가 0 명일 때 되살리는 길이다 — 해제는 API 와 같은 함수라 그 사람이 만든 링크를 거두고, 둘 다 기록에 «서버 명령» 으로 남는다 |
| `POST · DELETE /api/admin/users/:userId/admin` | 이미 관리자인 사람이 한다. 자기 자신 · 비활성 사용자는 안 된다 |

**판정은 요청마다 DB 에서 읽는다** — `revoke` 는 그 사람의 다음 요청부터 먹는다(세션은 그대로). 관리자 쓰기는 같은 트랜잭션 안에서
자격 · 관리자 표시를 다시 보므로(`src/auth/admin.ts`의 `recheckInstanceAdmin`) 강등 · 로그아웃과 겹친 쓰기는 되돌아간다(403 · 401). 테마
쓰기(업로드 · 숨김)는 쓰기 뒤에, 사용자 · 링크 · owner 를 바꾸는 쓰기는 쓰기 **앞**에 다시 본다(아래 «잠금 차례»).

### 시스템 테마 — 기동 때 넣는다

저장소 빌드(`pnpm build`)가 `system-themes/<이름>/dist/<id>-<version>.wbtheme` 를 낸다 — 지금 시스템 테마는 `system-admin`(보이는 이름
«기본테마») 하나다. **api 는 기동할 때 그 파일들 가운데 DB 에 없는 `id@version` 만 넣고**(올린 사람 없음), 테마가 빈 프로젝트를
`system-admin` 의 최신판으로 채운다(`src/services/system-themes.ts`). 테스트 앱도 `buildApp` 으로 서므로 같은 길을 탄다. 찾는 곳은
`WIREBOUND_SYSTEM_THEMES_DIR`(비우면 저장소의 `system-themes`)이고, **`package.json` 이 있는 테마 디렉터리만** 읽는다 — 저장소에서 걷은 테마는
체크아웃에 무시된 `dist` 를 남기는데(`git pull` 은 추적 파일만 지운다), 그것을 읽으면 걷은 테마가 새 DB 에 숨김 없이 다시 들어온다.

**저장소가 더는 내지 않는 시스템 테마**(`system-commerce` · `system-docs` · `system-portal` · `system-saas-marketing`)는 패키지 행이 남고
숨겨져 있다 — 행은 지우는 길이 없고, 그 판을 가리키는 판 3 스냅샷의 복원이 행에 기댄다(없으면 409 `missing-theme`). 마이그레이션
`0027-retire-system-themes` 가 그것에 고정한 프로젝트를 그때 DB 에 있는 `system-admin` 의 숨기지 않은 최신판으로 옮기고(토큰은 테마
바꾸기와 같게 잇고 `theme_rev` 를 올린다) 넷의 판을 숨긴다. `migrate` 는 api 기동의 시딩보다 먼저 돌므로 그 판은 그 기동이 새로 넣는
판이 아니라 이미 들어 있던 판이다(옮긴 프로젝트에 «새 버전» 이 뜬다). 옮기기 전 스냅샷을 복원하면 숨긴 그 판으로 돌아간다. `down` 은 되돌리지 않는다(옮기기 전 바인딩을 적어 두지
않았다) — 되돌린 배포에서 넷을 다시 쓰려면 관리자가 테마 관리 화면에서 판을 되살린다.

| 기동이 멈추는 갈래 | 문장 | 고치는 법 |
|---|---|---|
| 산출물이 하나도 없다 | «시스템 테마의 빌드 결과가 없습니다 … `pnpm build`를 먼저» | 저장소 뿌리에서 `pnpm build` · `WIREBOUND_SYSTEM_THEMES_DIR` 를 줬으면 그 아래 테마 디렉터리마다 `package.json` 이 있는지 본다 |
| 같은 `id@version` 인데 sha256 이 다르다 | «이미 저장한 버전의 내용이 변경되었습니다: system-admin@0.1.0. 테마의 버전을 올리세요» | 그 테마의 `version` 을 올린다 — 이미 그 판에 고정한 프로젝트 · 스냅샷이 «그때 그 화면» 을 잃지 않게 |
| 검증을 못 지난다(이슈 · `system-` 이 아닌 id · SDK 범위 밖) | 까닭과 파일 경로 | 테마를 고친다 |

시스템 테마의 `build` 스크립트는 **자기 `dist` 를 비우고** 낸다(테스트의 global-setup 도) — 판을 올린 뒤 옛 판 이름의 산출물이 남아 시딩이
그것까지 읽는 일이 없다(작성자 프로젝트의 `wb-theme build` 는 `dist` 를 안 비운다).

**판마다 sha256 을 저장소에 적어 둔다 — 테마마다 `system-themes/<이름>/checksums.json`**(`"<id>@<version>": "<sha256>"` — 그 디렉터리
테마의 줄만. 테마를 나란히 고치는 작업이 한 파일의 이웃한 줄을 고쳐 병합이 부딪히지 않게 가른다). 위 둘째 갈래는 그 판을 이미
넣은 DB 에서만 서고 테스트 DB 는 늘 새로 올리므로, 판을 안 올린 소스 변경은 테스트를 지나 배포된 뒤에야 기동을 멈춘다. 그래서
`apps/api/test/system-theme-checksums.test.ts` 가 이 실행에서 다시 빌드한 산출물을 표와 견준다 — 어긋나면 **그 테마의 `version` 을
올리고 표에 새 줄을 더한다. 이미 배포한 판의 줄은 고치지 않는다.** 빌드 의존(번들러 등)이 바뀌어 출력이 달라져도 같은 케이스가 같은
문장으로 죽는다. 다른 기계에서도 같은 바이트다 — `docker build --target build` 이미지 안(Linux)에서 지은 `system-admin-0.1.0.wbtheme` 의
sha256 이 macOS 빌드와 같은 `5ff20aed…` 였다(`docs/superpowers/plans/2026-09-28-a3-report.md` Task 4 — 같은 lockfile 판). 다시 재는 법:
`docker build --target build -t <이름> .` 뒤 `docker run --rm <이름> sha256sum /app/system-themes/admin/dist/system-admin-0.1.0.wbtheme` 를
`system-themes/admin/checksums.json` 의 그 줄과 견준다. 같은 입력이면 빌드가 같은 바이트를 낸다(`packWbtheme` 이 항목 시각 · 차례를 고정한다) — 다시 빌드한 것만으로는 sha256 이 안 바뀐다. 운영
이미지는 `Dockerfile` 의 빌드 단계가 `pnpm build` · `pnpm build:template` 을 돌리고 `/app` 을 통째로 옮겨 싣는다. 관리자가 내려받는
스타터 템플릿 zip 은 `pnpm build:template` 이 `packages/theme-kit/dist/wirebound-theme-starter.zip` 에 짓는다(`WIREBOUND_THEME_TEMPLATE_ZIP` 으로
바꾼다 — 없으면 내려받기가 404 로 그 명령을 말한다).

### 이 서버가 env 를 읽는 방식

`dev`·`start`·`migrate`·`migrate:down`·`reset-password`·`admin`·`unlock-login` 스크립트가 전부 `tsx`에
`--env-file-if-exists=.env`를 붙여 실행하므로(`apps/api/package.json` — 그 플래그는 Node 22.9 부터이고 이 저장소의 하한은 그보다 높다),
`apps/api/.env`가 있으면 자동으로 읽는다 — 이 프로젝트는 `dotenv` 같은 별도 패키지를
쓰지 않는다.

`.env` 파일 없이 셸에 직접 `export DATABASE_URL=...` 해도 그대로 동작한다
(`--env-file-if-exists`는 파일이 없어도 에러 없이 넘어가고, 파일이 있어도 **이미 셸에 있는
값을 덮어쓰지 않는다** — 둘 중 하나만 있어도, 둘 다 있어도 안전하다). 값 목록과 기본값은
`.env.example`에 있고, 검증하는 자는 `src/config.ts`의 `EnvSchema` 하나다.

**`DATABASE_URL`에 `query_timeout`을 붙이면 api 가 뜨지 않는다.** pg 는 접속 문자열의 검색 인자를 전부
설정으로 읽는데, 그 클라이언트 쪽 시간 제한은 서버의 일을 멈추지 않고 답을 기다리지 않을 뿐이라 COMMIT 의 결과를
모르게 하고 열린 트랜잭션을 안은 연결을 풀에 돌려준다 — 판정과 잰 값은 `src/db/client.ts`의 `createPool` 머리말이
갖는다. 시간 제한이 필요하면 **서버 쪽 `statement_timeout`**(`?options=-c%20statement_timeout%3D5000`)을 쓴다 — 서버가
문장을 멈추고 답한다.

**DB 연결에는 시간 제한 셋이 기본으로 걸린다** — 트랜잭션 도중 api 쪽 연결만 끊기면(네트워크
분할 · NAT 유휴 끊김) 서버에 남은 백엔드가 잠금을 쥔 채 풀을 다 먹어 **다른 사람의 세션 조회까지 매달린다.** 셋이 그것을 막는다.

| env | 기본 | 하는 일 |
|---|---|---|
| `WIREBOUND_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS` | 10000 | 서버가 트랜잭션 안에서 이만큼 쉰 세션을 끝낸다 — 고아 백엔드가 이것으로 죽는다. **`DATABASE_URL`에 `?idle_in_transaction_session_timeout=`을 붙이면 api 가 뜨지 않는다**(값이 두 자리에서 오면 접속 문자열이 조용히 이긴다) |
| `WIREBOUND_DB_POOL_WAIT_TIMEOUT_MS` | 5000 | 풀에서 연결을 이만큼 못 얻으면 **503** |
| `WIREBOUND_DB_KEEPALIVE_IDLE_MS` | 10000 | DB 소켓의 TCP keepalive 첫 탐침까지. 진짜 분할에서 api 가 끊긴 줄을 아는 길이 이것뿐이다 — 걸리는 시간은 여기에 libuv 가 거는 간격 × 횟수(1s × 10)가 붙는다 — OS 의 기본값(리눅스 75s × 9)이 아니다. 잰 값과 재는 법은 `src/db/client.ts`의 `createPool` 머리말 «네트워크 분할» |

비우면 기본값, **0 은 싣지 않는다 — 서버·DB 설정을 따른다**(범위 밖이면 api 가 뜨지 않는다 — `config.ts`의 `dbTimeLimitEnv`).
**풀러(pgbouncer 부류) 뒤라면** 첫째 값은 기동 인자라 풀러가 거절하거나 버린다 — api·`migrate`가 기동 때 재서 거절이면
무엇을 하라고 말하고 멈추고, 버렸으면 경고하고 뜬다(`src/db/client.ts`의 `verifyDbTimeLimits`). DB 에 닿지 못해 재지 못했으면
(분할이면 `WIREBOUND_DB_POOL_WAIT_TIMEOUT_MS`만큼 쓴다) «시작 점검을 건너뜁니다»를 경고하고 뜬다 — 이 점검은 기동 때 한 번뿐이다. `lock_timeout`·`statement_timeout`은 **걸지 않는다** — 이 앱은 페이지 행 잠금에 일부러 줄을 서므로 정당한
기다림이 봉투 500 으로 끊긴다. 값의 근거(잰 값)와 판정은 `src/db/client.ts`의 `createPool` 머리말 «네트워크 분할»이 갖는다.

**그 플래그가 안 붙는 자리가 둘이고, 둘 다 이 파일을 따로 읽는다.**

| 누가 | 왜 안 붙나 | 어떻게 읽나 |
|---|---|---|
| `apps/web`의 vite | 다른 앱이다 | `vite.config.ts`가 `node:util`의 `parseEnv`로 읽어 **`PORT`만** 쓴다. 규칙은 `apps/web/config/api-proxy-target.ts` |
| `pnpm test`의 vitest | **루트에서 도는 vitest**라 이 패키지의 스크립트를 안 지난다 | `test/test-database-url.ts`가 같은 수단으로 읽어 **`TEST_DATABASE_URL`만** 쓴다 |

**둘 다 셸이 파일을 이기는 순서를 지킨다** — 그래야 `PORT=3011 …`을 건 사람이 서버와
에디터에서 같은 답을 본다. **가져가는 키를 하나씩으로 좁힌 것은 안전장치다**: 이 파일을
통째로 테스트 프로세스의 `process.env`에 얹으면 운영 `DATABASE_URL`이 거기 들어가는데,
아래 *"테스트"* 절이 말하는 **범위 없는 `DELETE`** 가 그때 무엇을 지우는지는 적을 필요도 없다.

**서버는 뜰 때 자기가 보는 DB와 스키마 상태를 말한다** —
`사용 중인 DB: 127.0.0.1:5433/wirebound · 마이그레이션 N건`(다 올렸으면 N 은 `ls src/db/migrations/0*.ts | wc -l` 과 같다).
**빈 DB(0건) · 뒤처진 DB · 순서가 어긋난 DB 면 서버가 안 뜨고 그렇다고 말한다** — 뜨기 전에 코드가 아는 마이그레이션과 견준다(판정의 표는
`src/db/schema-version.ts`의 머리말 — 코드가 모르는 것이 올라간 DB 는 경고 한 줄 뒤에 뜬다). 절차는 docs/guides/development.md 「띄우기」 절이 소유한다.
`호스트:포트/이름`뿐이고 **자격 문자열은 안 찍는다**(`src/db/describe-target.ts`). 워크트리를
여럿 띄운 사람이 터미널을 나란히 놓고 가르는 값이 이것이다.

### 왜 `pnpm build` 가 이 서버의 전제인가

**[`docs/guides/development.md`](../../docs/guides/development.md) 「테스트는 통과하는데 서버만 안 뜬다」 절이 그 자리다** — 증상 문장·원인(`tsx`가 `exports`를
통해 `dist`를 본다)·조치·*"테스트는 통과하는데 서버만 안 뜬다"*가 값과 함께 한 자리에 있다.
**여기 두 벌로 적지 않는다.**

**api 자신은 빌드하지 않는다** — 운영(`start`)도 `tsx src/main.ts`로 소스를 돌리고 `packages/*`만 `dist`를 싣는다. 그래서
`tsx`는 런타임에 필요하다 — 내보내기 워커도 `tsx/esm`을 싣는다(`services/export-worker.ts`의 `workerExecArgv`). api 의 빌드
산출물을 `node`로 띄우는 길은 없다.

### 끄기 — 도는 요청을 끝까지 답하고 끝낸다

`SIGTERM` · `SIGINT` · `SIGHUP` 셋 다 «닫아라»다. 서버는 새 요청을 안 받고, **도는 요청(그리던 pptx 포함)을 끝까지 답한 뒤**
DB 풀을 닫고 종료 0 으로 끝낸다. 30s 안에 안 끝나면 도는 요청을 버리고 종료 1 이다. 같은 신호가 두 번 와도(`pnpm start` 아래의
Ctrl-C 한 번이 그렇다) 기다림을 끊지 않는다. 판정과 잰 값은 `src/shutdown.ts`의 머리말이, 브라우저가 신호를 안 받는 까닭은
`src/services/screen-render-chromium.ts`의 `LEAVE_SIGNALS_TO_SERVER`가 갖는다.

- **끄는 쪽의 한도가 먼저 오면 그 뒤는 SIGKILL 이다** — `pnpm dev`(`tsx watch`)는 다시 띄울 때 5s, `docker stop` 은 기본 10s.
  그때 도는 응답은 끊기지만 브라우저는 안 남는다(잰 값: 빈 페이지 200장 pptx 를 그리는 중에 `tsx watch` 가 다시 띄움 — 응답 끊김 ·
  새 서버 5.8s · 남은 브라우저 0. 40장이면 그림을 다 싣고 1.9s 에 새 서버).
- **띄운 터미널 창을 닫거나 띄운 `tsx` CLI 가 끝나도 같은 닫기다** — 신호가 안 와도 그렇다. `pnpm start` 는 깔린 pnpm 판이
  저장소의 `packageManager`와 다르면 바깥 pnpm 이 그 판을 자식으로 띄워 터미널이 닫혀도 서버에 SIGHUP 이 안 가고, `tsx` 는 SIGHUP 을 되전달하지 않는다.
  서버가 1s 마다 터미널(0 바이트 쓰기의 EIO)과 부모(`ppid`)를 본다. **부모를 보는 것은 `tsx` · `tsx watch`(`pnpm start` · `dev`)가
  띄운 판뿐이다** — `node --import tsx src/main.ts` 를 셸 · 래퍼가 띄우고 그 부모가 먼저 끝나는 기동(`nohup … &` 뒤 셸을 닫기 ·
  준비될 때까지 기다린 뒤 끝나는 래퍼)은 정상이라 안 닫는다. 끊긴 터미널로의 로그는 버린다 — 로그를 쓰려다 멈추지
  않는다. 잰 값(pty 에 띄워 master 를 닫음): 그리던 40장 pptx 가 200 · 그림 실패 0 · 서버 · 브라우저 0 으로 끝남 · 쉬는
  `pnpm start` 0.97s · `tsx` 0.05s 에 끝남. 판정은 `src/shutdown.ts`의 «신호 없이 오는» 절 · `src/log-destination.ts`의 머리말.
- **닫힘에 답하지 않는 WS 연결은 2s 뒤 끊는다** — 잠든 노트북 · 끊긴 망의 연결 하나가 종료를 붙잡지 않는다
  (`src/ws/index.ts`의 `WS_CLOSE_GRACE_MS`). 답하는 연결은 닫힘 핸드셰이크로 닫는다.

## 테스트

api 프로젝트의 vitest 테스트는 실제 Postgres에 붙는다. 컨테이너가 healthy인
상태에서 돌려야 한다 — 컨테이너를 띄운 뒤(docs/guides/development.md 「세우기」 절) `pnpm vitest run --project api`
(또는 루트의 `pnpm test`)를 실행한다.

테스트 DB(`wirebound_test`)의 마이그레이션은 vitest의 `globalSetup`
(`test/global-setup.ts`)이 전체 실행 전 한 번 자동으로 올려준다(latest → none →
latest 한 사이클을 돌려 `down` 방향까지 검증한다) — 따로 `migrate`를 실행할
필요는 없다.

기본은 `test/helpers.ts`의 `withApi()`다. `withApi`는 테스트 하나를 트랜잭션으로
감싸고 끝나면 롤백하므로 그 테스트가 커밋하는 데이터는 없다 — 다음 테스트는 항상
깨끗한 스키마에서 시작한다.

**예외가 있다: `withRealApi` 하네스를 쓰는 파일들은 실제로 커밋한다.**
`withApi`는 커넥션 하나·트랜잭션 하나 안에서 도므로 그 안에서 요청을 겹쳐도 전부
직렬화된다 — 행 잠금과 `seq` 채번의 원자성은 **여러 커넥션이 실제로 커밋해야만**
검증된다(`test/revisions-concurrency.test.ts`가 그 대표다).

그 부류의 파일은 각 테스트 전후로 `helpers.ts`의 **`resetRealData`** 를 걸고, 그 함수가
`projects`·`users`를 **범위 없이** 지운다 — 자기가 만든 행만 고르지 않는다.

> **`DELETE FROM` 으로 grep 하면 0 건이다**(쟀다). Kysely 로 적혀 있다 —
> `db.deleteFrom('projects').execute()` / `db.deleteFrom('users').execute()`, `where` 없이.
> **그리고 그 파일은 하나가 아니다.**
>
> **몇 개인지는 여기 안 적는다** — 테스트 파일이 늘 때마다 적어 둔 수가 그 자리에서 낡는다. 대신 **`real-api-harness.test.ts` 가 불변식을 센다** —
> *"`withRealApi` 를 쓰는 파일은 전부 `resetRealData` 를 `beforeEach`·`afterEach` 양쪽에
> 건다"*. 목록이 필요하면 `grep -rl 'beforeEach(resetRealData)' test/` 다.

**그래서 테스트 DB 는 통째로 이 스위트의 것이다.** 다른 워크트리와 공유하면 서로의 판을
지운다 — 갈라 두는 절차는 [`docs/guides/development.md`](../../docs/guides/development.md) 「워크트리를 여럿 띄울 때」 절이 소유한다.

새 테스트를 그 형식으로 쓰기 전에 "여러 커넥션이 실제로 커밋해야만 드러나는
성질인가"를 먼저 확인한다. 아니면 `withApi`를 쓴다.

**그 예외를 성립시키는 것은 `vitest.config.ts`의 api 프로젝트에 걸린
`poolOptions.forks.singleFork`다 — 이 설정은 편의가 아니라 격리 전략의 일부다.**
그것이 사라지면 커밋된 행이 동시에 도는 다른 파일의 `withApi` 트랜잭션에 보이고,
그 파일의 정리 DELETE가 남의 데이터를 지운다(매 실행마다 서로 다른 파일 여럿이
깨진다 — 경쟁 상태다). 같은 목적으로 `fileParallelism: false`를 **쓰면 안 된다** —
프로젝트 설정에서는 에러도 경고도 없이 조용히 무시된다.

## API 개요

- 모든 요청/응답 본문은 JSON이다.
- 인증 수단은 **둘이다: 세션 쿠키(`wb_session`, httpOnly)와 API 토큰**(`Authorization: Bearer <토큰>`).
  토큰은 **프로젝트 하위 라우트(`/:projectId/…`)에서만** 인증된다 — 아래 *"API 토큰"* 참고.
  둘 다 실리면 **쿠키가 이긴다**.
- **요청한 탭이 아는 사용자**: 웹은 요청마다 `x-wb-known-user: <사용자 id>` 머리(WS 핸드셰이크는
  쿼리 `?knownUser=<id>`)를 싣는다. 쿠키로 인증된 요청이 **다른 사람을 실으면 409 `conflict`** + `issues: [{ path: "session",
  code: "session-user-changed", … }]` — 읽기 · 쓰기 · 핸드셰이크(101 전의 HTTP 409) 모두. **싣지 않은 요청**(CLI · MCP · 토큰 ·
  이 머리를 안 싣는 옛 웹)은 이 판정 없이 받고, `GET /api/auth/me` · `POST /api/auth/login` · `POST /api/auth/logout`은 보지 않는다(로그아웃은
  쿠키의 사람의 세션을 지운다). 쿼리 `knownUser`를 둘 이상 실으면 «다르다»(409)다 — 머리 둘과 같다. 판정은 `src/auth/plugin.ts` 한 자리다
  (머리말 «요청한 탭이 아는 사용자» — 왜 401 · 403 이 아닌지도 거기).
- **다른 출처의 화면이 낸 변경은 403 `forbidden`이다** — GET · HEAD · OPTIONS 밖의 모든 요청과 WS 핸드셰이크. 로그인 · 가입 · 재설정처럼 자격 없이
  받는 변경도 같다. 브라우저가 싣는 `Sec-Fetch-Site`, 그것이 없으면 `Origin`의 호스트 이름을 `Host` · `X-Forwarded-Host`와 견준다. **둘 다 없는
  요청**(CLI · MCP · curl)과 **토큰으로 부르는 요청**은 이 판정 없이 받는다 — 토큰과 쿠키가 함께 오면 쿠키를 안 본다(`src/auth/request-origin.ts`).
- 성공 응답은 리소스(또는 그 배열)를 그대로 반환한다. 실패 응답은 아래 "에러 형식"을 따른다.
- 요청 본문의 키는 camelCase다(`sortOrder`, `menuNodeId` 등). DB 컬럼(snake_case)과의
  변환은 서버 내부(`repos/`)에서만 일어난다 — API 밖으로 snake_case가 나가지 않는다.

### 조직 주소와 옛 주소

프로젝트 · 개인 모듈과 그림 · 테마 패키지처럼 조직에 속한 데이터는 **`/api/v1/orgs/{orgSlug}/…`** 로 부른다. 조직이 하나뿐이라 `orgSlug` 는 `default` 만
받고, 다른 값은 로그인한 사람에게 모두 같은 404 다(로그인하지 않았으면 401). 로그인 · 계정 · 초대 · 서버 관리(`/api/auth/*` · 나머지 `/api/admin/*`)는 조직에
속하지 않아 주소가 하나다.

0.1.2 까지의 주소도 다음 메이저 버전까지 그대로 받는다. 답의 모양도 그대로이고, 응답에 `Deprecation` 과 새 주소를 적은 `Link: <…>; rel="successor-version"` 이
붙는다. **아래 「엔드포인트」 표는 옛 주소로 적는다** — 새 주소는 앞부분만 이렇게 바뀐다(`src/http/org-scope.ts`).

| 옛 주소 | 조직 주소(`/api/v1/orgs/default` 뒤) |
|---|---|
| `/api/projects…` | `/projects…` |
| `/api/me/modules…` · `/api/me/assets…` | `/personal-modules…` · `/personal-assets…` |
| `/api/theme-packages…` · `/api/admin/theme-packages…` | `/theme-packages…` |
| `/api/admin/projects…` | `/admin-projects…` |

조직 주소가 옛 주소와 다른 것은 셋이다. 하나를 주는 답과 파일은 같다.

- **목록은 `{ "data": […], "nextCursor": null }` 이다.** 옆에 있던 값(`usedBytes` 등)은 그대로 함께 온다. 코멘트 · 스냅샷 · 편집 이력은 나눠 준다 —
  `?limit=`(1–200, 기본 100)와 앞 답의 `nextCursor` 를 넣은 `?cursor=`. 끝이면 `nextCursor` 가 `null` 이다. 나머지 목록은 한 번에 다 주고 늘 `null` 이다.
- **오류는 `application/problem+json`(RFC 9457)이다.** `code` 로 가르고, 더 좁은 까닭은 `reason` 에 있다. 사람에게 보일 문장은 `userMessage` 다.
  `issues` 는 옛 봉투의 것과 같다.
- **WS 의 `patch-error` 는 같은 `code` 와 `reason` 을 싣는다.** 다른 프레임은 같다.

| 옛 상태와 `code` | 조직 주소의 상태와 `code` | `reason` |
|---|---|---|
| 400 `bad-request` | 400 `validation_failed` | `invalid_request` |
| 422 `validation-failed` | 400 `validation_failed` | `invalid_document` |
| 401 `unauthenticated` | 401 `unauthenticated` | |
| 403 `forbidden` | 403 `permission_denied` | |
| 404 `not-found` · `snapshot-gone` | 404 `not_found` | — · `snapshot_gone` |
| 409 `conflict` · `asset-quota` | 409 `conflict` | 첫 이슈의 코드(`code_key_taken` 등) · `asset_quota` |
| 413 · 415 | 같은 상태의 `bad_request` | `too_large` · `unsupported_media` |
| 423 `locked` · 429 `rate-limited` | 같은 상태의 `locked` · `rate_limited` | |
| 500 `internal` | 500 `internal_error` | |
| 503 `internal` | 503 `unavailable` | `result_unknown` · `db_unreachable` · `export_busy` |

### 에러 형식

아래는 옛 주소와 `/api/auth/*` · `/api/admin/*` 의 봉투다. 조직 주소의 모양은 위 절에 있다.

```jsonc
{ "error": { "code": "not-found", "message": "대상을 찾을 수 없습니다", "issues": [ /* 있을 때만 */ ] } }
```

| code | HTTP 상태 | 의미 |
|---|---|---|
| `bad-request` | 400 | 요청 형식이 잘못됨(zod 검증 실패, 스키마 봉투 위반 등). 노드 봉투는 `@wirebound/schema` 의 `WbNodeSchema` 다 — 선언된 키 밖을 거절하고, 별칭 `alias` 는 앞뒤 공백 없는 1 ~ 60자로 받지 않는 글자(C0 · DEL · C1 · U+2028 · U+2029 · 방향 제어 글자 · 짝 없는 서로게이트)가 없고 보이는 글자가 있어야 한다(표는 `packages/schema/src/alias.ts` 머리말). 노드의 상태 보임 `visibility`(`{ mode: 'only' | 'except', states }` — `states` 는 1개 이상 · 겹침 없음 · 노드 id 모양)도 노드 봉투다. 페이지 봉투(`PageEnvelopeSchema`)는 거기에 화면 상태 목록 `viewStates`(많아야 20개 · 이름은 별칭과 같은 글자 규칙의 1 ~ 30자 · id 와 이름이 겹치지 않음 · id 가 `default` 아님 · `parent` 는 목록의 다른 상태 · 고리 없음 · 깊이 3 이하)를 더한다. 문서 · 노드 묶음을 통째 받는 자리(`PUT …/schema` · 가져오기 · 모듈 저장)의 위반이 이 줄이고, **편집(`…/ops` · WS `patch`)이 낸 문서의 위반은 422 `validation-failed` 의 `bad-document` 이슈다**. **본문의 객체 · 배열 중첩이 600 단계를 넘으면(노드 300 단계 안팎) 400** — 재귀로 도는 적용 · 훑기가 호출 스택을 넘기기 전에 입구(HTTP `preValidation` · 편집 파이프라인의 `ops`)에서 끊는다(`services/nesting.ts`) |
| `bad-request` | **413** · **415** | 413 — 본문이 상한을 넘었다(«요청 본문이 너무 큽니다» — 앱 기본 1 MiB · 테마 업로드 10 MB). 415 — 그 라우트가 안 받는 `Content-Type`(테마 업로드는 `application/zip` · `application/octet-stream` 만 받는다) |
| `unauthenticated` | 401 | 로그인이 필요함(세션 쿠키 없음/만료). **예외 하나 — 이슈 코드 `wrong-password`**(`POST /api/auth/password`의 지금 비밀번호가 틀렸다): 세션은 그대로다. 받는 쪽은 이 코드로 «세션 끝»과 가른다 |
| `forbidden` | 403 | 로그인은 했지만 이 작업에 필요한 역할이 아님 |
| `not-found` | 404 | 대상이 없음, **또는 프로젝트 멤버가 아님**(설계서 「권한 모델」 — 비멤버에게 프로젝트 존재 여부를 숨긴다) |
| `snapshot-gone` | 404 | **복원(`POST …/snapshots/:snapshotId/restore`)에서 그 스냅샷이 없다** — 연쇄 삭제 안전망이 상한을 넘어 지워졌다. **가드를 지난 멤버(owner)에게만 난다**: 프로젝트가 없거나 멤버가 아닌 요청은 가드가 `not-found` 로 먼저 끝내 같은 응답이다(상태 · 본문 · 헤더) — 비멤버가 그 프로젝트에 그 스냅샷이 있는지 알 수 없다. 가드를 지난 뒤 잠금을 기다리는 사이 빠지거나 내려간 사람도 같다 — 복원은 어느 갈래로 끝나든 커밋 순간의 권한을 다시 본다(아래 「복원의 오류 표」). 웹의 스냅샷 상자는 이 코드일 때만 «이미 지워졌습니다 · 목록을 다시 받는다» 를 하고, `not-found` 404 는 서버 문장을 그대로 그리며 목록을 다시 받지 않는다. 스냅샷 한 개 조회(`GET …/snapshots/:snapshotId`)의 «없는 스냅샷» 은 `not-found` 다 |
| `conflict` | 409 | 유니크 제약 위반, 마지막 owner 제거 시도, 자식이 있는 메뉴 삭제 시도, **스냅샷 태그 중복**, **스냅샷 수집 중 프로젝트 변경**, **복원의 네 갈래**(지문 불일치·안전망 태그 중복·코멘트 작성자 없음·테마 패키지 없음), **같은 테마 패키지 판 재업로드**, **테마 바인딩의 `rev` 불일치**(본문에 `current` — 아래 «테마 패키지와 프로젝트 테마») 등 |
| `locked` | **423** | **다른 사용자가 편집 중인 노드**(설계서 「소프트 잠금」)를 건드렸다. `message`가 누가 잡고 있는지 말한다. **`conflict`(409)와 갈라 둔 것이 계약이다** — 아래 *"소프트 잠금"* 참고 |
| `rate-limited` | **429** + `Retry-After` | **로그인 시도가 너무 많다**(`POST /api/auth/login` · `POST /api/auth/password` — 둘이 같은 기록에 센다). 비밀번호를 견주지 않았다 — 옳은 비밀번호도 이 답이다. `Retry-After`(초) 뒤에 풀린다 — 서버에 손이 닿는 사람이 명령으로 먼저 풀 수 있다. 규칙은 아래 «로그인 시도 제한» |
| `too-large` | **413** | **그림 파일이 한도(`WIREBOUND_ASSET_FILE_MAX_BYTES`)를 넘었다**(`POST …/assets`) — 문장이 한도와 그 파일의 크기를 말한다(«이미지는 5 MB까지 업로드할 수 있습니다(이 파일 7.2 MB)»). 본문은 읽기 전에 끊긴다(`content-length`). 다른 라우트의 본문 상한은 위 `bad-request` 413 이다 |
| `unsupported-media` | **415** | **받지 않는 그림 꼴** — 바이트가 PNG · JPEG · WebP · GIF · SVG 가 아니다(`POST …/assets`). 꼴은 머리 바이트로 가른다 — `Content-Type` · 확장자를 안 믿는다 |
| `asset-quota` | **409** | **그림 공간이 찼다** — 프로젝트(`WIREBOUND_ASSET_PROJECT_MAX_BYTES`) · 사람(`WIREBOUND_ASSET_PERSONAL_MAX_BYTES`). `conflict` 와 갈라 둔다(화면이 이 코드로 «공간이 찼다» 를 말한다) |
| `validation-failed` | 422 | 봉투는 유효하지만 카탈로그 규칙(컴포넌트 타입·props·variant 등)을 위반함. `issues`에 `ValidationIssue[]`. **테마 패키지 · 바인딩의 거절도 이 줄이다** — `issues[].code` 가 까닭을 가른다(아래 «테마 패키지와 프로젝트 테마») |
| `internal` | 500 | 예상하지 못한 서버 오류. **그 요청은 커밋 전이다**(웹의 코멘트 게시가 그렇게 읽는다). COMMIT 답을 잃은 쓰기가 **커밋 안 된 것을 확인한** 판도 이 줄이다 — «저장하지 못했습니다. … 다시 시도하세요»(아래 «COMMIT 답을 잃은 편집») |
| `internal` | **503** | **DB 가 답하지 않았다** — 연결이 끊겼거나 닿지 못했거나, **COMMIT 에 서버의 답이 아닌 거절이 왔다**. **그 요청이 반영됐는지 모른다**(COMMIT 의 답만 잃었을 수 있다). 500 과 갈라 둔 것이 계약이다 — 경계는 `src/db/connection-loss.ts`, 번역은 `src/http/error-handler.ts`. **문장은 메서드로 갈린다** — 쓰는 요청은 «…저장됐는지 확인하지 못했습니다», GET · HEAD · OPTIONS 는 «…불러오지 못했습니다 — 잠시 뒤 다시 시도하세요»(읽기는 «반영»을 말하지 않는다). WS `patch`의 `patch-error`도 같은 판에 같은 `status` · 쓰기 문장이다(`http/error-handler.ts`의 `dbUnreachableFailure`). 가르는 값은 숫자다 — 문장은 사람에게만 간다. **편집(`PATCH .../ops` · WS `patch`)은 COMMIT 답을 잃으면 먼저 확인한다** — 아래 "편집 파이프라인"의 «COMMIT 답을 잃은 편집» |
| `internal` | **503** + `Retry-After` | **내보내기가 밀려 있다** — 떠 있는 내보내기가 한도(`EXPORT_JOB_LIMIT`)에 닿았거나 **그 사람의 것이** 한도(`EXPORT_PERSON_JOB_LIMIT`)에 닿아 **일을 받지 않았다**(내보내기 두 라우트만). 읽기뿐이라 `Retry-After`(초) 뒤 다시 보내도 안전하다. 두 한도는 문장으로 가른다(«다른 내보내기를 처리하는 중입니다 — …» · «이미 내보내는 중입니다 — …»). 위 줄과는 머리와 문장으로 가른다 — 근거는 `src/services/export-worker.ts` 머리말 «줄은 길이로 묶는다» · «한 사람이 줄을 다 쥐지 않는다» |

### 이슈의 severity — 무엇이 저장을 막는가

`ValidationIssue`는 `severity`를 갖는다(`"error"` 또는 `"warning"`).

```jsonc
{ "code": "ignored-variant", "severity": "warning", "nodeId": "n_…",
  "path": "/root/children/0/variant", "message": "…" }
```

- **`error`가 하나라도 있으면 422이고 아무것도 저장되지 않는다.**
- **`warning`만 있으면 저장된다.** 그 경고는 성공 응답의 `warnings`에 실린다(아래).
- **422 응답의 `issues`에는 경고까지 함께 실린다** — 받는 쪽이 `severity`로 가른다.

`warning`인 코드는 **`ignored-variant` 하나뿐**이다(`@wirebound/schema`의
`ISSUE_SEVERITY`가 코드마다 정한다). `variantFrom`을 가진 컴포넌트(`Text`·
`Divider`)에 `node.variant`를 적으면 그 값이 버려지는데, 그것은 문서를 무효로 만드는
사실이 아니라 알림이다. 경고를 오류와 접으면 그 경고 하나가 문서 어딘가에 있을 때
**그 노드와 무관한 편집까지 422로 거부**된다 — 편집 파이프라인이 문서 **전체**를
검증하기 때문이다.

**404 vs 403의 원칙(설계서 「권한 모델」):** 프로젝트가 아예 없는 경우와 프로젝트는 있지만
호출자가 멤버가 아닌 경우를 **구분하지 않고 둘 다 404**를 낸다 — 다른 프로젝트의
id가 존재를 흘리면 안 되기 때문이다. 멤버이지만 역할이 모자란 경우에만 403이다.

### 권한(역할)

프로젝트 멤버는 `owner` > `editor` > `viewer` 중 하나다(숫자가 클수록 강한 권한).
아래 표의 "최소 역할"은 "이 역할 **이상**이면 허용"을 뜻한다.

### 엔드포인트

**이 표가 클라이언트(에디터 · CLI · MCP)가 이 API를 상대로 근거로 삼는 계약이다.**

> **링크 없이 계정을 만드는 엔드포인트는 없다** — `POST /api/auth/signup` 은 **404** 다
> (`test/auth-routes.test.ts` 가 그 부재를, `test/user-creation-census.test.ts` 가 다른 이름의 셋째 길을 막는다). 계정은
> `migrate` 가 마이그레이션을 올린 뒤 환경변수로 만들거나(위 *"기동 절차"*, docs/guides/development.md 「세우기」 절 5번) 관리자가 만든 초대 링크로
> 가입해 생긴다(`POST /api/auth/invites/:token/signup`). 그래서 **`POST .../members` 의 *"이미 계정이 있는 사람만"* 은
> *"이미 가입한 사용자만"* 이라는 뜻이다** — 멤버 초대만으로는 계정이 생기지 않는다(초대 링크는 계정까지만이다).

| 경로 | 메서드 | 최소 역할 | 요청 | 응답 |
|---|---|---|---|---|
| `/api/auth/login` | POST | (없음, 공개) | `{ email, password }` | 200 `{ id, email, name, isInstanceAdmin }`(`/me` 와 같은 모양 — 로그인 직후 화면이 관리자 링크를 세운다), 세션 쿠키 설정. 틀리면 401(없는 계정과 같은 답). **세션은 견준 해시가 아직 그 사람의 해시일 때만 선다** — 견주는 사이 비밀번호 바꾸기 · 재설정이 커밋됐으면 같은 401 · 같은 문장이고 한도에는 실패로 센다(`src/auth/session.ts` 의 `createLoginSession`). 시도가 한도를 넘으면 429 + `Retry-After`(아래 «로그인 시도 제한») |
| `/api/auth/logout` | POST | 로그인만 | — | 204. **그 세션의 WS 연결을 곧바로 닫고(4403) 그 연결의 잠금을 놓는다** — 같은 사람의 다른 로그인 · 남의 연결은 그대로다 |
| `/api/auth/password` | POST | 로그인만(세션) | `{ currentPassword, newPassword }` | 204. **이 세션만 남기고 그 사람의 다른 세션을 지우고 그 세션들의 WS 를 곧바로 닫는다(4403)** — API 토큰은 그대로다. 새 비밀번호는 시딩 · 재설정 명령과 같은 규칙(8–200자 · NFC — 밖이면 400). 지금 비밀번호가 틀리면 401 + 이슈 `wrong-password`(세션은 그대로). 견주는 시도는 로그인과 같은 한도에 센다 — 넘으면 옳은 비밀번호도 429 + `Retry-After`(아래 «로그인 시도 제한»). 커밋 직전에 세션을 다시 본다(그 사이 로그아웃했으면 401 · 아무것도 안 바뀜). 토큰으로 부르면 401 |
| `/api/auth/me` | GET | 로그인만 | — | 200 `{ id, email, name, isInstanceAdmin }` — `isInstanceAdmin` 은 요청마다 DB 에서 읽는다(위 «인스턴스 관리자») |
| `/api/auth/tokens` | GET | 로그인만(세션) | — | 200 `{ id, name, createdAt, lastUsedAt, projectId, projectName, member }[]` — **로그인한 사람의 토큰 전부**(프로젝트를 가리지 않는다), 오래된 것 먼저. 멤버가 아닌 프로젝트의 줄은 `projectName: null` · `member: false`. 아래 "API 토큰". 토큰으로 부르면 401 |
| `/api/auth/tokens/:tokenId` | DELETE | 로그인만(세션) | — | 204 — 어느 프로젝트의 것이든. 남의 토큰·없는 id는 404. 토큰으로 부르면 401 |
| `/api/auth/tokens` | DELETE | 로그인만(세션) | — | 200 `{ revoked }` — 그 순간의 내 토큰 전부를 폐기한 수. 토큰으로 부르면 401 |
| `/api/me/modules` | GET | 로그인만(세션) | — | 200 `{ modules }` — **내 개인 모듈 전부**(프로젝트를 가리지 않는다 · 아래 "모듈 응답 형태"), 최근 것 먼저. 토큰으로 부르면 401 |
| `/api/me/modules/:moduleId` | GET | 로그인만(세션) | — | 200 `{ module }` — 넣기 · 복사 직전에 화면이 다시 읽는다. 없는 id · **남의 개인 모듈 id 는 같은 404**(있는지를 알리지 않는다) |
| `/api/me/modules` | POST | 로그인만(세션) | `{ name, nodes: WbNode[] }` | 201 `{ module }` — **역할과 무관하다**(viewer 도 저장한다). 거름 · 거절은 `POST /api/projects/:projectId/modules` 와 같다(400 · 422 `nested-page`) |
| `/api/me/modules/:moduleId` | PATCH | 로그인만(세션) | `{ name }` | 200 `{ module }` — 이름만 바꾼다. 없는 id · 남의 것은 404 |
| `/api/me/modules/:moduleId` | DELETE | 로그인만(세션) | — | 204. 없는 id · 남의 것은 404, uuid 가 아닌 id 는 400 |
| `/api/me/assets/claim` | POST | 로그인만(세션) | `{ ids: sha256[](1~200), from: { projectId } }` | 200 `{ claimed, failed: [{ id, reason }] }` — 그 프로젝트의 **멤버면**(역할 무관) 그 프로젝트가 가진 그림을 **개인 몫**에 더한다(바이트는 안 옮긴다 · 아래 "그림"). 못 옮긴 까닭은 `not-readable`(출처에 없음 · 멤버가 아님 · 출처가 지워짐을 가르지 않는다) · `quota`(개인 한도). 토큰으로 부르면 401(`:projectId` 가 없는 라우트라 토큰이 사람을 안 채운다) |
| `/api/me/assets/:id` | GET | 로그인만(세션) | — | 200 그림 바이트(머리는 아래 "그림"). **남의 개인 그림 · 없는 해시는 같은 404**(상태 · 몸 · 머리). 토큰으로 부르면 401 |
| `/api/projects` | POST | 로그인만 | `{ name, slug, description? }` | 201 `{ ...프로젝트, role }` — 호출자가 owner가 되므로 `role`은 항상 `"owner"`다 |
| `/api/projects` | GET | 로그인만 | — | 200 `{ ...프로젝트, role, memberCount, updatedAt }[]`(호출자가 속한 것만, `created_at` 오름차순 · 같으면 `id` 오름차순). 각 항목의 `role`은 **그 호출자의** 역할이다 — 두 칸은 아래 「프로젝트 응답 형태」 |
| `/api/projects/:projectId` | GET | viewer | — | 200 `{ ...프로젝트, role, themeRev }` — `themeRev` 는 테마 바인딩의 `rev`(`theme-changed` 를 놓친 탭이 따라잡는 값) |
| `/api/projects/:projectId` | PATCH | owner | `{ name?, slug?, description? }`(하나 이상) | 200 `{ ...프로젝트, role }` |
| `/api/projects/:projectId` | DELETE | owner | — | 204 |
| `/api/projects/:projectId/members` | GET | viewer | — | 200 멤버 배열 — 항목은 `{ userId, email, name, role, invitedAt, active }`(`active` — 비활성화된 사람은 `false` 로 행이 남는다) |
| `/api/projects/:projectId/members` | POST | owner | `{ email, role }`(**이미 계정이 있는 사람만** 초대 가능 — 없으면 404 · 비활성 사용자면 400) | 201 멤버 |
| `/api/projects/:projectId/members/:userId` | PATCH | owner | `{ role }` | 200 멤버(마지막 owner의 강등은 409) |
| `/api/projects/:projectId/members/:userId` | DELETE | owner | — | 204(마지막 owner 제거는 409) |
| `/api/projects/:projectId/menu` | GET | viewer | — | 200 메뉴 트리(중첩 배열, `pages` 없음) |
| `/api/projects/:projectId/menu` | POST | editor | `{ parentId?, title }` | 201 `{ id, projectId, parentId, title, sortOrder }` — **트리 응답과 다른 모양이다**(`children`·`pages`가 없다) |
| `/api/projects/:projectId/menu/:nodeId` | PATCH | editor | `{ title?, parentId?, sortOrder?, base? }`(`base` 밖 하나 이상) — **`base`는 고치기 전 제목**(`{ title }` — 규칙은 페이지의 바탕과 같다, 아래 «페이지 메타의 충돌 모델». 자리 옮기기와 한 본문이면 400) | 200 `{ id, projectId, parentId, title, sortOrder }`(POST와 같은 키) · **409** `menu-title-changed`(바탕이 지금 제목과 다르다) |
| `/api/projects/:projectId/menu/:nodeId` | DELETE | editor | — 또는 `{ cascade: true, expect: { menuIds, pageIds } }` | 본문 없음: 204(자식 메뉴·페이지가 있으면 409). 연쇄: 200 `{ deleted: { menus, pages }, safetySnapshot: { id, tag } }` · id 집합이 다르면 **409** `menu-subtree-changed`(아래 «메뉴 연쇄 삭제») |
| `/api/projects/:projectId/pages` | POST | editor | `{ menuNodeId, title, description?, layout?, kind? }` | 201 **페이지 여덟 키**(아래 "페이지 응답 형태"). 문서는 `layout`(`blank` · `popup` · `subpage`)으로 짓는다 — 없으면 `kind` 에서(`kind: 'popup'` 이면 `popup`, 그 밖은 `blank`). 빈 · 서브페이지는 빈 `Page`, `popup` 은 뿌리 `Popup`(제목 = `title` · 바닥 `[취소][저장]` — «취소» 는 «팝업 닫기» 를 든다 · `@wirebound/schema` 의 `newPageDocument`). `kind: 'popup'` 과 팝업 아닌 `layout`(또는 그 반대)을 함께 보내면 400 |
| `/api/projects/:projectId/pages/import` | POST | editor | `{ menuNodeId, file, title? }` | 201 `{ page, comments: { inserted, dangling }, ignoredLayoutRef?, warnings? }` — **페이지 JSON(설계서 「페이지 JSON」)으로 새 페이지를 만든다**(아래 "페이지 JSON 가져오기"). 봉투 위반·모르는 버전·NUL 400, 메뉴 없음 404, 카탈로그 **오류** 422 |
| `/api/projects/:projectId/pages/:pageId` | GET | viewer | — | 200 페이지(스키마 포함, 최신 버전으로 마이그레이션되어 옴). `headSeq`가 다음 편집의 `baseSeq`다 |
| `/api/projects/:projectId/pages/:pageId` | PATCH | editor | `{ title?, description?, menuNodeId?, sortOrder?, base? }`(하나 이상, `schema`는 여기서 못 바꾼다) — **`base`는 고치기 전 값**(아래 «페이지 메타의 충돌 모델») | 200 **페이지 여덟 키**(POST·GET과 같다) · **409** `page-meta-changed`(바탕이 지금 값과 다르다) |
| `/api/projects/:projectId/pages/:pageId/schema` | PUT | editor | `{ schema }`(문서 봉투 전체) | 200 페이지(봉투 위반 400, 카탈로그 **오류** 422, 실패 시 기존 스키마 보존). 경고가 있으면 `warnings`가 더 붙는다. 통째 교체도 revision을 남긴다 |
| `/api/projects/:projectId/pages/:pageId/ops` | PATCH | editor | `{ baseSeq, ops[], clientOpId? }` | 200 `{ seq, revisionId, inverse, schemaVersion, clientOpId?, warnings? }`(본문·경로 제약 위반과 지원하지 않는 문서 버전·NUL 문자는 400, 페이지 없음 404, baseSeq 불일치·패치 실패 409, 카탈로그 **오류** 422) |
| `/api/projects/:projectId/pages/:pageId/revisions` | GET | viewer | `?mine=true&limit=50&beforeSeq=N&fields=inverse` | 200 revision 배열(seq 내림차순). `limit` 최대 200. `beforeSeq`를 주면 `seq < N`인 것만 — 이력을 뒤로 넘겨 읽는 커서다. `fields=inverse`면 항목에 `ops`가 없다(일곱 키 — 되돌리기는 `inverse`만 쓴다). 그 밖의 `fields` 값은 400 |
| `/api/projects/:projectId/pages/:pageId` | DELETE | editor | — | 204 |
| `/api/projects/:projectId/pages/:pageId/comments` | GET | viewer | — | 200 코멘트 배열(`created_at` 오름차순). 항목은 `{ id, nodeId, body, authorId, authorName, createdAt, updatedAt }` |
| `/api/projects/:projectId/pages/:pageId/comments` | POST | editor | `{ nodeId, body, idempotencyKey? }` | 201 `{ comment, marker, seq, markerOps }` — **번호가 없는 노드면 문서에 `marker`를 붙이고 revision을 남긴다**(아래 "코멘트와 번호"). 문서에 없는 노드는 404, 본문 1~2000자 밖·NUL은 400. 그 사이 남이 고쳤어도 409 가 아니다 — 번호는 잠근 뒤의 문서로 매긴다(아래 "코멘트와 번호"). **`idempotencyKey`**(영숫자·`-`·`_` 1~64자, 밖은 400): 같은 (페이지, 작성자, 키)로 **이미 달렸으면 200 으로 그 행을 그대로 돌려준다** — 새 행·새 번호·revision 이 없고 `markerOps: []`, `seq`는 지금의 `head_seq`, `marker`는 그 노드의 **지금** 번호(노드나 번호가 사라졌으면 `null`). **같은 키에 다른 `nodeId`·`body`면 409** — 이 409 에만 `issues: [{ path: "idempotencyKey", code: "idempotency-key-reused", … }]`가 실린다(게시의 다른 409 — 아래 묘비의 것 — 와 `code`가 같아 이것으로 가른다. 아래 "멱등 키"). **그 키의 행이 달렸다가 지워졌으면 409** + `code: "idempotency-key-deleted"`(같은 꼴 — 새 행을 세우지 않는다. 아래 "멱등 키"의 «묘비»). **키 판정은 인증 뒤 · 권한 가드 앞이다** — 첫 게시 뒤 역할이 내려가거나 멤버에서 빠져도 같은 키면 200 재생(아래 "멱등 키") |
| `/api/projects/:projectId/pages/:pageId/comments/:commentId` | PATCH | editor | `{ body }` | 200 코멘트. **작성자만 고칠 수 있다 — 남의 것은 403.** 문서를 안 바꾸므로 `seq`가 없다 |
| `/api/projects/:projectId/pages/:pageId/comments/:commentId` | DELETE | editor | — | 200 `{ seq, markerOps }`(**204가 아니다** — 문서 변화를 실어야 한다). **그 노드의 마지막이면 `marker`도 지운다.** 남의 코멘트도 지울 수 있다. 그 사이 남이 고쳤어도 409 가 아니다 — 지울 번호는 잠근 뒤의 문서로 센다(아래 "코멘트와 번호") |
| `/api/projects/:projectId/pages/:pageId/comments/renumber` | POST | editor | — | 200 `{ seq, markerOps }` — 문서 순서대로 1부터 재번호(설계서 「설계서 화면 구조」). **한 revision이다.** 바꿀 것이 없으면 `markerOps: []`이고 revision도 안 쌓인다. 그 사이 남이 고쳤어도 409 가 아니다 — 잠근 뒤의 문서를 매긴다 |
| `/api/projects/:projectId/comments/index` | GET | viewer | — | 200 `{ pages: [{ id, title, menuPath }], markers: [{ pageId, nodeId, marker, nodeName, firstComment }] }` — 코멘트 토큰을 푸는 번호 색인. `pages` 는 프로젝트의 페이지 전부(`menuPath` 는 조상 메뉴 이름을 ` › ` 로 이은 글). `markers` 는 코멘트가 달린 노드와 이 프로젝트 코멘트의 토큰이 가리키는 노드만 — 번호가 걷힌 노드는 `marker: null`. `nodeName` 은 공통코드 표로 푼 노드 이름, `firstComment` 는 그 노드의 가장 이른 코멘트 앞 40 자(없으면 빈 글) |
| `/api/projects/:projectId/tree` | GET | viewer | — | 200 `{ rev, menu }` — 메뉴 트리 판 번호 + 메뉴 트리 + 각 노드의 `pages`(스키마는 싣지 않는다 — 아래 "트리 응답 형태") |
| `/api/projects/:projectId/snapshot` | GET | viewer | — | 200 **프로젝트 payload 그 자체**(아래 "읽기 전용 프로젝트 덤프"). **행을 쓰지 않는다.** 수집 도중 프로젝트가 바뀌면 409 |
| `/api/projects/:projectId/snapshots` | POST | **editor** | `{ tag, description? }` | 201 스냅샷(아래 "스냅샷 응답 형태"). **지금 상태를 태그 하나로 얼린다**(설계서 「스냅샷」). 태그 중복 409, 수집 도중 프로젝트가 바뀌면 409(**문장이 다르다**), NUL 400, 태그 1~60자·설명 0~2000자 밖은 400 |
| `/api/projects/:projectId/snapshots` | GET | viewer | — | 200 스냅샷 배열(`created_at` 내림차순, 동률은 `tag` 오름차순). **`payload`가 없다** — 크기(`payloadBytes`)만 실린다 |
| `/api/projects/:projectId/snapshots/:snapshotId` | GET | viewer | — | 200 스냅샷 + `payload`. 남의 프로젝트의 id는 404(존재를 숨긴다) |
| `/api/projects/:projectId/snapshots/:snapshotId/restore` | POST | **owner** | — | 200 복원 결과(아래 "복원"). **그때로 되돌린다**(설계서 「스냅샷」). 본문이 없다 — 안전망 스냅샷의 태그는 서버가 짓는다. 갈래별 상태는 아래 오류 표 |
| `/api/projects/:projectId/modules` | GET | viewer | — | 200 `{ modules }` — 모듈 배열(아래 "모듈 응답 형태"), **최근 것 먼저**. 개인 모듈은 이 목록에 없다(`/api/me/modules`) |
| `/api/projects/:projectId/modules/:moduleId` | GET | viewer | — | 200 `{ module }` — 넣기 직전에 화면이 다시 읽는다(남이 지웠으면 404 → «이 모듈은 지워졌습니다»). 없는 id · 남의 프로젝트의 id 는 404 |
| `/api/projects/:projectId/modules` | POST | **editor** | `{ name, nodes: WbNode[] }` | 201 `{ module }`. `nodes` 는 1개 이상 — 넣으면 고른 자리의 형제가 될 것이다. `marker` 와 **묶음 밖 노드를 겨냥하는 액션은 저장하며 걷는다**. 이름 1~60자 밖 · 노드 0개 · 노드 봉투 위반 · 선언되지 않은 키 · NUL · 짝 없는 서로게이트(이름 · 노드)는 400, `Page` 가 든 노드는 422 `nested-page`. **이름 중복은 오류가 아니다** |
| `/api/projects/:projectId/modules/:moduleId` | PATCH | **editor** | `{ name }` | 200 `{ module }` — **이름만 바꾼다**(내용을 바꾸려면 새로 저장하고 옛것을 지운다). 이름 규칙은 저장과 같다. 없는 id · 남의 프로젝트의 id 는 404 |
| `/api/projects/:projectId/modules/:moduleId` | DELETE | **editor** | — | 204. 없는 id · 남의 프로젝트의 id 는 404, uuid 가 아닌 id 는 400 |
| `/api/projects/:projectId/codes` | GET | viewer | — | 200 `{ groups: [{ key, name, items: [{ value, name, active }] }] }` — 공통코드 표(아래 "공통코드"). 그룹 · 항목 모두 차례대로 |
| `/api/projects/:projectId/codes` | POST | **editor** | `{ key, name }` | 201 `{ group }`. 키 꼴(`^[A-Z][A-Z0-9_]{0,39}$`) · 이름 1~60자 · 받지 않는 글자는 400, 겹친 키는 409(`issues[].code` `code-key-taken`), 프로젝트당 500 개 넘으면 400 |
| `/api/projects/:projectId/codes/:key` | PATCH | **editor** | `{ name?, sortOrder? }`(하나 이상) | 200 `{ group }`. **`key` 는 못 바꾼다** — 본문에 실으면 400. `sortOrder` 는 0 부터의 자리(넘치면 끝). 없는 그룹 404 |
| `/api/projects/:projectId/codes/:key` | DELETE | **editor** | — | 204 — 항목째 지운다. 노드의 참조는 끊긴 참조로 남는다. 없는 그룹 404 |
| `/api/projects/:projectId/codes/:key/items` | POST | **editor** | `{ value, name, active? }` | 201 `{ item }`. 코드값 1~40자 · 받지 않는 글자는 400, 겹친 값 409 `code-key-taken`, 그룹당 200 개 넘으면 400, 없는 그룹 404 |
| `/api/projects/:projectId/codes/:key/items/:value` | PATCH | **editor** | `{ name?, sortOrder?, active? }`(하나 이상) | 200 `{ item }`. **`value` 는 못 바꾼다**(본문에 실으면 400). 없는 그룹 · 항목 404 |
| `/api/projects/:projectId/codes/:key/items/:value` | DELETE | **editor** | — | 204. 없는 그룹 · 항목 404 |
| `/api/projects/:projectId/codes/usage` | GET | viewer | 질의 `group`(필수) · `item` | 200 `{ usage: [{ kind: 'page' \| 'module', id, title, nodes: [{ nodeId, name, type, trail }] }] }` — 그 그룹(· 항목)을 가리키는 노드. `name` · `trail` 은 표시 이름(구조 트리 줄과 같은 이름 — 묶인 노드는 표의 이름)이고 `trail` 은 조상의 이름(뿌리 쪽부터 · 페이지 뿌리 `Page` 는 뺀다)이다 — 같은 이름의 노드를 가르는 단서. 숨은 상태의 노드 · 구역 안 노드도 센다. 개인 모듈은 안 센다 |
| `/api/projects/:projectId/codes/usage-counts` | GET | viewer | — | 200 `{ counts: { [key]: { group, items: { [value]: n } } } }` — 그룹 목록이 한 번에 받는 사용 수 |
| `/api/projects/:projectId/assets` | POST | **editor**(세션 · 그 프로젝트의 토큰) | 본문 = 그림 바이트 그대로(multipart 아님 · `Content-Type` 은 안 믿는다) · 머리 `X-Asset-Name`(파일 이름 · `encodeURIComponent` · 선택) | 201 `{ id, name, mime, size, width, height, createdAt }` — `id` 는 바이트의 sha256. **이미 이 프로젝트에 있으면 200 · 같은 답**(한도를 안 센다). 413 `too-large` · 415 `unsupported-media` · 422(`issues[].code` `asset-dimensions`) · 409 `asset-quota` — 아래 "그림" |
| `/api/projects/:projectId/assets` | GET | viewer | — | 200 `{ assets: [위와 같은 모양], usedBytes, limitBytes, fileLimitBytes }` — 최근 것 먼저 |
| `/api/projects/:projectId/assets/:id` | GET | viewer(세션 · 토큰) | — | 200 그림 바이트(머리는 아래 "그림"). **이 프로젝트의 소유 행이 없으면 404** — 남의 프로젝트 그림의 해시 · 없는 해시가 같은 답이다 |
| `/api/projects/:projectId/assets/claim` | POST | **editor**(세션만) | `{ ids: sha256[](1~200), from: { projectId } \| { personal: true } }` | 200 `{ claimed, failed: [{ id, reason }] }` — 출처에서 **읽을 수 있는** 그림만 이 프로젝트에 소유 행을 더한다. 다른 프로젝트가 출처면 그 프로젝트의 멤버여야 한다. 까닭은 `not-readable` · `quota`. 토큰으로 부르면 403 |
| `/api/projects/:projectId/export/preview` | GET | viewer | `?format=html\|pptx`(기본 `html`) | 200 — **내려받기 전에 화면이 말할 것**(아래 "내보내기"). **형식마다 답이 다르다**: html은 `{ format, pages, duplicateTargets, brokenLinks, errors, themeId, themeWarning, fileName }`, pptx는 `{ format, pages, screenless, screenFailures, fontWarning, fileName }`. 페이지가 없으면 409, 모르는 형식은 400, 내보내기가 밀려 있으면 503 + `Retry-After` |
| `/api/projects/:projectId/export` | GET | viewer | `?format=html\|pptx`(기본 `html`) | 200 — html이면 `application/zip`(설계서 「HTML 정적 번들」), pptx면 `application/vnd.openxmlformats-officedocument.presentationml.presentation`(설계서 「로드맵」). 이름은 `Content-Disposition`에만 있다. 페이지가 없으면 409, 모르는 형식은 400, 내보내기가 밀려 있으면 503 + `Retry-After` |
| `/api/projects/:projectId/ws` | GET(업그레이드) | viewer | — | **101** — WebSocket. 아래 "실시간(WebSocket)" 참고. 업그레이드가 아닌 평범한 GET에도 같은 가드가 먼저 돈다(비멤버 404) |
| `/api/projects/:projectId/tokens` | POST | viewer | `{ name }`(1~60자) | 201 `{ id, name, createdAt, lastUsedAt, value }` — **`value`(원문)가 실리는 유일한 응답이다.** 아래 "API 토큰". 토큰으로 부르면 403 |
| `/api/projects/:projectId/tokens` | GET | viewer | — | 200 `{ id, name, createdAt, lastUsedAt }[]` — **자기가 만든 것만**, 오래된 것 먼저. **원문이 없다.** 토큰으로 부르면 403 |
| `/api/projects/:projectId/tokens/:tokenId` | DELETE | viewer | — | 204. 남의 토큰·없는 id는 404. 토큰으로 부르면 403 |
| `/api/projects/:projectId/view-prefs` | GET | viewer | — | 200 `{ hiddenRegions }` — **내가** 이 프로젝트의 편집 캔버스에서 끈 레이아웃 영역 열쇠(«<레이아웃>.<영역 id>», 예 `subpage.gnb`). 행이 없으면 `[]`(다 켠 것). 토큰으로 부르면 403 |
| `/api/projects/:projectId/view-prefs` | PUT | viewer | `{ hiddenRegions: string[] }` | 200 같은 꼴 — 그 사람의 행을 통째로 바꾼다(나중 쓰기가 이긴다 · 방송 없음). 열쇠 꼴 `^(blank\|popup\|subpage)\.[a-z][A-Za-z0-9]{0,31}$` 밖 · 33 개 이상 · 겹친 열쇠는 400. 지금 테마가 선언하지 않은 영역 id 도 받아 둔다. 멤버에서 빠져도 행은 남고 프로젝트를 지우면 함께 지워진다. 스냅샷 payload 에 없다. 토큰으로 부르면 403 |
| `/api/projects/:projectId/theme` | GET | viewer | — | 200 `{ themeId, version, tokens, rev, manifest, latest, latestName }` — `latest` 는 같은 테마의 숨기지 않은 최신판(없으면 `null`), `latestName` 은 그 판의 이름(`/api/theme-packages` 의 테마 `name` 과 같다 · `latest` 가 `null` 이면 `null`) — 설정의 지금 테마 요약이 고정한 판의 이름 대신 그린다. 바인딩이 비었으면 `themeId` · `version` · `manifest` 가 `null`. **토큰으로도 닿는다**(CLI · MCP 의 lint) |
| `/api/projects/:projectId/theme` | PUT | owner | `{ themeId, version, tokens, rev }` | 200 GET 과 같은 모양(`rev` 가 1 오른다) · 409 `{ error, current }`(`rev` 가 저장값과 다르다 — `current` 는 GET 과 같은 모양) · 404 없는 패키지 · 422 `hidden-version` · `token-too-long` · `token-too-large` · 토큰 검증 코드. 커밋 뒤 `theme-changed` 를 룸 전체에(낸 연결도) 보낸다 |
| `/api/projects/:projectId/theme/impact` | GET | viewer | `?themeId&version` | 200 `{ tokens: { kept, dropped, defaulted }, variants: [{ pageId, title, count }] }` — 그 판으로 바꾸면 무엇이 달라지나. `variants` 는 트리 차례, 0 인 페이지는 빠진다. 없는 패키지 404 · 질의 없음 400 |
| `/api/theme-packages` | GET | 로그인만(세션) | — | 200 `[{ themeId, name, description, latest, versions: [{ themeId, version, name, preview, hidden, size, uploadedAt, uploadedBy: { id, name } \| null }] }]` — 테마 id 순, 판은 semver 가 큰 것부터. **숨긴 판은 관리자에게만 실린다**(비관리자에게는 판이 다 숨은 테마가 통째로 없다). 토큰으로 부르면 401 |
| `/api/theme-packages/:themeId/:version/manifest` | GET | 로그인만(세션) | — | 200 manifest 전문(작성자의 키 순서 그대로) — 숨긴 판도. 없는 판 404 |
| `/api/theme-packages/:themeId/:version/files/*` | GET | 로그인만(세션) | — | 200 패키지 안의 파일(`theme.js` · `theme.css` · `manifest.json` · `assets/**`) — 숨긴 판도. `Cache-Control: private, max-age=31536000, immutable` · `X-Content-Type-Options: nosniff` · 확장자에 맞는 `Content-Type`(텍스트는 `charset=utf-8`). **zip 안 이름과 정확히 같을 때만 낸다** — `..` · `./` · 대소문자가 다른 이름 · 디렉터리는 404 |
| `/api/admin/theme-packages` | POST | **인스턴스 관리자**(세션) | 본문 = `.wbtheme` zip 바이트(`Content-Type: application/zip` 또는 `application/octet-stream`) | 201 `{ themeId, version, name, sha256, size }` · 409 같은 `id@version` · 413 10 MB 초과 · 415 다른 형식 · 422 `issues`(아래) · 비관리자 403 · 토큰 401 |
| `/api/admin/theme-packages/:themeId/:version` | PATCH | 인스턴스 관리자(세션) | `{ hidden: boolean }` | 200 그 판(`versions[]` 한 줄과 같은 모양) · 없는 판 404 |
| `/api/admin/theme-template.zip` | GET | 인스턴스 관리자(세션) | — | 200 `application/zip`(`Content-Disposition: attachment; filename="wirebound-theme-starter.zip"`) · 짓지 않았으면 404 «템플릿이 빌드되지 않았습니다. `pnpm build:template`을 실행하세요.» |
| `/api/auth/invites/:token` | GET | (없음, 공개) | — | 200 `{ usable: true }` · 못 쓰는 링크 404(아래 «계정 — …») |
| `/api/auth/invites/:token/signup` | POST | (없음, 공개) | `{ email, name, password }` — `name` 1–80자 · 숨는 글자(제어 · 방향 제어 · 폭 없는 글자 — `src/auth/hidden-chars.ts`)는 400 | 201 — `/login` 과 같은 몸 · 같은 세션 쿠키. 못 쓰는 링크 404 · 이미 있는 이메일 409 «이미 가입한 이메일입니다. 로그인하세요.» · 형식 400 · 한도 429 |
| `/api/auth/resets/:token` | GET | (없음, 공개) | — | 200 `{ email, name }` · 못 쓰는 링크 404 |
| `/api/auth/resets/:token` | POST | (없음, 공개) | `{ password }` | 204 — 그 사람의 세션 전부 삭제 · WS 연결 닫힘(4403) · API 토큰은 그대로. 404 · 400 · 429 |
| `/api/admin/users` | GET | 인스턴스 관리자(세션) | — | 200 `AdminUser[]` — `{ id, email, name, isInstanceAdmin, active, createdAt, lastSeenAt, projectCount, invite: { id, name } \| null }`, 가입 차례 |
| `/api/admin/users/:userId/deactivate` | POST | 인스턴스 관리자(세션) | — | 200 `{ user, revokedLinks, ownerlessProjects }` · 409 자기 자신 · 이미 비활성 · 마지막 관리자 · 없는 사람 404 |
| `/api/admin/users/:userId/activate` | POST | 인스턴스 관리자(세션) | — | 200 `{ user }` · 409 이미 활성 |
| `/api/admin/users/:userId/admin` | POST | 인스턴스 관리자(세션) | — | 200 `{ user }` · 409 비활성 · 이미 관리자 |
| `/api/admin/users/:userId/admin` | DELETE | 인스턴스 관리자(세션) | — | 200 `{ user, revokedLinks }` · 409 자기 자신 · 마지막 관리자 · 관리자 아님 |
| `/api/admin/users/:userId/reset-links` | POST | 인스턴스 관리자(세션) | — | 201 `{ token, expiresAt }` — 원문은 이 응답에만 있다 · 409 비활성 |
| `/api/admin/invites` | GET | 인스턴스 관리자(세션) | — | 200 `AdminInvite[]` — `{ id, name, kind, expiresAt, state, signups, createdAt, createdBy: { id, name } }`, 최신이 위. `state` 는 `usable` · `expired` · `revoked` · `used-up`. 원문 · 해시는 없다 |
| `/api/admin/invites` | POST | 인스턴스 관리자(세션) | `{ name: 1–60자(숨는 글자는 400 — 가입의 이름과 같은 표), kind: 'single' \| 'multi', expiresInDays?: 1–90(기본 7) }` | 201 `{ invite, token }` — 원문은 이 응답에만 있다 · 400 |
| `/api/admin/invites/:inviteId/revoke` | POST | 인스턴스 관리자(세션) | — | 200 `{ invite }` · 409 이미 못 쓰는 링크 · 404 |
| `/api/admin/projects` | GET | 인스턴스 관리자(세션) | — | 200 `AdminProject[]` — `{ id, name, slug, owners: [{ id, name, active }], hasActiveOwner, memberCount, updatedAt }`(`updatedAt` = `greatest(projects.updated_at, max(pages.updated_at))`), 만든 차례. 관리자가 멤버가 아닌 프로젝트도 든다 — 내용 라우트는 여전히 404 다 |
| `/api/admin/projects/:id/owner` | POST | 인스턴스 관리자(세션) | `{ userId }` | 200 `{ project }` — 활성 owner 가 없는 프로젝트만. 멤버가 아니면 owner 로 넣고 멤버면 올린다(자기 자신도 된다). 409 활성 owner 있음 · 400 대상 비활성 · 404 |
| `/api/admin/audit` | GET | 인스턴스 관리자(세션) | 질의 `?action=&actorId=&before=<ISO>&limit=<1–200, 기본 50>` | 200 `{ entries: AuditEntry[], next }` — 최신이 위. `next` 를 다음 쪽의 `before` 로 그대로 넘긴다(마이크로초까지 적은 ISO) |
| `/health` | GET | (없음, 공개) | — | 200 `{ status: 'ok' }` |
| `/ready` | GET | (없음, 공개) | — | 200 `{ status: 'ready', checks }` · DB 에 못 닿거나 core 마이그레이션이 밀렸으면 503(`application/problem+json`) |
| `/api/config` | GET | (없음, 공개) | — | 200 `{ deploymentMode, publicUrl }` — 공개로 표시한 설정만 |

### 테마 패키지와 프로젝트 테마

**패키지**(`theme_packages`)는 올린 `.wbtheme` 의 zip 원본과 읽어 둔 manifest 다. 행은 숨김 말고 안 바뀌고 **지우는 라우트가 없다** —
프로젝트 · 스냅샷이 `id@version` 을 참조한다(FK `RESTRICT`). 시스템 테마(`system-*`)는 기동이 넣는다(위 «시스템 테마»).

**업로드의 422 `issues[].code`**

| code | 뜻 |
|---|---|
| `too-large` · `too-many-entries` · `unzipped-too-large` · `bad-path` · `not-allowed` · `symlink` · `missing-manifest` · `missing-theme-js` · `bad-json` · `bad-zip` | `.wbtheme` 읽기가 거절했다(`@wirebound/themes`의 `readWbtheme` — 풀기 전에 본다). 코드는 실행하지 않는다 |
| `manifest` | manifest 규격 위반. `manifestCode` 가 `validateManifest` 의 원래 코드(`shape` · `bad-version` · `unknown-token-ref` · …)를 든다. `patterns` 를 실은 manifest 는 `manifestCode: shape` · `path` `manifest.json:patterns` · 문장 «patterns는 더 이상 지원하지 않습니다 — …» 로 거절한다(내보내기 · 시딩의 다시 읽기도 같은 검증이다) |
| `reserved-id` | `id` 가 `system-` 로 시작한다 — 시스템 테마의 것이다 |
| `sdk-incompatible` | 호스트 SDK 판이 manifest 의 `sdk` 범위 밖이다 |

**숨김** — 숨긴 판은 새로 고를 수 없고(`PUT …/theme` 422 `hidden-version`), 이미 고정한 프로젝트는 그 판 그대로 토큰을 고친다. 목록에서는
관리자에게만 보이고 manifest · 파일은 누구에게나 나간다 — 고정한 프로젝트가 그려져야 한다. 판 3 스냅샷 복원도 숨긴 판을 되살린다.

**바인딩**(`projects.theme_id` · `theme_version` · `theme_tokens` · `theme_rev`) — 새 프로젝트는 `system-admin` 의 최신판 · 빈 토큰 ·
`rev` 0 으로 선다(판이 없으면 비워 두고 다음 기동이 채운다). `PUT …/theme` 의 규칙:

| 무엇 | 규칙 |
|---|---|
| 동시성 | `rev` 가 저장된 값과 다르면 409 와 `current`. 두 겹이 함께 «바탕을 읽은 뒤 안 바뀌었다» 를 선다 — 핸들러가 읽은 바인딩(숨긴 판 판정의 바탕)의 `rev` 와 견주고, 갱신 문장이 같은 `rev` 로 다시 거른다(읽은 뒤 · 갱신 전에 남이 저장한 판) |
| 숨긴 판 | 지금 고정한 그 `id@version` 일 때만 받는다(토큰만 고치는 저장). 다른 판으로 바꾸는 대상이면 422 `hidden-version` |
| 토큰 | 대상 manifest 로 검증한다 — 규격 밖 값 422 `token-default-type` · `token-select-default`, 선언에 없는 키 422 `unknown-token`. 저장 전에 **기본값과 같은 값을 뺀다** |
| 글자 | 문자열 값에 C0 제어 글자(U+0000–U+001F — 탭 · 줄바꿈 포함) · U+007F · 짝 없는 서로게이트가 있으면 422 `token-value-char`(타입 검사보다 먼저). 스냅샷 payload(`jsonb`)가 NUL · 짝 없는 서로게이트를 못 받아, 받으면 그 프로젝트의 스냅샷 · 복원이 막힌다. manifest 기본값도 같은 검사를 지난다(업로드 422 `manifest` · `manifestCode: token-value-char`) |
| 한도 | 값 하나 200 글자(UTF-16) — 넘으면 422 `token-too-long`. 뺀 뒤의 JSON 16 KB(UTF-8) — 넘으면 422 `token-too-large` |
| 권한 | owner. 커밋 직전에 역할 · 자격을 다시 본다(강등과 겹친 저장은 403) |
| 방송 | 커밋 뒤 `theme-changed { themeId, version, tokens, rev }` 를 룸 전체에(낸 연결도) |

**스냅샷 payload 판 3** 이 바인딩을 얼린다(`theme: { themeId, version, tokens } | null`). 판 3 복원은 바인딩 · 토큰을 되돌리고 값이 같아도
`rev` 를 올려 `restored` 에 더해 `theme-changed` 를 보낸다. 판 2 이하는 payload 에 `theme` 가 있어도 바인딩을 건드리지 않는다. 판 3 의
토큰은 첫 쓰기 전에 그 판의 manifest 로 `PUT …/theme` 과 같은 검사를 지나고, **이슈가 난 키는 버린다**(기본값으로 선다 · 나머지는 쓴다 ·
복원을 거절하지 않는다 · 버린 키는 응답에 없고 서버 로그에 `warn` 한 줄). 서버가 지은 payload 에서는 버릴 것이 없다 — 걸리는 것은 손댄
payload · 다른 인스턴스에서 온 DB · 뒤에 조여진 규칙이다. 스냅샷이 가리킨 패키지가 이
서버에 없으면 409(아래 «복원의 오류 표»).

### 내보내기

형식은 둘이다 — HTML 번들(설계서 「HTML 정적 번들」)과 PPTX(설계서 「확정된 설계 결정」의 내보내기 행 — 렌더 이미지 방식).

**라우트는 둘이고 형식은 `?format=`으로 고른다.** 자원이 같고 표현만 다르므로
형식마다 라우트를 늘리지 않는다 — 파일 이름은 이미 URL에 없으므로(아래 «URL에 파일 이름이 없다») 경로로 형식을
가르는 이득이 없고, 라우트를 늘리면 권한·actor 인구조사의 표가 형식마다 자란다.

**기본은 `html`이다** — 인자 없는 URL이 zip을 받는다. **모르는 값은
400이다**: 조용히 html로 떨어뜨리면 pptx를 부른 사람이 zip을 받고, 그 상태는 파일을 열어
봐야 보인다.

**두 형식이 같은 수집을 지난다**(`services/export-source.ts`). 같은 프로젝트를 **같은 순서로
같은 이름으로** 실어야 하고, 수집이 두 벌이면 그 갈림은 두 파일을 나란히 열어 본 사람에게만
보인다.

**조립 · 렌더 · 압축은 워커 스레드에서 돈다** — 큰 내보내기가 이벤트 루프를 멈추면 옆 사람의 편집 트랜잭션이 그
멈춤을 «트랜잭션 안의 쉼»으로 겪고 `idle_in_transaction_session_timeout`에 끊긴다(503). 메인이 쥐는 것은 DB 읽기와 pptx
화면 그리기(브라우저)뿐이다. **요청이 끊기면 그 일을 버린다** — 응답 전에 연결이 닫히면 워커를 끝내고 답하지 않는다.
**떠 있는 내보내기(읽는 중 · 줄 선 · 도는)는 `EXPORT_JOB_LIMIT`(8)까지 · 사람마다 `EXPORT_PERSON_JOB_LIMIT`(2)까지다** —
넘은 요청은 행을 읽기 전에 503 + `Retry-After`로 거절한다(위 「에러 형식」). 사람은 세션의 사용자이고, 토큰이면 그 토큰을
만든 사용자다 — 토큰을 더 만들어도 몫이 늘지 않는다. 근거 · 값 · 동시성은 `services/export-worker.ts` 머리말이 갖는다.

#### `?format=html` — 정적 번들

`GET .../export`가 설계서 「HTML 정적 번들」의 트리를 zip 하나로 낸다.

```
wirebound-export-<슬러그>/
  index.html            트리 네비 + 뷰어 셸 (첫 페이지를 담는다)
  pages/….html          페이지마다 셸을 통째로 + 빈 목업 자리 + 페이지 JSON
  assets/shell.css      뷰어 셸의 CSS
  assets/views.css      SDK 기본 뷰의 CSS
  assets/runtime.js     내보내기 런타임 — 목업을 브라우저에서 그린다(`@wirebound/exporter` 의 `dist/runtime.js`)
  assets/nav.js         내비 한 벌 — 서브페이지 틀(GNB · LNB · 브레드크럼브)이 읽는 메뉴 트리 · 페이지 경로
  assets/theme/…        프로젝트가 고정한 테마 패키지의 파일 그대로(theme.js · theme.css · assets/**)
  assets/tokens.css     그 테마의 manifest + 프로젝트 토큰 → CSS 변수
```

**목업은 서버가 그리지 않는다** — 페이지를 열면 `runtime.js` 가 페이지 JSON 의 문서를 프로젝트 테마로 그린다(캔버스와 같은 렌더러 ·
시트 차례 · 상호작용). api 는 테마 코드를 실행하지 않고 패키지 파일을 바이트로 싣기만 한다. 모든 스크립트가 일반 스크립트라
`file://` 로 열어도 돈다. **api 는 기동 때 `runtime.js` 를 읽어 쥔다** — 없으면 기동이 멈추고 «저장소 최상위에서 `pnpm build`를
먼저» 를 말한다(`services/export-runtime.ts`). 쥔 것을 다시 읽지 않으므로 런타임 소스(`packages/exporter/src/browser/`)를 고쳤으면
`pnpm --filter @wirebound/exporter build:runtime` 뒤 api 를 다시 띄운다 — `tsx watch` 는 `dist` 의 바뀜을 보지 않는다. 테마를 못 쓴 페이지(번들이 등록하지 않음 · 다른 판을 등록함 · 뷰가 던짐)는 기본 뷰로
그리고 그 페이지의 상태 줄에 까닭을 적는다.

**장마다 레이아웃 틀(서브페이지의 GNB · LNB · 브레드크럼브 · 팝업의 막)을 다 켠 채로 그린다** — 사람의 표시 옵션(`view-prefs`)은
내보내기 행(`services/export-source.ts` 의 `ExportRows`)에 안 들어 번들 · PPTX 에 안 닿는다. 틀의 메뉴 트리는 트리 응답과 같은 조립
(`services/menu-tree.ts` 의 `buildMenuTree` — 페이지마다 올린 문서의 `layout`)으로 지어 `assets/nav.js` 에 한 벌 싣는다
(`services/export-bundle.ts` 의 `exportMenu`). 설계는 설계서 「HTML 정적 번들」 의 «레이아웃 틀».

**페이지의 이름에 조상 메뉴가 붙는다.** `<title>`·좌측 트리의
이름·파일 이름 셋이 전부 `조상 메뉴들 + 페이지 제목`이고, 그래서 「HTML 정적 번들」의 예시 파일 이름
(`관리자-회원-목록.html`)과 같은 꼴이 나온다. **붙이지 않으면 서로 다른 메뉴의 같은
제목이 좌측 트리에서 똑같은 두 줄이 된다** — 스모크에서 실측했다. 이름을 만드는 마디는
상호작용 타겟을 만드는 마디와 **같은 함수**에서 나온다(`@wirebound/schema`의 `page-target.ts`).

**미리보기 응답도 같은 이름으로 부른다**(`pages[].title` · `errors[].title` ·
`brokenLinks[].from`). 한 페이지를 두 이름으로 부르면 같은 화면의 위아래가 갈린다.
**다만 같은 메뉴 아래 같은 제목이면 조상도 같아 이름이 그대로 겹친다** — 그 상태는
`duplicateTargets`가 함께 낸다(타겟도 겹치기 때문이다).

**출처는 라이브 프로젝트다.** 페이지·문서는 `pages` 표의 지금 값, 코멘트는
`comments` 표의 살아 있는 값이다. 스냅샷의 *"그때"*를 내보내는 경로는 없다.

**URL에 파일 이름이 없다.** 파일 이름은 안정한 열쇠가 아니라 페이지를 하나 더하면
뒤에서 부딪히던 이름들의 번호가 밀린다 — 그것으로 URL을 만들면 남의 북마크가 깨진다.
사람이 읽는 이름은 `Content-Disposition`과 미리보기의 `fileName`에만 있다.

#### `GET .../export/preview` — 내려받기 전에 화면이 말할 것 (html)

**내려받기 버튼이 조용히 성공하면 안 된다.** 그리지 못한 노드가 있어도 폴백이 든 HTML은
눈으로는 그럴듯한 한 장이고, 번들은 그것을 남에게 전달한다.

| 키 | 무엇 |
|---|---|
| `pages` | `{ id, title, target, kind }[]` — 번들에 실릴 순서다. `kind` 는 트리 응답의 것과 같다(`page` · `popup`). **`title`은 조상 메뉴가 붙은 번들 이름**(맨 제목이 아니다 — 위 문단)이고, **`target`이 설계서 「상호작용」 「모델」의 페이지 경로**로 저작 화면의 `navigate`·`openModal`에 그대로 적는 문자열이다 |
| `duplicateTargets` | 둘 이상의 페이지가 든 타겟. **그 타겟을 겨눈 링크는 어디에도 안 생긴다** |
| `brokenLinks` | `{ target, from, reason }[]` — 어느 페이지도 가리키지 못한 링크. `from`은 그것을 겨눈 페이지들의 **번들 이름**이다. `reason`은 `missing`(그 타겟을 든 페이지가 없다) 또는 `ambiguous`(둘 이상이다) |
| `errors` | `{ path, title, error }[]` — 그리지 못한 노드. **`title`이 어느 페이지인지 말한다** |
| `themeId` | 번들이 실은 테마(`"id@판"`). 바인딩이 없거나 패키지를 못 읽었으면 `null` — 번들은 기본 뷰로 그린다 |
| `themeWarning` | 바인딩은 있는데 패키지를 못 읽은 까닭 한 줄(`테마 패키지를 찾지 못해 기본 모양으로 내보냅니다(…)` · `테마 패키지를 불러오지 못해 …`). 정상이면 `null` |
| `fileName` | 내려받을 때 붙을 이름. **화면이 지어내지 않는다** |

**이 응답이 담지 않는 것 하나:** 테마 코드가 브라우저에서 실패하는지(번들이 등록하지 않음 · 다른 판 · 뷰가 던짐)다. api 는
테마 코드를 실행하지 않으므로 모른다 — 그 사실은 **번들 자신이 말한다**(그 페이지의 상태 줄 · `<html data-wb-failed>`). pptx
미리보기는 Chromium 이 실제로 그려 보므로 그 까닭을 `screenFailures` 에 싣는다.

`format`을 응답에 되싣는다 — 화면이 어느 갈래를 받았는지 **키의 유무로 짐작하지 않는다.**

#### `?format=pptx` — PPTX

`GET .../export?format=pptx`가 **페이지마다 슬라이드 한 장**인 pptx 파일 하나를 낸다.
`Content-Disposition`의 이름은 `wirebound-export-<슬러그>.pptx`다.

```
[Content_Types].xml               ← **패키지 뿌리에 있어야 한다**
_rels/.rels
ppt/presentation.xml              슬라이드 목록 · 16:9 (12192000 × 6858000 EMU)
ppt/slideMasters/ · ppt/slideLayouts/ · ppt/theme/
ppt/slides/slideN.xml             페이지 N — 제목 · 화면 자리 · 코멘트 · 상호작용
ppt/notesSlides/notesSlideN.xml   같은 것의 **전문**
```

**응답 머리가 화면 이미지의 수를 싣는다** — 본문은 그대로 pptx 다.

| 머리 | 값 |
|---|---|
| `x-wb-screen-failures` | **그리려다 실패한** 장 수(`screenFailures`의 길이). 글꼴이 없어 안 그린 장도 여기다 |
| `x-wb-screenless` | **아무도 안 그린** 장 수(`screenless`의 길이) — 그리는 자가 없는 서버다 |

**늘 싣는다(0 도).** 받는 쪽이 «0 장»과 «이 머리를 모르는 서버»를 가른다. **이유는 싣지 않는다** — 머리는 ByteString 이라
한국어를 못 싣고, 이유는 미리보기가 갖는다. 미리보기를 안 부르는 `wireb export`가 이것을 읽어 경고한다. html 에는 없다.

**zip이지만 뿌리 폴더가 없다.** html 번들은 `wirebound-export-<슬러그>/` 아래에 담는데
(푼 자리에 파일이 흩뿌려지지 않게), pptx에 같은 폴더를 씌우면 받는 쪽이
`[Content_Types].xml`을 못 찾아 **파일이 통째로 안 열린다.**

| 무엇 | 값 |
|---|---|
| 배치 | 화면이 왼쪽, 코멘트와 상호작용 문장이 오른쪽 — **설계서 「설계서 화면 구조」의 저작 화면·「HTML 정적 번들」의 번들과 같다** |
| 페이지 이름 | **번들과 같은 이름**(조상 메뉴가 붙은 `bundleTitle`). 한 페이지를 두 이름으로 부르면 같은 설계서의 두 산출물이 갈린다 |
| 코멘트·상호작용 문장 | **번들과 같은 함수가 만든다**(`@wirebound/exporter`의 `commentEntries`·`pageSentences`). 설계서 「자동 문장화」가 *"우측 패널, HTML 번들, PPTX 모두 이 문장을 싣는다"*고 적는다 |
| 노트 | 슬라이드에 실린 것 **전부와 페이지 설명**. 슬라이드는 넘치면 잘리므로 **잘려도 사라지지 않게** 하는 자리다 |
| **화면 이미지** | **서버가 헤드리스 Chromium으로 그린다.** HTML 번들의 그 페이지를 그대로 열어(`#wb-screen` — 셸 없이 목업만) 번들 런타임이 프로젝트 테마로 다 그렸다는 신호(`data-wb-ready`)를 한 장의 한도 안에서 기다린 뒤 PNG 한 장을 찍고, 슬라이드의 화면 자리에 **비율을 지켜** 넣는다. 못 그린 장은 그 자리에서 *"화면 이미지가 실리지 않았습니다"*가 되고 **미리보기가 이유를 말한다** |
| 테마 | **화면 이미지가 테마를 담는다** — 화면은 HTML 번들의 페이지를 프로젝트 테마로 그린 것이다. **OOXML의 `a:clrScheme`으로 옮기지 않는다.** 설계서 「명시적으로 제외한 것」이 도형 변환을 포기했고 슬라이드에 실릴 화면은 래스터다 — 여기서 다시 칠하면 같은 색이 두 자리에서 다르게 나온다 |

##### 화면 이미지를 그리는 조건

| 무엇 | 값 |
|---|---|
| 무엇으로 | `playwright-core` + 기계에 설치된 Chromium. **저장소가 브라우저 바이너리를 안 들고 있다** — 없으면 그리기가 전부 실패하고 pptx는 그림 없이 나온다(던지지 않는다) |
| 브라우저를 넣는 법 | `apps/api`에서 `node node_modules/playwright-core/cli.js install chromium`(저장소 루트에서 부르는 경로는 docs/guides/development.md 「넣는 법」 절) — **`playwright` 패키지를 안 들여도 된다.** `--only-shell`이면 headless shell만, `--with-deps`가 시스템 라이브러리를 함께 넣는다 |
| 어디서 | `apps/api`. **`@wirebound/exporter`는 브라우저를 모른다** — 그 패키지는 이미지를 **인자로** 받는다 |
| 채우는 자리 | **`main.ts` 하나다.** `buildApp`에 `screenRenderer`를 안 주면 안 그린다(`pnpm test`가 브라우저를 안 띄우는 이유) |
| 화소 | 뷰포트 720×552 · 배율 2배 → **1440×1104**. 페이지가 길면 **전체를 찍으므로 높이가 는다**. 서브페이지 장도 같은 폭이다 — 레이아웃 틀(GNB · LNB · 브레드크럼브 · 제목)이 다 켠 채 함께 찍혀 높이만 그만큼 늘고 내용 칸은 LNB 를 뺀 좁은 꼴이다. 팝업 장은 막 없이 상자만이다(SDK `CAPTURE_CSS`). 실브라우저 판은 `build-test/screen-layout.test.ts` |
| 상한 | 페이지 **200장**. 넘은 장은 실패가 되고 **이유가 분모를 함께 말한다**. 한 장의 **넓이**도 묶는다: 뷰포트 폭 × 8192(CSS px², `SCREEN_DEFAULTS.maxArea`). 넘은 장은 찍지 않고 실패가 되며 이유가 크기와 상한을 말한다(`페이지가 너무 커 화면 이미지를 만들지 않았습니다 — 720×145577px(한도 720×8192px 넓이)`). **재는 상태와 찍는 상태가 같다** — 테마의 전이 · 애니메이션을 끄고(`FREEZE_MOTION`) 글꼴을 기다린 뒤 재고, 잰 크기로 묶어 찍는다. 찍는 사이에 커진 장은 위쪽만 내지 않고 실패가 된다(`이미지를 만드는 동안 페이지가 커져 화면 이미지를 만들지 않았습니다 — …`). **준비를 기다리는 것도 한 장의 한도(`SCREEN_DEFAULTS.timeoutMs`) 안이다** — 테마 적재 · 글꼴 · 첫 렌더가 여기 든다. 넘은 장은 실패가 된다(`제한 시간 안에 화면이 준비되지 않았습니다 — 10000ms`). 번들 런타임이 테마를 못 쓴 장(`data-wb-failed`)도 찍지 않고 그 까닭이 실패 이유가 된다(`테마 번들이 등록하지 않았습니다(id@판)` · `테마 번들이 다른 테마를 등록했습니다(…)` · `테마 뷰가 던졌습니다: <노드 id>`) |
| 동시성·타임아웃 | 동시 **4장** · 한 장 **10초**. 브라우저는 내보내기 **한 번의 수명**이다 |
| **요청끼리는 둘까지** | 위의 4장은 **한 번의 내보내기 안**이다. 요청끼리는 `services/export-worker.ts`의 풀이 가른다 — **그리기 칸**(env `WIREBOUND_EXPORT_RENDER_LIMIT` — 비우면 2)이 따로 있어 **동시에 뜨는 브라우저는 그 수까지**이고, 넘은 pptx 는 **조립 전에** 줄을 선다(워커도 CPU 칸도 안 쥔다). **그리는 동안은 CPU 칸을 내놓는다** — pptx 가 몇이 그리거나 기다리든 다른 내보내기(html 미리보기 포함)는 CPU 칸(`EXPORT_WORKER_LIMIT` — 2, 코어가 둘 이하면 1)만 기다린다(그 파일 머리말 «칸이 둘이다»). 줄의 길이는 위 «떠 있는 내보내기» 한도가 묶는다 |
| **긴 페이지** | 화면 전체를 찍으므로 **높이가 내용을 따라간다.** 200행짜리 페이지는 1440×**16112**가 되고 슬라이드 위에서 폭 **≈37pt**(자리의 7%)로 줄어든다 — 던지지 않고 **조용히 실오라기가 된다.** 그보다 긴 페이지는 위 «상한»의 넓이에 걸려 안 그린다 — 비트맵이 높이만큼 자라 한 장이 수 GB 를 먹는다(잰 값은 `SCREEN_DEFAULTS.maxArea`의 주석). 바이트 상한은 따로 없다 — 장 수 · 넓이 · 그리기 칸이 묶는다(docs/guides/development.md 「배포하려면」의 「화면 그리기 상한」) |
| 무엇을 여나 | **HTML 번들의 그 페이지 그대로.** 번들 파일을 디스크에 쓰지 않고 가짜 origin(`https://export.wirebound.invalid`)에서 메모리로 내준다(번들에 없는 경로는 404). 페이지는 `#wb-screen` 으로 열어 셸을 숨기고 목업만 찍는다. 번들 런타임이 `<html data-wb-ready>` 를 세우기를 기다린다 |
| 바깥 요청 | **끊는다** — 가짜 origin 밖은 전부. 테마의 코드 · `@font-face` · `url()`은 관리자가 올린 것이라 서버가 그것이 가리키는 곳으로 요청을 보내면 안 된다. `data:`는 네트워크를 안 타므로 그대로 산다. 원격 웹폰트는 대체 글꼴로 그려진다 — 테마는 글꼴을 패키지에 싣는다. **요청 가로채기가 못 보는 소켓(WebSocket · WebRTC · WebTransport · 공유 워커의 요청)도 막는다** — 브라우저를 모든 연결이 막다른 프록시로 가고 이름 풀이가 실패하게 띄우고(주), 문서마다 소켓 생성자를 지운다(보조). 막는 셋과 각각이 못 보는 길은 `src/services/screen-render-chromium.ts` 머리말 「바깥으로 나가는 요청을 막는다」 |
| 한글 글꼴 | **없으면 한 장도 안 그린다**(두부를 내보내지 않는다). `fontWarning`이 그 사실을 낸다 |

#### `GET .../export/preview?format=pptx`

| 키 | 무엇 |
|---|---|
| `format` | `'pptx'` |
| `pages` | `{ id, title, target, kind }[]` — **html 미리보기의 것과 같은 값이다** |
| `screenless` | **아무도 그리지 않은** 페이지들의 **번들 이름**. 그리는 자가 없으면 전부다 |
| `screenFailures` | **그리려다 죽은** 페이지들 — `{ title, reason }[]`. `screenless`와 **겹치지 않는다**: *"아직 아무도 안 만들었다"*와 *"만들려다 실패했다"*는 다른 말이다 |
| `fontWarning` | 그린 기계에 한글 글꼴이 없었다는 한 줄. 없으면 `null`이다 |
| `fileName` | `wirebound-export-<슬러그>.pptx` |

**미리보기도 페이지 N장을 그린다.** 내려받기와 **같은 판정**을 써야 하기 때문이다 —
미리보기가 싼 답을 따로 만들면 화면이 *"괜찮다"*고 한 뒤 파일이 그림 없이 나오는 날이 온다.

**`duplicateTargets`·`brokenLinks`·`errors`·`themeId`는 안 싣는다.** 그 넷은 HTML 번들의
성질이다 — PPTX는 페이지 사이 링크를 만들지 않고, 테마는 화면 이미지 안에 그려져 나가며 테마를 못 쓴 장은 `screenFailures` 가
까닭과 함께 든다. 그대로 실으면 값이 있는데 그 값이 **아무것도 안 가리킨다.**

### 로그인 시도 제한

`POST /api/auth/login` · `POST /api/auth/password`(지금 비밀번호를 견주는 시도) · `POST /api/auth/invites/:token/signup` · `POST /api/auth/resets/:token`(링크 쓰기 — 위 «계정 — …»)은 한 기록에 창(15분) 안의 시도를 **계정(정규화한 이메일 — 비밀번호 바꾸기는 로그인한 사람의 이메일)** 과 **주소**로 센다 — 계정 10 번 · 주소 30 번에 닿으면 그 키로
오는 로그인은 창이 지날 때까지 **429 `rate-limited` + `Retry-After`** 다(DB 도 scrypt 도 안 거친다). 한도 · 창은
`src/auth/login-limit.ts`의 `LOGIN_LIMIT`, 고른 까닭(두 키 · 견주기 전에 셈 · 막힌 동안 옳은 비밀번호도 거절 · 메모리)은 그 파일의
머리말이 소유한다.

- **성공은 두 키에서 그 시도의 몫만 걷는다** — 계정 · 주소의 앞선 실패는 남는다(주인의 오타도 창 동안 남는다). 까닭은
  `src/auth/login-limit.ts` 머리말 «성공은 두 키에서».
- **본문이 틀린 400 · 사용자 조회가 실패한 500 은 세지 않는다** — 비밀번호를 견주지 않았다.
- **주소는 `request.ip`다.** `TRUST_PROXY`(`.env.example`)가 비면 소켓 주소이고, 적은 앞단에서 온 요청은 그 앞단이 적은
  `X-Forwarded-For`를 따른다. 앞단 뒤에 두고 안 적으면 모든 요청이 앞단 하나의 주소라 **주소 한도가 서버 전체의 한도가 된다**
  (docs/guides/development.md 「앞단(리버스 프록시)이 지킬 조건」). IPv6 는 /64 로 묶고, IPv4 를 담은 IPv6(매핑 `::ffff:a.b.c.d` · 변환 `::ffff:0:a.b.c.d` · NAT64
  `64:ff9b::a.b.c.d` · 호환 `::a.b.c.d`)은 그 IPv4 로 읽는다. 앞단이 적은 값이
  IP 가 아니면 소켓 주소(그 앞단)로 센다. 모두를 믿는 값(접두 0 · IPv4 전부를 믿는 IPv6 대역 · 항목을 합치면 IPv4 전부인 목록 —
  Fastify 가 그 값을 읽는 그대로 목록째 잰다)은 기동에서 거절한다.
- **기록은 이 프로세스의 메모리다** — 재기동하면 비고, 프로세스가 여럿이면 따로 센다. 키는 종류마다 1만 개까지 두고, 넘으면
  창 안의 기록이 가장 적은 키부터 버린다 — 새 키로 채워 막힌 계정의 기록을 씻지 못한다(까닭은 머리말 «키 수에 상한이 있다»).
- **막힌 키는 서버에 손이 닿는 사람이 명령으로 먼저 푼다** — `pnpm --filter @wirebound/api unlock-login <이메일>` · `--address <주소>`.
  준 키의 기록만 걷는다(재기동은 모두의 것을 비운다). 치는 절차와 출력은 docs/guides/development.md 「에디터가 뜨는데 로그인이 안 된다」 절의
  ⓓ, 대가(푼 것이 두드리는 쪽에 보인다 · 두드리는 쪽도 다시 댄다)는 `src/auth/login-limit.ts` 머리말 «막힘을 푸는 명령»이 소유한다.
- **명령은 api 가 연 유닉스 소켓으로 보낸다** — `<바탕>/wirebound-<uid>/api-<HOST>-<PORT>.sock`(디렉터리 0700 · 소켓 0600). 바탕은
  `XDG_RUNTIME_DIR` 가 있으면 그것, 없으면 `os.tmpdir()`(`TMPDIR` · 없으면 `/tmp` — compose 컨테이너는 대개 이쪽)이고, api 와 명령이
  같은 함수(`unlockSocketPlace`)로 짓는다. api 의 TCP 포트에는 이 입구가 없다(`POST /login-unlock` 은 404). 인가는 파일 권한이다 —
  api 를 띄운 사용자만 들어간다. api 는 TCP 포트를 연 뒤 그 자리를 열고(남은 소켓은 붙어 보고 거절이면 지운다 — 받으면 산 api 의 것이라
  안 연다) 기동 로그에 `로그인 제한 해제용 소켓: <경로>` 를 찍는다. 디렉터리가 남의 것 · 남에게 열림 · 심볼릭 링크이거나 · 같은
  `HOST` · `PORT` 의 다른 api 가 그 자리에서 듣거나 · 경로가 소켓 경로 한도를 넘거나 · 여는 중에 파일 시스템 오류가 나면
  `로그인 제한 해제용 소켓을 열지 않습니다: …` 를 찍고 입구 없이 뜬다. **명령도 붙기 전에 같은 조건으로 자리를 본다**(소켓 파일도 소켓 ·
  주인이 나인지) — 공유 `/tmp` 에서 남이 먼저 만든 자리에 이메일을 보내지 않는다. 답은 보낸 키의 결과가 제 꼴로 있을 때만 믿고, 답의
  글자는 제어 문자를 걷고 찍는다. 입구의 요청은 `UNLOCK_REQUEST_TIMEOUT_MS` 안에 다 와야 한다. 계약(본문 `{ email?, address? }` · 답)과 까닭은
  `src/auth/unlock-socket.ts` 머리말.
- `wireb login`도 이 라우트로 오므로 같은 429 를 `서버가 거절했습니다 (429): …`로 말한다.

### 계정 — 초대 · 비활성화 · 재설정 · 기록

설계는 `docs/superpowers/specs/2026-10-31-workspace-admin-design.md`. 엔드포인트는 위 표의 `/api/auth/invites` · `/api/auth/resets` ·
`/api/admin/users` · `/api/admin/invites` · `/api/admin/projects` · `/api/admin/audit` 줄이다.

- **링크 원문은 저장하지 않는다** — 초대 · 재설정 링크는 세션 · API 토큰과 같은 함수(`src/auth/token-hash.ts`)로 만들고 sha256 해시만
  둔다. 원문은 만들기 응답 하나에만 실린다. 화면이 주소를 짓는다(`/invite/<원문>` · `/reset/<원문>`).
- **링크 원문은 api 로그에도 안 남는다** — 원문이 드는 api 경로(`/api/auth/invites/…` · `/api/auth/resets/…`)는 요청 줄의 `url` 과 오류 ·
  문장 칸에서 `[REDACTED]` 로 가린다(`src/http/log-mask.ts`). 인코딩 · 대소문자를 바꾼 경로도 같다. 입구(`docker/web/Caddyfile`)는 접근
  로그를 안 켠다. 그 앞에 둔 프록시의 접근 로그는 이 저장소 밖이다 — 켜면 그쪽에서 가린다.
- **못 쓰는 링크는 같은 404 · 같은 문장이다** — 초대는 없음 · 만료 · 거둠 · 다 씀(«이 초대 링크는 더 쓸 수 없습니다 — 관리자에게 새
  링크를 받으세요»), 재설정은 없음 · 만료 · 이미 씀 · 막힘(«사용할 수 없는 재설정 링크입니다. …»). 쓸 수 있는 링크는 만든 사람이
  지금 활성 관리자여야 한다.
- **가입은 링크 행을 잡고 판정한다**(`src/repos/invites.ts` 머리말) — 한 번짜리 링크로 동시에 둘이 가입하면 하나만 선다. 가입한 사용자
  행에 들어온 링크를 남긴다.
- **가입 · 재설정 쓰기는 로그인과 같은 시도 한도에 센다**(아래 «로그인 시도 제한»). 계정 키는 가입이 본문 이메일, 재설정이 링크의 대상
  이메일(못 쓰는 링크면 원문의 해시)이다. 404 · 409 는 실패로 남는다.
- **비활성화**는 한 트랜잭션에서 표시를 세우고 관리자 표시를 지우고, 그 사람이 만든 아직 쓸 수 있는 링크와 그 사람에게 만든 재설정
  링크를 거두고, 세션 · API 토큰을 전부 지운다. 커밋 뒤 그 세션들의 WS 를 로그아웃과 같은 길로 닫는다. 로그인은 틀린 비밀번호와 같은
  401 이다 — 세션 삽입이 비활성 표시를 해시와 같은 `FOR SHARE` 문장에서 본다(`src/auth/session.ts` 의 `createLoginSession`). 멤버 행은
  남는다. 다시 활성화는 표시만 지운다(관리자 아님 · 비밀번호 그대로).
- **재설정 링크**는 24 시간 · 한 번이고, 같은 사람에게 새로 만들면 앞 링크가 막힌다. 쓰면 재설정 명령과 같은 함수(`src/db/reset-password.ts`
  의 `replacePassword`)로 비밀번호를 바꾸고 그 사람의 세션을 전부 지운다.
- **잠금 차례** — 사용자 행을 고치는 관리자 쓰기는 대상 행(`FOR NO KEY UPDATE`)과 요청자 행(`FOR SHARE`)을 **id 순으로** 먼저 잡고
  (`src/repos/users.ts` 의 `lockUserRows`) 재확인한 뒤 링크 · 세션 · 토큰 행을 잡는다. 링크 쓰기(만들기 · 거두기)도 재확인을 쓰기 앞에
  둔다 — 뒤에 두면 «링크 행 → 사용자 행» 이 되어 비활성화의 «사용자 행 → 링크 행» 과 교착이다. 링크를 쓰는 요청(가입 · 재설정 쓰기)은
  만든 사람의 행을 잠그지 않고 읽는다. owner 넘기기는 사용자 행 → 재확인 → 프로젝트 행 `KEY SHARE` → 대상 토큰 → owner 행이다.
- **마지막 관리자** — 해제 · 비활성화는 요청자가 커밋 순간에도 관리자일 때만 서므로(재확인이 요청자 행을 쥔다) 관리자가 0 명이 되지
  않는다. 서로를 동시에 해제하는 둘은 하나만 선다. 혼자 남은 관리자의 자기 해제 · 비활성화는 409 다.
- **관리자 기록**(`admin_audit`)은 행동과 같은 트랜잭션에서 남는다 — 초대 만들기 · 거두기 · 가입, 재설정 만들기 · 쓰기, 비활성화 · 다시
  활성화, 지정 · 해제(서버 명령 포함 — 행위자 `{ kind: 'cli' }`), owner 넘기기, 테마 올리기 · 숨기기 · 되살리기. `AuditEntry` 는
  `{ id, at, action, actor, targetUser, project, invite, detail }` 이고 이름은 읽을 때 조인한다(대상이 지워졌으면 행동 때 적어 둔 이름).
- **«마지막 접속»(`users.last_seen_at`)** 은 세션 조회가 1 분에 한 번 기다리지 않고(`SKIP LOCKED`) 고친다 — 세션이 지워져도 남는다.
  `GET /api/admin/users` 의 `lastSeenAt` 은 그 값과 살아 있는 세션의 값 중 늦은 것이다.

### API 토큰

`wireb`(CLI)와 MCP가 붙을 자격이다(설계서 「권한 모델」). **세션 쿠키는 만료되는 브라우저 자격**이라 파일에
눌러 담으면 며칠 뒤 조용히 401이 된다.

```
Authorization: Bearer <발급 응답의 value>
```

| 성질 | 값 | 왜 |
|---|---|---|
| 발급 | **viewer 이상 누구나** | 설계서 「권한 모델」의 표(viewer 줄)가 그렇게 적는다. 같은 절의 불릿 *"editor가 만든 토큰으로는 스냅샷 복원이 안 된다"*도 owner 아닌 사람의 발급을 전제한다 — 토큰은 발급자의 권한을 넘지 않으므로(아래 «권한») 발급을 좁힐 이유가 없다 |
| 권한 | **요청 시점의 `project_members` 행** | 발급 시점의 역할을 얼리지 않는다. 얼리면 판정이 두 벌이 되고, 강등된 사람의 토큰이 옛 권한으로 계속 쓴다 |
| 스코프 | **프로젝트 하나** | 다른 프로젝트에 쓰면 **404**다(403이 아니다 — 「권한 모델」의 존재 숨김) |
| 닿는 라우트 | **`:projectId`를 가진 것만** | 그 밖의 라우트에서는 `currentUser`를 **채우지 않는다.** 인증이 필요한 것은 기존 `requireAuth`가 401을 내고, 공개 라우트(`/health` 등)는 토큰이 실려도 답이 달라지지 않는다 |
| WebSocket | **쓸 수 없다** | 「권한 모델」의 *"REST와 WS의 인증 경로가 하나다"*를 지킨다. 토큰이 실린 핸드셰이크는 401이다 |
| 저장 | **sha256 hex만** | 원문은 발급 응답에만 실린다. `sessions`와 같은 규칙이고 만드는 함수도 하나다(`auth/token-hash.ts`) |
| 수명 | **없다** | 「권한 모델」에 만료·회전을 정하는 줄이 없다. 자격을 거두는 수단은 **폐기**와 **멤버십 제거** 둘이다 — 멤버에서 빼면 그 사람의 **그 프로젝트 토큰이 같은 트랜잭션에서 지워진다**(제거가 거절되면 남는다). 남기면 비멤버인 동안 404 로 잠들었다가 다시 멤버가 되는 순간 되살아난다 |

**토큰 관리 셋(발급·목록·폐기)은 세션으로만 부를 수 있다 — 토큰으로 부르면 403이다.**
토큰으로 토큰을 만들 수 있으면 새어 나간 토큰 하나가 스스로 대체품을 남기고, 폐기가 그
사슬을 못 끊는다.

**목록·폐기는 자기 것만 본다.** 발급이 viewer에게 열려 있으므로 프로젝트 단위로 열면
조회 전용 역할이 owner의 자격을 거둘 수 있다. **프로젝트 차원의 회수는 멤버십 제거다** —
멤버에서 빼면 그 사람의 그 프로젝트 토큰이 지워지고(그 뒤 그 토큰은 401) 다시 멤버가 돼도 되살아나지 않는다.
그 사람의 다른 프로젝트 토큰은 그대로다. 제거는 빠지는 사람의 토큰 행을 owner 행보다 먼저 잡고, 프로젝트 삭제는
토큰 행을 CASCADE 전에 잡는다 — 까닭(교착)은 `src/repos/members.ts`의 `removeMember`와 `src/routes/projects.ts`의 삭제 주석.
지우는 것은 멤버 행을 지운 뒤라 **제거가 도는 사이 발급된 토큰도 지운다**. 예외는 발급하자마자 그 토큰으로 쓰는 요청이
그 순간 재확인 중인 판이다 — 그 행은 건너뛰어 남는다(기다리면 교착 — `src/repos/api-tokens.ts`의 `deleteMemberTokens`).

**계정 아래의 «내 토큰»(`/api/auth/tokens`)은 프로젝트를 가로지른다.** 멤버가 아닌 프로젝트에도 토큰이 남을 수 있다(위
경합 · 제거가 토큰을 안 지우는 판으로 빠진 멤버의 행) — 그 토큰은 다시 멤버가 되면 산다. 그 프로젝트 아래의 목록은 404 라
안 보이므로, 옛 비밀번호가 새었을 때 거두는 길이 여기다(웹의 계정 설정 «API 토큰» 절이 부른다). **멤버가 아닌 프로젝트의 이름은 안
싣는다** — 빠진 뒤 바뀐 이름이 새지 않게. 판정과 숨기지 못하는 것(그 프로젝트가 아직 있다는 사실)은 `src/routes/tokens.ts`의
«내 토큰은 프로젝트를 가로지른다». 전부 폐기는 토큰 행을 id 순으로 잡는다 — 제거 · 프로젝트 삭제와 같은 순서(까닭은
`src/repos/api-tokens.ts`의 `deleteAllUserTokens`). 폐기는 재확인하지 않는다(권한을 줄이는 쓰기다).

**로그에 남지 않는다.** `buildLoggerOptions`의 `redact`가 `req.headers.authorization`을
이미 덮고 있다(그 함수의 머리말에 이유가 있다).

### 누가 고쳤나 — `x-wb-client`와 `revisions.actor_*`

`pages.schema`를 바꾸는 요청은 `revisions`에 **누가 했는지**를 남긴다. 그 값을 정하는
규칙은 하나다(`auth/actor.ts`의 `requestActor` — 구분 표시의 뜻은 설계서 「LLM 편집 경로」).

```
x-wb-client: cli | mcp
```

| 자격 | 헤더 | `actor_type` | `actor_id` | `actor_label` |
|---|---|---|---|---|
| **세션 쿠키** | `cli`·`mcp`·없음 | `user` | `users.id` | 사람 이름 — **헤더를 무시한다** |
| **API 토큰** | `mcp` | `mcp` | **`api_tokens.id`** | **토큰명** |
| **API 토큰** | `cli` | `cli` | 〃 | 〃 |
| **API 토큰** | 없음 | **`cli`** | 〃 | 〃 |
| 아무거나 | **그 밖의 값** | — | — | **400** — 세션도 마찬가지다 |

- **`actor_type`은 감사 기록이지 권한이 아니다.** 이 값으로 무엇도 막지 않으므로 자칭이
  허용된다 — 같은 토큰이 `cli`로도 `mcp`로도 똑같이 쓴다. 그것으로 무엇을 막으려 하면
  `test/actor-census.test.ts`의 *"자칭한 종류로 무엇도 막지 않는다"*가 말한다.
- **`actor_label`은 서버가 정한다.** **설계서 「LLM 편집 경로」**가 *"토큰명"*을 정했고 그것은 서버만 안다
  (「권한 모델」에는 그 문장이 없다 — `actor_label`의 값을 정하는 줄은 설계서 전문에서 「LLM 편집 경로」 하나다).
  **자칭할 수 있는 것은 *"cli냐 mcp냐"*뿐이고 신원이 아니다.**
- **`actor_id`가 `users.id`가 아니다.** `'mcp'`·`'cli'`일 때는 `api_tokens.id`다
  (마이그레이션 0005의 주석). 그래서 **`GET .../revisions?mine=true`가 도구의 편집을
  안 준다** — 설계서 「개인 undo/redo」의 undo 스택은 *"내가 이 브라우저에서 한 편집"*이고, 에이전트가 한
  것을 거기 섞으면 사람이 자기가 안 한 편집을 되돌린다.
- **모르는 값은 400이고 아무것도 쓰이지 않는다.** 대소문자도 접지 않는다(`MCP`는 오타다).
  조용히 접으면 그 오타가 **영영 `cli`로 기록된다.**
- **그 400은 `projectGuard`가 낸다 — 곧 핸들러 본문보다 먼저다.** `:projectId`를 가진
  라우트는 **읽기까지 전부** 그 가드를 지나므로, 잘못된 헤더를 실은 요청은 **아무것도 만지지
  못하고** 끝난다. 검사를 핸들러 안에 두면 조작이 먼저 커밋되는 라우트가 생긴다. `test/actor-census.test.ts`의 라우트 인구조사가
  **Fastify가 아는 라우트 목록**을 분모로 그것을 전수로 잰다.
- **`:projectId` 밖 라우트는 이 검사를 안 지난다**(`/api/auth/*`·`/health`). 가드가 없는
  자리이고, 그 라우트들은 `actor`를 만들지 않는다.
- **방송 프레임은 actor 를 싣지 않는다** — 룸의 viewer 까지 가는데 읽는 자리가 없고, 실으면
  새로 가는 것은 토큰 이름뿐이다(사람 이름은 `presence`가 나른다). «누가 했나»는 revision 과 이력
  응답이 든다. 잰 값은 `test/frame-no-actor.test.ts`(프레임 종류 × 입구마다).
- **예외 둘.** WS의 `patch` 프레임은 언제나 `user`다(**WS는 쿠키만이다** — 위 표).
  복원이 만드는 revision도 `user` + `복원: <태그>`다 — 그 actor는 *"누가 고쳤나"*가 아니라
  *"무슨 사건인가"*를 든다. 판정과 근거는 `test/actor-census.test.ts`의 표에 한 줄씩
  적혀 있고, 그 표의 분모는 **소스에서 센 `actor:` 자리 전부**다.

### 읽기 전용 프로젝트 덤프 (`GET .../snapshot`)

**단수다.** 복수(`POST .../snapshots`)와 갈리는 것이 계약이다.

| | `GET .../snapshot`(단수) | `POST .../snapshots`(복수) |
|---|---|---|
| 남기는 것 | **없다** | 지울 수 없는 태그 한 줄(설계서 「스냅샷」) |
| 역할 | viewer | editor |
| 응답 | **payload 그 자체** | `{ …메타, payload }` |

`wireb pull`이 부르는 것이 단수다. 리포를 동기화할 때마다 복수를 부르면 태그가 무한히
쌓이고 viewer는 아예 못 쓴다.

**payload는 복수와 같은 함수(`captureSnapshot`)가 만든다** — 절 구성과 값이 같다(위
"스냅샷 응답 형태"의 표가 그대로 적용된다). 갈리면 CLI·MCP가 읽는 것과 스냅샷이 얼리는
것이 두 벌이 된다.

**감싸지 않는 이유:** 감쌀 메타가 없다(행이 없으므로 태그도 만든 사람도 id도 없다).
payload는 `payloadVersion`·`capturedAt`을 스스로 들어 자기를 설명한다.

### 프로젝트 응답 형태

위 표의 **`프로젝트`는 다섯 키다.** 프로젝트를 내는 네 응답(`POST /api/projects` ·
`GET /api/projects`의 각 항목 · `GET /api/projects/:projectId` · `PATCH /api/projects/:projectId`)이
**전부 이 다섯 키를 싣는다** — `role`을 포함해서다. 더 싣는 것은 둘이다(키 집합은 `test/project-list-fields.test.ts` 의 «응답 넷의 키 집합» 이 잰다):

- **`GET /api/projects/:projectId` 만 `themeRev`** — 셸이 프로젝트를 다시 읽을 때 테마 방송을 놓쳤는지 가르는 값이다(위 «테마 패키지와 프로젝트 테마»).
- **`GET /api/projects` 의 각 항목만 `memberCount` · `updatedAt`** — `memberCount` 는 그 프로젝트의 멤버 행 수다. `updatedAt`(ISO)은
  `greatest(projects.updated_at, max(pages.updated_at))` — 프로젝트 행(이름 · 슬러그 · 설명 · 테마)과 그 페이지들(문서 편집 · 제목 · 자리) 가운데 가장 늦게 바뀐 시각이고,
  페이지가 없으면 프로젝트 행의 값이다. 메뉴 · 코멘트 · 모듈 · 멤버 쓰기는 안 센다. 목록 질의 하나에 두 칸이 상관 하위 질의로 든다(`repos/projects.ts` 의 `projectActivityColumns` — 관리자 › 프로젝트 `GET /api/admin/projects` 의 두 칸도 이 한 벌이다).

```jsonc
{ "id": "…", "name": "…", "slug": "…", "description": null, "role": "owner" }
```

**`role`은 응답에만 있고 요청 본문에는 없다.** `CreateProjectBody`·`UpdateProjectBody`가
`z.strictObject`라 **응답을 그대로 되보내면 400**이다
(`{"code":"bad-request", issues:[{"path":"","message":"인식할 수 없는 키: \"id\", \"role\""}]}`).

**슬러그가 형식을 어기면 400인데 문장이 하나뿐이다** — 형식·길이·빈 문자열이 전부
`"슬러그에는 영문 소문자, 숫자, 하이픈만 쓸 수 있습니다. 하이픈으로 시작하거나 끝날 수 없습니다."`로 온다
(길이 상한 64는 정규식 안에 있고 별도 메시지가 없다). **중복은 409
`"이미 사용 중인 슬러그입니다"`다.**

### 페이지 응답 형태

위 표의 **`페이지 여덟 키`는 이것이다.** 페이지를 내는 세 응답(`POST /pages` ·
`PATCH /pages/:pageId` · `GET /pages/:pageId`)이 **전부 같은 키 집합**을 낸다 —
서버의 `toResponse` 하나가 셋을 다 만든다.

```jsonc
{ "id": "…", "menuNodeId": "…", "title": "…", "description": null,
  "sortOrder": 0, "schemaVersion": 3, "headSeq": 0, "schema": { /* 문서 봉투 */ } }
```

**`PUT .../schema`만 아홉 번째 키를 낼 수 있다: `warnings`.** 저장된 문서에 경고가 있을
때만 붙고, **없으면 키 자체가 없다**(`clientOpId`를 조건부로 싣는 것과 같은 관례).
`POST /pages`·`GET /pages/:pageId`는 검증을 돌리지 않으므로 이 키를 내지 않는다 —
**즉 경고가 있는 페이지를 GET으로 읽어도 그 사실을 알 수 없다.** 알아야 하는 클라이언트는
받은 `schema`에 `validatePage`를 직접 돌린다(`@wirebound/schema`가 브라우저에서도 돈다).

**메뉴 노드는 다섯 키다**(`POST /menu` · `PATCH /menu/:nodeId`가 같다):

```jsonc
{ "id": "…", "projectId": "…", "parentId": null, "title": "…", "sortOrder": 0 }
```

**프로젝트와 같은 이유로 응답을 그대로 요청 본문에 되보낼 수 없다.** 넷 다 `z.strictObject`라
요청이 받지 않는 키가 섞이면 400이다 — 실측:

```
POST  /menu        응답 그대로 → 400 인식할 수 없는 키: "id", "projectId", "sortOrder"
PATCH /menu/:id    응답 그대로 → 400 인식할 수 없는 키: "id", "projectId"
POST  /pages       응답 그대로 → 400 인식할 수 없는 키: "id", "sortOrder", "schemaVersion", "schema", "headSeq"
PATCH /pages/:id   응답 그대로 → 400 인식할 수 없는 키: "id", "schemaVersion", "schema", "headSeq"
```

### 메뉴 연쇄 삭제

`DELETE /api/projects/:projectId/menu/:nodeId` 에 본문 `{ cascade: true, expect: { menuIds, pageIds } }` 를 실으면 그 메뉴와 밑의 메뉴 ·
페이지를 한 트랜잭션에서 지운다. `expect` 는 화면이 확인 상자에 보인 **id 집합**이다 — `menuIds` 는 밑의 메뉴(자기 빼고), `pageIds` 는 자기와
밑의 메뉴에 매인 페이지(uuid · 겹침 없이 · 목록 하나에 10 000 개까지 — `routes/menu.ts`의 `CASCADE_ID_LIMIT`). 본문이 없으면 지금처럼 하위가
있는 메뉴에 409 다 — MCP · CLI 는 연쇄 삭제를 내지 않는다.

**수가 아니라 집합으로 견준다** — 남이 하나 빼고 하나 넣으면 수가 같아, 수로 견주면 사람이 본 적 없는 페이지를 지우고 본 페이지를 남긴다.
이름만 바뀐 판은 같은 행이라 지나간다.

| 판 | 답 |
|---|---|
| 서버가 다시 읽은 밑의 id 집합이 `expect` 와 같다 | 200 `{ deleted: { menus, pages }, safetySnapshot: { id, tag } }` |
| 집합이 다르다(그 사이 페이지 추가 · 메뉴 옮기기 — 수가 같아도) | 409 · 이슈 하나(`path: "expect"` · `code: "menu-subtree-changed"` · `subtree: { title, menus, pages }` = 지금 목록 — 칸마다 `{ id, title }`, 트리가 그리는 차례). 아무것도 안 지운다. 화면은 그 목록으로 상자를 다시 세우고 그 id 로 다시 보낸다 |
| 메뉴가 없다 | 404 |
| `cascade` 가 `true` 가 아님 · `expect` 빠짐 · 목록 하나 빠짐 · uuid 아님 · 겹친 id · 상한 넘음 · 모르는 키 | 400 |
| 같은 밀리초에 같은 이름의 안전망이 있다 · 캡처 지문 어긋남 | 409 — 다시 보내면 풀린다 |

- **안전망 스냅샷** — 지우기 직전의 프로젝트를 스냅샷 하나로 남긴다. 태그는 `메뉴 "<제목>" 삭제 전 <capturedAt>`(제목은 60자 상한에 맞게
  `…`로 줄인다), 설명에 원래 제목 · 지운 수 · 메뉴 id 가 든다. 스냅샷 목록에 보통 행으로 서고, 그것으로 복원(owner)하면 지운 서브트리가 그 id
  그대로 돌아온다. 페이지의 이력(`revisions`)은 그 복원으로도 안 돌아온다(복원의 규칙과 같다).
- **안전망은 프로젝트마다 20개까지다**(`services/menu-cascade.ts`의 `CASCADE_SAFETY_KEEP`) — 넘으면 새 안전망을 넣은 그 트랜잭션에서
  오래된 것부터 지운다(목록의 차례 — `createdAt` 내림차순 · 같으면 `tag`). 세는 것은 연쇄의 안전망(`snapshots.kind = 'cascade-safety'`)뿐이다 —
  사람이 붙인 태그와 복원의 안전망은 세지도 지우지도 않는다. 409 · 404 로 끝난 연쇄는 아무것도 안 지운다. 지워진 안전망의 상세 · 복원은
  404(«스냅샷을 찾을 수 없습니다» — 복원은 `snapshot-gone`, 상세는 `not-found`)다 — 지우기는 프로젝트 행을 쥔 뒤라, 이미 그 스냅샷으로 복원하는 중이면 그 복원이 끝난 뒤에 지운다.
- **지우는 것** — 페이지마다 코멘트(키 있는 것은 묘비를 남긴다) → 페이지 행(이력은 CASCADE · 마지막 번호를 `page_seq_floors` 에 남긴다) →
  메뉴(깊은 것부터) → 남은 형제의 `sortOrder` 를 당긴다.
- **잠금 · 권한** — 복원과 같은 잠금(프로젝트 행 → 메뉴 → 페이지 → 코멘트)을 쥔 뒤 권한을 다시 보고(editor) 집합을 견준다.
  그래서 복원 중에는 기다리고, 기다리는 사이 멤버에서 빠진 사람은 지금 목록이 아니라 거절을 받는다.
- **지웠으면 `menu-changed`를 낸다**(위 «실시간»의 «트리 쓰기는 `menu-changed`를 낸다») — 409 · 400 은 안 낸다.

### 페이지 메타의 충돌 모델 — `base`

`PATCH /pages/:pageId`가 **고치기 전 값**(`base` — 그 사람이 고치기 시작한 바탕)을 받는다. 바탕 없이 나중에 저장한 쪽이
이기면 창 둘이 같은 설명을 고칠 때 뒤의 것이 앞의 것을 조용히 덮는다.

```jsonc
{ "description": "앨리스의 글", "base": { "description": "처음 설명" } }   // base 의 칸은 바꾸는 메타 칸과 같은 집합이다
```

| 지금 값 | 답 |
|---|---|
| `base`와 같다 | 200 — 쓴다 |
| `base`와 다르다 | **409** — 쓰지 않는다. 아래 봉투 |
| `base`를 안 보냈다 | 200 — 나중이 이긴다(호환) |
| 바꾸지 않는 칸의 바탕만 왔다(`{ description, base: { title } }`) | 400 `base는 변경하는 값에만 지정할 수 있습니다` |
| 바꾸는 제목 · 설명의 바탕이 빠졌다(`{ description, base: {} }` · `{ title, description, base: { title } }`) | 400 `base에 변경할 제목과 설명이 필요합니다` |
| 바탕과 순서 · 메뉴 이동을 한 본문에 실었다(`{ title, sortOrder, base: { title } }`) | 400 `순서와 메뉴 이동은 base와 함께 보낼 수 없습니다. 따로 보내세요.` — 한 본문이면 이 행을 먼저 잡고 형제 행을 잡아, 바탕 없는 자리 옮기기와 잠금 순서가 거꾸로 선다(교착) |

```jsonc
// 409 — 칸마다 이슈 하나. current 는 서버가 견준 바로 그 값이다(다시 읽지 않아도 된다).
{ "error": { "code": "conflict", "message": "다른 곳에서 페이지를 변경했습니다",
  "issues": [ { "path": "description", "code": "page-meta-changed",
                "message": "다른 곳에서 페이지를 변경했습니다", "current": "밥의 글" } ] } }
```

- **값으로 가른다** — 이슈 코드 `page-meta-changed`(문장이 아니다). 코멘트의 `idempotency-key-reused`와 같은 자세다.
- **견주기와 쓰기는 한 잠금 안이다** — 페이지 행을 `FOR UPDATE`로 잡고 읽고, 같은 트랜잭션이 쓴다. 둘이 같은 바탕으로
  동시에 오면 하나만 200 이고 다른 하나는 앞의 것이 커밋한 값을 `current`로 받는다(`test/page-meta-conflict.test.ts`).
- **권한 재확인(아래 "계층 규칙")이 비교보다 먼저다** — 잠금을 기다리는 동안 멤버에서 빠지면 404 다. 409 로 지금 값을 흘리지 않는다.
- **글자 그대로 견준다 — 빈 값 하나만 뺀다**: `null`과 `""`는 **같다**(`@wirebound/schema`의 `samePageMeta` — 웹의 판정도
  같은 함수를 부른다). 저장은 둘을 가른다(`""`는 `""`로 되읽힌다) — 화면에서 둘이 똑같이 «설명 없음»이라, 견주기가 가르면
  볼 수 없는 차이로 충돌이 선다. 바탕은 바꿀 값의 규칙(길이 상한)으로 재지 않는다 — 모양만 본다.
- **순서 · 소속 메뉴(`sortOrder`·`menuNodeId`)는 이 모델 밖이다** — 바탕을 받지 않고 나중이 이긴다. 바탕과 한 본문에 못 싣는다(위 표).
  바탕 없는 자리 옮기기 둘이 동시에 오면 교착이 날 수 있다(재시도 없이 500).
- **설명은 방송하지 않는다** — 남이 바꾼 설명은 저장할 때 409 로 안다. 제목 · 순서 · 소속 메뉴를 쓰면 트리 쓰기라 `menu-changed`를 낸다(위
  «실시간»의 «트리 쓰기는 `menu-changed`를 낸다»).

**누가 바탕을 보내는가.** 웹의 «페이지 정보» 탭(제목 · 설명)과 메뉴 트리의 이름 변경(페이지 제목)이 보낸다 — 그 판정과 화면은
`apps/web/src/api/page-meta.ts`가 소유한다. **CLI · MCP 는 이 라우트를 부르지 않는다**(페이지 문서는 `PATCH .../ops`로
고친다). 가져오기(`POST .../pages/import`)는 새 페이지를 만들 뿐이다. 웹의 순서 · 메뉴 이동은 바탕 없이 보낸다.

### 페이지 JSON 가져오기

`POST .../pages/import`는 **파일 한 벌로 새 페이지를 만든다.** 절대 덮지 않는다 —
대상은 **메뉴 노드**이고 페이지는 그 형제 그룹의 맨 끝에 붙는다.

본문의 `file`이 설계서 「페이지 JSON」의 봉투다. **눈여겨볼 자리 둘**(아래 ①②)의 근거는 그 절과
`packages/schema/src/page-json/envelope.ts`의 머리말에 있다:

```jsonc
{
  "wireboundVersion": "1",
  "page": { "title": "회원 목록", "layoutRef": "admin-lnb", "description": null },
  // ① root 노드가 아니라 **문서 봉투**다 — 문서 버전을 적을 자리가 필요하다
  "schema": { "version": 3, "root": { "id": "n_root", "type": "Page", "children": [] } },
  // ② `marker`는 받지 않는다(400) — 번호는 `schema` 안의 노드가 든다
  "comments": [{ "nodeId": "n_7f3a", "body": "검색 조건은 AND 결합" }]
}
```

- **id를 전부 재발급하고 참조 둘을 함께 옮긴다** — 코멘트의 `nodeId`와 상호작용 `target`.
  트리 밖 참조(`page:…`)와 화면 상태 바꾸기(`setViewState`)의 대상(상태 id — 노드가 아니다)은 그대로 둔다.
- **파일의 트리에 없는 노드를 가리키는 코멘트는 버리지 않고 넣는다.** 그 수가 응답의
  `comments.dangling`이고, 들어간 뒤 화면은 그것을 *"사라진 노드"* 무리로 보인다.
- **`layoutRef`는 쓰지 않는다** — 레이아웃은 파일의 문서(`schema.layout`)에서 온다. 조용히 버리지 않고 응답의
  `ignoredLayoutRef`로 말한다.
- **문서 쓰기는 편집 파이프라인을 지난다** — 가져오기 하나가 revision 하나를 남기고,
  그 역은 **빈 페이지**로 되돌린다.
- **한 트랜잭션이다.** 어느 갈래에서 끊기든 페이지도 문서도 코멘트도 남지 않는다 —
  갈래별로 *"무엇을 되돌리는가"*는 `services/page-import.ts`의 머리말에 표로 있다.
- **코멘트 작성자는 가져온 사람이다.** 파일에 작성자가 없고, 있어도 `comments.author_id`가
  `users`를 참조하므로 남의 서버의 id는 쓸 수 없다.

### 코멘트와 번호

**번호(`marker`)는 코멘트 표가 아니라 페이지 문서의 노드가 든다.** 설계서 「페이지 스키마 노드」가
`"marker": 2, // 우측 코멘트 번호 (없으면 코멘트 없음)`이라 적고, 그래야 내보낸 HTML
번들(설계서 「HTML 정적 번들」)이 문서만 들고 마커를 그린다. 본문·작성자·시각은 `comments` 표다.

| 규칙 | 어디서 |
|---|---|
| 한 노드의 코멘트들이 **같은 번호를 공유**한다(스레드) | `POST`가 노드에 번호가 있으면 그대로 쓴다 |
| **첫 코멘트가 번호를 만들고**, 새 번호는 문서에서 쓰이는 **최댓값 + 1**이다 | 지운 번호를 재사용하지 않는다 — 옛 번호를 가리키던 말이 다른 노드를 가리키게 되기 때문이다 |
| **마지막 코멘트를 지우면 번호가 사라진다** | 「페이지 스키마 노드」의 *"없으면 코멘트 없음"* |
| 번호를 바꾸는 셋이 **전부 편집 파이프라인을 지난다** | 그래야 revision이 남아 undo가 되고(설계서 「개인 undo/redo」), `head_seq`가 올라 그 뒤 편집의 `baseSeq`가 안 틀어진다 |

**`markerOps`는 그 요청이 문서에 낸 변화다**(`PatchOp[]`). 클라이언트는 자기 문서에 같은
ops를 적용하고 `headSeq`를 `seq`로 맞춘다 — **문서를 통째로 돌려주지 않는 이유는 아직
보내지 않은 낙관적 편집이 화면에서 사라지기 때문이다.** 문서가 안 바뀐 경우(이미 번호가
있는 노드에 코멘트를 더 다는 것, 마지막이 아닌 코멘트를 지우는 것, 바꿀 것 없는 재번호)에는
`markerOps: []`이고 `seq`는 현재 `head_seq` 그대로다.

**`baseSeq`는 서버가 읽는다.** 게시 · 삭제 · 재번호 셋 다 **페이지 행을 잠근 뒤의 문서**로 센다 — 붙일 번호(최댓값 + 1)도
*"노드에 번호가 이미 있는가"*도, 지울 번호 · 다시 매길 번호와 그 노드의 경로도 거기서 센다. 그래서 서로 다른 두 노드에 동시에
달린 첫 코멘트는 둘 다 201 이고 번호가 겹치지 않으며(1 · 2), 그 사이 남이 마지막 코멘트를 지워 번호를 없앴으면 새 번호를 받고,
서로 다른 노드의 마지막 코멘트를 동시에 지우면 둘 다 200 이며, 재번호가 기다리는 동안 남의 편집이 커밋되면 그 편집 뒤의 문서를
다시 매긴다. 셋 다 낡음(409)을 내지 않는다 — 문서에 내는 변화는 서버가 지금 문서에서 계산하므로 밀어붙일 남의 편집이 없다.
잰 값은 `test/comments-concurrency.test.ts`(두 요청이 페이지 행에 줄 선 판만 센다).

**응답의 `markerOps`·`seq`는 보낸 화면이 아직 못 받은 revision 뒤의 것일 수 있다** — 겹친 쓰기의 뒤 요청이
그렇다. 받는 쪽은 사이의 revision 프레임을 먼저 얹은 뒤에 이 응답을 얹어야 한다(웹은 `seq`가 제 다음 번호가 아니면 그
프레임을 기다린다 — `apps/web/src/store/editor-store.ts`의 `applyMarkerChange`). 앞 쓰기의 프레임은 그 커밋 직후에 나가고
뒤 쓰기의 응답은 제 트랜잭션을 마친 뒤에 나가므로 대개 프레임이 먼저 닿는다. 문서가 안 바뀐 응답의 `seq`는 그 요청이 본
`head_seq`다.

**성립하는 어긋난 상태 둘.** 서버는 이것을 고쳐 주지 않는다.

- **번호는 있는데 코멘트 행이 없는 노드.** undo가 번호 부여를 되돌렸거나, JSON을
  가져왔거나(설계서 「페이지 JSON」), 사람이 `marker`를 직접 편집한 경우다. **문서가 진실이므로 캔버스는
  그 번호를 그린다.** 그 노드에 코멘트를 달면 **있던 번호를 그대로 쓴다.**
- **코멘트 행은 있는데 노드가 문서에 없는 경우.** 코멘트가 달린 노드를 지우면 그 행이
  남는다(`comments.node_id`에 FK가 없다 — 노드는 테이블이 아니라 jsonb 안의 값이다).
  그 행은 GET에 그대로 실려 나간다.

### 멱등 키 — 같은 게시를 두 번 커밋하지 않는다

클라이언트는 응답을 못 받은 게시가 **달렸는지 모른다.** 서버는 브라우저가 끊은 요청도 끝까지
처리하므로(실측 — 새로고침이 끊은 게시가 커밋됐다), 「안 달렸다」고 보고 다시 보내면 **같은 글이
두 행**이 된다. 그래서 `POST .../comments`가 `idempotencyKey`를 받는다.

| 규칙 | 왜 |
|---|---|
| 같은 (페이지, **작성자**, 키)면 앞 행을 **200** 으로 돌려준다 | 작성자를 빼면 남이 내 키를 실어 **내 행을 제 게시의 결과로** 받는다 — 멱등이 아니라 남의 것을 받는 길이다 |
| 재생은 문서를 안 바꾼다 — `markerOps: []` · `seq`는 지금의 `head_seq` | 번호가 두 번 오르면 안 된다. 받는 쪽은 빈 `markerOps`면 아무것도 안 건드린다 |
| 재생은 앞 게시가 번호를 붙이며 만든 revision 을 **룸 전체에 `page-changed`로 다시 보낸다** — 발신 연결도 빼지 않는다. 앞 게시가 번호를 새로 붙이지 않았거나, **그 revision 이 지금 페이지의 머리(`head_seq`)가 아니거나, 가드 앞 재생인데 그 사람이 지금 게시의 가드를 못 지나면** 아무것도 안 보낸다 | COMMIT 답을 잃은 게시는 커밋됐는데 503 으로 끝나 그 방송을 못 한다 — 재생마저 안 보내면 그 프레임은 아무 연결에도 안 가고, 남의 화면은 다음 변경의 `seq`가 건너뛸 때 «연결이 끊긴 사이…»를 띄운다(원인이 틀린 문장). 재생은 앞 게시가 방송했는지 모르므로 다시 보낸다 — 받는 쪽은 `seq`가 제 `headSeq` 이하인 프레임을 건너뛴다. **뒤에 revision 이 더 있으면 안 보낸다** — 그 번호 프레임을 놓친 연결은 뒤의 `seq`가 건너뛰는 것을 보고 이미 `gap`(다시 읽기 대기)이고, 받는 쪽은 옛 `seq`를 «다음 번호»로 얹어 `gap`을 풀어 뒤의 revision 이 빠진 화면을 최신으로 둔다. 머리를 읽은 뒤 남의 편집이 커밋되면 두 방송이 연결마다 앞서거니 뒤서거니 할 수 있다 — 두 방송이 겹치면 늘 있는 성질이다. **권한을 잃은 사람의 재생은 200 이지만 프레임을 안 낸다** — 프레임을 내는 것은 룸에 쓰는 일이다(안 보면 멤버에서 빠진 사람이 재생마다 룸에 프레임을 낸다). 잠금 안 재생은 가드를 이미 지났다. COMMIT 답을 잃은 사람이 재생 전에 권한까지 잃으면 그 번호 프레임은 아무 데도 안 가고 룸은 다음 프레임에서 `gap`으로 안다 — 두 사건이 겹쳐야 서는 판이라 그렇게 둔다. 프레임은 revision 의 `seq` · `ops` 를 싣고 `warnings`는 빈 배열 · `clientOpId`는 없다. 게시와 revision 을 잇는 칸은 `comments.revision_seq`(`src/db/migrations/0015-comment-revision-seq.ts`). 잰 값은 `test/comment-replay-broadcast.test.ts` |
| 재생의 `marker`는 그 노드의 **지금** 번호, 없으면 `null` | 첫 게시 뒤 노드가 지워졌어도 게시는 있다 — 그래서 **노드를 보기 전에** 키를 본다 |
| 같은 키에 **다른 `nodeId`·`body`**면 **409** | 앞 행을 돌려주면 새 글이 조용히 버려지고, 새 행을 만들면 한 키 아래 게시가 둘이 된다 |
| 키를 **잠금 안에서 한 번 더** 본다 | 같은 키가 동시에 오면 둘 다 가드 앞 확인을 지나(아직 커밋 전이다) 페이지 행에 줄을 선다. 뒤의 요청이 잠근 뒤 키를 안 보면 같은 키로 둘째 행을 넣으려다 유일 색인에 걸려 500 이다 |
| 키를 **권한 가드 앞에서** 본다 — 인증 뒤(`preValidation`의 `replayBeforeGuard`) | 가드 뒤에서 보면, 첫 게시가 커밋된 뒤 역할이 내려가면 403 · 멤버에서 빠지면 404 가 재생을 가린다. 웹은 다시 보낸 것의 4xx 를 «안 달림» 확정으로 읽으므로 권한을 되찾아 고쳐 달면 **두 행**이 된다. 재생할 **자기 행이 없으면** 가드가 401·403·404 를 먼저 낸다 |
| 그 키의 행이 **달렸다가 지워졌으면 409** + 이슈 코드 `idempotency-key-deleted` | 키가 행과 함께 사라지면 같은 키 재전송이 **새 행을 세운다**(지운 말이 되살아남 · 통지 없음). 아래 «묘비» |
| 키가 없으면 멱등 판정이 없다 — 보낼 때마다 새 행이다 | 같은 말을 일부러 두 번 다는 사람의 둘째 행을 지우지 않는다 |

저장은 `comments.idempotency_key`(NULL 허용)와 유일 색인 `(page_id, author_id, idempotency_key)`다
(`src/db/migrations/0012-comment-idempotency-key.ts`). 키 없는 행(가져오기 · 복원이 되살린 행)은
`NULL`이라 여럿 들어간다.

**다시 보낸 게시의 4xx·500 이 뜻하는 것 — 이 절이 서버의 판정 순서를 소유한다**(웹이 그것을 어떻게 가르는지는
`apps/web/src/panels/comment-panel.tsx`의 `knownRejection` 표가 소유하고 여기를 가리킨다). 웹은 같은 키로 다시
보낸 것의 4xx 를 «안 달림» 확정으로 읽는다. 그것이 참이려면 4xx 가 **그 키를
보고** 난 것이어야 한다. 키 판정 앞에 남는 4xx 와 그 성질(요율 제한·잠금 423 은 이
라우트에 없다. 423 은 `PUT .../schema`·`PATCH .../ops`의 소프트 잠금뿐이다):

| 키 판정 앞의 4xx | 상태에 따라 바뀌는가 | 다시 보낸 것에서 |
|---|---|---|
| 400 — 경로 파라미터 · `x-wb-client` · 본문 · NUL · 키 글자 | 아니다 — 요청 바이트가 정한다 | 다시 보낸 것은 첫 보내기와 같은 바이트다. 첫 것이 통과했으면 이것도 통과한다 |
| 401 — 세션이 없다 | 그렇다 | **그대로 먼저다.** 웹은 «세션 끝»으로 따로 가고 초안을 버린다(«안 달림»으로 읽지 않는다). **세션 조회가 DB 오류로 실패한 것은 401 이 아니다** — 500·503 이다(`src/auth/plugin.ts`의 머리말 «자격이 없다 · 확인하지 못했다») |
| 404 — 토큰이 다른 프로젝트에 묶였다 | 아니다 — 토큰의 프로젝트는 안 바뀐다 | 가드가 낸다(재생도 스코프를 먼저 본다 — `outOfTokenScope`) |
| 403 · 404 — 역할이 모자라다 · 멤버가 아니다 | 그렇다 | **자기 행이 있으면 여기 안 온다** — 재생이 가드 앞이다. 행이 없을 때만 가드가 낸다. 첫 게시가 아직 잠금 뒤에서 커밋 중이면 **그 게시도** 커밋 전 재확인에서 같은 답으로 되돌아간다(아래 «커밋 중 틈») |
| 404 — 페이지가 없다 | 그렇다(페이지를 지웠다) | 코멘트 행도 함께 지워졌다 — «안 달림»이 지금의 사실이고 둘째 행을 달 페이지도 없다. **복원이 그 페이지를 되살리면** 키 판정이 다시 선다 — 페이지 삭제가 키 있는 행을 묻고 묘비가 프로젝트에 매이므로(아래 «묘비») 되살린 행은 200 재생, 되살리지 않은 행은 409 `idempotency-key-deleted` |
| 400 — 문서를 못 읽는다(지원하지 않는 버전) | 이론상 그렇다 — 저장 경로가 버전을 검사해 첫 게시 뒤에 이렇게 바뀌는 길을 못 찾았다 | 재생도 문서를 읽어야 번호를 낸다 — 못 읽으면 가드·핸들러로 넘긴다 |

**다시 보낸 것의 500 은 앞 게시에 대해 아무것도 말하지 않는다.** 키를 보기 **전이나
도중에** 도는 질의 — 가드 앞 재생의 `findCommentByIdempotencyKey`·`findPageById` · 가드의 `findMembership` ·
핸들러의 `loadDocument`·`lockPageForEdit` — 가 던지면 오류 처리기가 봉투 500(`internal`)을 낸다(DB 가 답하지 않았으면
503 — 둘 다 웹에서 «모름»이다. `migrateDocument`만
잡혀서 가드로 넘어간다). 잰 값(`comments` 표 이름을 바꿔 둔 동안 같은 키로 다시 보냈다): editor · 비멤버 둘 다 봉투
500, 익명은 401(`currentUser`가 없으면 질의 전에 빠진다). 첫 보내기의 봉투 500 은 «**그 요청이** 커밋 전»이라
확정이지만 다시 보낸 것에서는 **모름**이다 — 이것도 «안 달림»으로 읽으면 첫 게시가 커밋된 뒤 고쳐 달 때
DB 두 행이 된다.

**첫 보내기의 봉투 500 이 «커밋 전»인 것은 DB 가 COMMIT 에 답했을 때의 말이다.** COMMIT 이
커밋됐는데 그 답만 잃은 판은 **봉투를 실은 503** 이다(`src/db/connection-loss.ts`) — 봉투 500 이 되지 않는다. 답을 잃은 뒤 새 연결로
**커밋 안 된 것을 확인하면** 봉투 500 이다(아래 «COMMIT 답을 잃은 편집») — «커밋 전»이 참이다.
**COMMIT 이 서버의 답이 아닌 것으로 거절된 판도 503 이다** — 연결의 `'error'`를 동반하지 않는 거절
(pg 의 클라이언트 쪽 `query_timeout`이 그 예다)까지 «서버의 답인가»만 보고 가른다. 이 판을 봉투 500 으로 내면
웹이 «커밋 전»으로 읽어, 고쳐 달 때 두 행이 된다.

Chrome(route — 첫 게시를 서버에 보내 커밋시키고, 그 사이 상태를 바꾼 뒤 브라우저에는 502 → 웹이 곧바로 같은
키로 다시 보낸다):

| 그 사이 | 다시 보낸 것 | 화면 | DB |
|---|---|---|---|
| 역할 editor → viewer | **200(재생)** | 초안 비움 · 목록 `["밥의 말"]` · 장부 `[]` · «번호를 화면에 반영하지 못했습니다»(재생 응답의 `markerOps`는 빈 배열이다 — 번호는 재생이 이 셸에도 다시 보내는 번호 프레임으로 선다. 이 문장을 낼지는 웹이 정한다) | 1행 |
| 멤버에서 뺌 | **200(재생)** | 초안 비움 · 장부 `[]` · 목록 다시 받기가 «프로젝트를 찾을 수 없습니다»(이제 멤버가 아니다) | 1행 |

**커밋 중 틈.** 재생은 잠그지 않고 본다. 첫 게시가 서버에 쥐인 채(페이지 행
잠금) 다시 보낸 것이 오면 행이 아직 없어 가드로 넘어가고, 그 사이 역할이 바뀌었으면 403·404 를 받는다. 가드가
잠금 밖에서 한 번만 돌면 **그 뒤에 첫 게시가 커밋된다** — 작성자가 이미 viewer·비멤버인 행이 서고, «안 달림»을
믿고 고쳐 달면 두 행이다. **그래서 첫
게시도 잠금을 잡은 뒤 권한을 다시 본다**(`auth/roles.ts`의 `recheckProjectRole` — 가드와 같은 술어, 아래 "계층
규칙") — 같은 403·404 로 되돌아가 **다시 보낸 것의 4xx 가 앞 게시에 대해서도 참이 된다.** 가드 앞에서 잠금을
기다리지는 않는다 — 잠금 줄에 서는 것은 가드를 지난 요청뿐이다. 권한이 그대로면 다시 보낸 것은 잠금 안에서
재생이다. 잰 값은 `test/guard-in-lock.test.ts`의 «커밋 중 틈»(api).

**재생이 권한을 잃은 사람에게 돌려주는 것** — 그 사람이 그 키로 단 자기 행과, 그 페이지의 **지금**
`head_seq`·그 노드의 번호다. 앞의 것은 새로 드러나는 것이 아니고 뒤의 둘은 드러난다(같은 키 · 같은 글을
되풀이하면 빠진 뒤에도 그 페이지가 바뀌었는지를 읽는다). 그 행을 스스로 단 사람에게만이다. 같은 되풀이로
드러나는 것이 둘 더 있다(api 로 잰 값):

- **그 노드가 지워졌는지** — 지워지면 재생의 `marker`가 `null`이 된다.
- **자기 행이나 그 페이지가 지워졌는지** — 누가 그 코멘트를 지우면 200 재생이 409(`idempotency-key-deleted`)로, 페이지를 지우면(CASCADE) 404 로 바뀐다. 묘비 판정도 재생과 같은 자리(가드 앞)라 권한을 잃은 뒤에도 같다. «지워졌다» 자체는 묘비가 없어도 «200 이 가드의 403·404 로 바뀐다»로 드러난다 — **묘비가 더 드러내는 것은 «코멘트가 지워졌나 · 페이지가 지워졌나»의 구분 하나**다(409 와 404). 누가 지웠는지는 드러나지 않는다.

**스냅샷 복원은 키를 통째로 비우지 않는다** — 복원은 차이 계획이다(`src/services/restore-plan.ts`: 행을
지우고 · 만들고 · 고친다). 잰 값(실제 HTTP,
같은 키 · 같은 글로 복원 뒤에 다시 보냈다):

| 그 행은 | 복원 뒤 행의 키 | 같은 키를 다시 보내면 |
|---|---|---|
| 스냅샷 **앞**에 달렸고 그 뒤로 남아 있었다 | **그대로** | **200** · 같은 행 |
| 스냅샷 **뒤**에 달렸다 — 복원이 지운다 | (행이 없다 — 묘비가 선다) | **409** `idempotency-key-deleted` |
| 스냅샷 **앞**에 달렸고 그 뒤 지워졌다 — 복원이 되살린다 | **돌아온다**(묘비에서) | **200** · 같은 행 |
| 그 **페이지째** 지워졌고(라우트 `DELETE` · 복원의 `delete-page`) 복원이 페이지를 되살린다 | 스냅샷에 든 행은 **돌아온다** · 스냅샷에 없던 행은 묘비로 남는다(`0014`) | 든 행 **200** · 같은 행 / 없던 행 **409** `idempotency-key-deleted`. 페이지가 없는 동안은 **404** |

**재생의 비교는 지금 행과 한다 — 알려진 한계다.** 첫 게시 뒤 그 코멘트가 **고쳐졌으면**, 처음과 똑같은 것을 다시
보내도 409 `같은 멱등 키로 다른 코멘트가 이미 등록되었습니다`다(잰 값: 게시 201 → 본문 PATCH 200 → 같은 키 ·
처음 글 → 409). 웹에서는 다시 보내기가 판정일 때만 나가고(`apps/web/src/panels/comment-panel.tsx`의
`submit`) 그동안 상자는 잠겨 있어 이 화면이 고칠 수는 없다 — 같은 사람이 **다른 탭**에서 그 사이 고친
판이다. **이 409 는 이슈 코드 `idempotency-key-reused`를 싣는다.** 게시가 내는 409 는
둘이고(같은 키 · 다른 글 · 아래 «묘비») 둘 다 `code: "conflict"`라 이슈 코드가 없으면 문장 말고는 가를 값이 없다. 웹은 이
이슈 코드가 실린 409 를 첫 보내기든 다시 보낸 것이든 **«그 키의 게시는 이미 달렸고 그 뒤 고쳐졌다»**로 읽어
초안과 키를 버리고 목록을 다시 받는다(`apps/web/src/panels/comment-panel.tsx`의 `keyVerdict`). 이것을
«달리지 않음»으로 확정하면 초안과 키가 남고, 초안이 탭의 저장소에 비친 뒤로는 **새로고침마다 같은 글 · 같은
키가 되살아나** 누를 때마다 409 다. 잰 값: `test/comments.test.ts`의 «첫 게시 뒤 그 코멘트가 고쳐졌으면 …».
**그래도 서버는 처음 글이 무엇이었는지 모른다** — 고치는 길은 키에 처음 본문의 지문을 남겨 그것과 견주는
것이다. **그 지문은 짓지 않는다** — 웹에서 보이는 해가 없다. Chrome(route — 첫 게시를
서버에 커밋시키고 브라우저엔 연결 끊김 → 같은 키 재전송을 붙잡은 사이 같은 사람이 다른 탭에서 고침): 재전송 409 ·
이 이슈 코드 → «이미 달렸고 그 뒤 고쳐졌습니다» · 상자 비움 · 탭 저장소 `{}` · DB 고친 글 1행.

**묘비 — 그 사이 행이 지워져도 되살리지 않는다.** 키는 **행에** 산다(`comments.idempotency_key`) —
묘비가 없으면 행이 지워질 때 키도 사라져, 같은 키 재전송이 «앞 게시가 없다»로 보고 **새로 커밋한다(201 · 새 id)** —
제 손 · 남의 손 · 복원이 지운 판 전부. 그래서 키가 있던 행을 지울 때 서버가 그 키를 **`comment_tombstones`**에
남기고(`src/db/migrations/0013-comment-tombstones.ts`), 같은 (페이지, 작성자, 키)가 다시 오면 새 행을 세우지 않고 **409 +
이슈 코드 `idempotency-key-deleted`**로 답한다 — 위 `idempotency-key-reused`와 같은 꼴이다. 웹은 그 코드 하나로 «이미 달렸고
그 뒤 지워졌습니다»로 끝낸다(초안 · 키 버림 · 목록 다시 받기 — `apps/web/src/panels/comment-panel.tsx`의 `keyVerdict`).

| 정한 것 | 무엇 | 왜 |
|---|---|---|
| 자리 | **새 테이블** — `comments`의 soft-delete 가 아니다 | soft-delete 면 코멘트를 읽는 자리 전부(목록 · 한 행 · 프로젝트 전량 · 번호의 «남은 수» · 복원 계획 · 캡처 해시)가 지운 행을 걸러야 한다. 여기 두면 읽는 자리가 키 판정 둘뿐이다 |
| 범위 | (페이지, 작성자, 키) — 키와 같다 | 작성자를 빼면 남의 같은 키 게시가 내 묘비에 걸린다 |
| 수명 | **프로젝트가 사는 동안**(`project_id` CASCADE · `page_id`는 FK 가 아니다 — `0014`) — 시간 제한 없음 | 키에 시간 제한이 없다. 페이지는 복원으로 **같은 id 로 되살아나므로** 묘비가 페이지보다 오래 산다(페이지에 매달면 페이지 삭제의 CASCADE 가 묘비를 데려가, 되살린 페이지에서 같은 키가 **201** · 새 행을 세운다). 페이지가 없는 동안의 재전송은 묘비를 보고도 404 다(가드 앞 판정이 페이지를 **뒤에** 본다). 트리거로 CASCADE 까지 묻지 않은 까닭은 `0014`의 머리말 |
| 남기는 자리 | `repos/comments.ts`의 `deleteAndBury` 하나 — **지우기와 묻기가 한 문장**(데이터를 바꾸는 CTE) | 코멘트 하나를 지우는 길(라우트 `DELETE` · 복원의 `delete-comment`)은 `deleteComment`로, 페이지를 지우는 길(`repos/pages.ts`의 `deletePage`)은 CASCADE **전에** `deletePageComments`로 같은 문장을 지난다. 복원의 `delete-page`는 1단계(`delete-comment`)가 그 페이지의 코멘트를 이미 묻었다. 프로젝트 삭제의 CASCADE 는 안 묻는다 — 묘비도 함께 간다 |
| 복원이 같은 id 로 되살리면 | 묘비를 지우며 **키를 되붙인다**(`insertCommentWithId`) | 스냅샷 payload 에는 키가 없다. 되붙이지 않으면 행이 서 있는데 «그 뒤 지워졌다»가 된다 |
| 보는 자리 | 가드 앞(`replayBeforeGuard`) · 잠금 안 — **재생 바로 뒤** | 재생과 같은 이유다. 가드 앞: 권한을 잃은 뒤에도 «안 달림»이 거짓이 되지 않게. 잠금 안: 가드 앞에서 둘 다 못 본 것은 첫 게시가 커밋 중이었을 때뿐이고, 그 뒤 첫 게시와 삭제가 먼저 커밋했으면 여기서 본다 |
| 글 | **견주지 않는다** — 묘비는 본문을 들지 않는다 | 지문은 짓지 않는다(위 «재생의 비교는 지금 행과 한다»). 웹은 글을 고치면 새 키를 짓는다 |
| 누가 지웠나 | **말하지 않는다** — 묘비에 지운 사람이 없다 | 제 손(다른 탭) · 남의 손 · 복원이 같은 답이다 |

**잠금 순서 — 프로젝트 행 → 페이지 행 → 코멘트 행.** 묘비의 FK 가 프로젝트를 가리키므로
묘비 삽입은 프로젝트 행에 `FOR KEY SHARE`를 건다 — 그래서 **묻는 길은 그것을 페이지 행보다 먼저 잡는다**
(코멘트 삭제는 `repos/comments.ts`의 `lockProjectForBurial` · 페이지 삭제는 트리 쓰기의 첫 잠금 `lockProjectTree`). 코멘트
삭제(라우트)는 프로젝트 행(`KEY SHARE`) → 페이지 행(`lockPageForEdit` — `FOR UPDATE`) → 코멘트 행 삭제 + 묘비 삽입(한 문장).
페이지 삭제는 프로젝트 행(`NO KEY UPDATE` — 제 FK `KEY SHARE`와 안 부딪힌다) → 페이지 행(`FOR UPDATE`) → 그
페이지의 코멘트 삭제 + 묘비 삽입 → 페이지 행 삭제. 복원은 프로젝트 행(`FOR UPDATE`) → 페이지 행들 → 코멘트 행들
(`lockProjectForRestore`) → 같은 문장. 게시는 페이지 행 → 키의 행 → 묘비(묘비를 넣지 않으므로 프로젝트 행을 안 잡는다).
코멘트 **수정**은 묻지 않지만 같은 줄에 선다 — 프로젝트 행(`KEY SHARE` · `lockProjectShared`) → 페이지 행(`KEY SHARE` ·
`repos/pages.ts`의 `lockPageShared`) → 멤버 행(재확인) → 코멘트 행 `UPDATE`. 페이지 행을 건너뛰면 코멘트
삭제(재확인 → 코멘트 행)와 페이지 삭제(코멘트 행 → 재확인)가 코멘트 행 · 멤버 행을 **반대 순서로** 잡으므로 어느 순서를 골라도
하나와 엇갈려, 다른 owner 의 역할 변경(`lockOwnerIds`)이 끼면 3자 교착이 선다 — 잰 값은 `test/guard-in-lock.test.ts`의 F3 · F3′.
프로젝트 행을 나중에 잡으면 복원 · 프로젝트 삭제(프로젝트 → 페이지)와 **고리**가 된다 — 잰 값: 코멘트 삭제의
`lockProjectForBurial` · 페이지 삭제의 `lockProjectTree`를 각각 떼면 `test/comment-tombstone.test.ts`의 «코멘트 삭제 ∥ 복원» ·
«페이지 삭제 ∥ 복원»이 각자 교착(`40P01` → 500)으로 죽는다.
**넷 다 페이지 행을 먼저 잡은 뒤에 코멘트를 보거나 지우므로** 삭제와 같은 키 게시는 겹칠 수 없다 — 게시가 잠금을 잡았을 때 삭제는
아직 안 했거나(행이 보여 재생) 이미 커밋했다(묘비가 보여 409). 페이지 삭제가 페이지 행을 **먼저** 쥐는 것도 같은 이유다 — 쥐지 않고
묻으면 줄을 선 게시가 묻기 **뒤에** 커밋해 묘비 없이 CASCADE 로 간다(같은 파일의 «페이지 삭제가 쥐인 첫 게시 뒤에 줄을 서면»).
잠그지 않는 가드 앞 확인은 행 → 묘비 순의 두 조회이고, 둘 사이에 삭제가 커밋되면 묘비를 본다(삭제는 한 문장이라 «행도 묘비도
없는» 순간이 없다). 잰 값은 `test/comment-tombstone.test.ts`의 동시성 판(첫 게시 · 삭제 · 다시 보낸 것 순으로 페이지 행에
줄을 세웠다 — 잠금 안의 묘비 조회를 떼면 201 · 되살림).

**웹이 키를 어디에 드는지**(초안이 성공할 때까지 같은 키 · 초안을 고치면 새 키 · 페이지를 떠나면
버림)는 `apps/web/src/panels/comment-panel.tsx`의 `POST_KEYS`가 갖는다.

### 트리 응답 형태 (`GET /api/projects/:projectId/tree`)

메뉴 폴더와 페이지를 한 트리로 합쳐 좌측 패널에 그대로 쓸 수 있게 낸다(설계서 「설계서 화면 구조」).
트리는 `menu` 하나다 — `pages.menu_node_id`가 `NOT NULL`이라 페이지는 항상 메뉴 노드에
속하므로 별도의 `rootPages` 같은 필드는 없다.

```jsonc
{
  "rev": 12,
  "menu": [
    {
      "id": "…", "title": "회원관리", "sortOrder": 0,
      "pages": [ { "id": "…", "title": "목록", "sortOrder": 0, "viewStates": [ { "id": "s_login", "name": "로그인" }, { "id": "s_admin", "name": "관리자", "parent": "s_login" } ], "layout": "subpage", "kind": "page" } ],
      "children": [
        { "id": "…", "title": "권한", "sortOrder": 0, "pages": [], "children": [] }
      ]
    }
  ]
}
```

`rev`는 메뉴 트리 판 번호다(위 «실시간»의 «트리 쓰기는 `menu-changed`를 낸다») — 아무도 트리를 안 바꾼 프로젝트는 0 이다. 번호와 행은
한 스냅숏에서 읽는다.

페이지 항목에는 `id`·`title`·`sortOrder`·`viewStates`·`layout`·`kind`만 있다 — `schema`는 실리지 않는다(트리는
목록을 훑는 용도이고, 스키마를 포함하면 프로젝트가 커질수록 응답이 무거워진다). `viewStates` 는 문서의 화면 상태 목록(`parent` 포함 —
메뉴 트리가 열리지 않은 페이지의 상태 줄을 짓는다)이고 상태가 없는 페이지는 `[]`, 모양이 틀린 항목은 뺀다. 많아야 20개다. `layout` 은
페이지 레이아웃(`blank` · `popup` · `subpage` — 문서의 `layout`)이다(서브페이지 틀의 GNB · LNB · 브레드크럼브가 팝업을 거른다). `kind` 는 그것에서 짓는
페이지의 종류다 — 팝업 레이아웃이면 `popup`, 그 밖은 `page`(메뉴 트리 줄의 «팝업» 표지 · 상호작용 탭의 대상 고르개가 닫힌 페이지에서 읽는다).
페이지 본문(스키마 포함)이 필요하면 `GET /api/projects/:projectId/pages/:pageId`를
따로 호출한다.

### 레이아웃

페이지 레이아웃(`blank` · `popup` · `subpage`)은 **페이지 문서의 필드**(`schema.layout`)다 — 바꾸는 것은 문서 편집(`/layout` — 위 «편집 파이프라인»)이고
따로 라우트 · 표가 없다. 레이아웃 문서 · `layouts` 표 · `projects.default_layout_id` 는 없다(마이그레이션 `0038-drop-layouts` 가 걷었다).

### 스냅샷 응답 형태

**스냅샷은 삭제 없는 태그다**(설계서 「스냅샷」) — 지우는 라우트가 없다. 저절로 지워지는 것은 메뉴 연쇄 삭제의 안전망뿐이다(위 «메뉴 연쇄 삭제»의 «안전망은 프로젝트마다 20개까지다»). 얼리는 쪽이 이 절, 되돌리는 쪽이 아래 "복원"이다.

응답은 **일곱 키**이고, 상세·생성에만 여덟째(`payload`)가 붙는다.

```jsonc
{ "id": "…", "tag": "v1", "description": "첫 릴리스 직전", "createdBy": "…",
  "createdByName": "장병현", "createdAt": "2026-08-12T…", "payloadBytes": 8123,
  "payload": { /* 상세·생성에만 */ } }
```

`payload`가 담는 것(규격은 `@wirebound/themes`의 `snapshot/payload.ts`가 소유한다):

| 절 | 담는 것 |
|---|---|
| `payloadVersion` | payload **형식**의 버전. `PageDocument.version`과 **다른 축**이다 |
| `capturedAt` | 캡처 시각(ISO) — **Postgres의 `clock_timestamp()`**이고, 뜻은 *"캡처가 payload의 내용을 그대로임을 마지막으로 확인한 순간"*이다. **`snapshots.created_at`과 같은 값이다**(서버가 이 값을 그 컬럼에 심는다) |
| `menu` | 메뉴 노드 평평한 목록(`parentId`가 구조를 나른다) |
| `pages` | 페이지 + **저장된 문서 그대로** + `headSeq`(설계서 「스냅샷」의 요구) |
| `comments` | 코멘트 + 그 시점의 작성자 이름 |
| `theme` | 프로젝트의 테마 바인딩 `{ themeId, version, tokens }` 또는 `null`(판 3 부터 — 아래 «테마는 참조로 얼린다») |

**겹layer(런타임 상태)는 담지 않는다.** payload 규격이 `z.strictObject`라 선언되지 않은
절이 실리면 그 자리에서 파싱이 죽는다.

**저장된 문서를 마이그레이션하지 않는다.** `CURRENT_DOCUMENT_VERSION`보다 큰 버전의
페이지가 하나 있어도 캡처는 성공한다 — 캡처는 읽기이고, 읽기가 실패하면 사용자는 얼릴
수단 자체를 잃는다(그 페이지의 `GET`은 여전히 400이다).

**테마는 참조로 얼린다 — 판 3.** 테마 내용이 아니라 프로젝트의 바인딩 `theme: { themeId, version, tokens }`(바인딩이 비었으면 `null`)을
싣는다 — 패키지는 지우지 않으므로 참조로 충분하다. 판 2 payload 에는 `theme` 가 없다(규격에서 선택이다).
판 1 payload(`themes` 절 · `layouts[].themeId`가 있다)는 마이그레이션 0018 이 판 2 로 옮긴다 — 규격이 `z.strictObject`라 옮기지 않으면 못 읽는다.
캡처의 지문은 바인딩 칸(토큰은 해시)과 `theme_rev` 도 덮는다 — 수집 도중 바인딩을 저장하면 409 다.

**레이아웃 표는 싣지 않는다 — 판 5.** 판 4 이하 payload 의 `layouts`(프로젝트마다의 `Page > Slot` 문서)는 마이그레이션 `0038-drop-layouts` 가 걷는다(판 숫자는 그대로 — 지금 규격은 `layouts` 없는 판 4 이하를 읽는다). 페이지 레이아웃은 `pages[].schema.layout` 으로 실린다.

**`payloadBytes`는 `octet_length(payload::text)`다** — DB가 들고 있는 문서의 옥텟 수이고,
생성·목록·상세 셋이 같은 식을 쓴다. 설계서 「열린 질문」의 스냅샷 보관 정책을 닫을 관측이라 **크기 상한은
두지 않는다.**

**두 409의 문장이 다르다.** 태그 중복은 *"같은 태그의 스냅샷이 이미 있습니다"*(할 일:
이름을 바꾼다), 지문 불일치는 *"스냅샷을 뜨는 동안 프로젝트가 바뀌었습니다. 다시 시도해
주세요"*(할 일: 다시 시도한다). 코드는 둘 다 `conflict`이므로 **문장이 갈라야** 화면이
가른다.

### 복원

`POST /api/projects/:projectId/snapshots/:snapshotId/restore` · **owner 전용**(설계서 「권한 모델」 — editor는
생성만 한다) · **본문이 없다.** 머리 `x-wb-restore-id`(선택)는 방송의 `clientRestoreId`로 되돌아온다(아래 «실시간 (WebSocket)»의 «복원은 이 헤더를 안 본다»).

**이력을 지우지 않는다.** 페이지 문서는 편집 파이프라인(`applyEdit`)을 타므로 되돌림 자체가
**새 revision으로 append**된다(설계서 「스냅샷」). 그 revision의 `actorLabel`은 `복원: <원본 태그>`라
평범한 편집과 구분된다.

```jsonc
{
  "summary": {
    "menu":     { "created": 0, "updated": 1, "deleted": 0 },
    "pages":    { "created": 1, "metaUpdated": 0, "schemaChanged": 2, "schemaUnchanged": 3, "deleted": 1 },
    "comments": { "created": 0, "updated": 0, "deleted": 2 }
  },
  "safetySnapshot": { "id": "…", "tag": "복원 전 2026-08-12T09:24:30.443Z" }
}
```

**바뀐 페이지 수와 그대로인 페이지 수를 따로 센다.** 내용이 같은 페이지는 `applyEdit`을
아예 부르지 않는다 — 안 바뀐 페이지까지 revision을 만들면 *"복원이 무엇을 바꿨나"*를
이력에서 읽을 수 없다. 비교는 **내용**으로 한다(`headSeq`가 같아도 그 사이 편집했다가
되돌렸을 수 있다).

#### 복원은 먼저 안전망 스냅샷을 뜬다

복원은 **파괴적**이다 — 스냅샷 이후에 만들어진 페이지를 지우면 `revisions.page_id`의
CASCADE가 그 페이지의 이력을 함께 데려간다. 그래서 복원은 **자기 트랜잭션 안에서 먼저
캡처를 부르고** 그 id·태그를 응답에 싣는다. 태그는 `복원 전 <capturedAt>`이고 설명에 원본
태그와 id가 들어간다.

- **바꿀 것이 없어도 만든다.** 안전망은 *"계획이 틀렸을 때"*를 위한 보험인데 만들지 말지를
  그 계획으로 판정하면 보험의 뜻이 사라진다. 대가: 스냅샷은 지울 수 없으므로(설계서 「스냅샷」) 복원
  횟수만큼 태그가 쌓인다.
- **태그가 부딪히면 409다.** 조용히 덮으면 앞 복원의 안전망이 사라지고, 조용히 이름을
  바꾸면 응답이 가리키는 태그와 사용자가 예상하는 태그가 갈린다. 부딪히려면 같은 밀리초에
  같은 프로젝트를 두 번 복원해야 한다 — 재시도로 풀린다.
- **되살아난 페이지는 `head_seq` 0에서 다시 시작한다.** 이력은 되살아나지 않는다(지워질 때
  CASCADE가 데려갔다). 복원이 되살릴 수 있는 것은 **문서**다.

#### 미지원 버전 탈출구 — **만들지 않는다**

설계서 「스키마 마이그레이션」의 열린 항목(미지원 버전 문서의 복구 경로)을 스냅샷 복원이 떠맡지 **않는다.** 근거는
추측이 아니라 실측한 구조다:

| 조건 | 파이프라인이 어디서 막나 | 실측 |
|---|---|---|
| **저장된** 문서가 미지원 버전 | 2단계 `migrateDocument`가 던진다 | `unsupported-version` — *"지원하지 않는 문서 버전: 999"* |
| **payload의** 문서가 미지원 버전 | 7단계 `after.version !== before.version` | `invalid` — *"version은 편집으로 변경할 수 없습니다"* |

두 방향 모두 파이프라인이 거부하고, 우회하려면 **파이프라인을 타지 않는 두 번째 쓰기
경로**가 필요하다 — 그것이 정확히 «모든 스키마 변경이 revision을 남긴다»(설계서 「핵심 원칙」)가 두지
않는 것이다. 복원은 그 경로를 되살릴 이유가 되지 못한다: 복원 자체가 저장된 문서를 읽어야
하기 때문이다.

**대신 응답이 원인을 말한다.** 「스키마 마이그레이션」이 *"400 응답이 최소한 원인을 말해 주는 상태로 둔다"*고
한 것을 한 단계 밀어, **어느 페이지가 어떤 버전이라 막혔는지**를 싣는다. 복원 전체가
실패한다(부분 성공을 만들지 않는다).

```
400 지원하지 않는 문서 버전이라 복원할 수 없습니다: 사용자 목록(현재 버전 999)
400 지원하지 않는 문서 버전이라 복원할 수 없습니다: 사용자 목록(스냅샷 버전 999)
```

**막는 술어는 *"복원이 그 페이지의 문서를 쓰는가"*다 — 좁힘이 두 칸이다.**

| 그 페이지를 | 막나 | 왜 |
|---|---|---|
| **지운다**(payload에 없다) | 안 막는다 | 지우는 데 마이그레이션이 필요 없다 |
| **양쪽 문서가 같다**(복원이 건너뛴다 — 위 «바뀐 페이지 수와 그대로인 페이지 수를 따로 센다») | 안 막는다 | 쓰지 않는 페이지를 버전 때문에 막는 것은 같은 페이지를 건너뛰는 규칙과 일관되지 않는다 |
| **되살린다**(`create-page`) | 막는다 | 쓰기다 — 열 수 없는 페이지를 복원이 **만들어 내는** 셈이 된다 |
| **문서를 되돌린다**(`write-page-schema`) | 막는다 | 쓰기다 — 파이프라인도 어차피 거부한다 |

둘째 칸이 없으면 **미지원 버전 페이지가 하나 생긴 프로젝트는 어떤 스냅샷으로도 되돌아갈 수
없다** — 그 페이지를 아무도 건드리지 않는 복원까지 전부 400이다. 「스키마 마이그레이션」이 걱정하는 것은
*"그 페이지를 복구하려는 순간"*이지 *"그 페이지와 무관한 복원"*이 아니다.

#### 복원의 오류 표 — 갈래마다 한 줄

| 상황 | 상태 | 문장(요지) |
|---|---|---|
| 없는 스냅샷 / 남의 프로젝트의 스냅샷(가드를 지난 owner) | 404 · `snapshot-gone` | 스냅샷을 찾을 수 없습니다 |
| 없는 프로젝트 · 멤버가 아님(가드가 숨긴다 — 위 둘과 상태 · 본문 · 헤더가 같다) | 404 · `not-found` | 프로젝트를 찾을 수 없습니다 |
| 가드를 지난 뒤 잠금을 기다리는 사이 빠졌다 · owner 에서 내려갔다 · 세션 · 토큰이 죽었다 — **아래 어느 갈래든**(`recheckProjectRole` 이 판정보다 먼저 응답을 정한다) | 가드와 같다: 404 `not-found` · 403 `forbidden` · 401 | 가드와 같은 문장 — 404 · 403 은 상태 · 본문 · 헤더가 처음부터 그 자리였던 사람(비멤버 · editor)과 같다(`test/restore-404-code.test.ts`). 401 은 재확인의 `unauthenticated` 다 |
| `payloadVersion`이 이 서버보다 크다 | 400 | 이 서버가 읽을 수 없는 스냅샷 형식입니다 (형식 N, 지원 M) |
| 복원 도중 프로젝트가 바뀌었다 | 409 | 다른 곳에서 프로젝트를 변경해 복원하지 못했습니다. 다시 시도하세요. |
| 안전망 태그가 이미 있다 | 409 | 복원 전 상태를 저장할 태그(…)가 이미 있습니다. 다시 시도하세요. |
| 코멘트 작성자가 더 이상 없다 | 409 | 스냅샷의 코멘트를 작성한 사용자가 없습니다 (N명) |
| 판 3 이 가리킨 테마 패키지가 없다 | 409 | 스냅샷의 테마 패키지가 이 서버에 없어 복원하지 못했습니다: id@version |
| 미지원 문서 버전 | 400 | 지원하지 않는 문서 버전이라 복원할 수 없습니다: 제목(현재\|스냅샷 버전 N) |
| payload 안의 참조가 끊겼다 | 400 | 스냅샷에 끊긴 참조가 있습니다: … |
| 만들 페이지의 문서가 검증에 걸렸다 | 422 | 복원할 페이지의 스키마 검증에 실패했습니다: 제목 |
| `applyEdit` 실패 | 파이프라인 표 | **문장 앞에 페이지 제목이 붙는다.** 상태 코드는 `http/edit-outcome.ts` 하나가 소유한다(`stale` 409 · `patch-failed` 409 · `invalid` 422 · …) |

**400과 409를 가르는 선은 *"다시 보내면 풀리는가"*다.** 409 다섯은 지금 상태와의 충돌이라
재시도나 프로젝트 수정으로 풀리고, 400 셋은 그 스냅샷·그 배포로는 풀리지 않는다.

**어느 갈래에서 끊기든 아무것도 바뀌지 않는다.** 판정과 다섯 자원의 쓰기가 전부 한
트랜잭션 안에서 돌고, `applyEdit`의 실패는 **값으로 돌려주지 않고 던져서** 롤백시킨다
(값으로 `return`하면 바깥 트랜잭션이 커밋된다).

#### 복원은 자기가 쓰는 동안 남이 못 고치게 한다

트랜잭션 안에서 **프로젝트 행과 메뉴·페이지·코멘트 행을 `FOR UPDATE`로 잠근
뒤** 캡처를 부른다(잠그기 **전에** 읽으면 *"서버가 값을 읽어 밀어붙인다"*가 성립한다).

**무엇이 막히는지 실측했다**(실제 커밋하는 두 커넥션, 음성 대조 포함).
**수를 여기 적지 않는다 — `test/restore-lock-census.test.ts`가 센다.** 그 파일이 분모를
등록된 라우트에서 만들므로 쓰기 라우트가 하나 늘면 먼저 죽는다. 세는 단위와 갈래별 값도
거기 있다.

> **분모를 손으로 적지 않는다** — 손으로 고른 라우트 목록은 **빠진 항목이 결과를 바꿔도
> 아무도 모른다.**

그 파일이 고정하는 성질 셋:

| 성질 | 뜻 |
|---|---|
| **복원이 되돌리는 행을 쓰는 라우트는 하나도 빠짐없이 막힌다** | 복원의 잠금이 실제로 주장하는 명제다 |
| 막히지 않는 줄의 **목록이 고정돼 있다** | 새 줄이 그리로 들어오면 사람이 *"이것이 정말 안 막혀도 되나"*를 다시 판정한다 |
| 잠금 없이는 같은 요청들이 전부 창 안에 끝난다 | *"막힌다"*와 *"그냥 느리다"*를 가르는 음성 대조 |

`FOR UPDATE`는 이미 있는 행에만 걸리고 Postgres에 술어 잠금이 없으므로 *"새 행 삽입"*은
원래 막히지 않아야 한다. 대부분이 막힌 것은 **FK 때문**이다 — 자식 행을 넣으면 Postgres가
참조되는 부모 행에 `FOR KEY SHARE`를 걸고 그것이 `FOR UPDATE`와 충돌한다. 남는 구멍은
*"잠긴 어떤 행도 참조하지 않는 삽입"*이고(네 표만 잠그면 `parent_id`가 `NULL`인
메뉴 삽입), `projects` 행을 잠그면 그것도 닫힌다 — 모든 프로젝트 자원이 `project_id`로
그 행을 참조한다.

**무엇이 막히지 않는지는 `test/restore-lock-census.test.ts`의 «막히지 않는 줄의 목록이 고정돼 있다»가 갖는다** — 목록과 줄마다의
까닭이 거기 있고, 여기 옮겨 적지 않는다(옮겨 적은 목록은 쓰기 하나의 잠금이 바뀔 때 조용히 낡는다).

#### 캡처는 자기가 본 것이 한 시점인지 확인한다

수집 **전후로 지문을 읽어** 다르면 409다. 지문은 payload에 실릴 내용 자체이고
(`readCaptureFingerprint`), 네 테이블과 프로젝트의 테마 바인딩(위 «테마는 참조로 얼린다»)을 덮는다. **재시도 루프는 없다** —
`PUT .../schema`가 `stale`에서 한 판단과 같다.

**지문이 개수 + `max(updated_at)` 꼴이 아니라 내용인 까닭:** `menu_nodes`에는 `updated_at` 컬럼이 아예 없어
제목만 바뀌면 아무 값도 안 움직인다.

**실패해도 아무것도 쓰지 않는다** — 캡처는 읽기뿐이고 삽입은 그 결과를 받은 뒤에 한다.

#### `capturedAt`과 `created_at`은 **같은 값**이다

수집 **후** 지문을 읽는 그 문장에서 `clock_timestamp()`를 함께 읽어 `capturedAt`에 담고,
삽입이 그 값을 `created_at`에 심는다. **따로 두면 어긋난다:** `capturedAt`을 Node의 `new Date()`로, `created_at`을 컬럼 기본값 `now()`로
두면 두 값이 어긋난다(수집에 든 시간과 트랜잭션 시작 시각의 차이만큼 — 수십~백 ms 대). `now()`는
`transaction_timestamp()`라 트랜잭션 안에서 얼어 있고, 두 값은 애초에 다른 순간(수집 끝 vs
삽입 트랜잭션 시작)이며, 시계도 둘(Node·Postgres)이다.

**복원이 *"그때"*로 읽어야 하는 값은 `payload.capturedAt`이다.** `created_at`은 그
값의 사본이고, 목록 정렬이 쓰는 것이 그쪽이다.

### 그림

자리표시자의 그림(설계서 「그림」 — §11.4). **바이트는 DB 의 덩이 한 벌(`asset_blobs` — sha256 이 이름)이고 누가 가졌는지는 소유 행
(`project_assets` · `personal_assets`)이 든다** — `0030-assets`. 노드는 `props.image = <sha256>` 만 든다. 같은 바이트를 두 번 올리면 같은 덩이에
소유 행만 있다.

- **해시를 안다고 읽을 수 없다.** 읽기(`GET …/assets/:id` · `GET /api/me/assets/:id`)는 그 프로젝트(그 사람)의 소유 행이 있어야 선다 — 남의 그림 ·
  없는 해시 · 지워진 덩이는 같은 질의 · 같은 404 다. 가져오기(`claim`)가 출처를 읽을 수 있는지 보는 것도 같은 규칙이다.
- **꼴** — 머리 바이트로 가른다: PNG · JPEG · WebP(VP8 · VP8L · VP8X) · GIF · 뿌리가 `svg` 인 XML(`src/services/asset-format.ts`). 크기는 머리에서
  읽는다(SVG 는 `viewBox` → 수인 `width` · `height` → 300×150). 가로 · 세로 8192px · 넓이 40,000,000px 밖은 422.
- **응답 머리 — 그림 응답 전부에 싣는다**(SVG 만이 아니다): `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` ·
  `X-Content-Type-Options: nosniff` · `Cross-Origin-Resource-Policy: same-origin` · `Cache-Control: private, max-age=31536000, immutable` ·
  `Content-Disposition: inline; filename=…`(ASCII 대체 + `filename*=UTF-8''…`) · `Content-Type` 은 올릴 때 바이트로 가른 꼴. 주소를 직접 열어도 SVG 의
  스크립트가 안 돈다.
- **한도** — env 셋(바이트 · 비우면 기본값 · 0 은 거절해 안 뜬다):

  | env | 기본 | 넘으면 |
  |---|---|---|
  | `WIREBOUND_ASSET_FILE_MAX_BYTES` | 5242880(5 MB) | 413 `too-large` |
  | `WIREBOUND_ASSET_PROJECT_MAX_BYTES` | 209715200(200 MB) — 그 프로젝트 소유 행의 덩이 크기 합 | 409 `asset-quota` |
  | `WIREBOUND_ASSET_PERSONAL_MAX_BYTES` | 104857600(100 MB) — 개인 몫의 합 | 409 `asset-quota`(가져오기의 `failed[].reason` 은 `quota`) |

  같은 덩이를 두 프로젝트가 가지면 두 프로젝트에 다 센다. 한도는 소유자마다의 자물쇠(`pg_advisory_xact_lock`) 안에서 센다 — 둘이 동시에 올려도
  넘지 않는다(`test/assets-race.test.ts`).
- **쓰기의 잠금** — 올리기 · 가져오기(프로젝트로)는 프로젝트 행 `KEY SHARE` → 덩이 `KEY SHARE` → 한도 자물쇠 → 소유 행 → 재확인이다(차례의 근거는
  `src/repos/assets.ts` 머리말). 그래서 **복원이 도는 동안 막힌다**(`test/restore-lock-census.test.ts`). 가져오기는 출처 프로젝트 행도 `KEY SHARE`
  로 잡고 출처의 멤버 행을 `FOR SHARE` 로 읽는다.
- **지우기는 없다** — 그림은 프로젝트 · 사람과 함께만 지운다. 소유 행이 CASCADE 로 빠지면 두 소유 표의 `AFTER DELETE` 트리거가 마지막 소유 행을
  잃은 덩이를 지운다(남이 가진 덩이는 남는다).
- **번들** — 내보내기는 페이지 문서가 든 그림 가운데 **그 프로젝트가 가진 것만** `assets/images/<id>.<ext>` 로 싣는다(`src/services/export-source.ts`
  의 `readExportImages`). PPTX 는 그 번들을 찍는다.
- **MCP · CLI 에는 그림 도구가 없다** — 이미 올린 그림의 id 를 `patch_page` 로 적을 수 있다.

### 공통코드

프로젝트마다 표 하나(그룹 → 항목). 노드는 DB id 가 아니라 **그룹 키 · 코드값**으로 가리킨다(`WbNode.code` — 정본 설계서 「페이지 스키마 노드」).
그래서 **`key` · `value` 는 만든 뒤 못 바꾼다** — 바꾸려면 새 항목을 만들고 다시 묶는다(사용처 목록이 그 작업 목록이다). 이름 · 차례 · 사용
여부는 자유롭게 고친다. 이력이 없다 — revision · 되돌리기가 없고 스냅샷만 표를 담는다. 소프트 잠금 대상이 아니다(나중 쓰기가 이긴다).

- **잠금 순서** — 쓰기는 «프로젝트 행 `FOR NO KEY UPDATE` → 코드 행 → 재확인»(`routes/codes.ts` 머리말). 같은 프로젝트의 코드 쓰기가 한 줄로 서고,
  복원 · 프로젝트 삭제 뒤에 선다.
- **실시간** — 쓰기는 커밋 뒤 `codes-changed`(아래 "실시간")를 보낸다. 아무것도 안 바꾼 거절(404 · 409)은 안 보낸다.
- **사용처는 서버가 센다** — 걷는 함수는 `@wirebound/schema` 의 `codeUsage` · `codeUsageCounts` 하나다(CLI · MCP · 번들이 같은 셈을 낸다).
  사용처 응답의 노드 이름(`nodes[].name`)은 표의 이름으로 부른 것이다 — 끊긴 참조의 노드는 prop 의 대체 글.

### 모듈 응답 형태

모듈은 **넣는 노드 묶음**이고 소유자가 둘이다(설계서 「모듈」) — **프로젝트 모듈**(`/api/projects/:projectId/modules` — 프로젝트가 소유하고
그 프로젝트의 모든 페이지에 넣는다)과 **개인 모듈**(`/api/me/modules` — 사람 하나가 소유하고 그 사람이 여는 모든 프로젝트에 선다).
구조 트리에서 고른 노드를 «모듈로 저장…» 하고(상자 안에서 어느 쪽인지 고른다), 하단 판의 «모듈» 탭에서 넣는다.

**개인 모듈은 세션으로만 · 자기 것만이다.** 다른 사용자 · 같은 프로젝트의 다른 멤버가 그 id 로 부르면 모르는 id 와 같은 404 이고, API
토큰은 프로젝트 단위 스코프라 이 길에 닿지 않는다(`:projectId` 가 없는 라우트라 토큰이 사람을 안 채워 401). 프로젝트를 가리키는 칸이
없어 **프로젝트 삭제 · 멤버에서 빠짐 · 역할 바뀜이 개인 모듈을 건드리지 않는다**(`0026-personal-modules` — 소유자 사용자와 함께 지워진다).
쓰기는 프로젝트 행을 안 잡고 재확인하지 않는다(`routes/personal-modules.ts` 머리말 «잠금»).

**복사는 엔드포인트가 아니다** — 화면이 원본 하나를 다시 읽고(`GET …/modules/:moduleId` · `GET /api/me/modules/:moduleId`) 같은 이름 ·
노드로 대상 쪽 `POST` 를 부른다. 그래서 «프로젝트 모듈로 복사» 는 그 `POST` 의 editor 가드를 지난다(viewer 는 403). 사본은 새 행이라
원본과 이어지지 않는다.

| 키 | 값 |
|---|---|
| `id` | uuid |
| `name` | 1 ~ 60자 |
| `nodes` | `WbNode[]` — 문서 봉투가 아니다 |
| `nodeCount` | `nodes` 의 노드 수(자손까지) |
| `createdBy` · `createdAt` · `updatedAt` | 만든 사람 id(개인 모듈은 소유자) · 만든 때 · 이름을 마지막으로 바꾼 때 |

**목록에도 `nodes`가 실린다**(스냅샷의 `payload`와 갈리는 자리다): 카드가 노드 수 · 끌기 미리보기에 그것을 쓴다. **넣기는 그 모듈 하나를
다시 읽는다**(`GET …/modules/:moduleId` · `GET /api/me/modules/:moduleId`) — 탭을 연 뒤 지웠으면 404 로 «이 모듈은 지워졌습니다»를 말하고, 아니면 그 응답의 노드를 넣는다.

**실시간 방송이 없다** — 화면은 탭을 열 때와 저장 · 이름 · 삭제 · 복사 뒤에 목록을 다시 읽는다.

#### 저장은 `marker` · 묶음 밖 액션을 걷고 id 는 그대로 담는다

- **`marker`를 담지 않는다.** 담으면 넣은 문서에 번호가 있는데 그것을 가리키는 코멘트 행이 없다 — 코멘트는 `(page_id, node_id)`로
  매달려 있고 모듈은 페이지를 건너 다닌다.
- **묶음 밖 노드를 겨냥하는 액션을 뺀다** — 넣는 페이지에 그 노드가 없다. 액션이 다 빠진 상호작용은 상호작용째 빠진다. 페이지를
  겨냥하는 액션(`navigate` · `openModal`)과 빈 대상은 남긴다 — 그 페이지는 넣는 프로젝트에도 있을 수 있다(넣는 프로젝트에 없으면 넣기의
  거름이 뺀다). 기본이 아닌 상태로 바꾸는 액션(`setViewState`)은 뺀다 — 상태는 페이지마다 따로다(보임을 안 담는 것과 같다). 규칙은 `@wirebound/schema` 의 `moduleNodesForSave` 하나이고 화면(«모듈로 저장…» 상자가 뺀 수를 말한다)과 두 저장
  라우트가 같이 부른다 — 화면을 지나지 않는 본문(MCP · CLI)에도 걸린다.
- **노드 `id`는 저장 시점 그대로 담는다.** 재발급은 **넣기**가 한다. 저장에서 재발급하면 같은 모듈을 두 번 넣은 페이지가 같은 id를
  갖는다.
- **카탈로그 검증을 하지 않는다.** *"이것을 페이지에 놓을 수 있는가"*는 **넣는 시점에 결과 문서 전체로** 판정한다. 여기서 보는 것은
  봉투(`WbNodeSchema`)와 `Page` 하나다.
- **`Page`가 든 모듈은 422 `nested-page`다**(맨 위 · 깊이 무관 — 어디에 넣든 페이지 안의 `Page` 다). 노드마다 이슈 하나(`nodeId` ·
  `path` = `/nodes/…`). 이미 저장된 `Page` 모듈(옮긴 옛 프리셋)의 목록 · 이름 · 삭제는 막지 않는다.

#### 이름에 유일 제약이 없다 — 스냅샷 태그와 갈린다

태그는 *"그때"*를 지목하는 이름이라 유일해야 하고 지울 수도 없다(설계서 「스냅샷」). **모듈은 지울 수 있고 고르는 것은 id다** —
같은 이름 둘은 사용자의 실수이지 시스템의 모순이 아니다. 그래서 409가 나올 자리 자체가 없다.

#### 옛 프리셋을 모듈로 옮기는 마이그레이션(`0024-modules`)

`presets` 행마다 같은 프로젝트 · 이름 · 만든 사람 · 만든 때의 모듈 하나다. 상태 영역(`StateSwitch`)은 **기본 가지의 자식만** 남겨 풀고
(모듈에는 상태가 없다), 버린 가지 안을 겨냥하던 액션 · 설명 · 상태 목록은 버린다. 그 뒤 `presets` 를 지운다. **내려가기는 모듈에서
프리셋을 다시 짓지 않는다** — 빈 `presets` 를 만든다(풀어 버린 가지는 되돌릴 수 없다).

### 편집 파이프라인 (`PATCH .../ops`)

`pages.schema`를 바꾸는 **모든** 경로는 `revisions`에 한 행을 append하고
`pages.head_seq`를 그 `seq`로 올린다. 예외는 없다(`PUT .../schema`도 그렇다).

1. 클라이언트는 `GET .../pages/:pageId`로 문서와 `headSeq`를 받는다.
2. 편집을 로컬에 낙관적으로 적용하고, `PATCH .../ops`로 `{ baseSeq: headSeq, ops }`를 보낸다.
3. 서버는 페이지 행을 잠그고, `baseSeq`가 현재 `head_seq`와 같은지 확인하고,
   ops를 적용해 검증한 뒤, `(ops, inverse)`를 `head_seq + 1`로 기록한다.
4. 응답의 `seq`가 다음 요청의 `baseSeq`다. 응답의 `inverse`를 그대로 다시
   `ops`로 보내면 그 편집이 취소된다 — 이것이 undo다. 서버에 undo 개념은 없다.
5. 새로고침 후에는 `GET .../revisions?mine=true`로 자기 revision을 받아
   undo 스택을 복원한다. 그 사이에 남의 revision 이 끼어 있으면 `?beforeSeq=`로 그 구간을
   받아 거꾸로 되짚는다 — 받은 `inverse`의 경로는 그 revision 을 기록한 문서의 것이라,
   클라이언트가 그 문서를 지어 노드 id 로 붙잡아야 남의 노드를 안 고친다. 웹 에디터는 이
   구간을 페이지를 열 때가 아니라 처음 되돌릴 때 받는다 — `PUT .../schema`의 revision 은
   `ops` · `inverse`가 둘 다 문서 통째라 한 조회가 수백 MB 일 수 있다. 되돌리기의 두 조회는
   `fields=inverse`로 `ops`를 빼 그 반만 받는다.

**ops 의 경로는 `/root` · `/viewStates`(화면 상태 목록 — 노드 밖의 문서 경로) 아래이거나 정확히 `/layout`(페이지 레이아웃) · `/version`이다** — 그 밖은
400 이다(`http/patch-ops.ts`의 `PatchPath`). `/viewStates/…` 편집의 모양은 6단계의 봉투 검증이 본다.

**연산은 `add` · `remove` · `replace` · `move` · `test` 다섯이다.** `test`는 문서를 안 바꾸고 그 자리의 값이 같은지만 잰다 — 다르거나
없으면 묶음째 409 `conflict`(패치 실패)다. 상태 목록은 번호로만 가리킬 수 있어, **서버가 짓는 `inverse`가 목록의 있는 자리를 고치면
그 자리의 상태 id 를 `test`로 싣는다**(`@wirebound/schema`의 `guardViewStateOps` — 목록째를 빼거나 덮으면 목록 값 전부) — 그
사이 남이 순서를 바꾸거나 그 상태를 뺐으면 되돌리기가 남의 상태를 빼는 대신 409 다. 그래서 되돌리기를 그대로 다시 내는 클라이언트는
`test`를 받아 보내야 한다. `test`는 잠금 판정에서 아무것도 건드리지 않는다.

**편집이 목록 밖 상태를 가리키는 노드 보임을 새로 만들면 422**(이슈 코드 `state-cases-left` — 노드는 그 보임의 노드) — 목록에서
상태만 빼면 그 상태를 가리키던 보임이 뜻을 잃는데, 잠금 판정은 노드 밖인 목록 편집을 막지 않는다. 상태 삭제는 보임째 고치는
묶음(`removeViewStateOps` — `only` 가 빈 노드는 지우고 · `except` 가 빈 것은 보임을 걷고 · 남은 것은 줄인다)이라 그 노드 연산이 잠금
판정을 탄다. 6단계가 편집 전후 문서로 보므로 `PUT …/schema` · 스냅샷 복원도 같다. 편집 전부터 목록 밖이던 보임은 막지 않는다(lint 의 몫).

**`PUT .../schema`가 만든 revision도 같은 방식으로 되돌린다 — 예외가 아니다.** 그
revision의 `ops`는 문서의 필드마다 하나씩이다 — `[replace /root, (add | remove /layout), (add | remove /viewStates), replace /version]`
(`@wirebound/schema`의 `replaceDocumentOps` — 가져오기 · 스냅샷 복원과 `PUT`의 방송도 같은 함수다. 받은 문서에 상태 목록이
있으면 `add`, 없는데 저장된 문서에 있으면 `remove`). `inverse`에도 `/version`이
남지만, 그것을 그대로 `PATCH .../ops`로 되보내면 200이다. undo가 싣는 `/version`은
같은 값이므로 무연산으로 지나가기 때문이다.

**`version`을 실제로 건드리는 편집은 전부 422다** — 다른 값으로 `replace`하는 것뿐
아니라 `remove`하거나 `move`로 옮기는 것도 그렇다(`version`은 마이그레이션이 소유하는
필드이지 편집 대상이 아니다). 앞의 둘은 파이프라인 7단계가, 뒤의 둘은 봉투 검증이
막는다.

**적용 비용 — 잠금 안에서 도는 몫.** 3단계의 역 계산 · 적용은 페이지 행 잠금을 쥔 트랜잭션
안에서 이벤트 루프를 붙잡는다. `invertOps` · `applyOps`(`packages/schema`)가 문서를 **각각 한 번**
복제하고 ops 는 그 사본에 제자리로 적용하므로, 비용은 «문서 복제 두 번 + ops 수»다 — «ops 수 × 문서
크기»가 아니다. 작은 노드가 많은 1MB 문서에 ops 200줄이 요청 91ms · 옆 요청(`/health`)의 최장 지연
37ms 이고, `taskpolicy -b` 로 느린 CPU 를 흉내 내면 192ms · 104ms 다. 다시 재는 법: `withRealApi` 로
연 앱에 **다른 프로세스**가 `/health` 를 20ms 마다 치게 두고, 문서를 `pages.schema` 에 직접 써 넣은
뒤(1MB 는 본문 한도를 넘는다) `PATCH .../ops` 한 번 동안 가장 긴 `/health` 응답 시간을 본다.

**COMMIT 답을 잃은 편집.** `PATCH .../ops`와 WS `patch`는 COMMIT 의 답을 잃으면(위 "에러 형식"의 503 판) 새 연결로 그
트랜잭션이 커밋됐는지 묻고 페이지의 머리를 읽는다 — **둘을 합쳐 1초 안에**다(결말을 묻고 남은 몫이 머리를 읽는 몫이다). 결말은
COMMIT 앞에 받아 둔 xid 의 `pg_xact_status`다(쓰기마다 왕복 하나가 는다). 결말이 안 났으면(끊긴 연결의 COMMIT 이 아직 돈다)
10ms 에서 두 배씩 40ms 까지 늘려 가며 다시 묻는다.

| 결말 | 답 | 방송 |
|---|---|---|
| 커밋됐다 | **원래 성공 응답**(`seq` · `revisionId` · `inverse`) | 그 revision 이 아직 페이지의 머리(`head_seq`)일 때만 — 머리가 더 나아갔으면 룸은 뒤의 `seq`에서 이것을 놓친 줄 이미 안다(늦게 온 옛 번호를 받는 쪽이 «다음 번호»로 얹으면 뒤 revision 이 빠진 화면이 최신이 된다) |
| 커밋 안 됐다(COMMIT 이 서버에 못 닿았다) | 봉투 있는 **500** «저장하지 못했습니다. … 다시 시도하세요» — 웹은 «커밋 전»으로 읽는다 | 없음 |
| 1초 안에 결말이 안 났다 | 503 «모름» 그대로 | 번호 프레임은 없음. **그 뒤 30초 안에 커밋되면 늦은 커밋의 신호**(아래 «늦게 커밋된 편집 · 게시 · 복원» — 편집 · 게시는 번호 없는 `page-stale`) |
| 커밋됐는데 번호를 모른다(머리를 1초 안에 못 읽었다 · 확인이 «모름»인 게시) | 503 «모름» 그대로 | 번호 프레임은 없음. **그 자리에서 늦은 커밋과 같은 신호**(`page-stale`) |
| 커밋됐고 **문서를 안 바꿨다**(마지막이 아닌 코멘트 삭제 · 바꿀 것 없는 재번호) | 503 «모름» 그대로 | 없음 — 알릴 revision 이 없다. 위 «번호를 모른다»와 가르는 것이 이것이다(둘 다 확인이 번호를 못 내지만, «revision 없음»은 안 낡고 «모름»은 낡았을 수 있다) |
| 결말을 묻지 못했다 | 503 «모름» 그대로 | 없음 |

1초를 넘긴 확인은 그 연결째 버린다 — 기다리기만 멈추면 그 연결이 응답 뒤에도 풀 칸을 쥐어, 되풀이되면 풀이 찬다
(`src/db/client.ts`의 `readWithin`). 다시 보낸 것을 알아보는 재생 키를 두지 않은 것은 편집을 내는 쪽이 다시 보내지 않기 때문이다 — 웹은 «모름»이면 페이지를
다시 읽고, MCP 는 재시도하지 않는다. 근거는 `src/services/lost-commit.ts`, 잰 값은 `test/edit-lost-commit.test.ts`.

**늦게 커밋된 편집 · 게시 · 복원.** 1초 안에 결말이 안 난 판은 응답 뒤에도 30초(`LOST_COMMIT_LATE_MS`)까지 서버가 지켜본다(앱마다 하나 — 한 연결 ·
한 질의로 묶어 묻는다). 커밋되면 그 쓰기의 **늦은 신호**를 낸다. 편집 · 게시는 룸 전체에 **번호 프레임이 아닌 `page-stale { projectId, pageId, seq? }`**를 보낸다 — **낸 사람의
연결도 받는다**(답을 잃은 탭이 다시 읽기보다 늦게 커밋된 편집을 모른 채 조용히 낡지 않게). 그 revision 의 `page-changed`는 **늦게 내지 않는다** — 그 사이 머리가 더
나아갔으면 받는 쪽이 옛 `seq`를 «다음 번호»로 얹어 뒤 revision 이 빠진 화면을 최신으로 둔다. **`seq`는 힌트다 — 그 쓰기가 남긴 revision 의 번호이고(번호를 모르는 쓰기 —
게시 — 는 안 싣는다) 받는 쪽의 비교에만 쓴다**: 이미 `seq` 이상의 판을 든 탭(신호보다 먼저 커밋 뒤의 판을 읽은 탭)은 경보를 안 세우고, 그 밖의 탭은 세운다. 번호를
얹는 데 쓰지 않는다. 받는 화면은 열린 페이지의 프레임이면 «다시 불러오기» 경보를 세우고 그
페이지만 다시 읽게 한다(그 다시 읽기가 실패하면 한 줄로 말하고 경보는 그대로 둔다). 편집 셋(`PATCH .../ops` · WS `patch` · `PUT .../schema`)과 코멘트 쓰기 셋(게시 ·
삭제 · 재번호)이 같은 길이다. **커밋이 1초 안에 확인됐는데 번호를 모르는 판**(머리를 한도 안에 못 읽음 · 확인이 «모름»인 게시)도 503 «모름» 그 자리에서 같은
`page-stale`을 낸다 — 같은 키로 다시 보내지 않는 클라이언트(MCP · CLI)의 게시가 남의 화면을 낡히지 않게. 웹의 같은 키 재전송이 재생으로 번호 프레임을 더하면 받는
쪽에 경보 하나가 남고 «다시 불러오기»가 같은 판을 읽어 푼다(대가 — 경보 하나 · `GET` 하나). 트리 쓰기는 번호가 `menu-changed`의 `rev`라 지금 번호를 읽어 그대로
늦게 낸다(아래 «트리 쓰기»). **복원은 `page-stale`을 쓰지 않는다** — 그 단추는 페이지 하나만 다시 읽어 메뉴 · 코멘트 · 테마를 함께 바꾸는 복원에는 거짓이다.
답을 잃은 복원이 늦게 커밋되면 **제때 커밋과 같은 꼬리를 그대로 늦게 낸다**(`src/routes/snapshots.ts`의 `announceRestore` — `restored` · `menu-changed` · 지운
페이지의 잠금 놓기 · 판 3 의 `theme-changed`). `restored`는 `seq`를 안 실어 늦어도 받는 쪽의 번호 이음이 안 틀어지고, `menu-changed` · `theme-changed`는 그
복원의 트랜잭션이 지은 번호를 실어 그 사이 다른 쓰기가 앞섰으면 받는 쪽이 번호로 넘긴다. 잰 값은 전부 `test/late-commit-stale.test.ts`다.

**편집 밖의 쓰기 넷도 같다** — `PUT .../schema` · 코멘트 삭제 · 재번호 · 복원(잰 값은 `test/lost-commit-writes.test.ts`). 방송은 앞의
셋이 그 revision 이 머리일 때만 · 복원의 `restored`는 커밋이면 늘 보낸다(`seq`를 싣지 않고 받는 쪽이 다시 읽게 하는 프레임이다).
문서를 안 바꾼 삭제 · 재번호는 커밋돼도 503 «모름» 그대로다(확인할 revision 이 없다 — 알릴 것도 없어 한도 안에 확인되든 지켜보기가 알아보든 `page-stale`이 안 간다). **게시는 커밋돼도 «모름»이다** — 웹이 같은 멱등 키로 다시 보내면 재생이 번호 프레임을 다시 보낸다(위 "멱등 키"). 그 «모름»에도
`page-stale`은 간다(위 «늦게 커밋된 편집 · 게시 · 복원»). 커밋 안 됐으면 게시도 봉투 500 이다.

**요청은 직렬화한다.** in-flight 요청은 항상 하나여야 한다 — 앞 요청의 `seq`를
받아야 다음 `baseSeq`가 정해지기 때문이다. 어기면 두 번째 요청이 409를 받는다.
409를 받으면 페이지를 재조회해 `headSeq`와 문서를 다시 맞춘다.

`GET .../revisions`의 항목은 아래 여덟 키를 담는다. `ops`·`inverse`는 저장된 그대로
실려 나온다 — 5단계의 스택 복원이 `inverse`만으로 성립해야 하기 때문이다.

```jsonc
[
  { "id": "…", "seq": 3, "actorType": "user", "actorId": "…", "actorLabel": "홍길동",
    "ops": [ /* … */ ], "inverse": [ /* … */ ], "createdAt": "2026-08-04T09:00:00.000Z" }
]
```

`mine=true`는 `actorType`이 `user`이고 `actorId`가 호출자인 revision만 고른다(생략하면
그 페이지의 이력 전체). `limit`은 1~200이고 기본값은 50이다 — 벗어나면 400이다.
**선언하지 않은 쿼리 키는 그 자체로 400이다**(본문 스키마와 같은 `z.strictObject` 관례).
`?_=1` 같은 캐시 버스터도 거부되므로 선언한 네 키(`mine` · `limit` · `beforeSeq` · `fields`) 외에는 아무것도 붙이지 않는다.

**`PUT .../schema`는 복구 경로가 아니다.** 이 서버가 아는 버전보다 높은 문서가 저장돼
있으면 `GET`·`PATCH .../ops`·`PUT .../schema` 세 경로가 전부 400이다(파이프라인이
**저장된** 문서를 마이그레이션에 태우기 때문에 PUT도 예외가 아니다). 파이프라인을
우회해 스키마를 덮어쓰는 쓰기 경로는 일부러 두지 않았다 — 그것을 되살리면 "모든
스키마 변경이 revision을 남긴다"가 다시 뚫린다.

**복구는 스냅샷 복원의 몫도 아니다.** 복원도 같은 파이프라인을
타므로 미지원 버전 문서를 되살리지 못하고, 오히려 **쓰기 전에 400으로 끊으며 어느 페이지가
어떤 버전인지 말한다**(아래 "복원"). 근거와 실측은 그 절에 있다.

### 실시간 (WebSocket)

`GET /api/projects/:projectId/ws` 하나다(설계서 「정방향 흐름」·「소프트 잠금」). **룸은 프로젝트 단위 하나**이고, 페이지 사건은
프레임에 `pageId`를 실어 받는 쪽이 거른다.

**인증은 REST와 같은 경로다(설계서 「권한 모델」).** 핸드셰이크가 같은 세션 쿠키를 읽고 같은
`projectGuard('viewer')`를 통과한다 — 로그인하지 않았거나 멤버가 아니면 101이 오지 않는다.
**뷰어도 붙는다**: 조회 전용 사용자도 남이 고친 화면을 봐야 한다.

**서버 → 클라이언트**

| `type` | 언제 | 실리는 것 |
|---|---|---|
| `joined` | 붙은 직후, **그 연결에게만** | `projectId` · `connectionId` · `userId` · `role` |
| `presence` | 누가 들어오거나 나갈 때, 룸 전체에 | `projectId` · `participants[{ connectionId, userId, userName }]` |
| `page-changed` | `applyEdit`이 성공했을 때 | `projectId` · `pageId` · `seq` · `ops` · `warnings` |
| `page-stale` | 답을 잃은 편집 · 게시의 COMMIT 이 확인 한도(1초)를 넘겨 **늦게** 커밋됐을 때 · 한도 안에 커밋이 확인됐는데 번호를 모를 때(게시), **낸 사람의 연결까지** 룸 전체에 | `projectId` · `pageId` · (있으면) `seq` — `seq`는 그 쓰기가 남긴 revision 의 번호 **힌트**(번호를 모르는 게시는 없다)이고 받는 쪽은 `seq <= headSeq`일 때 경보를 안 세우는 비교에만 쓴다 — 번호를 얹지 않는다. 받는 쪽은 그 페이지가 낡았다고만 안다(열린 페이지면 «다시 불러오기» 경보) |
| `restored` | 스냅샷 복원이 성공했을 때(답을 잃은 복원이 한도 뒤에 커밋되면 그때 — `menu-changed` · 잠금 놓기 · `theme-changed`와 함께 늦게), **낸 사람의 연결까지** 룸 전체에 | `projectId` · `snapshotId` · `safetySnapshotId` · (요청이 실어 왔으면) `clientRestoreId` |
| `theme-changed` | 테마 바인딩 저장 · 판 3 복원이 커밋됐을 때, **낸 사람의 연결까지** 룸 전체에 | `projectId` · `themeId` · `version` · `tokens` · `rev` — 받는 쪽은 자기가 든 `rev` 보다 크지 않으면 버린다 |
| `menu-changed` | 메뉴 · 페이지 트리를 바꾸는 쓰기가 커밋됐을 때(아래 «트리 쓰기»), **낸 사람의 연결까지** 룸 전체에 | `projectId` · `rev`(그 쓰기가 올린 메뉴 트리 판 번호) — 트리는 안 싣는다. 받는 쪽은 자기가 든 트리의 `rev` 보다 크면 `GET …/tree`로 다시 받는다 |
| `codes-changed` | 공통코드 표를 바꾸는 쓰기가 커밋됐을 때, **낸 연결을 빼고** 룸 전체에 | `projectId` — 본문은 안 싣는다. 받는 쪽은 `GET …/codes` 로 다시 읽고 캔버스를 다시 그린다 |
| `comments-changed` | 코멘트를 달고 · 고치고 · 지우는 쓰기가 커밋됐을 때, **낸 연결을 빼고** 룸 전체에(같은 멱등 키의 재생은 빼지 않는다 — 앞 요청이 답을 잃었으면 그 신호는 아무 연결에도 안 갔다) | `projectId` · `pageId` — 본문은 안 싣는다. 받는 쪽은 그 페이지의 목록을 열어 두었으면 `GET …/comments`로 다시 읽는다. 번호의 변화는 `page-changed`가 따로 나른다 · 재번호는 행을 안 바꿔 이것을 안 낸다 |
| `patch-ack` | `patch` 프레임이 성공했을 때, **낸 사람에게만** | `projectId` · `pageId` · `clientOpId` · `seq` · `revisionId` · `inverse` · `warnings` |
| `patch-error` | `patch` 프레임이 실패했을 때, **낸 사람에게만** | `projectId` · `pageId` · `clientOpId` · `status` · `code` · `message` · `issues` — **REST 에러 봉투와 같은 값이다** |
| `locks` | 잠금이 바뀌었을 때와 **누가 들어올 때**, 룸 전체에 | `projectId` · `locks[{ pageId, nodeId, userId, userName }]` |
| `lock-denied` | `lock` 프레임의 노드 가운데 받지 않은 것이 있을 때, **낸 사람에게만**(아래 «소프트 잠금») | `projectId` · `pageId` · `nodeIds`(받지 않은 것만) · (`lock`이 실어 왔으면) `lockId` |
| `membership-changed` | 그 사람의 역할이 바뀌었거나 멤버에서 빠졌을 때, **그 사람의 연결에만** | `projectId` — 역할 값은 싣지 않는다. 받는 쪽은 `GET /api/projects/:projectId`를 다시 읽는다(빠졌으면 404). 잠금을 쥘 수 없게 된 변경이면 서버가 그 연결의 잠금을 놓는다 — 이 프레임으로 연결을 닫지는 않는다(`src/ws/notify.ts`의 `notifyMembershipChanged`) |
| `pong` | `ping`에 대한 답 | — |

**클라이언트 → 서버**

| `type` | 무엇 | 실어 보내는 것 | 최소 역할 |
|---|---|---|---|
| `ping` | 하트비트 | — | viewer |
| `patch` | 편집 하나(설계서 「정방향 흐름」) | `pageId` · `baseSeq` · `ops` · `clientOpId`(**필수**) | editor |
| `lock` | 이 연결의 잠금을 **이 노드 집합으로** 한다(설계서 「소프트 잠금」 — 고른 서브트리마다 하나). **같은 집합을 다시 보내는 것이 하트비트다** · 빈 집합은 `unlock`과 같다 | `pageId` · `nodeIds`(최대 200 — `MAX_OPS_PER_EDIT`) 또는 `nodeId`(하나 — `[nodeId]`로 읽는다 · 둘 다 싣거나 둘 다 없으면 규격 위반 · 같은 id 를 두 번 실으면 한 번 쥔다) · (선택) `lockId` | editor |
| `unlock` | 잡고 있는 것을 전부 놓는다 | — | editor |

**규격을 어긴 프레임은 연결을 닫는다**(`4400`). 잠금 프레임도 같다 — 하트비트 하나가 규격을
어기면 **편집 채널까지 함께 끊긴다.** 다시 붙으면 서버가 살아 있는 잠금 전부를 흘리므로
배지는 스스로 되찾아진다.

**`patch`의 `clientOpId`가 필수인 것은 ack가 프레임이기 때문이다** — REST에서는 응답이 요청과
짝지어져 오지만 여기서는 이 값 말고 짝지을 것이 없다.

**`page-changed`는 문서 전체가 아니라 `ops`를 싣는다.** 받는 쪽에 아직 보내지 않은 낙관적
편집이 있을 수 있고, 서버 문서로 갈아 끼우면 그것이 화면에서 사라진다. `seq`가 받는 쪽의
새 `headSeq`이고, 그 값이 다음 편집의 `baseSeq`가 된다.

**자기 편집은 자기에게 돌아오지 않는다 — 헤더로 가른다.** 편집 요청에
`x-wb-connection-id: <joined의 connectionId>`를 실으면 그 연결만 브로드캐스트에서 빠진다.
안 실어도 동작한다 — 그때는 자기 편집이 한 번 더 오고, 그 프레임이 HTTP 응답보다 먼저
도착할 수 있다.

**복원은 이 헤더를 안 본다 — 낸 사람도 `restored`를 받는다**(`src/ws/notify.ts`의 `notifyRestored`). 복원의 답을 잃은
탭에게는 그 신호만이 서버가 복원했다는 것을 알린다(커밋이 그 탭의 다시 읽기보다 늦을 수 있다). 낸 탭은 답의
`safetySnapshot.id`와 같은 `safetySnapshotId`로 자기 복원을 알아본다. 답을 기다리는 동안 온 신호를 알아보려면 복원 요청에
`x-wb-restore-id: <탭이 지은 id>`(`[A-Za-z0-9_-]{1,64}` — 벗어나면 안 실은 것으로 본다)를 싣는다 — 그 값이 프레임의
`clientRestoreId`로 되돌아온다. 룸의 모두에게 보이는 값이라 넘기는 판정에는 `safetySnapshotId`만 쓴다.

**빠지는 것은 그 요청과 같은 세션의 연결뿐이다**(`src/ws/broadcast.ts`의 `sentBy`). 남의 연결
id 를 실으면 **아무도 안 빠진다.** 쿠키 없이 토큰만 든 요청도 아무도 안 뺀다 — WS 는 쿠키로만 열리므로 그
요청을 낸 연결이 없다(같은 사람의 연결을 빼면 에이전트의 편집을 그 사람의 브라우저가 못 받는다). 연결 id 는 무작위다
(`wsc_<uuid>` — `src/ws/connection-id.ts`) — 형식에 기대지 마라. id 만 견주고 id 가 카운터면,
웹이 게시를 다시 보낼 때 싣는 첫 보내기의 id 가 api 재기동 뒤 **남의 새 연결**의 id 가 되어 그 사람이
방송을 못 받는다. 세션까지 견줘도 id 가 카운터면 재기동 뒤 **같은 사람의 새 연결**이 옛 id 를 받아, 옛 셸이
낸 게시의 방송에서 새 셸이 빠진다. id 는 `presence`로 룸의 모두에게 보이므로 무작위여도 id 만 견주면 위조로
남을 뺄 수 있다 — 그래서 **무작위 id 와 세션 대조 둘 다**다.

**연결 도중 권한이 사라지면 그 연결이 닫힌다**(코드 `4403`). 확인 지점은 둘이다: 클라이언트가
프레임을 보낼 때, 그리고 서버가 브로드캐스트를 흘릴 때. **로그아웃은 확인을 기다리지 않는다** — 그 세션의 연결을
그 자리에서 닫고 잠금을 놓는다(`src/ws/notify.ts`의 `closeSessionConnections`). **로그아웃 · 프레임을
받을 때 · 방송을 흘릴 때의 회수는 모두 그 연결에 도는 편집이 있으면 소켓을 그 답(`patch-error` 401 · 404) 뒤에 닫는다** — 잠금은
곧바로 놓고 룸에서도 곧바로 빼 방송이 안 간다(`src/ws/rooms.ts`의 `closeWhenIdle`). 읽을 수 없는 프레임은 `4400`이다.

**트리 쓰기는 `menu-changed`를 낸다.** 메뉴의 만들기 · 이름 · 자리 · 삭제(본문 없는 삭제 · 연쇄 삭제), 페이지의 만들기 · 가져오기 ·
트리에 보이는 칸(제목 · 소속 메뉴 · 순서)의 수정 · 삭제, 스냅샷 복원이 커밋마다 하나씩 낸다. 설명만 바꾼 페이지 수정 · 거절된 쓰기는 안 낸다.
쓰기 목록은 `test/menu-broadcast-census.test.ts`가 소스에서 센다(`menu_nodes` · `pages`에 쓰는 함수와 그 호출 자리).

- **번호(`rev`)는 프로젝트마다 하나이고 커밋 차례로 오른다**(`project_menu_revs` — `src/db/migrations/0020-project-menu-revs.ts`). 트리
  응답(`GET …/tree`)도 같은 번호를 싣고, 번호와 행을 문장 하나로 읽어 한 시점이다. 받는 쪽은 그 번호로 겹친 조회의 낡은 답을
  버리고(작은 번호의 답) 이미 받은 판의 신호를 넘긴다. 방송은 연결마다 자격을 본 뒤 보내 두 쓰기의 프레임이 한 연결에 거꾸로 닿을 수
  있다 — 차례가 아니라 번호로 판정한다.
- **낸 연결도 받고, 연결 id 를 싣지 않는다**(`restored`와 같은 판정 — `src/ws/notify.ts`의 `notifyMenuChanged`). 쓰기의 답을 잃은 탭은 이
  신호로 트리가 낡았다는 것을 안다. 제 쓰기의 신호는 번호로 알아보고 넘긴다 — 요청이 실은 연결 id 는 흉내 낼 수 있어 넘기는 판정에 안 쓴다.
- 끊긴 동안의 신호는 다시 오지 않는다 — 다시 붙으면 트리를 한 번 다시 받는다.
- **COMMIT 답을 잃은 트리 쓰기도 커밋됐으면 낸다**(`src/services/tree-write.ts`의 `runTreeTransaction` — 복원과 같은 확인 길). 새 연결로
  커밋을 확인했으면 **답을 안 잃은 판과 같은 성공으로 답하고** 그때 읽은 지금 번호로 낸다. 커밋 안 됐으면 봉투 있는 500 «반영되지
  않았습니다»이고 안 낸다. 한도 안에 결말을 모르면 503 «저장됐는지 확인하지 못했습니다»이고, 그 뒤 30초 안에 커밋되면 그때 읽은 번호로 늦게 낸다
  (위 «늦게 커밋된 편집 · 게시 · 복원»).

**하트비트는 앱 수준이다.** 브라우저 `WebSocket`은 프로토콜 ping을 보낼 수 없으므로, 연결이
살아 있는지 재려면 `{"type":"ping"}`을 보내고 `pong`을 기다린다. **재연결도 클라이언트
몫이다** — 브라우저 `WebSocket`은 스스로 다시 붙지 않는다.

#### 소프트 잠금

노드를 고르면 **그 서브트리**에 잠금이 걸린다(설계서 「소프트 잠금」) — 여럿을 고르면 고른 서브트리마다 하나다. `lock` 프레임은
«이 연결의 잠금을 이 노드 집합으로»다: 서버는 **집합의 노드 전부**의 겹침을 판정하고(이미 쥔 노드도 — 같은 집합을 다시 보내는
하트비트도), 막힌 것을 뺀 나머지를 쥐고, 집합에서 빠진 노드는 놓는다. 이미 쥔 노드를 다시 판정하는 것은 쥔 뒤에 복원이 문서를 갈아
끼워 두 사람의 잠금을 조상/자손으로 만들 수 있기 때문이다 — 그때 먼저 하트비트를 보낸 쪽이 겹친 노드를 거절받는다. 바뀌었으면 룸 전체에 `locks` 목록을 흘리고(**낸 사람도 받는다** — 쥔 노드마다 한
줄), 받는 쪽은 자기가 연 페이지의 것만 걸러 배지를 그리고 선택을 막는다. 자기 집합 안의 조상과 자손은 견주지 않는다(같은 사람이다).

**서버가 획득을 거절한다**(`src/ws/lock.ts`). 집합의 노드의 자리(또는 겹치는 서브트리 — 조상이든
자손이든)를 **다른 사람**이 쥐고 있으면 그 노드를 받지 않고 **낸 연결에만** `lock-denied`로 그 노드들을 답한다 — **나머지는 쥔다.** 판정은 화면이 선택을 막는 것과 같은 함수다(`@wirebound/schema`의
`selectionConflicts` — 집합 전부를 문서 한 번 훑기로 판정한다). **같은 사람의 다른 탭은 막지 않는다**(잠금 소유자는 사람이다). 자격을 보는 사이 그
사람의 멤버십이 잠금을 쥘 수 없게(viewer · 제거) 바뀌었거나 **서버가 DB 오류(풀 대기 초과 · 연결 잃음)로 판정까지 못 갔으면**
그 프레임의 노드 **전부**를 `lock-denied`로 답하고 그 연결이 쥔 것을 다 놓는다(그 `lock`이 그 연결의 마지막 `lock`·`unlock`일 때 — 뒤
프레임이 있으면 그것이 답한다). 그래서 `lock`의 답은 둘이다 — 선 것은
`locks` 목록, 안 선 것은 `lock-denied`. **한 연결의 `lock`은 한 번에 하나씩 처리한다** — 처리 중에 온 것은 마지막 것만 남고 밀려난
것은 답이 없다(마지막 `lock`이 답을 받는다). `lock`에 `lockId`(음 아닌 정수 — 선택)를 실으면 거절이 그것을 되돌려준다
— 화면은 마지막으로 보낸 `lock`의 거절만 받는다. **`lockId`를 안 싣는 클라이언트는 거절을 자리로 짝지을 수밖에 없는데, 그것은
틀린다** — 같은 자리를 다시 보낸 뒤에 앞 `lock`의 거절이 닿고 뒤 `lock`은 서는 순서가 난다(남이 그 사이 놓았다 — [api] 쥔 사람이
놓는 사이 같은 자리를 두 번 보낸 150회에 50–59회). 그런 클라이언트는 거절 뒤에 오는 `locks` 목록으로 판정한다. **편집과 획득은 페이지 행에 줄 선다**(`src/lock/check.ts`) —
획득은 편집(그리고 코멘트 게시 · 복원처럼 그 행을 `FOR UPDATE`로 쥐는 쓰기)이 끝날 때까지 기다린다. 그래서 판정을 지난
편집이 방금 선 잠금 아래로 커밋되지 않는다. **그 기다림은 2초까지다**(`src/ws/lock.ts`의 `LOCK_ROW_WAIT_MS` — 값의 근거가 거기 있다) —
넘으면 `lock-denied`다. 한 페이지에서 여럿이 함께 고르는 동안 행이 오래 쥐이면 고르는 연결마다 DB 연결을 하나씩 쥐고 기다려 서버
전체가 503 이 되기 때문이다(편집 자신은 한도 없이 기다린다). **`unlock`은 DB 오류로 끝내지 못해도 놓는다.** TTL 로 걷힌 잠금은 그 방에 `locks`로
알린다(스위퍼 주기는 `src/lock/store.ts`의 `LOCK_SWEEP_MS`).

| 규칙 | 값 |
|---|---|
| TTL | **30초** — 집합째다. 편집이 나갈 때마다 갱신된다(같은 집합의 `lock` 프레임을 다시 보내는 것이 하트비트다) |
| 연결이 끊기면 | **집합 전부가 즉시 해제된다.** 클라이언트가 할 일이 없다 |
| 연결 하나가 드는 잠금 | **한 페이지의 노드 집합**(최대 200). 새 `lock`이 집합을 통째로 갈아 끼운다 — 놓는 프레임을 빠뜨린 클라이언트도 잠금을 쌓지 못한다 |
| `locks` 목록 | **프로젝트의 살아 있는 잠금 전부**다(증분이 아니다). 다음 프레임이 언제나 앞의 것을 고친다 |
| 저장소 | 서버 **인메모리**. 프로세스가 죽으면 함께 사라진다 |

**서버는 편집을 받을 때 잠금을 재확인한다(2차 방어).** 남의 잠긴 서브트리를 건드리는 편집은
**`locked`(423)** 로 거절된다 — `PATCH .../ops`·`PUT .../schema`·`patch` 프레임 셋 다 같다. 편집이 건드리는 자리는 **연산마다 그 연산이 선 문서의 좌표로** 잰다 — 잠긴 노드의 자리를 연산마다 따라가며(앞 연산이 넣거나 뺀 만큼 · `move` 의 `path` 는 `from` 을 뺀 뒤) 견주고, 배열 번호는 적용이 읽는 대로 읽는다(`01` · `+1` 도 `1`). 적용이 실패하는 연산부터는 재지 않는다 — 그 앞에서(또는 그 연산 자신이) 잠긴 자리에 닿지 않았으면 묶음째 `patch-failed`(409)로 거절된다. 상태 목록(`/viewStates/…`)은 노드 밖이라 어떤 노드 잠금과도 겹치지 않는다 — 같은 묶음 안의 노드 연산(상태 삭제가 지우거나 고치는 노드 등)은 그대로 잰다. 보임이 가리키는 상태를 목록에서만 빼는 편집은 잠금이 아니라 6단계가 422 로 거절한다(위 «편집이 목록 밖 상태를 가리키는 노드 보임»). 판정은 `@wirebound/schema` 의 `lockConflictOfOps` 하나이고 웹이 편집을 미리 묻는 자리(끌어 놓기 · 컴포넌트 목록의 «넣기» 단추 · 되돌리기 · 다시 실행 · 붙이기 · 복제 · 여럿을 고른 판의 지우기 · 잘라내기 · 일괄 속성 · 고른 것이 바뀌어 내려가는 칸의 초안)도 같은 함수다.

> **왜 409가 아닌가 — 이것이 계약이다.**
>
> 409는 *"문서가 내 밑에서
> 움직였다"*는 뜻이고 그 대응은 **재조회 후 재시도**인데, 잠금 충돌은 **재조회해도 안 풀린다**
> (문서가 아니라 사람이 막고 있다). 두 코드를 접으면 클라이언트가 재시도 루프를 돌고,
> 그 사이 잠금이 풀리면 **사용자가 자기가 막힌 줄 모른 채 남의 구역을 편집한 것**이 된다.
>
> **423을 받은 클라이언트가 할 일은 기다렸다 다시 하거나 포기하는 것이다.** 자동 재시도를
> 짜지 마라.

**잠금을 걸지 않고 편집해도 된다**(설계서 「LLM 편집 경로」의 에이전트가 그 길이다). 다만 **남의 잠금에는
막힌다** — 2차 방어는 접속 방식에 따라 갈리지 않는다. 소유자 판정은 **사람 단위**이므로 같은
사용자의 다른 연결이 잡은 잠금에는 막히지 않는다.

**코멘트·복원·가져오기는 잠금을 보지 않는다.** 판정과 근거는
`test/lock-census.test.ts`의 표에 한 줄씩 적혀 있다.

## DB 계층

- `src/db/types.ts` — Kysely `Database` 스키마 인터페이스. 새 테이블은 여기에 추가한다.
- `src/db/client.ts` — `createPool`·`createDb`. 풀의 생명주기는 호출자가 소유한다
  (`main.ts`가 운영에서, 테스트 하네스가 테스트에서 각각 정확히 한 번 닫는다).
- `src/tenant.ts` — 조직의 표에 닿는 길(`Tenant.run`). 요청에서는 `request.tenant` 다.
- `src/system.ts` — 조직을 가로지르는 트랜잭션. 관리자의 사용자 · 기록과 `reset-password` 만 쓴다.
- `src/db/tx.ts` — `withTransaction`. 중첩 트랜잭션 처리와 그 한계(JSDoc 참고).
- `src/db/migrations/` — 정적 마이그레이션 레지스트리. `index.ts`가 각 마이그레이션
  파일을 static import로 모은다(동적 `import()` 기반 `FileMigrationProvider`를
  쓰지 않는 이유는 `index.ts`의 주석 참고).
- `src/db/migrate.ts` — `migrate`/`migrate:down` CLI이자 `migrateAll`(core 까지) · `migrateToLatest` export.
- `src/db/reset-password.ts` — `reset-password` CLI. 서버와 같은 규칙 · 해시 · 세션 삭제를 부른다.

## 계층 규칙

- `repos/`는 SQL만 안다 — HTTP·zod를 모른다. `services/`는 SQL을 직접 쓰지 않고
  HTTP도 모른다 — 순수 도메인 함수(`menu-tree.ts`)와 여러 repo를 조율하는 로직
  (`edit-pipeline.ts`)이 여기 산다. `routes/`는 HTTP·zod만 다루고 SQL을 직접
  쓰지 않는다. API가 주고받는 키는 camelCase, DB 컬럼은 snake_case이고, 그 변환은
  항상 `repos/`가 전담한다.
- **조직의 표(`db/types.ts` 의 `org_id` 가 있는 표)는 `request.tenant.run` 이 준 트랜잭션으로만 읽고 쓴다.** 앱의 풀(`app.db`)은 로그인과
  계정의 표만 안다 — 조직의 함수에 넘기면 타입 검사에서 걸리고, 앱 전용 DB 로그인에서는 권한 오류다(`test/app-login.test.ts` 가 모든
  라우트를 그 로그인으로 부른다). `run` 안에서 DB 가 아닌 일을 기다리거나 다른 `run` 을 부르지 않는다. 한 핸들러의 읽기는 `run` 하나로 묶는다.
  넣는 줄에는 `org_id: currentOrg` 를 적는다.
- 역할(`owner`/`editor`/`viewer`)을 비교하는 코드는 `auth/roles.ts`의
  `roleAtLeast` 하나뿐이다. 다른 곳에서 역할 순위를 다시 비교하지 않는다.
- 프로젝트 하위 라우트는 전부 `auth/roles.ts`의 `projectGuard(minRole)`
  preHandler로 권한을 판정한다(404/403 규칙 포함) — 라우트 파일 자체는 역할을
  비교하지 않는다.
- **페이지 잠금에 서는 쓰기는 커밋 전에 권한과 자격을 한 번 더 본다**(`auth/roles.ts`의
  `recheckProjectRole` · WS 는 같은 몸통 `recheckAtCommit`). 가드는 잠금 **밖**에서
  한 번 돌므로, 재확인이 없으면 잠금을 기다리는 동안 강등·제외된 사람이나 로그아웃·폐기된 세션·토큰의 쓰기가 그 사람 이름으로 커밋된다.
  재확인은 잠금을 잡은 뒤 같은 트랜잭션 안에서 요청의 세션·토큰 행을 `FOR KEY SHARE`로 보고(죽었으면 401 — 가드가 로그인하지
  않은 요청에 내는 값), 가드와 같은 술어·입력으로 멤버 행을 `FOR SHARE`로 잡는다(동시 역할 변경 · 재확인 뒤의 로그아웃이 그
  커밋을 기다린다 — 잠금을 기다리는 동안의 로그아웃은 안 기다린다). **실패 갈래도 같은 재확인을 지난다** — 423(잠금을 쥔 멤버의 이름) · 409(머리 번호 · 지금 테마 · 이미 멤버 · 같은 태그 · 하위가 있다 · 스냅샷을 뜨는 동안 프로젝트가 바뀌었다) · 422 · «대상이 사라졌다» 404 · «새 부모가 자기 자손이다» 400(코멘트 · 페이지 · 메뉴 · 모듈 · 프로젝트 · 가져오기) · 복원의 열한 갈래가 재확인 앞에서 나가면, 기다리는 사이 빠지거나 내려간 사람이 그 프로젝트 안의 사실을 받는다. 지금은 처음부터 그 자리였던 사람의 가드 응답(404 · 403 · 401)과 상태 · 본문 · 헤더가 같다(`test/n41-failure-recheck.test.ts` · `test/restore-404-code.test.ts`). **트랜잭션 앞에서 나가는 실패(읽기 한 번 사이 — `PUT …/theme` 의 앞선 409 · 가드 뒤 첫 읽기가 «없다»인 갈래)는 이 범위 밖이다** — 기다림이 없어 가드 뒤 곧바로 읽어 내주는 읽기 라우트와 같은 폭이다. **어느 라우트가 대상인지는
  `test/guard-in-lock.test.ts`의 표와 «분모» 절이 소유한다** — **등록된** 쓰기 라우트(Fastify 의
  `onRoute` 값 — 소스 글자가 아니다)와 WS 프레임 종류를 «페이지 잠금에 선다 / 안 선다» 둘로
  빠짐없이 가른다. 안 서는 쓰기도 **다른 잠금**(복원의 프로젝트 잠금 · 자기 행의 행 잠금)에는
  설 수 있다 — 그 틈은 열려 있다.
- **프로젝트를 통째로 다루는 트랜잭션은 프로젝트 행을 먼저 잠근다**(`repos/projects.ts`의
  `lockProjectRow` — 복원과 프로젝트 삭제). 그다음이 페이지다. 한쪽이 페이지를 먼저 잡으면 둘이
  서로를 기다린다 — `test/guard-in-lock.test.ts`의 «잠금 순서» 절이 잰다.
- **그 밖의 프로젝트 쓰기는 프로젝트 행을 `KEY SHARE`로 먼저 잡는다**(`repos/projects.ts`의
  `lockProjectShared` — 코멘트 수정 · FK 삽입 넷). 순서는 «프로젝트 행 →
  자기 행 → 멤버 행(재확인)»이다 — 자기 행부터 잡으면 재확인이 프로젝트 삭제의 CASCADE 와 고리가 된다.
- **프로젝트 행을 안 잡고 «자기 행 → 재확인»으로 가는 쓰기는 프로젝트 삭제가 그 표의 행을 CASCADE 전에 먼저 잡는다** —
  메뉴 제목 쓰기(`lockProjectMenuNodes`) · 모듈 이름 바꾸기 · 삭제(`lockProjectModules`), 둘 다 owner 행 · 재확인 앞이다(`routes/projects.ts`의
  삭제 주석). 안 잡으면 삭제의 CASCADE 가 멤버 행을 쥔 채 그 행에 서서 재확인과 고리가 된다(한쪽 500). 재확인을 쓰기
  **앞**으로 옮기는 것으로는 못 닫는다 — CASCADE 가 표를 지우는 순서(FK 트리거 이름 순)에 기대게 된다. 이 모양의 쓰기를 새로
  세우면 여기에 더한다.
- **멤버 역할 변경 · 제거는 «자격 행 → owner 행 → 멤버 행» 순으로 잡는다**(`repos/members.ts`의 `OwnerRecheck`). 요청한
  사람의 **자격**(세션 · 토큰 행 `KEY SHARE`)은 첫 잠금이고 — 제거는 빠지는 사람의 토큰 행과 요청의 토큰을 한 문장으로 id 순
  잡는다(`repos/api-tokens.ts`의 `lockMemberTokens`) — **역할**은 owner 행을 잡은 뒤 · 쓰기 전에 다시 본다. 자격을 owner 행
  뒤에 보면 토큰으로 낸 멤버 쓰기가 그 토큰의 주인을 빼는 제거 · 프로젝트 삭제(둘 다 토큰 행을 owner 행 앞에서 잡는다)와
  고리가 된다(한쪽 500). 역할을 owner 행 뒤에 보는 까닭: 다른 owner 가 요청한 사람을 내리는 쓰기가 먼저 owner 행을 쥐었으면
  요청은 그 뒤에 서고, 그때 요청한 사람은 이미 owner 가 아니다 — 403(빠졌으면 404). 쓰기 **뒤에** 보지 않는 까닭: owner 가
  자기를 내리거나 빼는 정당한 요청이 자기 쓰기에 막힌다. 쓰기 전이어도 판정은 최종이다 — 요청한 사람이 owner 면 그 행을
  이미 쥐었다.

## 이 서버가 만들지 않은 것

아래는 의도적으로 빠져 있다.

- **서버 리베이스**: `baseSeq`가 어긋나면 서버가 리베이스를 시도하지 않고 곧바로 409를 낸다
  (위 "편집 파이프라인"). 리베이스는 클라이언트가 한다(설계서 「정방향 흐름」).
- **API 토큰의 만료·회전**: 설계서 「권한 모델」에 그 줄이 없어 근거 없이 정하지 않았다(위 "API 토큰").

## 명령 요약

**이 서버의 것만 든다.** 저장소를 세우는 명령(컨테이너 띄우기·`pnpm install`·
`pnpm build`)과 게이트 넷(`pnpm test`·`typecheck`·`build`·`test:build`)은 최상위
[`README.md`](../../README.md)에 있다 — **두 벌로 적지 않는다.**

```bash
pnpm --filter @wirebound/api dev                   # 개발 서버 (tsx watch)
pnpm --filter @wirebound/api start                 # 개발 서버 없이 한 번 띄운다
pnpm --filter @wirebound/api migrate               # 마이그레이션 최신화
pnpm --filter @wirebound/api migrate:down          # 마이그레이션 하나 내리기(0040 부터는 내릴 수 없다)
pnpm --filter @wirebound/api reset-password <이메일>  # 비밀번호 바꾸기(터미널에서 숨겨 묻는다)
pnpm --filter @wirebound/api unlock-login <이메일>    # 로그인 막힘 풀기(떠 있는 api 에 보낸다 · --address <주소>)
pnpm --filter @wirebound/api admin grant <이메일>     # 인스턴스 관리자 주기(revoke · list — 위 «인스턴스 관리자»)
pnpm vitest run --project api                      # api 테스트만 실행 (컨테이너 필요)
```

에디터(`pnpm --filter @wirebound/web dev`)는 `/api`를 이 서버로 프록시하므로 **함께
띄운다** — 프록시 대상은 `apps/api/.env`의 `PORT`를 따라간다(docs/guides/development.md 「띄우기」 절).

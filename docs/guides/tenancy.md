# 조직과 데이터

한 DB 에 여러 조직의 데이터를 두고 서로 보이지 않게 하는 규칙이다. 표나 질의, 마이그레이션을 더할 때 읽는다. 지금 조직은 기본 조직 하나다(`apps/api/src/tenant.ts` 의 `DEFAULT_ORG_ID`).

## 막는 것이 셋이다

| 막는 것 | 어디서 | 빠뜨리면 |
| --- | --- | --- |
| 행 수준 보안(RLS) | 조직의 표마다 정책 `tenant_isolation` | `apps/api/test/isolation.test.ts` 가 정책 없는 표를 찾는다 |
| 복합 외래 키 `(org_id, 부모)` | 마이그레이션 | 외래 키 검사는 정책을 거치지 않아 다른 조직의 부모를 가리킬 수 있다 |
| 앱 로그인의 권한 | `grantAppLogin`(`apps/api/src/db/migrate.ts`) | `Tenant.run` 밖의 조직 질의가 권한 오류로 드러난다 |

DB 모드가 `single` 이면 앱의 로그인을 나누지 못한다. 정책과 외래 키는 그대로 걸린다.

## 조직의 것과 아닌 것

- **업로드한 테마, 시스템 테마, 개인 모듈, 개인 이미지도 조직의 것이다.** 한 사람이 두 조직에 있으면 개인 모듈과 이미지는 조직마다 다르다. 같은 이미지도 조직마다 따로 둔다.
- 시스템 테마는 조직마다 한 벌이다. 서버가 뜰 때 기본 조직에 넣는다(`apps/api/src/services/system-themes.ts`). **조직을 만드는 코드가 생기면 그 조직에도 `seedSystemThemes` 를 부른다.** 없으면 새 프로젝트가 테마 없이 선다.
- 계정, 로그인, 초대, 비밀번호 재설정, 관리자 기록은 서버의 것이다. `org_id` 가 없다.

## 조직의 표를 더할 때

1. `org_id uuid not null` 을 둔다. 기본값을 주지 않는다. 빠뜨린 쓰기가 말없이 한 조직으로 간다.
2. 고유 제약과 인덱스를 `org_id` 로 시작한다. ID 하나짜리 기본 키만 예외다.
3. 다른 표가 가리킬 것이면 `unique (org_id, id)` 를 둔다. 조직의 표를 가리키는 외래 키는 `(org_id, 부모)` 로 건다. `users` 는 `id` 로 가리킨다.
4. 마이그레이션 끝에서 `select core.enable_tenant_rls('public.<표>')` 를 부른다. 권한도 이것이 준다.
5. `apps/api/src/db/types.ts` 의 표에 `OrgOwned` 를 붙인다.
6. `apps/api/test/isolation.test.ts` 의 `rowsOf` 에 줄을 더한다. 조직이 없는 표면 `NO_ORG` 와 `grantAppLogin` 에 더한다.

## 외래 키를 다시 만들 때

**연쇄 삭제는 외래 키가 만들어진 차례로 돈다.** 하나만 떼었다 다시 만들면 그것이 맨 뒤로 간다. 메뉴와 페이지 사이에 `RESTRICT` 가 있어 차례가 바뀌면 삭제할 때 걸리는 자리가 달라질 수 있다. 같은 부모를 가리키는 것을 모두 떼고 처음의 차례로 다시 만든다. `apps/api/test/delete-cascade.test.ts` 가 0.2.0 의 스키마와 비교한다.

## 저장된 줄을 고치는 마이그레이션

**`@sillplate/db` 의 `withAllOrgs(db, work)` 안에서 읽고 고친다.** 질의는 `work` 가 받은 `db` 로 한다. 표의 주인도 정책을 받는다. 없이 부르면 `single` 모드에서 `update` 가 오류 없이 0줄을 고치고 마이그레이션은 성공으로 끝난다. 슈퍼유저로 도는 시험은 이것을 못 본다. 스키마를 바꾸는 문장은 밖에 둔다.

## 질의할 때

- 조직의 데이터는 `request.tenant.run` 안에서만 읽고 쓴다. 넣는 줄에는 `org_id: currentOrg` 를 적는다.
- 「있으면 넘어가기」 는 대상 없는 `onConflict((oc) => oc.doNothing())` 로 쓴다. 제약의 열이 바뀌어도 이전 버전의 서버가 돈다.
- 조직을 가로지르는 `app.system` 은 `apps/api/src/system.ts` 의 머리말이 정한 셋에만 쓴다.

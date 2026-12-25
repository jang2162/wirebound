# 0.1.2 의 표본

`dump.sql` 은 0.1.2 의 서버(마이그레이션 0039 까지)에 `scripts/core-loop.mjs --keep` 을 두 번 돌린 DB 다. 지어낸 데이터뿐이다. 관리자는 `me@example.com`, 비밀번호는 `password1234` 다. `sample.wbtheme` 은 `packages/theme-kit/test/fixtures/sample-theme` 를 빌드한 것이고 그 스크립트가 올린다.

새 버전의 마이그레이션이 이 DB 를 잃는 것 없이 올리는지 볼 때 쓴다(`apps/api/test/upgrade.test.ts`). 옛 스키마의 기록이라 고치지 않는다.

```bash
pg_dump --no-owner --no-privileges --inserts --schema=public <DB> | grep -vE '^\\(un)?restrict|^CREATE SCHEMA public|^COMMENT ON SCHEMA|^--|^$' > dump.sql
```

# npm 에 내기

`@wirebound/*` 패키지는 GitHub Actions 의 `.github/workflows/publish.yml` 이 **npm Trusted Publishing(OIDC)** 으로 낸다 — 저장소에 npm 토큰 비밀이 없다.
워크플로는 `private` 가 아닌 워크스페이스 패키지 가운데 **레지스트리에 아직 없는 판만** 골라, 의존 먼저 `pnpm pack` 하고 `npm publish <tarball>` 로 낸다
(이미 있는 판은 «건너뜀» 으로 로그에 적는다). **실제로 내는 것은 `v*` 태그 push 하나다** — 수동 실행과 PR 은 늘 dry-run 이다. 고르기 · pack · 내기는 `scripts/release/publish.mjs` 가 하고, 로컬에서도 같은 스크립트로 잴 수 있다
(아래 「로컬에서 미리 보기」).

이 문서는 사람이 할 일을 적는다 — npmjs.com 의 설정과 릴리스 절차.

## 처음 한 번 — 패키지마다 Trusted Publisher 를 건다

npmjs.com 에서 패키지마다 **Settings → Trusted publishing** 에 아래 값을 넣는다. 값은 글자 그대로 넣는다(대소문자를 가린다 · npm 은 저장할 때 값을
확인하지 않고 내는 순간에야 틀린 것을 알린다).

| 칸 | 값 |
| --- | --- |
| Publisher | GitHub Actions |
| Organization or user | `jang2162` |
| Repository | `wirebound` |
| Workflow filename | `publish.yml`(경로 없이 파일 이름만) |
| Environment name | 비운다 — 워크플로가 GitHub environment 를 안 쓴다 |
| Allowed actions | **`npm publish` 를 허용한다** — 이 워크플로는 `npm publish` 로 낸다 |

걸 패키지 8 개:

| 패키지 | 설정 화면 |
| --- | --- |
| `@wirebound/schema` | https://www.npmjs.com/package/@wirebound/schema/access |
| `@wirebound/theme-sdk` | https://www.npmjs.com/package/@wirebound/theme-sdk/access |
| `@wirebound/themes` | https://www.npmjs.com/package/@wirebound/themes/access |
| `@wirebound/renderer` | https://www.npmjs.com/package/@wirebound/renderer/access |
| `@wirebound/cli` | https://www.npmjs.com/package/@wirebound/cli/access |
| `@wirebound/mcp` | https://www.npmjs.com/package/@wirebound/mcp/access |
| `@wirebound/theme-gallery` | https://www.npmjs.com/package/@wirebound/theme-gallery/access |
| `@wirebound/theme-kit` | https://www.npmjs.com/package/@wirebound/theme-kit/access |

화면 대신 npm CLI(11.15.0 이상 · 계정에 2FA 가 켜져 있어야 하고 첫 요청에서 OTP 를 묻는다)로도 건다:

```bash
for p in schema theme-sdk themes renderer cli mcp theme-gallery theme-kit; do
  npm trust github "@wirebound/$p" --file publish.yml --repo jang2162/wirebound --allow-publish -y
done
npm trust list @wirebound/schema   # 걸렸는지 본다
```

**새로 건 설정은 2 일 안에 한 번 성공적으로 내야 산다** — 그 안에 성공한 publish 가 없으면 설정이 만료되어 고칠 수도 없고, 지우고 다시 걸어야
한다. dry-run 은 내기가 아니라 셈에 안 든다. 그래서 **그 릴리스에서 판을 올린 패키지에만, 실배포 직전에** 건다(아래 「릴리스」 의 차례). 판이 안 바뀐
패키지는 워크플로가 건너뛰어 그 설정이 검증되지 않고 2 일 뒤 만료된다 — 8 개를 한꺼번에 걸어 두지 않는다.

### 걸고 난 뒤 — 토큰 배포를 끈다

패키지마다 **Settings → Publishing access** 에서 **«Require two-factor authentication and disallow tokens»** 를 고르고 Update Package Settings 를
누른다. 뜻: 그 패키지는 사람이 2FA 로 내거나 Trusted Publisher(OIDC)로만 나간다. 전통적인 npm 토큰(automation · granular)으로는 못 낸다 — 토큰이
새도 그 패키지를 덮어쓸 수 없다. Trusted Publisher 는 토큰이 아니라 OIDC 라 그대로 돈다. 첫 실배포가 Actions 에서 성공한 것을 본 뒤에 켠다.

### 새 패키지를 처음 낼 때

Trusted Publisher 는 **레지스트리에 이미 있는 패키지에만** 걸 수 있다. 새 워크스페이스 패키지(9 번째)는 첫 판을 사람이 로컬에서 OTP 로 낸다:

```bash
pnpm build
node scripts/release/publish.mjs pack /tmp/wb-pack                     # tarball 을 짓고 검사한다
npm publish /tmp/wb-pack/wirebound-<이름>-<판>.tgz --access public     # 새 패키지의 것 하나만 · OTP 를 묻는다
```

`pnpm --filter … publish` 로 내지 않는다 — 이미 있는 판을 종료 0 으로 건너뛰어, 안 나간 것이 성공으로 보인다.

낸 뒤 위 표의 값으로 Trusted Publisher 를 걸고 이 문서의 표에 줄을 더한다. 워크플로는 고칠 것이 없다 — 낼 집합을 `private` 가 아닌 워크스페이스
패키지에서 읽는다(이미 낸 판이라 다음 실행에서는 «건너뜀» 이다). 반대로 **내지 않을 패키지는 `package.json` 에 `"private": true` 를 둔다** — 없으면
워크플로가 그 패키지를 내려다 Trusted Publisher 가 없어 실패한다.

## 릴리스

받는 쪽에 나가는 변경을 커밋할 때 뿌리 `CHANGELOG.md`(영어)의 `Unreleased` 에 한 줄을 적어 둔다 — 쓰는 사람에게 달라지는 것만 적는다.

1. **판을 올린다** — 낼 패키지의 `package.json` 의 `version`. 워크스페이스 의존(`workspace:*`)은 pack 이 **그때의 정확한 판**으로 바꾼다
   (`@wirebound/cli` 의 `@wirebound/schema` 가 `0.1.0` 처럼). 그래서 `schema` 만 올리고 `cli` 를 안 올리면, 나간 `cli` 는 옛 `schema` 를 계속
   가리킨다 — 새 판을 받게 하려면 기대는 패키지의 판도 함께 올린다. 같은 커밋에서 `CHANGELOG.md` 의 `Unreleased` 를 그 릴리스의 절(태그 이름 ·
   날짜)로 옮긴다.
2. **커밋하고 main 에 넣는다.** main 의 CI(`.github/workflows/ci.yml`)가 린트 · 타입 검사 · `pnpm test` · 이미지 빌드를 돈다 — 그 커밋에서
   초록인 것을 본다. **실브라우저 시험(`pnpm test:build`)은 CI 에 없다** — 그 커밋에서 손으로 돌린다.
3. **dry-run 을 본다** — 패키지의 `package.json` 을 바꾼 PR 에서 저절로 돌고, GitHub → Actions → publish → Run workflow 로도 돌린다(늘 dry-run
   이다). 로그의 «낼 판 고르기 · pack» 단계에서 낼 것 · 건너뜀 목록과 tarball 의 워크스페이스 의존 판을, «npm publish --dry-run» 단계에서 결과를 본다.
4. Trusted Publisher 를 아직 안 걸었으면 지금 건다(2 일 안에 5 를 한다).
5. **실제로 낸다** — main 의 그 커밋에 태그를 달아 **그 태그 하나만** push 한다: `git tag v0.2.0 <커밋> && git push origin v0.2.0`.
   - 태그 꼴은 `vX.Y.Z` 또는 `vX.Y.Z-next.N`(예: `v0.2.0-next.0`)이다. 다른 꼴 · main 위에 없는 커밋이면 빌드 전에 멈춘다.
   - 태그 글자와 패키지 판은 견주지 않는다(패키지마다 판이 다르다) — 워크플로는 «레지스트리에 없는 판» 을 낸다. **낼 것이 0 개여도 성공한다** — 앱만
     내는 태그다. 실행 요약이 «낼 npm 패키지가 없다» 고 말한다. 패키지를 내려던 태그면 판을 안 올린 것이다.
   - 패키지마다 낸 뒤 **레지스트리에 그 판이 보일 때까지** 기다렸다가 다음 것을 낸다(10분까지). 안 보이면 다시 내지 않고 실패로 끝난다.
   - 일부만 나가고 죽었으면 고친 뒤 실패한 잡만 다시 돌린다 — 이미 나간 판은 건너뛴다.
6. **공개된 쪽에서 확인한다** — 실행 요약의 «게시 결과» 가 «낼 것» 과 같은 수인지 보고, 빈 폴더에서 하나를 받아 본다:

   ```bash
   npm view @wirebound/cli version dist-tags            # 올린 판이 latest(프리릴리스면 next)인가
   cd "$(mktemp -d)" && npm init -y >/dev/null && npm install @wirebound/cli && npx wireb --help
   ```

실배포에는 provenance(출처 증명)를 붙인다(`--provenance`). 판에 `-` 가 든 판(프리릴리스)은 `next` 태그로
나가 `latest` 를 안 옮긴다.

## 로컬에서 미리 보기

```bash
node scripts/release/publish.mjs plan                              # 낼 것 · 건너뜀
pnpm build && node scripts/release/publish.mjs pack /tmp/wb-pack   # pack 하고 tarball 을 검사(workspace: 범위 · 빠진 산출물 · 타입 의존)
node scripts/release/publish.mjs publish /tmp/wb-pack --dry-run    # npm publish --dry-run
```

같은 검사를 패키지마다 `prepack`(`scripts/release/package-check.mjs`)이 돈다 — `pnpm pack` · `npm publish` 를 손으로 불러도 빌드 안 한 패키지는 멈춘다.

`publish` 를 `--dry-run` 없이 로컬에서 부르지 않는다 — 로컬 npm 로그인으로 나간다(provenance 없이).

## 실패할 때

| 증상 | 볼 것 |
| --- | --- |
| `ENEEDAUTH` · 404 · 403 으로 publish 가 죽는다 | 그 패키지의 Trusted Publisher 값(조직 · 저장소 · `publish.yml` · environment 비움 · `npm publish` 허용) · 2 일 만료 · `package.json` 의 `repository.url` 이 `github.com/jang2162/wirebound` 인지 |
| «npm X — Trusted Publishing 은 npm 11.5.1 이상이 필요하다» | `mise.toml` 의 Node 판(Node 24 의 npm 은 11.x) |
| «workspace: 범위가 남았다» | pack 을 pnpm 이 아닌 도구로 했다 — 스크립트의 `pnpm pack` 을 바꾸지 않는다 |
| «태그 꼴이 아니다» · «태그 커밋이 main 위에 없다» | 아직 아무것도 안 나갔다 — 태그를 지우고(`git push origin :refs/tags/<태그>`) main 의 커밋에 맞는 꼴로 다시 단다 |
| 성공했는데 «낼 npm 패키지가 없다» 고 한다 | 앱만 내는 태그면 정상이다. 아니면 판을 안 올렸다 — 올린 커밋을 main 에 넣고 다음 태그를 단다 |
| «manifest 가 가리키는 파일이 없다» | 빌드를 안 하고 pack 했다 — `pnpm build` 뒤에 다시 한다 |
| «공개 .d.ts 가 … 쓴다» | 받는 쪽에 그 타입이 안 깔린다 — `@types/…` 를 그 패키지의 `dependencies` 로 옮긴다. Node 타입은 구조 타입으로 바꿔 적는다 |
| «초 안에 레지스트리에 안 보인다» | `npm view <이름>@<판> version` 이 나올 때까지 기다린 뒤 실패한 잡을 다시 돌린다 — 같은 판을 손으로 다시 내지 않는다 |
| self-hosted runner 에서 OIDC 가 안 된다 | Trusted Publishing 은 GitHub-hosted runner 만 받는다 — `runs-on: ubuntu-latest` 를 둔다 |

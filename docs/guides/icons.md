# 아이콘

파비콘과 앱 아이콘은 mintage-stamp 서버(`mintage.json` 의 `server`)가 저장소의 로고로 만든 것이다. 받은 그림은 손으로 고치지 않는다.

| 원본 | 만드는 것 | 쓰는 곳 |
| --- | --- | --- |
| `apps/web/public/favicon.svg`(32px 이하 전용 마크) | `apps/web/brand/favicon/` | 브라우저 탭. `favicon.ico` 와 `favicon-96x96.png` 만 낸다 |
| `apps/web/src/brand/app-icon-square.svg`(모서리를 깎지 않은 것) | `apps/web/public/apple-touch-icon.png` | iOS 홈 화면 |
| `docs/manual/images/logo.svg` | `apps/web/public/app-icon-192.png`, `app-icon-512.png` | `apps/web/public/app.webmanifest` |

## 다시 만들기

원본을 고쳤으면 다시 받아 원본, 받은 그림, `mintage-lock.json` 을 함께 커밋한다. 토큰은 셸의 `MINTAGE_TOKEN` 이나 `mintage login` 으로 준다.

```bash
pnpm exec mintage sync     # 바뀐 원본을 올리고 다시 받는다
pnpm exec mintage status   # 0 이면 최신이다
```

- **빌드, 훅, CI 는 이 서버를 부르지 않는다.** 커밋된 그림만 쓴다. `sync` 를 `build`, `prepare`, `Dockerfile` 에 넣지 않는다.
- **묶음의 나머지는 내지 않는다.** 묶음은 원본을 하나만 받아 그 안의 앱 아이콘도 작은 크기 전용 마크이고, `site.webmanifest` 의 이름은 `MyWebSite` 다. 낼 것은 `apps/web/vite.config.ts` 의 `FAVICONS` 에 적는다.
- **템플릿의 정본은 `apps/web/brand/icon-template.json` 이다.** 웹 편집기에서 고치지 않는다. 고쳤으면 `pnpm exec mintage template put icon apps/web/brand/icon-template.json` 으로 올린다.
- 프로필은 서버에 있다. `pnpm exec mintage config get --out tmp/mintage-config.json` 으로 받아 고치고 `config set` 으로 올린다.
- 테마 도구의 파비콘(`packages/theme-kit/src/client/favicon.svg`)은 공개 패키지에 든 것이라 여기서 만들지 않는다.

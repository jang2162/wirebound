# wirebound 참조 문서

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다.

| 언제 | 읽을 파일 |
| --- | --- |
| 워크트리를 만들어 세팅하거나 지울 때 · 워커가 죽었는지 판단하거나 재개 워커를 띄우려 할 때 · 워커를 여럿으로 나눌 때 | `docs/guides/worktrees.md` |
| 브리프를 쓰거나, 리뷰 · 대응 차수를 맡기거나, 여러 트랙을 병합하거나, 이월 루프를 돌 때 | `docs/guides/delegation.md` |
| 개발 서버 · 개발 DB 를 띄울 때 | `docs/guides/development.md` 의 「세우기」 · 「띄우기」(워크트리면 「워크트리를 여럿 띄울 때」까지) 절 — 막히면 「막히는 자리」 의 그 증상 절. 파일이 길어 통째로 읽지 않는다 |
| 트랙에서 무엇을 돌려 확인할지(게이트) 고를 때 | `docs/guides/development.md` 의 「게이트 — 무엇을 돌려 확인하나」 절 |
| 트랙 게이트 · 전량 시험 · 긴 배경 실행을 띄우거나 그 결과를 읽을 때 | `docs/guides/testing-gates.md` |
| 새 케이스가 정말 재는지 변조로 확인할 때 · 고치기 전 값을 잴 때 · 결함을 `it.fails` 로 이월할 때 | `docs/guides/testing-mutation.md` |
| `apps/api/test` 의 케이스를 쓰거나 고칠 때 · 요청 겹침이나 교착을 잴 때 | `docs/guides/testing-api.md` |
| `apps/web/test` · `apps/web/build-test` 의 케이스를 쓰거나 고칠 때 · 화면 값을 Chrome 으로 잴 때 | `docs/guides/testing-browser.md` |
| 저장소의 글자를 세거나 거르는 식을 쓸 때 · 소스를 읽어 판정하는 케이스를 만들 때 · 숨은 글자를 파일에 쓸 때 | `docs/guides/writing-checks.md` |
| 셸 스크립트나 사람이 칠 절차를 쓰거나 잴 때 · 컨테이너에 파일을 넣을 때 | `docs/guides/shell-procedures.md` |
| 카탈로그 · 테마 · 마이그레이션 · 내보내기 · 잠금 · 실시간 신호 · 편집 묶음 · 셸 메뉴를 고치거나 그 설계를 쓸 때 | `docs/guides/change-checklists.md` |
| DB 의 표 · 외래 키 · 질의 · 저장된 줄을 고치는 마이그레이션을 더하거나 고칠 때 | `docs/guides/tenancy.md` |
| 배포 compose(뿌리 `compose.yaml` · `docker/web/`)나 그 환경 변수 · override 예를 바꾸거나, Komodo Stack 설정을 만들거나 고칠 때 | `docs/guides/deploy-docker.md` |
| npm 패키지의 버전을 올리거나 낼 때 · `scripts/release/` 나 `publish.yml` 을 고칠 때 | `docs/guides/npm-release.md` |
| 사용자의 브라우저에서 끌기 · 놓기가 안 되는 판을 진단할 때 · 끌기 장치 · 경로 층에 진단 줄을 더하거나 걷을 때 | `docs/guides/drag-debug.md` |
| 로고 · 파비콘 · 앱 아이콘을 바꾸거나 `mintage` 로 받은 그림을 다룰 때 | `docs/guides/icons.md` |
| 앱의 화면을 찍어 Capturebound 에 올리거나 거기 달린 피드백을 처리할 때 | `docs/guides/captures.md` |

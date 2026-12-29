# 화면을 찍어 올리기

이 앱의 화면은 Capturebound(`.capturebound.json`)에 올려 사람의 피드백을 받는다. 로그인은 컴퓨터마다 한 번 사람이 터미널에서 `pnpm exec capturebound login` 으로 한다. 받은 피드백은 `capturebound` 스킬의 순서로 처리한다.

```bash
pnpm build                                            # 처음 한 번, 패키지를 고쳤으면 다시
pnpm captures                                         # tmp/captures/ 에 이미지와 웹 캡처(.html)를 만든다. 실브라우저 시험과 같은 DB 가 필요하다
pnpm exec capturebound push tmp/captures --dry-run    # 화면 키와, 이미지에 보이지 않는 글을 확인한다
pnpm exec capturebound push tmp/captures
```

- 찍는 화면은 `apps/web/build-test/captures.ts` 의 `shots` 에 더하고, 보이는 이름은 `capturebound.yaml` 에 적는다. **키는 한 번 올리면 바꾸지 않는다.** 바꾸면 새 화면이 되고 지난 버전과 피드백은 옛 키에 남는다.
- **올린 캡처는 지울 수 없다.** 그 파일의 지어낸 자료로만 찍는다. 운영 서버의 화면을 올리지 않는다. 자료를 고쳤으면 그림을 열어 본 뒤 올린다.
- **코드가 같으면 그림도 같아야 한다.** 화면이나 자료를 더했으면 두 번 찍어 파일이 같은지 본다. 글꼴이 운영체제마다 달라 macOS 에서만 찍는다.
- **화면을 더하면 `ready` 에 다 읽은 뒤에만 보이는 것을 적는다.** 제목만 기다리면 느린 기계에서 불러오는 중인 화면이 찍히고도 성공으로 끝난다.
- **웹 캡처는 같은 화면을 스크립트 없는 HTML 로 담은 것이다.** 이미지에 보이지 않는 글(접힌 메뉴, 스크롤 아래)도 들어간다. 자료나 화면을 바꿨으면 `--dry-run` 의 목록을 사용자에게 보이고 답을 받은 뒤 올린다.
- **시각은 `Date` 만 세운다.** `page.clock` 을 쓰면 웹 캡처에서 글꼴이 빠질 수 있다.
- **빌드, 훅, CI 에 넣지 않는다.** 필요할 때 사람이나 에이전트가 돌린다.
- `capturebound-mcp` 의 버전을 올리면 스킬을 다시 복사한다: `cp node_modules/capturebound-mcp/skill/SKILL.md .ruler/skills/capturebound/`

**이 앱의 코멘트와 다르다.** wirebound 의 코멘트는 설계서의 노드에 다는 말이고, Capturebound 의 피드백은 이 앱을 띄운 화면에 다는 말이다.

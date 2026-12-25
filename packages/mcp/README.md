# @wirebound/mcp

`wireb-mcp` — wirebound 설계서를 코딩 에이전트에게 여는 **stdio MCP 서버**다. 도구(`list_pages` · `get_page` · `patch_page` · `add_comment` · `validate` · `list_codes` · `code_usage` · `edit_codes`)로 페이지 · 공통코드를 읽고 고친다. 프로젝트 · 서버 · 토큰은 도구 인자가 아니라 리포의 `.wirebound.json` 과 `wireb login` 이 저장한 자격이 정한다 — 먼저 [`@wirebound/cli`](https://github.com/jang2162/wirebound/tree/main/packages/cli) 로 `wireb init` · `wireb login` 을 한다.

## 설치

```bash
npm install -g @wirebound/mcp
```

Node 22.18 이상. 0.2.0 부터는 wirebound 0.2.0 이상의 서버가 필요하다. 0.1.2 는 옛 서버와 새 서버에서 모두 돈다.

## 등록 (Claude Code)

```bash
cd <구현 리포>          # .wirebound.json 이 있는 자리
claude mcp add wirebound -- wireb-mcp
```

다른 호스트 · `.mcp.json` 으로 두는 길 · 에이전트에게 가르치는 스킬(이 패키지의 `skill/SKILL.md`)은 사용자 문서의 [코딩 에이전트 연결하기](https://github.com/jang2162/wirebound/blob/main/docs/manual/ko/how-to/connect-a-coding-agent.md)가 갖는다(영어 원본은 `docs/manual/en/`).

- 저장소: https://github.com/jang2162/wirebound
- 라이선스: MIT

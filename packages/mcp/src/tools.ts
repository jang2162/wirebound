/**
 * 설계서 「MCP 도구」의 도구 표. **한 자리에 둔다** — `packages/cli`의 `COMMANDS`와 같은 자세다.
 *
 * ---
 *
 * # 왜 표가 분모인가
 *
 * `test/tools.test.ts`가 이 배열에서 분모를 만든다. 도구를 더하면서 구현을 빠뜨리는 경로도,
 * 구현을 만들면서 목록에 안 싣는 경로도 없다 — `wireb`가 `COMMANDS`로 쓰임말을 만드는 것과
 * 같은 이유다.
 *
 * # 인자 스키마에 **없는 것**이 판정이다
 *
 * `validate`가 `LintConfig`를 **안 받는다.** 정규식 원문을 주는 것은 리포의
 * `.wirebound.json`뿐이고 세션은 그 값을 못 준다.
 *
 * **근거:** 세션이 정규식을 주면 에이전트가 만든 문자열이 `new RegExp`에 들어간다. 그때
 * 필요한 것(길이 상한 · 백트래킹 · 타임아웃)을 이 서버가 갖추지 않았고, **갖추지 않은 것을
 * 전제로 경계를 여는 것이 사고다.** 그래서 **열지 않는다.**
 *
 * `test/tools.test.ts`가 **그 부재를 든다** — `wireb login`이 `--password` 플래그를 안 만드는
 * 것과 같은 자세다(`commands/login.ts`).
 *
 * # `projectId`도 안 받는다
 *
 * 설계서 「리포 바인딩」이 *"이 리포가 어느 설계 프로젝트에 대응하는가"*를 `.wirebound.json`에 담았다.
 * 세션이 그것을 덮으면 리포 바인딩의 존재 이유가 사라진다.
 *
 * # 쓰기 둘이 받는 것 — **줄을 더하는 것이 판정이다**
 *
 * `patch_page`가 `ops`·`baseSeq`를 받는다. **그 순간이 *"이 값을 세션이 줘도 되는가"*를
 * 다시 묻는 자리다** — 답은 갈렸다:
 *
 * | 값 | 받나 | 왜 |
 * |---|---|---|
 * | `ops` | **받는다** | **그것이 이 도구의 존재 이유다.** 무엇을 고칠지는 에이전트만 안다 |
 * | `baseSeq` | **받는다** | 「MCP 도구」가 *"baseSeq 필수"*라고 적었다. **도구가 스스로 읽으면 안 된다** — 그러면 *"에이전트가 읽은 문서 위에 얹는다"*는 설계서 「LLM 편집 경로」의 보증이 사라지고, 도구가 방금 읽은 판으로 남의 편집을 덮는다 |
 * | `nodeId` | **받는다**(`add_comment`) | 어느 노드에 말을 붙일지도 에이전트의 판단이다. `get_page`가 낸 `nodes[].id`가 그 값이다 |
 * | `projectId`·`token`·`config`·`naming` | **여전히 안 받는다** | 위 두 절이 닫은 경계다. 쓰기가 섰다고 열리지 않는다 |
 *
 * **`ops`를 검증하는 자리는 서버다.** 「LLM 편집 경로」가 *"사람 편집과 동일 경로"*라고 적었고
 * `http/patch-ops.ts`의 `OpsBody`가 그 경계를 이미 든다(상한 200 · 경로 술어 · `value` 키
 * 요구). 도구가 자기 검증을 더하면 **두 벌**이 되고, 두 벌은 오늘 같은 답을 내므로 값을
 * 재는 케이스가 갈림을 못 본다. 여기서 보는 것은 **모양뿐이다**(배열인가).
 */

/**
 * 인자 하나의 스키마. **JSON Schema의 부분집합만 쓴다** — 도구가 받는 모양이 셋뿐이다.
 *
 * `string` 밖의 둘은 `patch_page`의 `baseSeq`(수)와 `ops`(배열)다. **넓히는 것 자체가
 * 판정이다**: 여기 갈래를 더하면 도구가 받을 수 있는 모양이 늘어나고, `server.ts`의 검사도
 * 함께 늘어야 한다(그러지 않으면 검사를 안 지나는 모양이 생긴다). 검사 줄을 빠뜨리면 컴파일이
 * 멈춘다 — `server.ts`의 `assertShape` 머리말.
 */
export type ToolArgSchema =
  | { type: 'string'; description: string }
  | { type: 'integer'; description: string; minimum: number }
  | { type: 'array'; description: string; items: { type: 'object' } }

/** 인자 스키마. */
export interface ToolInputSchema {
  type: 'object'
  properties: Record<string, ToolArgSchema>
  required?: string[]
  additionalProperties: false
}

export interface ToolSpec {
  name: string
  /** 에이전트가 읽고 고른다. **무엇을 돌려주는지까지 적는다.** */
  description: string
  inputSchema: ToolInputSchema
  /** 설계서 「MCP 도구」 표의 그 줄. **글자 그대로** 적는다 — 케이스가 설계 문서와 대조한다. */
  spec: string
}

/**
 * 페이지 경로(설계서 「상호작용」의 「모델」 절의 `page:` 타겟)를 받는 자리. 네 도구가 같은
 * 말을 받는다.
 */
const PATH_ARG = {
  type: 'string',
  description: '페이지 경로 (예: 관리자/회원/목록). `page:` 접두를 붙여도 됩니다.',
} as const

export const TOOLS: readonly ToolSpec[] = [
  {
    name: 'list_pages',
    description:
      '이 저장소에 연결된 설계 프로젝트의 메뉴 트리와 페이지 목록을 조회합니다. ' +
      '각 페이지의 경로(관리자/회원/목록)를 get_page와 validate의 인수로 씁니다. layout은 페이지의 레이아웃(blank 빈 페이지, subpage 서브페이지, popup 팝업)이고, kind는 레이아웃에 따른 종류(popup이면 popup, 그 밖은 page)입니다.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    spec: '프로젝트의 메뉴와 페이지 트리 조회',
  },
  {
    name: 'get_page',
    description:
      '페이지 하나의 스키마 문서, 레이아웃(layout), 노드 개요, 코멘트, 상호작용 문장을 조회합니다. ' +
      '경로가 없거나 여러 개이면 후보를 함께 알려 줍니다.',
    inputSchema: { type: 'object', properties: { path: PATH_ARG }, required: ['path'], additionalProperties: false },
    spec: '페이지 스키마, 코멘트, 상호작용 문장 조회',
  },
  {
    name: 'patch_page',
    description:
      '페이지 문서를 JSON Patch로 수정합니다. 사람이 편집할 때와 같은 경로를 거치므로 검증, 이력, 실시간 알림이 모두 같습니다. ' +
      'baseSeq는 get_page가 보낸 headSeq여야 합니다. 그 사이 문서가 변경되었으면 409로 거절하고 아무것도 저장하지 않습니다. ' +
      '이 도구는 자동으로 다시 시도하지 않습니다. 거절되면 get_page로 다시 조회하고 ops를 새로 만드세요.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_ARG,
        baseSeq: {
          type: 'integer',
          description: 'get_page 응답의 headSeq. 어느 버전을 바탕으로 한 편집인지 나타냅니다.',
          minimum: 0,
        },
        ops: {
          type: 'array',
          description:
            'RFC 6902 JSON Patch 연산 목록(add, remove, replace, move, test. copy는 지원하지 않습니다). 쓸 수 있는 경로는 /root 아래(get_page 응답의 nodes[].path가 그 포인터입니다), 화면 상태 목록 /viewStates 아래, 페이지 레이아웃 /layout(blank, subpage, popup. popup은 최상위 노드가 Popup이어야 하므로 /root/type과 한 번에 변경합니다), /version입니다.',
          items: { type: 'object' },
        },
      },
      required: ['path', 'baseSeq', 'ops'],
      additionalProperties: false,
    },
    spec: '페이지 수정 (baseSeq 필수)',
  },
  {
    name: 'add_comment',
    description:
      '페이지의 노드 하나에 코멘트를 등록합니다. 구현 중 발견한 이슈를 설계서에 알릴 때 씁니다. ' +
      '번호가 없던 노드면 서버가 번호를 붙이므로 **문서가 변경되고 headSeq가 올라갑니다**. 응답의 documentChanged와 headSeq를 확인하고 다음 patch_page의 baseSeq를 맞추세요.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_ARG,
        nodeId: {
          type: 'string',
          description: '코멘트를 등록할 노드의 id. get_page 응답의 nodes[].id입니다.',
        },
        body: {
          type: 'string',
          description:
            '코멘트 본문. 다른 페이지, 번호, 공통코드를 참조하려면 토큰 `[보이는 글](wb:page/<pageId>)`, `[글](wb:comment/<pageId>/<nodeId>)`(그 노드의 번호), ' +
            '`[글](wb:code/<그룹 키>)`, `[글](wb:code/<그룹 키>/<퍼센트 인코딩한 코드값>)`을 넣습니다. 표시할 때 현재 이름과 번호로 바뀝니다. ' +
            'get_page의 comments[].resolved에는 바뀐 글 뒤에 같은 대상이 괄호로 붙습니다(`(comment:<pageId>/<nodeId>)`).',
        },
      },
      required: ['path', 'nodeId', 'body'],
      additionalProperties: false,
    },
    spec: '노드에 코멘트 등록',
  },
  {
    name: 'validate',
    description:
      '설계서를 lint 규칙으로 검사하고 결함 목록을 보냅니다. 결함이 있어도 도구의 오류는 아닙니다. ' +
      '경로를 지정하면 그 페이지의 결함만 보내고, 다른 경로에 남은 개수를 함께 알려 줍니다. ' +
      '이름 규칙은 저장소의 .wirebound.json에서 정하며 인수로 지정할 수 없습니다.',
    inputSchema: { type: 'object', properties: { path: PATH_ARG }, additionalProperties: false },
    spec: '설계서의 결함 검사',
  },
  {
    name: 'list_codes',
    description:
      '프로젝트의 공통코드 표(그룹 → 항목: 그룹 키, 코드값, 이름, 사용 여부)와 그룹과 항목마다 사용하는 노드 수를 조회합니다. ' +
      '노드는 그룹 키와 코드값으로 표에 연결됩니다. get_page의 nodes[].code가 그 참조와 현재 이름(resolved)입니다.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    spec: '공통코드 표와 사용 수 조회',
  },
  {
    name: 'code_usage',
    description:
      '공통코드 그룹이나 항목에 연결된 노드를 페이지와 모듈마다 조회합니다. 항목을 삭제하거나 수정하기 전에 영향을 받는 곳을 확인할 때 씁니다. ' +
      '화면 상태에 따라 숨은 노드와 구역 안의 노드도 포함합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        group: { type: 'string', description: '그룹 키(예: ORDER_STATUS). list_codes의 groups[].key입니다.' },
        item: { type: 'string', description: '코드값(예: WAIT). 지정하면 그 항목에 연결된 노드만 조회합니다.' },
      },
      required: ['group'],
      additionalProperties: false,
    },
    spec: '공통코드 그룹과 항목의 사용처 조회',
  },
  {
    name: 'edit_codes',
    description:
      '공통코드 표를 수정합니다. ops를 차례로 적용하고 처음 거절된 곳에서 멈춥니다. 표에는 이력이 없어 앞에서 적용한 것은 되돌리지 않으며, 그 수가 응답의 applied입니다. ' +
      '원소: { op: "add-group", group, name } · { op: "update-group", group, name?, sortOrder? } · { op: "delete-group", group } · ' +
      '{ op: "add-item", group, item, name, active? } · { op: "update-item", group, item, name?, sortOrder?, active? } · { op: "delete-item", group, item }. ' +
      '그룹 키와 코드값은 만든 뒤 변경할 수 없습니다. 삭제한 그룹이나 항목을 사용하던 노드의 연결은 끊긴 채 남습니다. 삭제하기 전에 code_usage로 확인하세요.',
    inputSchema: {
      type: 'object',
      properties: {
        ops: { type: 'array', description: '적용할 수정 목록. 원소의 형식은 이 도구의 설명에 있습니다.', items: { type: 'object' } },
      },
      required: ['ops'],
      additionalProperties: false,
    },
    spec: '공통코드 그룹과 항목 만들기, 수정, 삭제',
  },
]

/** 표에서 하나. 모르는 이름이면 `undefined` — 부르는 쪽이 그것을 프로토콜 오류로 만든다. */
export function findTool(name: string): ToolSpec | undefined {
  return TOOLS.find((tool) => tool.name === name)
}

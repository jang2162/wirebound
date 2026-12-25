import { z } from 'zod'
import { defineComponent } from '../define'
import { countOf, integer, joined, oneLine } from '../summary'

/**
 * 자료 표(그리드) — 열은 몸통의 노드(`GridColumn` · `GridColumnGroup` — 머리 칸 + 셀 틀), 행은 «행» 구역의 노드(`GridRow` — 되풀이 수 · 행 꼴, 필요할
 * 때만 제 칸 `GridCell`)다(설계 spec `docs/superpowers/specs/2026-10-25-grid-design.md` «1»). 셀 틀은 행마다 되풀이되고 첫 그림 뒤는 렌더러가
 * «사본»(`data-wb-copy-of`)으로 그린다. 바닥 구역에 페이지네이션 바가 든다.
 */
export const DataGridDef = defineComponent({
  type: 'DataGrid',
  // 설계서 · OD 가 자료 표를 «그리드» 라 부른다 — 배치 `Grid` 는 «격자 배치» 다(설계 Q1).
  label: '그리드',
  description: '데이터를 열과 행으로 표시하는 표.',
  group: 'data',
  props: z.strictObject({
    select: z.enum(['none', 'check', 'radio']).default('none'),
    fixedColumns: z.number().int().min(0).max(20).default(0),
    emptyText: z.string().default('검색 결과가 없습니다.'),
    empty: z.boolean().default(false),
    loading: z.boolean().default(false),
  }),
  editor: [
    { prop: 'select', control: 'select', label: '선택 열', options: ['none', 'check', 'radio'] },
    {
      prop: 'fixedColumns',
      control: 'number',
      label: '고정 열 수',
      hint: '가로로 스크롤해도 고정되는 열 수. 선택 열과 번호 열도 포함합니다.',
    },
    { prop: 'emptyText', control: 'text', label: '빈 결과 문구' },
    // `states` 와 짝이다 — 둘 다 없으면 빈 결과 · 불러오는 중 화면을 목업에서 켤 수 없다.
    { prop: 'empty', control: 'switch', label: '빈 상태' },
    { prop: 'loading', control: 'switch', label: '로딩 상태' },
  ],
  summary: (props) => joined(selectWord(props.select), fixedWord(props.fixedColumns)),
  states: ['empty', 'loading'],
  // 빈 상태는 행을 안 그리고 불러오는 중은 칸 내용(셀 틀 · 제 칸) 대신 막대다 — 그 안을 펼쳐 보일 때는 두 상태를 끈 판으로 그린다.
  reveal: (props, at) => (at.zone === 'rows' || at.zone === 'body' ? { ...props, empty: false, loading: false } : props),
  // 결과 머리줄(«검색결과 총 N건» · 엑셀 다운로드 단추) → 열 → 행 → 바닥(페이지네이션 바). 둘 다 비면 머리줄째 없다.
  zones: [
    { name: 'headStart', label: '헤더 왼쪽' },
    { name: 'headEnd', label: '헤더 오른쪽' },
    {
      name: 'body',
      label: '열',
      accepts: ['GridColumn', 'GridColumnGroup'],
      initial: [
        { type: 'GridColumn', props: { label: '컬럼 1' } },
        { type: 'GridColumn', props: { label: '컬럼 2' } },
        { type: 'GridColumn', props: { label: '컬럼 3' } },
      ],
    },
    { name: 'rows', label: '행', accepts: ['GridRow'], initial: [{ type: 'GridRow', props: { repeat: 5 } }] },
    { name: 'footer', label: '푸터', initial: [{ type: 'Pagination' }] },
  ],
  // **반복 행 입력 표** — 새 타입이 아니라 같은 그리드의 다른 첫 내용이다(설계 spec `2026-10-26-popup-attach-repeat-design.md` «5» — 손으로 짓는
  // 25 걸음이 10 이 된다). `[추가]` 는 «머리 오른쪽» 단추, 행마다 입력은 셀 틀, `[삭제]` 는 «삭제» 열의 셀 틀 단추다. 바닥(페이지네이션 바)은 없다.
  presets: [
    {
      key: 'repeatRows',
      label: '반복 행 표',
      description: '행마다 입력 칸과 삭제 버튼, 헤더에 추가 버튼이 있는 그리드.',
      node: {
        type: 'DataGrid',
        children: [
          { type: 'GridColumn', props: { label: '항목 1' }, children: [{ type: 'Input' }] },
          { type: 'GridColumn', props: { label: '항목 2' }, children: [{ type: 'Input' }] },
          {
            type: 'GridColumn',
            props: { label: '삭제', size: 'short', align: 'center' },
            children: [{ type: 'Button', props: { label: '삭제' } }],
          },
        ],
        zones: {
          headEnd: [{ type: 'Button', props: { label: '추가' } }],
          rows: [{ type: 'GridRow', props: { repeat: 2 } }],
        },
      },
    },
  ],
})

/** 그리드 · 열 묶음의 몸통 — 열과 열 묶음이 서는 두 자리. */
const COLUMN_PLACES = [
  { type: 'DataGrid', zone: 'body' },
  { type: 'GridColumnGroup', zone: 'body' },
] as const

/** 열 묶음 — 병합 머리 칸 하나(아래 열 수만큼 가로로 걸친다). 트리 깊이가 머리 단이다. 몸통(열 · 열 묶음)은 그리드 뷰가 머리 줄에 둔다. */
export const GridColumnGroupDef = defineComponent({
  type: 'GridColumnGroup',
  label: '열 묶음',
  description: '여러 열을 묶는 병합 헤더.',
  group: 'data',
  props: z.strictObject({
    label: z.string().default('묶음'),
  }),
  editor: [{ prop: 'label', control: 'text', label: '헤더 이름' }],
  summary: (props) => oneLine(props.label),
  states: [],
  zones: [{ name: 'body', label: '열', accepts: ['GridColumn', 'GridColumnGroup'] }],
  placement: COLUMN_PLACES,
  bodyHost: 'parent',
})

/**
 * 열 하나 — 뿌리 요소는 머리 칸이고 몸통은 셀 틀(칸을 안 가진 행마다 되풀이되는 칸 내용)이다. 셀 틀은 그리드 뷰가 행마다 칸에 둔다
 * (`bodyHost: 'parent'`). `numbering` 을 켜면 셀 틀 대신 데이터 행의 번호를 그린다.
 */
export const GridColumnDef = defineComponent({
  type: 'GridColumn',
  label: '열',
  description: '헤더와 행마다 반복되는 셀.',
  group: 'data',
  props: z.strictObject({
    label: z.string().default('컬럼'),
    required: z.boolean().default(false),
    align: z.enum(['start', 'center', 'end']).default('start'),
    // 열 폭은 길이가 아니라 «짧은 칸 · 보통 · 긴 칸» 이라는 설계의 낱말이다 — 실제 길이는 테마가 정한다(`Input.size` 와 같은 낱말).
    size: z.enum(['auto', 'short', 'medium', 'long']).default('auto'),
    sort: z.enum(['none', 'sortable', 'asc', 'desc']).default('none'),
    tone: z.enum(['default', 'shaded']).default('default'),
    numbering: z.enum(['off', 'asc', 'desc']).default('off'),
  }),
  editor: [
    { prop: 'label', control: 'text', label: '헤더 이름' },
    { prop: 'required', control: 'switch', label: '필수 표시' },
    { prop: 'align', control: 'select', label: '셀 정렬', options: ['start', 'center', 'end'] },
    {
      prop: 'size',
      control: 'select',
      label: '열 너비',
      options: ['auto', 'short', 'medium', 'long'],
      hint: '지정하지 않으면 글이 한 줄로 표시됩니다. 줄을 바꾸려면 너비를 지정하세요.',
    },
    { prop: 'sort', control: 'select', label: '정렬 표시', options: ['none', 'sortable', 'asc', 'desc'] },
    { prop: 'tone', control: 'select', label: '음영', options: ['default', 'shaded'] },
    { prop: 'numbering', control: 'select', label: '번호', options: ['off', 'asc', 'desc'] },
  ],
  summary: (props) => oneLine(props.label),
  states: [],
  zones: [{ name: 'body', label: '셀', initial: [{ type: 'Text', props: { content: '—' } }] }],
  placement: COLUMN_PLACES,
  bodyHost: 'parent',
})

/**
 * 행 하나 — `repeat` 줄로 그려진다(첫 줄이 이 노드, 나머지는 사본). 칸을 안 가지면 열마다 셀 틀을, 하나라도 가지면 제 칸만 그린다(칸이 열을
 * 앞에서부터 덮고 모자란 열은 빈 칸). `kind: gap` 은 칸 · 되풀이를 안 읽는 전폭 생략 띠다.
 */
export const GridRowDef = defineComponent({
  type: 'GridRow',
  label: '행',
  description: '반복되는 행. 셀을 직접 편집할 수 있습니다.',
  group: 'data',
  props: z.strictObject({
    repeat: z.number().int().min(1).max(50).default(1),
    kind: z.enum(['data', 'total', 'gap']).default('data'),
    tone: z.enum(['default', 'selected', 'dimmed', 'shaded']).default('default'),
  }),
  editor: [
    { prop: 'repeat', control: 'number', label: '반복', hint: '이 행을 표시할 줄 수입니다. 모든 줄이 같은 모양입니다.' },
    { prop: 'kind', control: 'select', label: '종류', options: ['data', 'total', 'gap'] },
    { prop: 'tone', control: 'select', label: '행 모양', options: ['default', 'selected', 'dimmed', 'shaded'] },
  ],
  summary: (props) => joined(rowKindWord(props.kind), rowToneWord(props.tone), props.kind === 'gap' ? null : repeatWord(props.repeat)),
  states: [],
  zones: [{ name: 'body', label: '셀', accepts: ['GridCell'] }],
  placement: { type: 'DataGrid', zone: 'rows' },
})

/** 행이 제 손으로 그린 칸 하나 — 가로 · 세로로 열 · 줄 여럿을 덮을 수 있다(HTML 표의 `colspan` · `rowspan`). */
export const GridCellDef = defineComponent({
  type: 'GridCell',
  label: '셀',
  description: '행에서 직접 편집하는 셀. 여러 열을 병합할 수 있습니다.',
  group: 'data',
  props: z.strictObject({
    span: z.number().int().min(1).max(50).default(1),
    rowSpan: z.number().int().min(1).max(50).default(1),
  }),
  editor: [
    { prop: 'span', control: 'number', label: '병합할 열 수', hint: '이 셀이 차지하는 열 수. 한 행의 합이 전체 열 수와 같아야 합니다.' },
    { prop: 'rowSpan', control: 'number', label: '병합할 행 수', hint: '이 셀이 차지하는 행 수. 아래 행에서는 병합된 열을 건너뜁니다.' },
  ],
  summary: (props) => joined(spanWord('가로', props.span), spanWord('세로', props.rowSpan)),
  states: [],
  zones: [{ name: 'body', label: '내용' }],
  placement: { type: 'GridRow', zone: 'body' },
})

/**
 * 페이지네이션 바 — 행 수 셀렉트 · 쪽 번호 · 범위 글(«1 - 10 (총 72 항목 중)»). 수는 모두 이 바의 props 로 셈한다(설계 Q3) — 그리드의 행
 * 수와 잇지 않는다(그리드 행은 대표 행이고 바의 수는 검색 결과 전체다).
 */
export const PaginationDef = defineComponent({
  type: 'Pagination',
  label: '페이지네이션',
  description: '행 수 선택, 페이지 번호, 범위를 한 줄에 표시합니다.',
  group: 'data',
  props: z.strictObject({
    total: z.number().int().min(0).max(1_000_000).default(72),
    pageSize: z.number().int().min(1).max(1000).default(10),
    page: z.number().int().min(1).max(1_000_000).default(1),
    sizeSelect: z.boolean().default(true),
    range: z.boolean().default(true),
  }),
  editor: [
    { prop: 'total', control: 'number', label: '총 건수' },
    { prop: 'pageSize', control: 'number', label: '페이지당 행 수' },
    { prop: 'page', control: 'number', label: '현재 페이지' },
    { prop: 'sizeSelect', control: 'switch', label: '행 수 선택' },
    { prop: 'range', control: 'switch', label: '범위 표시' },
  ],
  summary: (props) => {
    const total = integer(props.total)
    return total === null ? null : `총 ${total}`
  },
  states: [],
  zones: [],
})

function selectWord(value: unknown): string | null {
  return value === 'check' ? '체크 선택' : value === 'radio' ? '라디오 선택' : null
}

function fixedWord(value: unknown): string | null {
  const count = integer(value)
  return count === null || count === 0 ? null : `고정 ${count}`
}

function rowKindWord(value: unknown): string | null {
  return value === 'total' ? '합계' : value === 'gap' ? '생략' : null
}

function rowToneWord(value: unknown): string | null {
  return value === 'selected' ? '강조' : value === 'dimmed' ? '흐림' : value === 'shaded' ? '음영' : null
}

function repeatWord(value: unknown): string | null {
  const count = integer(value)
  return count === null ? null : `×${count}`
}

function spanWord(axis: string, value: unknown): string | null {
  const count = integer(value)
  return count === null || count <= 1 ? null : `${axis} ${count}`
}

/**
 * 트리 항목 하나 — 이름 · 펼침 · 자식 항목. **노드가 아니다** — 선택지(`input.ts` 의 `OptionSchema`)와 같이 표지 · 상호작용을 항목마다 달 수 없고,
 * prop 하나(`items`)를 통째로 바꾸는 편집 하나로 계층 전체가 바뀐다(`apps/web/src/panels/controls/tree-items-control.tsx`). 펼침 · 자식이 없는 항목은
 * 그 키가 없다(문서를 최소로 — 선택지의 `selected` 와 같다). 접힌 항목의 자식은 화면에 안 그린다.
 */
export interface TreeItem {
  label: string
  open?: boolean
  children?: TreeItem[]
}

export const TreeItemSchema: z.ZodType<TreeItem> = z.strictObject({
  label: z.string(),
  open: z.boolean().optional(),
  get children() {
    return z.array(TreeItemSchema).optional()
  },
})

/**
 * 트리 항목 수(모든 깊이를 합친 수)의 상한. 선택지(`OPTIONS_MAX` 30) · 파일 목록(`FILES_MAX` 20)보다 넉넉한 것은 트리가 접혀 한 화면에 다 안 펴지고,
 * 관리 화면 좌측 메뉴(대메뉴 · 중메뉴 · 화면) 하나가 수십 항목이라서다. 그리드 행 되풀이(50)의 두 배다.
 */
export const TREE_ITEMS_MAX = 100

/** 트리 깊이(맨 위가 1)의 상한 — 앞 꼴의 «깊이» 칸이 1 – 5 였고, 옮긴 문서는 그 깊이를 그대로 갖는다(`../../migrate-tree-items.ts`). */
export const TREE_DEPTH_MAX = 5

/** 트리의 항목 수와 깊이 — 맨 위가 깊이 1. 배열이 아니거나 모양이 깨진 원소는 세지 않는다(요약 · 패널이 검증 전의 값도 읽는다). */
export function treeShape(items: unknown): { count: number; depth: number } {
  let count = 0
  let depth = 0
  const walk = (list: unknown, level: number): void => {
    if (!Array.isArray(list)) return
    for (const item of list) {
      if (item === null || typeof item !== 'object') continue
      count += 1
      depth = Math.max(depth, level)
      walk((item as { children?: unknown }).children, level + 1)
    }
  }
  walk(items, 1)
  return { count, depth }
}

export const TreeDef = defineComponent({
  type: 'Tree',
  label: '트리',
  description: '계층이 있는 항목을 접고 펼칩니다.',
  group: 'data',
  props: z.strictObject({
    items: z
      .array(TreeItemSchema)
      .superRefine((items, ctx) => {
        const shape = treeShape(items)
        if (shape.count > TREE_ITEMS_MAX)
          ctx.addIssue({ code: 'custom', message: `트리 항목은 ${TREE_ITEMS_MAX}개까지입니다 (현재: ${shape.count})` })
        if (shape.depth > TREE_DEPTH_MAX)
          ctx.addIssue({ code: 'custom', message: `트리 깊이는 ${TREE_DEPTH_MAX}단까지입니다 (현재: ${shape.depth})` })
      })
      .default([
        { label: '항목 1', open: true, children: [{ label: '항목 1-1' }, { label: '항목 1-2' }] },
        { label: '항목 2', children: [{ label: '항목 2-1' }] },
      ]),
    selected: z.boolean().default(false),
    disabled: z.boolean().default(false),
  }),
  editor: [
    { prop: 'items', control: 'treeItems', label: '항목' },
    // `states`와 짝이다 — 둘 다 없으면 트리의 선택·비활성 표현이 도달 불가다.
    { prop: 'selected', control: 'switch', label: '선택 상태' },
    { prop: 'disabled', control: 'switch', label: '비활성' },
  ],
  summary: (props) => {
    if (!Array.isArray(props.items)) return null
    return `항목 ${treeShape(props.items).count}`
  },
  states: ['selected', 'disabled'],
  zones: [],
})

export const KeyValueDef = defineComponent({
  type: 'KeyValue',
  label: '키-값 목록',
  description: '항목 이름과 값을 짝지어 표시합니다. 상세 화면에 씁니다.',
  group: 'data',
  props: z.strictObject({
    pairs: z.array(z.strictObject({ key: z.string(), value: z.string() })).default([{ key: '항목', value: '값' }]),
    columns: z.number().int().min(1).max(4).default(1),
  }),
  editor: [
    { prop: 'pairs', control: 'pairList', label: '키-값' },
    { prop: 'columns', control: 'number', label: '열 수' },
  ],
  summary: (props) => {
    const count = countOf(props.pairs)
    return count === null ? null : `${count}쌍`
  },
  states: [],
  zones: [],
})

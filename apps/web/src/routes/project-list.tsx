/**
 * 로그인 다음 화면. 내가 속한 프로젝트를 카드 격자로 늘어놓고, 하나를 고르면 에디터로 들어간다(설계 `docs/superpowers/specs/2026-10-31-workspace-admin-design.md`
 * 「프로젝트 목록」). **여기서 프로젝트를 만든다** — 이름 · 슬러그 · 설명을 고치고 프로젝트를 지우는 것은 카드의 «설정» 이 여는 설정 페이지다
 * (`routes/settings.tsx` — 삭제는 그 «위험 구역» 절).
 *
 * - 위 줄: 검색(이름 · 슬러그 · 설명) · 역할 거름 · 정렬(기본 «최근 수정»). 수는 제목 곁(`WorkspaceLayout` 의 `titleNote`)이다. 셋은 **주소 질의**(`?q=&role=&sort=`)에 둔다 — 에디터로 갔다가
 *   뒤로 가기로 돌아오면 남는다. 바꿀 때마다 `replace` 다(글자마다 기록을 쌓지 않는다). 거름 · 정렬 · 주소 규칙은 `projects/project-filter.ts`.
 * - **검색 글은 칸이 든다 — 주소는 싣기만 한다**(`ProjectCards` 의 `text`). `main.tsx` 의 `BrowserRouter` 는 위치 갱신을 전이(`startTransition`)로
 *   해, 칸의 `value` 를 주소에서 읽으면 입력 이벤트 뒤 React 가 칸을 아직 안 바뀐 주소 값으로 되돌린다 — 한글 조합이 걸음마다 굳고(«고객» →
 *   «ㄱ고곡고ㄱ개객객») 빠른 입력이 글자를 잃는다(Chrome · `build-test/rv-ws-workspace.test.ts` «검색 칸에 한글을 조합해 치면 …» — jsdom 의
 *   `fireEvent.change` 한 번은 이 판을 못 낸다). 앱 전체의 전이를 끄지 않는 것은 에디터의 페이지 전환까지 동기로 바뀌어서다. 역할 · 정렬은 고르는
 *   컨트롤이라 주소에서 읽은 채다 — 사람의 빠르기로는 안 잃는다(같은 파일 «역할 · 정렬 고르기» 가 잰다. 한 틱 안에 다른 둘을 고르면 앞 것을 잃는다).
 * - 카드: **카드 전체가 에디터로 가는 링크다**(이름 링크를 카드 상자만큼 늘인다 — 접근 이름 «<이름> 열기») · 역할 표지 · 설명 · 멤버 수 ·
 *   최근 수정(상대 시각 — 정확한 시각은 `<time>` 의 `title`) · 바닥 줄의 슬러그(작은 글)와 보조 단추(아이콘 + 글 «공통코드» · «설정»). 보조 단추는 링크 안이 아니라 형제다 —
 *   누를 수 있는 것 안에 누를 수 있는 것을 두지 않는다(늘인 링크 위로 올려 세운다).
 * - **격자 맨 앞은 «프로젝트 추가» 카드다**(`AddCard`) — 누르면 그 카드 자리가 만들기 폼이다. 목록을 불러오는 중 · 조회 실패 · 빈 목록 · 거른
 *   결과 0 에서도 선다 — 만드는 길이 이것 하나라, 목록을 못 받은 판에 숨으면 만들 길이 없다. 카드마다의 주색 «열기» 를 걷은 뒤로 화면의 강조된
 *   동작은 이 카드 하나다.
 * - 빈 목록(«참여 중인 프로젝트가 없습니다»)과 거른 결과 없음(«검색 결과가 없습니다»)은 다른 문장이다 — 앞엣것은 만들라는 안내, 뒤엣것은 거름을 풀라는 안내다.
 *   둘 다 격자(추가 카드) 밑에 선다.
 *
 * **조회·잠금·조작은 `projects/use-project-commands.tsx`가 갖는다.** 이 파일은 그 결과를
 * 그리기만 한다 — 판정이 컴포넌트 안에 흩어지면 케이스가 화면을 지나야만 재진다.
 */
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Badge, Button, Card, CardBody, EmptyState, Field, Link, NativeSelect, SearchInput, Text } from '@develma/ui'
import { createPortal } from 'react-dom'
import { useLocation, useSearchParams } from 'react-router'
import { SignedOut } from '../api/failure'
import type { ProjectListItem, ProjectRole } from '../api/types'
import { filterProjects, queryOf, relativeTime, roleBadge, searchOf, type ProjectQuery, type ProjectSort } from '../projects/project-filter'
import { ProjectForm } from '../projects/project-form'
import { useProjectCommands, type ProjectFormValues } from '../projects/use-project-commands'
import { uiIcon } from '../shell/icons'
import { WorkspaceLayout } from '../shell/workspace-layout'
import { LoadFailed, Loading } from '../shell/page-parts'

/** 조회가 성공했는데 결과가 비어 있을 때의 안내 — 빈 상태 상자의 제목. */
const EMPTY_NOTICE = '참여 중인 프로젝트가 없습니다'
/** 그 밑의 보조 글. */
const EMPTY_HINT = '«프로젝트 추가» 카드로 첫 프로젝트를 만드세요'
/** 목록은 있는데 거른 결과가 없을 때. */
const NO_MATCH = '검색 결과가 없습니다'
const NO_MATCH_HINT = '검색어나 역할 거름을 바꿔 보세요'

const ROLE_OPTIONS: readonly { value: ProjectRole | 'all'; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'owner', label: 'owner' },
  { value: 'editor', label: 'editor' },
  { value: 'viewer', label: 'viewer' },
]
const SORT_OPTIONS: readonly { value: ProjectSort; label: string }[] = [
  { value: 'updated', label: '최근 수정' },
  { value: 'name', label: '이름' },
]

export function ProjectListRoute(): ReactElement {
  const commands = useProjectCommands()
  const { state } = commands
  /** 제목 곁 자리 — 수(`ProjectCards` 가 거른 결과로 짓는다)를 여기 그린다(`createPortal`). */
  const [noteSlot, setNoteSlot] = useState<HTMLElement | null>(null)

  // 세션이 끊겼으면 목록 대신 로그인이다. 화면 **전체**를 대신하는 것이라 아래 JSX보다
  // 앞에 둔다 — 아래 JSX 안에 `<SignedOut />`을 끼우면 실패한 커밋에 목록 **틀**이 함께
  // 그려진다(실측: `<main>`과 `<h1>프로젝트</h1>`).
  if (state.status === 'failed' && state.failure.kind === 'signed-out') return <SignedOut />

  return (
    // 뼈대(`shell/workspace-layout.tsx`)의 사이드바가 계정 설정 · (관리자) 관리자 칸 · 로그아웃을 든다 — 프로젝트를 열지 않고도 앱에서 나갈 수 있다.
    <WorkspaceLayout title="프로젝트" titleNote={<span ref={setNoteSlot} />}>
      <div className="wb-page-stack">
        {/* **조작 실패는 조회 실패와 다른 자리에 낸다**. 둘이 한 자리에 나오면 목록을
            못 받은 사실이 조작 실패 문장에 덮인다. */}
        {commands.failure !== null && commands.failure.kind === 'message' && <LoadFailed>{commands.failure.message}</LoadFailed>}

        {state.status === 'loading' && <Loading />}
        {state.status === 'failed' && state.failure.kind === 'message' && (
          <LoadFailed onRetry={commands.retry}>{state.failure.message}</LoadFailed>
        )}
        <ProjectCards
          noteSlot={noteSlot}
          projects={state.status === 'ready' ? state.projects : null}
          add={
            <AddCard
              open={commands.form !== null}
              busy={commands.busy}
              onOpen={commands.openCreate}
              onSubmit={commands.submitForm}
              onCancel={commands.closeForm}
            />
          }
        />
      </div>
    </WorkspaceLayout>
  )
}

/**
 * 위 줄(검색 · 역할 · 정렬 · 수) · 카드 격자 · 빈 안내. `projects` 가 `null` 이면 목록을 아직 못 받은 것이다(불러오는 중 · 조회 실패). 위 줄은 목록이
 * 하나 이상일 때만 선다 — 빈 목록에는 거를 것이 없다.
 *
 * **격자(`<ul>`)는 상태와 무관하게 늘 같은 자리에 선다** — 추가 카드가 그 안에 있어, 상태마다 다른 자리에 그리면 불러오는 중에 연 폼이 목록이
 * 닿는 순간 새로 마운트되며 친 글을 잃는다(폼의 칸은 `ProjectForm` 의 상태다).
 *
 * **«지금» 은 화면이 설 때 한 번 잰다** — 상대 시각이 렌더마다 흔들리지 않게(검색어를 칠 때마다 «방금» 이 «1분 전» 으로 뛰는 판). 목록을 다시
 * 받으면(만들기 뒤) 이 상자가 그대로라 시각은 그때의 «지금» 으로 남는다 — 몇 분 어긋나도 상대 시각의 뜻은 그대로다.
 */
function ProjectCards(props: { projects: ProjectListItem[] | null; add: ReactElement; noteSlot: HTMLElement | null }): ReactElement {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const fromAddress = queryOf(params)
  /** 검색 글 — 칸이 든다(파일 머리말 «검색 글은 칸이 든다»). 첫 값은 주소에서. */
  const [text, setText] = useState(fromAddress.text)
  /**
   * **주소가 칸 밖에서 바뀌면 칸이 따른다**(뒤로 · 앞으로 가기 · 질의 없는 `/` 로 가는 사이드바 «프로젝트»). 위치가 바뀔 때마다 주소의 글을
   * 칸에 넣는다 — 제 쓰기가 닿은 위치는 칸과 같은 글이라 아무것도 안 바꾼다. 늦게 닿은 제 쓰기가 더 친 칸을 되돌리는 판은 안 선다 — React 가 같은
   * 전이 줄의 위치 갱신을 묶어 마지막 것만 커밋한다(CPU 8배 · 15ms 간격 열 글자 — `build-test/rv-ws-workspace.test.ts` «검색 칸에 한글을 …»).
   */
  const [seenKey, setSeenKey] = useState(location.key)
  if (seenKey !== location.key) {
    setSeenKey(location.key)
    setText(fromAddress.text)
  }
  /** 한글 조합 중(`compositionstart` ~ `compositionend`)에는 주소를 안 고친다 — 자모가 주소에 실리지 않게. 끝나면 끝낸 글을 싣는다. */
  const composing = useRef(false)
  const query: ProjectQuery = { ...fromAddress, text }
  const all = props.projects ?? []
  const shown = filterProjects(all, query)
  const [now] = useState(() => Date.now())

  function change(next: Partial<ProjectQuery>): void {
    setParams(searchOf({ ...query, ...next }), { replace: true })
  }

  function type(value: string): void {
    setText(value)
    if (!composing.current) change({ text: value })
  }

  return (
    <>
      {all.length > 0 && (
        <div className="wb-page-bar">
          <Field label="검색" className="wb-page-search">
            <SearchInput
              placeholder="이름 · 슬러그 · 설명"
              value={text}
              onChange={(event) => type(event.target.value)}
              // 부품은 × 를 눌러도 포커스를 칸에 남겨 조합의 끝(`compositionend`)이 안 온다 — 조합이 끝난 것으로 친다.
              onClear={() => {
                composing.current = false
                type('')
              }}
              onCompositionStart={() => {
                composing.current = true
              }}
              onCompositionEnd={(event) => {
                composing.current = false
                type(event.currentTarget.value)
              }}
            />
          </Field>
          <Field label="역할">
            <NativeSelect value={query.role} onChange={(event) => change({ role: event.target.value as ProjectRole | 'all' })}>
              {ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="정렬">
            <NativeSelect value={query.sort} onChange={(event) => change({ sort: event.target.value as ProjectSort })}>
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      )}
      {/* **수는 제목 곁이다**(`WorkspaceLayout` 의 `titleNote`) — 위 줄의 끝에 두면 넓은 창에서 눈이 닿지 않았다. 거른 수는 이 상자가 알아 그 자리로
          옮겨 그린다. */}
      {props.noteSlot !== null &&
        all.length > 0 &&
        createPortal(
          <Text size="sm" color="muted" data-wb-count="">
            {shown.length === all.length ? `${all.length}개` : `${all.length}개 중 ${shown.length}개`}
          </Text>,
          props.noteSlot,
        )}

      <ul className="wb-cards" aria-label="프로젝트">
        {props.add}
        {shown.map((project) => (
          <ProjectRow key={project.id} project={project} now={now} />
        ))}
      </ul>

      {props.projects !== null && all.length === 0 && (
        <EmptyState title={EMPTY_NOTICE} icon={uiIcon('noProjects')}>
          {EMPTY_HINT}
        </EmptyState>
      )}
      {all.length > 0 && shown.length === 0 && <EmptyState title={NO_MATCH}>{NO_MATCH_HINT}</EmptyState>}
    </>
  )
}

/**
 * 격자 맨 앞의 «프로젝트 추가» 카드(파일 머리말). 닫힌 판은 카드 전체가 단추 하나이고, 연 판은 그 자리가 만들기 폼이다 — 여닫기 · 잠금은 훅의
 * `openCreate` · `closeForm` · `busy` 다(`projects/use-project-commands.tsx` 머리말 «여는 것도 잠근다»).
 *
 * **닫히면 포커스를 단추로 돌린다** — 폼이 단추 자리를 대신하므로, 취소 · Esc 로 폼이 DOM 에서 빠지면 포커스가 `body` 로 떨어져 키보드 사람이
 * 사이드바부터 다시 Tab 해야 한다.
 */
function AddCard(props: {
  open: boolean
  busy: boolean
  onOpen: () => void
  onSubmit: (values: ProjectFormValues) => void
  onCancel: () => void
}): ReactElement {
  const button = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(props.open)
  useEffect(() => {
    if (wasOpen.current && !props.open) button.current?.focus()
    wasOpen.current = props.open
  }, [props.open])

  return (
    <li className="wb-cards-add" data-open={props.open}>
      {props.open ? (
        <Card>
          <CardBody>
            <ProjectForm submitLabel="만들기" busy={props.busy} onSubmit={props.onSubmit} onCancel={props.onCancel} />
          </CardBody>
        </Card>
      ) : (
        // **여는 단추도 잠근다** — 요청 중에는 폼이 이 자리를 대신하고 폼의 «취소» 도 잠겨 지금은 닿지 않는 판이지만, 폼을 요청 중에 닫을 길이
        // 생기면 이 단추가 눌리는 것처럼 보이면서 훅의 `inFlight` 에 막혀 조용히 아무 일도 안 한다.
        <Card className="wb-cards-add-box">
          <Button ref={button} color="neutral" startIcon={uiIcon('add')} disabled={props.busy} onClick={props.onOpen}>
            프로젝트 추가
          </Button>
        </Card>
      )}
    </li>
  )
}

/**
 * 목록의 카드 하나 — 카드 전체가 에디터로 가는 링크(이름 링크를 늘인다) · 역할 표지 · 설명 · 슬러그 · 아래 줄에 멤버 수 · 최근 수정, 그 밑에 보조
 * 단추(공통코드 · 설정). 역할 표지는 보이기만 한다 — 무엇을 열지는 설정 페이지가 역할대로 정한다(`projects/project-filter.ts` 머리말).
 */
function ProjectRow(props: { project: ProjectListItem; now: number }): ReactElement {
  const { project } = props
  const badge = roleBadge(project)

  return (
    <li className="wb-cards-item">
      <Card className="wb-card">
        <CardBody className="wb-card-body">
          <div className="wb-card-head">
            {/* 버튼이 아니라 링크인 것은 주소가 있는 이동이기 때문이다 — 새 탭으로 열거나 주소를 공유할 수 있어야 한다. **카드 전체를 이 링크로
            누른다** — 링크로 `<li>` 를 감싸지 않고 CSS 로 카드 상자만큼 늘인다(`.wb-card-link::after`). 감싸면 안의 보조 단추(링크)가 링크
            안의 링크가 된다. 보이는 글은 이름이고 카드마다 갈리는 이름 «<이름> 열기» 는 `aria-label` 이 싣는다. */}
            <Link
              className="wb-card-link"
              href={`/projects/${project.id}`}
              color="neutral"
              underline="hover"
              weight="semibold"
              aria-label={`${project.name} 열기`}
            >
              {project.name}
            </Link>
            {badge !== '' && (
              <Badge color={badge === 'owner' ? 'primary' : 'default'} data-role={badge}>
                {badge}
              </Badge>
            )}
          </div>
          {/* 설명이 없으면 자리째 없다 — 빈 상태 문구를 넣지 않는다(카드마다 같은 문장이 서면 훑을 때 덮는다). 카드 안의 `<p>` 는 이것 하나다
          (`test/routes/project-list.test.tsx` «설명이 없는 프로젝트도»). 슬러그는 이름 밑이 아니라 카드 바닥의 작은 글이다(아래) — 사람이 프로젝트를
          고르는 단서가 아니다. */}
          {project.description !== null && (
            <Text as="p" color="muted" truncate={2}>
              {project.description}
            </Text>
          )}

          <Text size="sm" color="muted" className="wb-card-meta">
            {`멤버 ${project.memberCount}명 · `}
            <time className="wb-nowrap" dateTime={project.updatedAt} title={project.updatedAt}>
              {relativeTime(project.updatedAt, props.now)}
            </time>
          </Text>
          <div className="wb-card-foot" data-wb-foot="">
            <Text size="sm" color="muted" className="wb-card-slug" data-wb-slug="" title={project.slug}>
              <span className="wb-mono">{project.slug}</span>
            </Text>
            {/* **보조 단추 둘 — 아이콘 + 글.** 아이콘만으로는 «공통코드» 를 못 읽고 `title` 은 터치 기기에서 안 보인다. 보이는 글은 «공통코드» · «설정»
            이고 카드마다 갈리는 이름(«<이름> 공통코드» · «<이름> 설정» — 보이는 글을 품는다)은 `aria-label` 과 `title` 이 든다. 둘 다 모든 멤버에게
            있다 — owner 가 아니면 그 화면이 읽기로만 보인다. */}
            <Button
              color="neutral"
              className="wb-card-action"
              href={`/projects/${project.id}/codes`}
              aria-label={`${project.name} 공통코드`}
              title={`${project.name} 공통코드`}
              startIcon={uiIcon('codes')}
            >
              공통코드
            </Button>
            <Button
              color="neutral"
              className="wb-card-action"
              href={`/projects/${project.id}/settings`}
              aria-label={`${project.name} 설정`}
              title={`${project.name} 설정`}
              startIcon={uiIcon('projectSettings')}
            >
              설정
            </Button>
          </div>
        </CardBody>
      </Card>
    </li>
  )
}

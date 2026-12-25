/**
 * **공통코드 화면의 몸**(`routes/codes.tsx`) — 왼쪽 그룹 목록(이름 · 키 · 항목 수 · 사용 수), 오른쪽 고른 그룹의 항목 표(차례 · 코드값 · 이름 ·
 * 사용 여부 · 사용 수 · 줄 «…»)와 그 아래 사용처(페이지 · 모듈마다 접는 묶음 — 줄은 타입 · 노드 이름 · 조상 이름, 누르면 에디터가 그
 * 페이지를 열고 그 노드를 고른다).
 *
 * - **주소가 고른 것을 든다** — `?group=<키>`(없거나 모르는 키면 첫 그룹) · `?item=<코드값>`(사용처를 그 항목으로 좁힌다). 바꿀 때는 `replace`.
 * - **키 · 코드값은 만든 뒤 못 바꾼다**(서버가 받지 않는다) — 표의 코드값 칸은 글이고, 줄 «…» 에 «이름 바꾸기» 만 있다. 바꾸려면 새 항목을
 *   만들고 다시 묶는다(사용처 목록이 그 작업 목록이다).
 * - **그룹 · 항목은 묻고 나서 지운다**(되돌리기가 없다) — 쓰이면 사용 수 · 첫 다섯 곳 · «연결이 끊기며», 안 쓰이면 되돌릴 수 없다는 것과 그룹에
 *   함께 지워지는 항목 수다. 지운 뒤 포커스는 이웃 줄로 간다 — 항목은 그 줄의 «…», 그룹은 이웃 그룹을 고르고 목록의 그 줄. 이웃이 없으면 만드는
 *   버튼이다(`settleFocus`).
 * - 쓰기가 끝나면(성공이든 실패든) 표와 사용 수를 다시 받는다(관리자 칸과 같은 까닭 — `admin/admin-screen.tsx` 머리말 «표 넷의 공통 꼴»).
 *   이 화면은 셸 밖이라 룸에 안 든다 — 남의 쓰기는 다시 받기 · 새로고침에 보인다.
 * - 꼴은 관리자 칸과 같다 — 목록 | 상세(`pages.css` 의 `.wb-split` — 창이 900px 아래면 목록이 위로) · 표(`shell/page-table.tsx`).
 *   사람 글(이름 · 페이지 제목)은 `isolate` 로 가둔다.
 * - **그룹 찾기는 목록만 거른다**(이름 · 키의 부분 일치 · 대소문자 무시). 친 글은 컴포넌트 상태다 — 주소에 싣지 않는다(주소의 `?group=` 은 고른
 *   그룹이고 찾기 글과 섞이지 않는다 · 주소를 값으로 읽는 칸은 한글 조합이 걸음마다 굳는다 — 정본 «프로젝트 목록» 의 검색 칸). 고른 그룹이
 *   걸러져 목록에 없어도 오른쪽은 그대로다 — 찾기는 고르기가 아니다.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import {
  Alert,
  Badge,
  Button,
  Cell,
  Code,
  EmptyState,
  Field,
  Heading,
  Link,
  List,
  ListItem,
  Row,
  SearchInput,
  Table,
  Text,
  TextInput,
} from '@develma/ui'
import { useSearchParams } from 'react-router'
import { CODE_NAME_MAX, CODE_VALUE_MAX, type CodeGroup, type CodeItem, type UsageHit, type UsageNode } from '@wirebound/schema'
import { useApi } from '../api/context'
import type { CodeUsageCounts } from '../api/client'
import { SignedOut, toFailure, type Failure } from '../api/failure'
import { Outcome, useAdminList } from '../admin/admin-screen'
import { ActionMenu } from '../shell/action-menu'
import { ICONS, uiIcon } from '../shell/icons'
import { isolate } from '../shell/isolate'
import { AskDialog } from '../shell/ask-dialog'
import { PageTable } from '../shell/page-table'
import { ShellDialog } from '../shell/shell-dialog'
import { LoadFailed, Loading } from '../shell/page-parts'

const LOAD_FAILURE = '공통코드 표를 불러오지 못했습니다'
const WRITE_FAILURE = '공통코드를 변경하지 못했습니다'
const USAGE_FAILURE = '사용처를 불러오지 못했습니다'
export const NO_GROUPS = '공통코드 그룹이 없습니다'
export const NO_ITEMS = '항목이 없습니다'
export const NO_USAGE = '사용하는 노드가 없습니다'
export const NO_MATCH = '검색 결과가 없습니다'
/** 지우기 확인 상자가 보이는 사용처 수. */
export const DELETE_PREVIEW = 5
export const BREAKS_REFERENCES = '연결이 끊기며, 노드에는 마지막 이름이 남습니다.'

const KIND_TEXT: Record<UsageHit['kind'], string> = { page: '페이지', module: '모듈' }

interface Table {
  groups: CodeGroup[]
  counts: CodeUsageCounts
}

/** 지울 것 — 그룹이면 `item` 이 없다. */
interface DeleteTarget {
  group: CodeGroup
  item?: CodeItem
  uses: number
  hits: UsageHit[]
}

/** 안 쓰이는 것을 지울 때의 문장. */
function deleteSentence({ group, item }: DeleteTarget): string {
  if (item !== undefined) return `‘${isolate(item.name)}’ 항목입니다. 삭제하면 되돌릴 수 없습니다.`
  if (group.items.length === 0) return `‘${isolate(group.name)}’ 그룹입니다. 삭제하면 되돌릴 수 없습니다.`
  return `‘${isolate(group.name)}’ 그룹입니다. 항목 ${group.items.length}개도 함께 삭제되며 되돌릴 수 없습니다.`
}

/** `order` 에서 `gone` 의 이웃 — 뒤, 없으면 앞에서 가장 가까운, 아직 있는 것. */
function neighborOf(order: readonly string[], gone: string, exists: (key: string) => boolean): string | undefined {
  const at = order.indexOf(gone)
  return [...order.slice(at + 1), ...order.slice(0, at).reverse()].find(exists)
}

/** 이름 상자가 무엇을 만들거나 고치나. */
type NameTarget =
  | { kind: 'create-group' }
  | { kind: 'create-item'; group: CodeGroup }
  | { kind: 'rename-group'; group: CodeGroup }
  | { kind: 'rename-item'; group: CodeGroup; item: CodeItem }

/** 줄에 보이는 조상 이름 — 노드에 가까운 둘까지, 더 깊으면 앞을 «…» 로 줄인다. 같은 이름의 노드를 가르는 단서다(내부 id 는 안 보인다). */
export const TRAIL_SHOWN = 2

export function trailText(node: UsageNode): string {
  const near = node.trail.slice(-TRAIL_SHOWN).map((name) => isolate(name))
  return [...(node.trail.length > TRAIL_SHOWN ? ['…'] : []), ...near].join(' › ')
}

/** 사용처 머리의 요약 — «페이지 N · 모듈 N · 노드 M»(없는 종류는 뺀다). */
export function usageSummary(hits: readonly UsageHit[]): string {
  const kinds = (['page', 'module'] as const)
    .map((kind) => [kind, hits.filter((hit) => hit.kind === kind).length] as const)
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => `${KIND_TEXT[kind]} ${count}`)
  return [...kinds, `노드 ${hits.reduce((sum, hit) => sum + hit.nodes.length, 0)}`].join(' · ')
}

/** 찾기 글이 그 그룹에 맞나 — 이름 · 키의 부분 일치(대소문자 무시). 빈 글(공백만)은 다 맞다. */
export function groupMatches(group: CodeGroup, find: string): boolean {
  const needle = find.trim().toLocaleLowerCase()
  return needle === '' || group.name.toLocaleLowerCase().includes(needle) || group.key.toLocaleLowerCase().includes(needle)
}

/** 사용처 줄 — 페이지면 에디터로 가는 주소, 모듈은 에디터에서 그 노드를 여는 길이 없어 글만이다. */
export function usageHref(projectId: string, hit: UsageHit, nodeId: string): string | null {
  return hit.kind === 'page' ? `/projects/${projectId}/pages/${hit.id}?node=${encodeURIComponent(nodeId)}` : null
}

export function CodesScreen(props: { projectId: string; canEdit: boolean }): ReactElement {
  const api = useApi()
  const [params, setParams] = useSearchParams()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [naming, setNaming] = useState<NameTarget | null>(null)
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null)
  const [find, setFind] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  /** 지우기로 한 것과 그때의 차례 — 포커스를 이웃에 줄 때까지 든다. */
  const removed = useRef<{ group: string; item?: string; order: string[] } | null>(null)

  const { list, stale, reload } = useAdminList<Table>(
    useCallback(async () => {
      const [groups, counts] = await Promise.all([api.listCodes(props.projectId), api.codeUsageCounts(props.projectId)])
      return { groups, counts }
    }, [api, props.projectId]),
    LOAD_FAILURE,
  )

  const groups = list.status === 'ready' ? list.value.groups : []
  const counts = list.status === 'ready' ? list.value.counts : {}
  const selected = groups.find((group) => group.key === params.get('group')) ?? groups[0]
  const itemValue = params.get('item')
  const selectedItem = selected?.items.find((item) => item.value === itemValue)
  const shownGroups = groups.filter((group) => groupMatches(group, find))
  const selectedKey = selected?.key

  // 고른 그룹이 목록 칸 밖(목록이 따로 구른다)이면 그 칸만 굴려 들인다 — 창은 안 굴린다(`scrollIntoView` 는 창까지 굴린다).
  useEffect(() => {
    const scroller = listRef.current
    const pick = scroller?.querySelector('[aria-current]')
    if (scroller === null || scroller === undefined || !(pick instanceof HTMLElement)) return
    const box = scroller.getBoundingClientRect()
    const at = pick.getBoundingClientRect()
    if (at.top < box.top) scroller.scrollTop -= box.top - at.top
    else if (at.bottom > box.bottom) scroller.scrollTop += at.bottom - box.bottom
  }, [selectedKey, list.status])

  function choose(group: string, item?: string): void {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('group', group)
        if (item === undefined) next.delete('item')
        else next.set('item', item)
        return next
      },
      { replace: true },
    )
  }

  /** 쓰기 하나 — 끝나면(실패여도) 표를 다시 받는다. */
  async function write(run: () => Promise<unknown>, success: string): Promise<boolean> {
    setBusy(true)
    setDone(null)
    setFailure(null)
    let ok = false
    try {
      await run()
      setDone(success)
      ok = true
    } catch (caught) {
      setFailure(toFailure(caught, WRITE_FAILURE))
    }
    await reload()
    setBusy(false)
    return ok
  }

  /**
   * 지운 뒤의 포커스(머리말). 쓰기가 끝난 렌더와 확인 창이 다 닫힌 때 둘 다 부른다 — 어느 쪽이 늦을지 모른다. 그 사이 사람이 다른 데로 옮긴
   * 포커스는 안 뺏는다: `body` 이거나 지운 것의 «…» 가 있던 상세 칸 안일 때만 옮긴다.
   */
  function settleFocus(): void {
    const gone = removed.current
    if (gone === null || busy || list.status !== 'ready') return
    const active = document.activeElement
    if (active !== null && active.closest('[role="alertdialog"]') !== null) return
    removed.current = null
    const group = groups.find((entry) => entry.key === gone.group)
    // 못 지웠으면 그대로 둔다.
    if (gone.item === undefined ? group !== undefined : group?.items.some((item) => item.value === gone.item) !== false) return
    if (active !== null && active !== document.body && active.closest('[data-wb-code-detail]') === null) return
    const target =
      gone.item === undefined
        ? listRef.current?.querySelector<HTMLElement>('[aria-current]')
        : document
            .querySelectorAll<HTMLElement>('[data-wb-code-detail] tbody tr')
            [
              group!.items.findIndex(
                (item) => item.value === neighborOf(gone.order, gone.item!, (value) => group!.items.some((entry) => entry.value === value)),
              )
            ]?.querySelector<HTMLElement>('.wb-row-more button')
    ;(target ?? document.querySelector<HTMLElement>(gone.item === undefined ? '[data-wb-add-group]' : '[data-wb-add-item]'))?.focus()
  }
  // **렌더마다 돈다** — 지운 줄이 빠지고 잠금이 풀린 렌더를 기다린다.
  useLayoutEffect(settleFocus)

  /**
   * 지우기 — **늘 사용처를 한 번 묻고** 그 답으로 확인 창을 세운다. 화면의 사용 수(`counts`)로 쓰지 않는다 — 이 화면은 룸에 안 들어 그 수가 연 때의
   * 값이라, 연 뒤 다른 탭 · 다른 사람이 묶은 것을 안 쓰인다고 말한다. 그룹과 함께 지워질 항목 수도 같은 까닭으로 다시 읽는다. 조회가 실패하면
   * 묻지도 지우지도 않는다.
   */
  async function askDelete(group: CodeGroup, item?: CodeItem): Promise<void> {
    setBusy(true)
    let hits: UsageHit[]
    let fresh = group
    try {
      const [usage, table] = await Promise.all([
        api.codeUsage(props.projectId, group.key, item?.value),
        item === undefined ? api.listCodes(props.projectId) : null,
      ])
      hits = usage
      fresh = table?.find((entry) => entry.key === group.key) ?? group
    } catch (caught) {
      setFailure(toFailure(caught, USAGE_FAILURE))
      setBusy(false)
      return
    }
    setBusy(false)
    const uses = hits.reduce((sum, hit) => sum + hit.nodes.length, 0)
    setDeleting({ group: fresh, uses, hits, ...(item === undefined ? {} : { item }) })
  }

  async function remove(group: CodeGroup, item?: CodeItem): Promise<void> {
    setDeleting(null)
    if (item === undefined) {
      // 찾기로 거른 목록이면 보이는 이웃이 먼저다.
      const shown = shownGroups.some((entry) => entry.key === group.key) && shownGroups.length > 1 ? shownGroups : groups
      const order = shown.map((entry) => entry.key)
      const next = neighborOf(order, group.key, () => true)
      removed.current = { group: group.key, order }
      await write(
        async () => {
          await api.deleteCodeGroup(props.projectId, group.key)
          // 표를 다시 받기 전에 고른다 — 나중에 고르면 첫 그룹이 잠깐 선다.
          if (next !== undefined) choose(next)
        },
        `‘${isolate(group.name)}’ 그룹을 삭제했습니다.`,
      )
    } else {
      removed.current = { group: group.key, item: item.value, order: group.items.map((entry) => entry.value) }
      await write(() => api.deleteCodeItem(props.projectId, group.key, item.value), `‘${isolate(item.name)}’ 항목을 삭제했습니다.`)
      if (itemValue === item.value) choose(group.key)
    }
  }

  function move(group: CodeGroup, by: -1 | 1, item?: CodeItem): void {
    if (item === undefined) {
      const at = groups.findIndex((entry) => entry.key === group.key)
      void write(
        () => api.updateCodeGroup(props.projectId, group.key, { sortOrder: at + by }),
        `‘${isolate(group.name)}’ 그룹을 이동했습니다.`,
      )
    } else {
      const at = group.items.findIndex((entry) => entry.value === item.value)
      void write(
        () => api.updateCodeItem(props.projectId, group.key, item.value, { sortOrder: at + by }),
        `‘${isolate(item.name)}’ 항목을 이동했습니다.`,
      )
    }
  }

  if (list.status === 'failed' && list.failure.kind === 'signed-out') return <SignedOut />
  if (failure !== null && failure.kind === 'signed-out') return <SignedOut />

  return (
    <>
      {props.canEdit && (
        <div className="wb-page-bar">
          <Button data-wb-add-group="" disabled={busy} onClick={() => setNaming({ kind: 'create-group' })} startIcon={uiIcon('add')}>
            그룹 만들기
          </Button>
        </div>
      )}
      <Outcome done={done} failure={failure?.kind === 'message' ? failure.message : null} stale={stale} />
      {list.status === 'loading' && <Loading />}
      {list.status === 'failed' && list.failure.kind === 'message' && (
        <LoadFailed onRetry={() => void reload()}>{list.failure.message}</LoadFailed>
      )}
      {list.status === 'ready' && groups.length === 0 && <EmptyState title={NO_GROUPS} />}
      {list.status === 'ready' && selected !== undefined && (
        <div className="wb-split">
          <div className="wb-page-stack">
            <SearchInput
              aria-label="그룹 검색"
              placeholder="이름 · 키"
              value={find}
              onChange={(event) => setFind(event.target.value)}
              onClear={() => setFind('')}
            />
            {shownGroups.length === 0 ? (
              <EmptyState title={NO_MATCH} />
            ) : (
              <div className="wb-pick-list" ref={listRef}>
                <List aria-label="공통코드 그룹" wrap>
                  {shownGroups.map((group) => (
                    <ListItem
                      key={group.key}
                      isCurrent={group.key === selected.key}
                      onClick={() => choose(group.key)}
                      title={<span data-wb-name="">{isolate(group.name)}</span>}
                    >{`${group.key} · 항목 ${group.items.length}${counts[group.key]?.group ? ` · 사용 ${counts[group.key]?.group}` : ''}`}</ListItem>
                  ))}
                </List>
              </div>
            )}
          </div>
          <section className="wb-page-stack" aria-label={`그룹 ${selected.name}`} data-wb-code-detail="">
            <div className="wb-page-bar">
              <Heading level={2} size="title">
                {isolate(selected.name)}
              </Heading>
              <Text color="muted" data-wb-key="">
                {selected.key}
              </Text>
              {props.canEdit && (
                <div className="wb-page-actions wb-end">
                  <Button
                    color="neutral"
                    disabled={busy}
                    data-wb-add-item=""
                    onClick={() => setNaming({ kind: 'create-item', group: selected })}
                    startIcon={uiIcon('add')}
                  >
                    항목 추가
                  </Button>
                  <ActionMenu
                    label={`‘${selected.name}’ 그룹 더 보기`}
                    items={[
                      {
                        key: 'rename',
                        label: '이름 바꾸기',
                        icon: ICONS.rename,
                        onSelect: () => setNaming({ kind: 'rename-group', group: selected }),
                      },
                      {
                        key: 'up',
                        label: '위로',
                        icon: ICONS.moveUp,
                        disabled: groups[0]?.key === selected.key,
                        onSelect: () => move(selected, -1),
                      },
                      {
                        key: 'down',
                        label: '아래로',
                        icon: ICONS.moveDown,
                        disabled: groups.at(-1)?.key === selected.key,
                        onSelect: () => move(selected, 1),
                      },
                      { key: 'delete', label: '삭제', icon: ICONS.remove, danger: true, onSelect: () => void askDelete(selected) },
                    ]}
                  />
                </div>
              )}
            </div>
            {selected.items.length === 0 ? (
              <EmptyState title={NO_ITEMS} />
            ) : (
              <PageTable
                label="공통코드 항목"
                columns={['순서', '코드값', '이름', '사용 여부', '사용 수']}
                actions
                rowHeader="이름"
                // 옆에 그룹 목록이 서서 창 1200px 안팎에서도 표의 자리가 640px 보다 좁다.
                stackUnder={480}
              >
                {selected.items.map((item, index) => (
                  <Row key={item.value} id={item.value}>
                    <Cell>{index + 1}</Cell>
                    <Cell>{item.value}</Cell>
                    <Cell>
                      {/* 줄은 `aria-current` 를 못 받는다 — 아래 «사용처» 가 어느 항목의 것인지 이름이 말한다. */}
                      {item === selectedItem ? <strong aria-current="true">{isolate(item.name)}</strong> : isolate(item.name)}
                    </Cell>
                    <Cell>{item.active ? '사용' : <Badge>사용 안 함</Badge>}</Cell>
                    <Cell>
                      <Button
                        size="sm"
                        buttonStyle="plain"
                        color="primary"
                        sizing="compact"
                        onClick={() => choose(selected.key, item.value)}
                      >{`${counts[selected.key]?.items[item.value] ?? 0}곳`}</Button>
                    </Cell>
                    <Cell align="end" nowrap label="" className="wb-row-more">
                      {props.canEdit && (
                        <ActionMenu
                          label={`‘${item.name}’ 더 보기`}
                          items={[
                            {
                              key: 'rename',
                              label: '이름 바꾸기',
                              icon: ICONS.rename,
                              onSelect: () => setNaming({ kind: 'rename-item', group: selected, item }),
                            },
                            {
                              key: 'active',
                              label: item.active ? '사용 안 함으로 변경' : '사용으로 변경',
                              onSelect: () =>
                                void write(
                                  () => api.updateCodeItem(props.projectId, selected.key, item.value, { active: !item.active }),
                                  `‘${isolate(item.name)}’ 항목을 ${item.active ? '사용 안 함' : '사용'}으로 변경했습니다.`,
                                ),
                            },
                            {
                              key: 'up',
                              label: '위로',
                              icon: ICONS.moveUp,
                              disabled: index === 0,
                              onSelect: () => move(selected, -1, item),
                            },
                            {
                              key: 'down',
                              label: '아래로',
                              icon: ICONS.moveDown,
                              disabled: index === selected.items.length - 1,
                              onSelect: () => move(selected, 1, item),
                            },
                            {
                              key: 'delete',
                              label: '삭제',
                              icon: ICONS.remove,
                              danger: true,
                              onSelect: () => void askDelete(selected, item),
                            },
                          ]}
                        />
                      )}
                    </Cell>
                  </Row>
                ))}
              </PageTable>
            )}
            <UsageList
              key={`${selected.key}\n${selectedItem?.value ?? ''}`}
              projectId={props.projectId}
              group={selected}
              item={selectedItem}
              revision={list.value}
              onAll={() => choose(selected.key)}
            />
          </section>
        </div>
      )}

      {naming !== null && (
        <NameDialog
          target={naming}
          busy={busy}
          problem={failure?.kind === 'message' ? failure.message : null}
          onClose={() => {
            setNaming(null)
            setFailure(null)
          }}
          onSubmit={async (key, name) => {
            const target = naming
            const ok = await write(
              async () => {
                if (target.kind === 'create-group') await api.createCodeGroup(props.projectId, { key, name })
                else if (target.kind === 'create-item') await api.createCodeItem(props.projectId, target.group.key, { value: key, name })
                else if (target.kind === 'rename-group') await api.updateCodeGroup(props.projectId, target.group.key, { name })
                else await api.updateCodeItem(props.projectId, target.group.key, target.item.value, { name })
              },
              `‘${isolate(name)}’ 저장했습니다.`,
            )
            if (!ok) return
            setNaming(null)
            if (target.kind === 'create-group') choose(key)
          }}
        />
      )}

      <AskDialog
        isOpen={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        tone="danger"
        title={deleting?.item === undefined ? '공통코드 그룹을 삭제할까요?' : '공통코드 항목을 삭제할까요?'}
        description={
          deleting === null
            ? undefined
            : deleting.uses === 0
              ? deleteSentence(deleting)
              : `‘${isolate(deleting.item?.name ?? deleting.group.name)}’ 사용처 ${deleting.uses}곳의 ${BREAKS_REFERENCES}`
        }
        onAfterClose={settleFocus}
        confirmLabel="삭제"
        isConfirmDisabled={busy}
        onConfirm={() => {
          if (deleting !== null) void remove(deleting.group, deleting.item)
        }}
      >
        {deleting !== null && deleting.uses > 0 && (
          <ul className="wb-dialog-list" aria-label="연결이 끊기는 사용처">
            {deleting.hits
              .flatMap((hit) => hit.nodes.map((node) => ({ hit, node })))
              .slice(0, DELETE_PREVIEW)
              .map(({ hit, node }) => (
                <li key={`${hit.id}\n${node.nodeId}`}>{`${KIND_TEXT[hit.kind]} ${isolate(hit.title)} › ${isolate(node.name)}`}</li>
              ))}
          </ul>
        )}
      </AskDialog>
    </>
  )
}

/** 고른 그룹(· 항목)의 사용처. 표가 바뀔 때마다(`revision`) 다시 읽는다. */
function UsageList(props: {
  projectId: string
  group: CodeGroup
  item: CodeItem | undefined
  revision: unknown
  onAll: () => void
}): ReactElement {
  const api = useApi()
  const { group, item, projectId, revision } = props
  const { list, reload } = useAdminList<UsageHit[]>(
    // `revision` 은 다시 읽을 때를 알릴 뿐이다 — 표를 다시 받으면 새 객체다.
    useCallback(() => api.codeUsage(projectId, group.key, item?.value), [api, projectId, group.key, item?.value, revision]),
    USAGE_FAILURE,
  )
  const scope = `‘${isolate(item === undefined ? group.name : item.name)}’`
  return (
    <section className="wb-page-stack" aria-label="사용처">
      <div className="wb-page-bar">
        <Heading level={3} size="title">
          사용처
        </Heading>
        <Text color="muted" data-wb-key="">
          {list.status === 'ready' ? `${scope} · ${usageSummary(list.value)}` : scope}
        </Text>
        {item !== undefined && (
          <Button color="neutral" onClick={props.onAll}>
            그룹 전체 보기
          </Button>
        )}
      </div>
      {list.status === 'loading' && <Loading />}
      {list.status === 'failed' && list.failure.kind === 'message' && (
        <LoadFailed onRetry={() => void reload()}>{list.failure.message}</LoadFailed>
      )}
      {list.status === 'ready' && list.value.length === 0 && <EmptyState title={NO_USAGE} />}
      {list.status === 'ready' && list.value.length > 0 && (
        <ul className="wb-lines" aria-label="사용처 목록">
          {list.value.map((hit) => (
            <li key={`${hit.kind}\n${hit.id}`}>
              {/* 묶음 — 페이지(· 모듈) 이름과 노드 수. 처음에는 펴 둔다 — 접는 것은 훑는 사람의 몫이다. */}
              <details open>
                <summary className="wb-usage-head">
                  {`${KIND_TEXT[hit.kind]} ${isolate(hit.title)}`}
                  <Badge className="wb-badge">{hit.nodes.length}</Badge>
                </summary>
                <ul className="wb-usage">
                  {hit.nodes.map((node) => {
                    const href = usageHref(projectId, hit, node.nodeId)
                    const line = (
                      <>
                        <Code>{node.type}</Code>
                        <span className="wb-usage-name">{isolate(node.name)}</span>
                        {node.trail.length > 0 && (
                          <Text size="sm" color="muted">
                            {trailText(node)}
                          </Text>
                        )}
                      </>
                    )
                    return (
                      <li data-wb-usage="" key={node.nodeId}>
                        {href === null ? (
                          <span className="wb-usage-line">{line}</span>
                        ) : (
                          <Link className="wb-usage-line" color="neutral" underline="hover" href={href}>
                            {line}
                          </Link>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** 만들기 · 이름 바꾸기 상자. 만들기는 키(코드값)와 이름, 바꾸기는 이름만 — 키는 만든 뒤 못 바꾼다. */
function NameDialog(props: {
  target: NameTarget
  busy: boolean
  /** 앞 저장이 거절된 문장 — 상자가 뒤 화면을 막아 상자 안에 보인다. */
  problem: string | null
  onClose: () => void
  onSubmit: (key: string, name: string) => Promise<void>
}): ReactElement {
  const { target } = props
  const creates = target.kind === 'create-group' || target.kind === 'create-item'
  const keyLabel = target.kind === 'create-group' ? '그룹 키(대문자, 숫자, 밑줄)' : '코드값'
  const [key, setKey] = useState('')
  const [name, setName] = useState(
    target.kind === 'rename-group' ? target.group.name : target.kind === 'rename-item' ? target.item.name : '',
  )
  const title =
    target.kind === 'create-group'
      ? '공통코드 그룹 만들기'
      : target.kind === 'create-item'
        ? `‘${isolate(target.group.name)}’ 항목 추가`
        : '이름 바꾸기'
  return (
    <ShellDialog open title={title} onClose={props.onClose}>
      <form
        className="wb-page-stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void props.onSubmit(key.trim(), name.trim())
        }}
      >
        {creates && (
          <>
            <Field label={keyLabel}>
              <TextInput
                type="text"
                value={key}
                maxLength={CODE_VALUE_MAX}
                disabled={props.busy}
                onChange={(event) => setKey(event.target.value)}
              />
            </Field>
          </>
        )}
        <Field label="이름">
          <TextInput
            type="text"
            value={name}
            maxLength={CODE_NAME_MAX}
            disabled={props.busy}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        {props.problem !== null && (
          <Alert color="danger" live="assertive">
            {props.problem}
          </Alert>
        )}
        <div className="wb-page-actions wb-page-end">
          <Button color="neutral" onClick={props.onClose}>
            취소
          </Button>
          <Button type="submit" disabled={props.busy}>
            {creates ? '만들기' : '저장'}
          </Button>
        </div>
      </form>
    </ShellDialog>
  )
}

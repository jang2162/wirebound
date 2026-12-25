/**
 * **관리자 › 프로젝트** — `/admin/projects`(설계 `docs/superpowers/specs/2026-10-31-workspace-admin-design.md` «관리자 › 프로젝트»).
 *
 * - 표: 이름 · 슬러그 · owner(들 — 비활성 owner 는 표지) · 멤버 수 · 최근 수정. 위에 «활성 owner 가 없는 프로젝트 N» 경고와 그것만 보는 거름.
 * - **«owner 넘기기» 는 `hasActiveOwner === false` 줄에만 있다**(사용자가 정했다). 대상은 활성 사용자 하나(자기 자신도 된다). 서버도 같은 조건을
 *   판정한다 — 그 사이 활성 owner 가 생겼으면 409 문장이 그 자리에 선다.
 * - **이름은 내가 멤버인 프로젝트만 링크다** — 관리자는 멤버가 아닌 프로젝트의 내용을 못 연다(설계 «반목표»). 멤버인지는 내 프로젝트 목록
 *   (`listProjects`)으로 가른다 — 이 표의 응답에는 내 멤버십이 없다. 목록을 못 받으면 링크를 하나도 안 단다(열리지 않는 링크를 달지 않는다).
 */
import { useCallback, useEffect, useId, useState, type ReactElement } from 'react'
import { Alert, Badge, Button, Cell, Checkbox, EmptyState, Field, Link, NativeSelect, Row, SearchInput, Text } from '@develma/ui'
import { PageTable } from '../shell/page-table'
import { useApi } from '../api/context'
import { SignedOut, toFailure, type Failure } from '../api/failure'
import type { AdminProject, AdminUser } from '../api/types'
import { useSessionUser } from '../session/session-context'
import { ActionMenu } from '../shell/action-menu'
import { ICONS } from '../shell/icons'
import { isolate } from '../shell/isolate'
import { ShellDialog } from '../shell/shell-dialog'
import { matchesText, Outcome, useAdminList } from './admin-screen'
import { When } from '../shell/when'
import { LoadFailed, Loading } from '../shell/page-parts'

const LOAD_FAILURE = '프로젝트 목록을 불러오지 못했습니다'
const WRITE_FAILURE = '소유자를 지정하지 못했습니다'
const USERS_FAILURE = '사용자 목록을 불러오지 못했습니다'
export const NO_MATCH = '검색 결과가 없습니다'

export function ProjectsSection(): ReactElement {
  const api = useApi()
  const [text, setText] = useState('')
  const [ownerless, setOwnerless] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [moving, setMoving] = useState<AdminProject | null>(null)

  const {
    list: state,
    stale,
    reload,
  } = useAdminList(
    useCallback(async () => {
      const [projects, mine] = await Promise.all([
        api.listAdminProjects(),
        api.listProjects().then(
          (list): ReadonlySet<string> => new Set(list.map((project) => project.id)),
          () => new Set<string>(),
        ),
      ])
      return { projects, mine }
    }, [api]),
    LOAD_FAILURE,
  )

  if (state.status === 'failed' && state.failure.kind === 'signed-out') return <SignedOut />
  if (failure !== null && failure.kind === 'signed-out') return <SignedOut />

  const missing = state.status === 'ready' ? state.value.projects.filter((project) => !project.hasActiveOwner).length : 0
  const shown =
    state.status === 'ready'
      ? state.value.projects.filter((project) => (!ownerless || !project.hasActiveOwner) && matchesText(text, [project.name, project.slug]))
      : []

  return (
    <>
      {missing > 0 && (
        <Alert color="warn" live="polite">
          {`활성 소유자가 없는 프로젝트가 ${missing}개 있습니다. 더 보기 메뉴에서 소유자를 지정하세요.`}
        </Alert>
      )}
      <div className="wb-page-bar">
        <Field label="검색" className="wb-page-search">
          <SearchInput
            placeholder="이름 · 슬러그"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onClear={() => setText('')}
          />
        </Field>
        <Checkbox className="wb-bar-check" isSelected={ownerless} onChange={setOwnerless}>
          활성 소유자가 없는 프로젝트만
        </Checkbox>
      </div>
      <Outcome done={done} failure={failure?.kind === 'message' ? failure.message : null} stale={stale} />
      {state.status === 'loading' && <Loading />}
      {state.status === 'failed' && state.failure.kind === 'message' && (
        <LoadFailed onRetry={() => void reload()}>{state.failure.message}</LoadFailed>
      )}
      {state.status === 'ready' && shown.length === 0 && <EmptyState title={NO_MATCH} />}
      {state.status === 'ready' && shown.length > 0 && (
        <PageTable label="프로젝트" columns={['이름', '슬러그', 'owner', '멤버', '최근 수정']} actions>
          {shown.map((project) => (
            <Row key={project.id} id={project.id}>
              <Cell>
                {state.value.mine.has(project.id) ? (
                  <Link href={`/projects/${project.id}`}>{isolate(project.name)}</Link>
                ) : (
                  isolate(project.name)
                )}
              </Cell>
              <Cell wide>{project.slug}</Cell>
              <Cell>
                {project.owners.length === 0
                  ? '-'
                  : project.owners.map((owner, index) => (
                      <span key={owner.id}>
                        {index > 0 && ' · '}
                        {isolate(owner.name)}
                        {!owner.active && <Badge className="wb-badge">비활성</Badge>}
                      </span>
                    ))}
                {!project.hasActiveOwner && (
                  <Text as="div" size="sm" color="muted">
                    활성 소유자 없음
                  </Text>
                )}
              </Cell>
              <Cell>{`${project.memberCount}명`}</Cell>
              <Cell>
                <When iso={project.updatedAt} />
              </Cell>
              <Cell align="end" nowrap label="" className="wb-row-more">
                {!project.hasActiveOwner && (
                  <ActionMenu
                    label={`${project.name} 더 보기`}
                    items={[{ key: 'owner', label: '소유자 지정', icon: ICONS.transferOwner, onSelect: () => setMoving(project) }]}
                  />
                )}
              </Cell>
            </Row>
          ))}
        </PageTable>
      )}
      {moving !== null && (
        <OwnerDialog
          project={moving}
          onClose={() => {
            setMoving(null)
            void reload()
          }}
          onDone={(said) => {
            setMoving(null)
            setFailure(null)
            setDone(said)
            void reload()
          }}
        />
      )}
    </>
  )
}

/**
 * owner 넘기기 상자 — 활성 사용자 목록에서 하나를 고른다(자기 자신 포함). 서버 거절(409 그새 생김 · 400 대상 비활성)은 상자 안에 서버 문장으로
 * 서고 목록은 닫을 때 다시 받는다 — 409 면 그 줄의 «…» 가 사라진다.
 */
function OwnerDialog(props: { project: AdminProject; onClose: () => void; onDone: (said: string) => void }): ReactElement {
  const api = useApi()
  const me = useSessionUser()
  const [users, setUsers] = useState<AdminUser[] | 'loading' | 'failed'>('loading')
  const [picked, setPicked] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Failure | null>(null)
  const sentence = useId()

  useEffect(() => {
    const leave = new AbortController()
    void (async () => {
      try {
        const list = await api.listAdminUsers({ cancel: leave.signal })
        if (!leave.signal.aborted) setUsers(list.filter((user) => user.active))
      } catch {
        if (!leave.signal.aborted) setUsers('failed')
      }
    })()
    return () => leave.abort()
  }, [api])

  async function submit(): Promise<void> {
    if (busy || picked === '' || !Array.isArray(users)) return
    const target = users.find((user) => user.id === picked)
    setBusy(true)
    setProblem(null)
    try {
      await api.transferProjectOwner(props.project.id, picked)
      props.onDone(`‘${isolate(props.project.name)}’ 프로젝트의 소유자를 지정했습니다(${isolate(target?.name ?? '')}).`)
    } catch (caught) {
      setProblem(toFailure(caught, WRITE_FAILURE))
      setBusy(false)
    }
  }

  if (problem !== null && problem.kind === 'signed-out') return <SignedOut />

  return (
    <ShellDialog open title="소유자 지정" onClose={props.onClose} describedBy={sentence}>
      <form
        className="wb-page-stack"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Text as="p" id={sentence}>
          {`‘${isolate(props.project.name)}’ 프로젝트의 소유자로 지정할 사용자를 선택하세요. 멤버가 아니면 멤버로 추가됩니다.`}
        </Text>
        <Text as="p">비활성 소유자의 역할은 유지됩니다. 다시 활성화하면 소유자 권한을 되찾습니다.</Text>
        {users === 'loading' && <Loading />}
        {users === 'failed' && (
          <Alert color="danger" live="assertive">
            {USERS_FAILURE}
          </Alert>
        )}
        {Array.isArray(users) && (
          <>
            <Field label="새 소유자">
              <NativeSelect value={picked} disabled={busy} onChange={(event) => setPicked(event.target.value)}>
                <option value="">사용자 선택</option>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {`${isolate(user.name)} (${isolate(user.email)})${user.id === me?.id ? ' (나)' : ''}`}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </>
        )}
        {problem !== null && problem.kind === 'message' && (
          <Alert color="danger" live="assertive">
            {problem.message}
          </Alert>
        )}
        <div className="wb-page-actions wb-page-end">
          <Button color="neutral" onClick={props.onClose}>
            취소
          </Button>
          <Button type="submit" disabled={busy || picked === ''}>
            지정
          </Button>
        </div>
      </form>
    </ShellDialog>
  )
}

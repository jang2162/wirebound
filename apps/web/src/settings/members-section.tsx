/**
 * 설정 페이지의 **«멤버»** 절 — 목록(모든 역할) · 초대 · 역할 바꾸기 · 제외(owner — `projectAbilities(role).manageMembers`). api 는
 * `GET · POST · PATCH · DELETE /api/projects/:projectId/members`(서버 README 「엔드포인트」).
 *
 * - **서버 문장을 그대로 옮긴다** — 없는 계정 404 · 이미 멤버 409 · 마지막 owner 409 · 역할 부족 403. 화면이 문안을 다시 쓰면 서버가
 *   이유를 바꿔도 옛 이유를 말한다(`api/failure.tsx` 머리말).
 * - **성공이든 실패든 목록을 다시 받는다** — 받은 줄만 고쳐 그리면 그 사이 다른 owner 가 바꾼 것과 갈린다. 역할 고르개는 받은
 *   목록의 값에 매인 제어 값이라, 거절된 바꾸기(마지막 owner 강등 409)는 다시 받기 전에도 고르개에 남지 않는다.
 * - **나를 바꾸면 페이지가 역할을 다시 읽는다**(`onSelfChanged`) — 설정 페이지는 실시간 룸에 없어 권한 바뀜 통지를 못 받는다(에디터
 *   셸만 받는다 — `routes/editor.tsx`의 `roleNotice`). 다시 읽으면 owner 칸(이 절 · «일반» · «테마»)이 새 역할로 닫히고, 나를 뺐으면
 *   다음 조회가 404 라 페이지가 «찾을 수 없음»이 된다. **남이 나를 바꾼 것은 다시 읽기 전까지 모른다** — 서버가 막는다(403 · 404).
 * - **제외는 확인 창을 지난다** — 그 사람의 그 프로젝트 토큰까지 함께 지워진다(서버). 창은 연타의 둘째 누름을 버린다
 *   (`shell/ask-dialog.tsx`). 재는 자: [Chrome] `build-test/members-confirm.test.ts`.
 *
 * **비활성 사용자는 «비활성» 표지로 선다** — 비활성화해도 멤버 행은 그대로다(이력 · owner 복귀 — 설계 `2026-10-31-workspace-admin-design.md`
 * «비활성화»). 역할 고르개 · 제외는 그대로 둔다 — 비활성 owner 도 행은 owner 다.
 *
 * 멤버 줄의 `member.role` 은 **그 멤버의** 역할(보이고 바꿀 값)이고 `member.userId === me` 는 «이 줄이 나인가»다 — 부르는 사람의
 * 권한 판정은 `projectAbilities(project.role)` 하나다. 두 글자 자(`test/role-access.test.ts` 의 `.role` · `test/lock/one-verdict.test.ts` 의
 * 소유자 비교)가 이 파일을 «판정한 예외»로 든다.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { Badge, Button, Field, List, ListItem, NativeSelect, Text, TextInput } from '@develma/ui'
import { useApi } from '../api/context'
import { SignedOut, toFailure, type Failure } from '../api/failure'
import type { ProjectMember, ProjectRole, ProjectView } from '../api/types'
import { projectAbilities } from '../projects/project-actions'
import { useSessionUser } from '../session/session-context'
import { roleName } from '../projects/role-name'
import { isolate } from '../shell/isolate'
import { AskDialog } from '../shell/ask-dialog'
import { LoadFailed, Loading, PageSection } from '../shell/page-parts'

const LOAD_FAILURE = '멤버 목록을 불러오지 못했습니다'
const WRITE_FAILURE = '멤버를 변경하지 못했습니다'
const ROLES: readonly ProjectRole[] = ['owner', 'editor', 'viewer']

type ListState = { status: 'loading' } | { status: 'failed'; failure: Failure } | { status: 'ready'; members: ProjectMember[] }

export function MembersSection(props: { project: ProjectView; onSelfChanged: () => void }): ReactElement {
  const api = useApi()
  const me = useSessionUser()
  const { project, onSelfChanged } = props
  const manage = projectAbilities(project.role).manageMembers
  const [state, setState] = useState<ListState>({ status: 'loading' })
  const [failure, setFailure] = useState<Failure | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<ProjectMember | null>(null)
  const [email, setEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<ProjectRole>('editor')

  const load = useCallback(async (): Promise<void> => {
    try {
      setState({ status: 'ready', members: await api.listMembers(project.id) })
    } catch (caught) {
      setState({ status: 'failed', failure: toFailure(caught, LOAD_FAILURE) })
    }
  }, [api, project.id])

  useEffect(() => {
    void load()
  }, [load])

  /** 쓰기 하나 — 실패는 문장으로, 끝나면 목록을 다시 받는다. 나를 바꾼 쓰기가 성공하면 페이지가 역할을 다시 읽는다. */
  async function write(run: () => Promise<unknown>, self: boolean): Promise<boolean> {
    setBusy(true)
    setFailure(null)
    let ok = false
    try {
      await run()
      ok = true
    } catch (caught) {
      setFailure(toFailure(caught, WRITE_FAILURE))
    }
    await load()
    setBusy(false)
    if (ok && self) onSelfChanged()
    return ok
  }

  async function invite(): Promise<void> {
    if (busy || email === '') return
    if (await write(() => api.addMember(project.id, email, inviteRole), false)) setEmail('')
  }

  if (state.status === 'failed' && state.failure.kind === 'signed-out') return <SignedOut />
  if (failure !== null && failure.kind === 'signed-out') return <SignedOut />

  return (
    <PageSection title="멤버" titleHidden>
      {manage && (
        <form
          className="wb-page-bar"
          onSubmit={(event) => {
            event.preventDefault()
            void invite()
          }}
        >
          <Field label="초대할 이메일" className="wb-page-search">
            <TextInput type="email" value={email} disabled={busy} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <Field label="초대할 역할">
            <RoleSelect value={inviteRole} busy={busy} onChange={setInviteRole} />
          </Field>
          <Button type="submit" disabled={busy || email === ''}>
            초대
          </Button>
        </form>
      )}
      {failure !== null && failure.kind === 'message' && <LoadFailed>{failure.message}</LoadFailed>}
      {state.status === 'loading' && <Loading />}
      {state.status === 'failed' && state.failure.kind === 'message' && (
        <LoadFailed onRetry={() => void load()}>{state.failure.message}</LoadFailed>
      )}
      {state.status === 'ready' && (
        <List aria-label="멤버" wrap divider>
          {state.members.map((member) => {
            const { userId, name } = member
            const self = member.userId === me?.id
            return (
              <ListItem
                key={userId}
                title={
                  <>
                    {isolate(name)}
                    {!member.active && <Badge className="wb-badge">비활성</Badge>}
                  </>
                }
                action={
                  manage ? (
                    <>
                      <RoleSelect
                        label={`${name}의 역할`}
                        small
                        value={member.role}
                        busy={busy}
                        onChange={(next) => void write(() => api.updateMemberRole(project.id, userId, next), self)}
                      />
                      <Button
                        size="sm"
                        color="danger"
                        disabled={busy}
                        aria-label={`${isolate(name)} 내보내기`}
                        onClick={() => setConfirming(member)}
                      >
                        내보내기
                      </Button>
                    </>
                  ) : (
                    <Text color="muted">{roleName(member.role)}</Text>
                  )
                }
              >
                {isolate(member.email)}
              </ListItem>
            )
          })}
        </List>
      )}
      <AskDialog
        isOpen={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null)
        }}
        tone="danger"
        title={`${isolate(confirming?.name ?? '')} 님을 내보낼까요?`}
        description="이 프로젝트를 볼 수 없게 되고, 이 프로젝트에서 발급한 API 토큰도 삭제됩니다."
        confirmLabel="내보내기"
        onConfirm={() => {
          if (confirming === null) return
          const { userId } = confirming
          void write(() => api.removeMember(project.id, userId), userId === me?.id)
        }}
      />
    </PageSection>
  )
}

function RoleSelect(props: {
  label?: string
  small?: boolean
  value: ProjectRole
  busy: boolean
  onChange: (role: ProjectRole) => void
}): ReactElement {
  return (
    <NativeSelect
      size={props.small === true ? 'sm' : 'md'}
      aria-label={props.label}
      value={props.value}
      disabled={props.busy}
      onChange={(event) => props.onChange(event.target.value as ProjectRole)}
    >
      {ROLES.map((role) => (
        <option key={role} value={role}>
          {roleName(role)}
        </option>
      ))}
    </NativeSelect>
  )
}

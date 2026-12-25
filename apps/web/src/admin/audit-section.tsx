/**
 * **관리자 › 기록** — `/admin/audit`(설계 `docs/superpowers/specs/2026-10-31-workspace-admin-design.md` «관리자 › 기록»). 읽기만 한다 — 기록은
 * 각 행동이 같은 트랜잭션에서 남기고 화면에서 고치거나 지울 수 없다.
 *
 * - 최신이 위. 행동 종류 · 사람으로 거른다(서버 질의 `?action=&actorId=` — 서버 명령(`cli`)은 사람 거름에 없다, 서버가 id 로만 거른다).
 * - **«더 보기» 는 앞 쪽의 `next` 를 `before` 로 싣는다** — 시각을 화면에서 다시 짓지 않는다(서버가 마이크로초까지 적는다 — 밀리초로 자르면
 *   같은 밀리초의 줄이 빠진다. 서버 `repos/admin-audit.ts` 의 `listAdminActions`).
 * - **거름을 바꾸면 첫 쪽부터 다시 받는다.** 앞 거름의 늦은 답이 새 거름의 표를 덮지 않게 조회마다 차례 번호를 단다.
 * - 줄의 «무엇» 은 행동마다 한 줄(`auditLine`) — 행동 뒤에 대상(사람 · 프로젝트 · 링크 이름)과 세부(`detail`)를 붙인다. 대상이 지워졌으면 서버가
 *   행동 때 적어 둔 이름을 싣는다.
 */
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Alert, Button, Cell, EmptyState, Field, NativeSelect, Row } from '@develma/ui'
import { PageTable } from '../shell/page-table'
import { useApi } from '../api/context'
import { SignedOut, toFailure, type Failure } from '../api/failure'
import type { AdminUser, AuditAction, AuditEntry, AuditQuery } from '../api/types'
import { Outcome } from './admin-screen'
import { When } from '../shell/when'
import { isolate } from '../shell/isolate'
import { KIND_TEXT } from './invites-section'
import { Loading } from '../shell/page-parts'

const LOAD_FAILURE = '기록을 불러오지 못했습니다'
export const NO_ENTRIES = '기록이 없습니다'
/** 서버 명령(`db/admin.ts`)으로 한 행동의 «누가». */
export const CLI_ACTOR = '서버 명령'

const person = (user: AuditEntry['targetUser']): string =>
  user === null ? '(알 수 없음)' : `${isolate(user.name)}(${isolate(user.email)})`
const quoted = (named: { name: string } | null): string => `‘${isolate(named?.name ?? '')}’`
const count = (detail: AuditEntry['detail'], key: string): string => `${typeof detail[key] === 'number' ? detail[key] : 0}개`
/** 폐기한 링크가 있을 때만 적는다. */
const revoked = (detail: AuditEntry['detail']): string => (detail['revokedLinks'] ? ` · 폐기한 링크 ${count(detail, 'revokedLinks')}` : '')
const themeRef = (detail: AuditEntry['detail']): string => `${String(detail['themeId'] ?? '')}@${String(detail['version'] ?? '')}`

/** 행동마다 거름의 이름과 한 줄. 차례는 거름 고르개의 차례다. */
export const AUDIT_ACTIONS: Record<AuditAction, { label: string; line: (entry: AuditEntry) => string }> = {
  'invite.create': {
    label: '초대 링크 생성',
    line: (e) => {
      const kind = e.detail['kind']
      return `${quoted(e.invite)} · ${kind === 'single' || kind === 'multi' ? KIND_TEXT[kind] : ''} · ${String(e.detail['expiresInDays'] ?? '')}일`
    },
  },
  'invite.revoke': { label: '초대 링크 폐기', line: (e) => quoted(e.invite) },
  'invite.signup': { label: '초대 링크로 가입', line: (e) => `${quoted(e.invite)} · ${person(e.targetUser)}` },
  'reset.create': { label: '재설정 링크 생성', line: (e) => person(e.targetUser) },
  'reset.use': { label: '재설정 링크로 비밀번호 변경', line: (e) => person(e.targetUser) },
  'user.deactivate': {
    label: '비활성화',
    line: (e) => `${person(e.targetUser)}${revoked(e.detail)}${e.detail['wasAdmin'] === true ? ' · 이전 관리자' : ''}`,
  },
  'user.activate': { label: '다시 활성화', line: (e) => person(e.targetUser) },
  'admin.grant': { label: '관리자로 지정', line: (e) => person(e.targetUser) },
  'admin.revoke': { label: '관리자 해제', line: (e) => `${person(e.targetUser)}${revoked(e.detail)}` },
  'project.owner': { label: '소유자 지정', line: (e) => `${quoted(e.project)} → ${person(e.targetUser)}` },
  'theme.upload': { label: '테마 업로드', line: (e) => themeRef(e.detail) },
  'theme.hide': { label: '테마 버전 숨김', line: (e) => themeRef(e.detail) },
  'theme.unhide': { label: '테마 버전 숨김 해제', line: (e) => themeRef(e.detail) },
}

/** 한 줄 — «행동 — 대상 · 세부». 모르는 행동(서버가 새로 더함)은 이름 그대로. */
export function auditLine(entry: AuditEntry): string {
  const known = AUDIT_ACTIONS[entry.action]
  return known === undefined ? entry.action : `${known.label}: ${known.line(entry)}`
}

type Rows = { status: 'loading' } | { status: 'failed'; failure: Failure } | { status: 'ready'; entries: AuditEntry[]; next: string | null }

export function AuditSection(): ReactElement {
  const api = useApi()
  const [action, setAction] = useState<AuditAction | ''>('')
  const [actorId, setActorId] = useState('')
  const [rows, setRows] = useState<Rows>({ status: 'loading' })
  const [more, setMore] = useState<Failure | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [actors, setActors] = useState<AdminUser[]>([])
  /** 조회 차례 — 거름을 바꾸면 오른다(머리말 «거름을 바꾸면 첫 쪽부터»). */
  const turn = useRef(0)

  const query: AuditQuery = { ...(action === '' ? {} : { action }), ...(actorId === '' ? {} : { actorId }) }

  useEffect(() => {
    const leave = new AbortController()
    void api.listAdminUsers({ cancel: leave.signal }).then(
      (users) => {
        if (!leave.signal.aborted) setActors(users)
      },
      () => {},
    )
    return () => leave.abort()
  }, [api])

  useEffect(() => {
    const mine = ++turn.current
    const leave = new AbortController()
    setRows({ status: 'loading' })
    setMore(null)
    void (async () => {
      try {
        const page = await api.listAudit(
          { ...(action === '' ? {} : { action }), ...(actorId === '' ? {} : { actorId }) },
          { cancel: leave.signal },
        )
        if (mine === turn.current) setRows({ status: 'ready', entries: page.entries, next: page.next })
      } catch (caught) {
        if (mine === turn.current) setRows({ status: 'failed', failure: toFailure(caught, LOAD_FAILURE) })
      }
    })()
    return () => leave.abort()
  }, [api, action, actorId])

  async function loadMore(next: string): Promise<void> {
    const mine = turn.current
    setLoadingMore(true)
    setMore(null)
    try {
      const page = await api.listAudit({ ...query, before: next })
      if (mine === turn.current) {
        setRows((prev) =>
          prev.status === 'ready' ? { status: 'ready', entries: [...prev.entries, ...page.entries], next: page.next } : prev,
        )
      }
    } catch (caught) {
      if (mine === turn.current) setMore(toFailure(caught, LOAD_FAILURE))
    }
    setLoadingMore(false)
  }

  if (rows.status === 'failed' && rows.failure.kind === 'signed-out') return <SignedOut />
  if (more !== null && more.kind === 'signed-out') return <SignedOut />

  return (
    <>
      <div className="wb-page-bar">
        <Field label="작업">
          <NativeSelect value={action} onChange={(event) => setAction(event.target.value as AuditAction | '')}>
            <option value="">전체</option>
            {(Object.keys(AUDIT_ACTIONS) as AuditAction[]).map((key) => (
              <option key={key} value={key}>
                {AUDIT_ACTIONS[key].label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="사용자">
          <NativeSelect value={actorId} onChange={(event) => setActorId(event.target.value)}>
            <option value="">전체</option>
            {actors.map((user) => (
              <option key={user.id} value={user.id}>
                {`${isolate(user.name)} (${isolate(user.email)})`}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      {rows.status === 'loading' && <Loading />}
      {rows.status === 'failed' && rows.failure.kind === 'message' && (
        <Alert color="danger" live="assertive">
          {rows.failure.message}
        </Alert>
      )}
      {rows.status === 'ready' && rows.entries.length === 0 && <EmptyState title={NO_ENTRIES} />}
      {rows.status === 'ready' && rows.entries.length > 0 && (
        <PageTable label="기록" columns={['시각', '사용자', '내용']}>
          {rows.entries.map((entry) => (
            <Row key={entry.id} id={entry.id}>
              <Cell>
                <When iso={entry.at} />
              </Cell>
              <Cell>{entry.actor.kind === 'cli' ? CLI_ACTOR : isolate(entry.actor.name)}</Cell>
              <Cell wide>{auditLine(entry)}</Cell>
            </Row>
          ))}
        </PageTable>
      )}
      {rows.status === 'ready' && rows.next !== null && (
        <div className="wb-page-bar">
          <Button color="neutral" disabled={loadingMore} onClick={() => void loadMore(rows.next as string)}>
            더 보기
          </Button>
        </div>
      )}
      <Outcome done={null} failure={more?.kind === 'message' ? more.message : null} />
    </>
  )
}

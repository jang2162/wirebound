/**
 * **내 API 토큰** — 로그인한 사람이 만든 토큰(`wireb login`) 전부를 보고 거둔다. 계정 설정(`routes/account.tsx`)의 한 절이다.
 *
 * ## 왜 계정의 절인가
 *
 * 토큰은 프로젝트마다 발급되지만 **거두는 사람이 보는 단위는 계정이다** — 옛 비밀번호가 새었으면 그 사람의 토큰 전부를
 * 거둬야 하고, 거기에는 **멤버가 아닌 프로젝트의 토큰**도 든다(그 프로젝트의 목록은 서버가 404 로 숨긴다 — 서버
 * `routes/tokens.ts`의 «내 토큰은 프로젝트를 가로지른다»). 한 프로젝트의 화면에 두면 그 줄들이 들어갈 자리가 없다. 비밀번호를
 * 바꿔도 토큰은 안 거둬지므로(서버 `POST /api/auth/password`) 거두는 길이 비밀번호 절 곁에 있다.
 *
 * ## 폐기는 확인 창을 지난다
 *
 * 폐기는 되돌릴 수 없고 그 토큰을 쓰던 CI · 에이전트가 곧바로 401 을 받는다. 이름을 쳐서 확인하게 하지 않는 것은 잃는 것이 다르기
 * 때문이다 — 토큰은 다시 발급하면 되고 프로젝트는 되살릴 수 없다. **더블클릭 한 번이 두 누름을 다 지나면 안 된다** — 확인 창이 연타의
 * 둘째 누름을 버린다(`shell/ask-dialog.tsx`). [Chrome] `build-test/tokens-confirm.test.ts`.
 *
 * **전부 폐기의 확정은 수를 말하지 않는다** — 받아 둔 목록의 수는 누르는 순간 서버의 «전부»와 다를 수 있다(그 사이 다른 탭 ·
 * `wireb login`이 발급한 것). 실제로 거둔 수는 서버의 `revoked`로 알림이 말한다.
 *
 * ## 성공 뒤에는 목록을 다시 받는다
 *
 * 지운 줄만 빼서 그리지 않는다 — 그 사이 다른 탭 · `wireb login`이 발급했거나 멤버 제거가 지운 것이 있으면 빼기만 한
 * 목록은 서버와 갈린다. 프로젝트 목록(`projects/use-project-commands.tsx`)과 같은 판단이다.
 *
 * **하나 폐기의 404 는 성공으로 친다** — 그 토큰이 이미 없다는 뜻이고(다른 탭의 폐기 · 멤버 제거 · 프로젝트 삭제), 폐기가
 * 이루려던 상태가 참이다. 로그아웃의 «세션이 이미 없다»(`session/session-menu.tsx`)와 같은 자리다.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { Alert, Button, Code, EmptyState, List, ListItem, Text } from '@develma/ui'
import { ApiError } from '../api/client'
import { useApi } from '../api/context'
import { SignedOut, toFailure, type Failure } from '../api/failure'
import type { MyApiToken } from '../api/types'
import { AskDialog } from '../shell/ask-dialog'
import { LoadFailed, Loading, PageSection } from '../shell/page-parts'

const LOAD_FAILURE = '토큰 목록을 불러오지 못했습니다'
const REVOKE_FAILURE = '토큰을 폐기하지 못했습니다'
const EMPTY_NOTICE = '만든 API 토큰이 없습니다'

/** 만든 때 · 마지막 사용을 그리는 꼴. 브라우저의 시간대로 그린다 — 서버는 UTC ISO 문자열을 준다. */
const WHEN = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

export function formatWhen(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : WHEN.format(date)
}

type ListState = { status: 'loading' } | { status: 'failed'; failure: Failure } | { status: 'ready'; tokens: MyApiToken[] }

/** 열린 확인 — 줄 하나(`id`) 또는 전부. */
type Confirming = { kind: 'one'; id: string } | { kind: 'all' } | null

export function TokensSection(): ReactElement {
  const api = useApi()
  const [state, setState] = useState<ListState>({ status: 'loading' })
  const [confirming, setConfirming] = useState<Confirming>(null)
  const [busy, setBusy] = useState(false)
  /** 폐기의 실패. 조회 실패와 자리를 가른다 — 한 자리면 목록을 못 받은 사실이 폐기 실패에 덮인다. */
  const [failure, setFailure] = useState<Failure | null>(null)
  /** 마지막 폐기의 결과 한 문장 — 전부 폐기가 몇 개를 거뒀는지 말한다. */
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async (): Promise<void> => {
    try {
      setState({ status: 'ready', tokens: await api.listMyTokens() })
    } catch (caught) {
      setState({ status: 'failed', failure: toFailure(caught, LOAD_FAILURE) })
    }
  }, [api])

  useEffect(() => {
    void load()
  }, [load])

  async function revoke(target: Exclude<Confirming, null>): Promise<void> {
    setBusy(true)
    setFailure(null)
    setNotice(null)
    try {
      if (target.kind === 'all') {
        const { revoked } = await api.revokeAllMyTokens()
        setNotice(`토큰 ${revoked}개를 폐기했습니다`)
      } else {
        try {
          await api.revokeMyToken(target.id)
        } catch (caught) {
          // 이미 없다 — 이루려던 상태다(머리말 «하나 폐기의 404»).
          if (!(caught instanceof ApiError && caught.status === 404)) throw caught
        }
        setNotice('토큰을 폐기했습니다')
      }
      setConfirming(null)
      await load()
    } catch (caught) {
      setFailure(toFailure(caught, REVOKE_FAILURE))
    } finally {
      setBusy(false)
    }
  }

  if (state.status === 'failed' && state.failure.kind === 'signed-out') return <SignedOut />
  if (failure !== null && failure.kind === 'signed-out') return <SignedOut />

  const tokens = state.status === 'ready' ? state.tokens : []
  const asked = confirming?.kind === 'one' ? tokens.find((token) => token.id === confirming.id) : undefined

  return (
    <PageSection title="API 토큰">
      <Text as="p" color="muted">
        이 계정으로 만든 토큰(<Code>wireb login</Code>) 전부입니다 — 멤버에서 빠진 프로젝트의 것도 보입니다. 비밀번호가 새었으면 전부
        폐기하세요. 폐기한 토큰을 쓰던 CLI · 에이전트는 곧바로 로그인이 풀립니다.
      </Text>
      {tokens.length > 0 && (
        <div className="wb-page-actions">
          <Button color="danger" disabled={busy} onClick={() => setConfirming({ kind: 'all' })}>
            전부 폐기
          </Button>
        </div>
      )}
      {notice !== null && (
        <Alert color="success" live="polite">
          {notice}
        </Alert>
      )}
      {failure !== null && failure.kind === 'message' && <LoadFailed>{failure.message}</LoadFailed>}
      {state.status === 'loading' && <Loading />}
      {state.status === 'failed' && state.failure.kind === 'message' && (
        <LoadFailed onRetry={() => void load()}>{state.failure.message}</LoadFailed>
      )}
      {state.status === 'ready' &&
        (tokens.length === 0 ? (
          <EmptyState title={EMPTY_NOTICE} />
        ) : (
          <List aria-label="API 토큰" wrap divider>
            {tokens.map((token) => (
              <TokenRow key={token.id} token={token} busy={busy} onAsk={() => setConfirming({ kind: 'one', id: token.id })} />
            ))}
          </List>
        ))}
      <AskDialog
        isOpen={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null)
        }}
        tone="danger"
        title={asked === undefined ? '토큰을 전부 폐기할까요?' : `«${asked.name}» 토큰을 폐기할까요?`}
        description="이 토큰을 쓰던 CLI · 에이전트의 로그인이 곧바로 풀리고 되돌릴 수 없습니다."
        confirmLabel={asked === undefined ? '토큰 전부 폐기 확정' : `${asked.name} 폐기 확정`}
        onConfirm={() => {
          if (confirming !== null) void revoke(confirming)
        }}
      />
    </PageSection>
  )
}

/**
 * 한 줄 — 이름 · 프로젝트 · 만든 때 · 마지막 사용. **멤버가 아닌 프로젝트는 이름 대신 그 사실과 id 를 적는다** — 서버가
 * 이름을 안 준다(머리말). 그 토큰은 지금 404 이지만 다시 멤버가 되면 살아나므로 거둘 대상이다.
 */
function TokenRow(props: { token: MyApiToken; busy: boolean; onAsk: () => void }): ReactElement {
  const { token, busy } = props
  return (
    <ListItem
      title={token.name}
      action={
        <Button size="sm" color="danger" disabled={busy} onClick={props.onAsk}>
          {`${token.name} 폐기`}
        </Button>
      }
    >
      {token.member && token.projectName !== null ? token.projectName : `멤버가 아닌 프로젝트 (${token.projectId})`}
      <br />
      {`만든 때 ${formatWhen(token.createdAt)} · 마지막 사용 ${token.lastUsedAt === null ? '없음' : formatWhen(token.lastUsedAt)}`}
    </ListItem>
  )
}

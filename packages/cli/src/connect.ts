/**
 * `wireb login` 이 브라우저의 승인으로 토큰을 받는 길(sillplate 의 `connect`). 비밀번호를 받지 않으므로 2단계 인증을 켠 사람도 된다.
 *
 * 요청의 비밀값은 이 프로세스만 안다. 브라우저에는 요청만 넘기고, 승인한 사람에게 나온 숫자를 이 비밀값과 함께 내야 토큰이 나온다 — 주소를 본
 * 사람이나 숫자를 본 사람이 혼자서는 토큰을 받지 못한다.
 */
import { ConnectError, startConnect, type Connect, type ConnectInput } from '@sillplate/auth/connect'
import { CLIENT_KIND_HEADER } from './client'
import { CliError, EXIT, serverError, unreachableError } from './exit'
import type { HttpRequestInit, Io } from './io'

/** 승인까지 10분, 승인한 뒤 5분이다. */
const WAIT_MS = 15 * 60_000

export interface Issued {
  token: string
  project: string
  name: string
}
export interface Connected {
  account: string
  issued: Issued
}
type Finish = (connect: Connect<Issued>, code: string) => Promise<Connected>

const expired = (): CliError => serverError('로그인 요청이 만료되었거나 취소되었습니다. 다시 로그인하세요.')

function explain({ kind, status, userMessage }: ConnectError, server: string): CliError {
  if (kind === 'offline') return unreachableError(`서버에 연결할 수 없습니다: ${server}`)
  if (kind === 'plain_http')
    return serverError(`이 서버는 https 주소로 연결해야 합니다. \`.wirebound.json\`의 server를 확인하세요: ${server}`)
  if (kind === 'connect_expired') return expired()
  if (kind === 'connect_code_exhausted') return serverError('숫자를 다섯 번 틀렸습니다. 다시 로그인하세요.')
  return new CliError(EXIT.server, `서버가 거절했습니다 (${status})${userMessage === null ? '' : `: ${userMessage}`}`, status ?? undefined)
}

/** 같은 컴퓨터의 브라우저에서 승인한다. 브라우저를 열지 못하면 null. */
async function throughThisComputer(io: Io, input: ConnectInput, finish: Finish): Promise<Connected | null> {
  const back = await io.openWayBack()
  try {
    const connect = await startConnect<Issued>({ ...input, returnTo: back.address })
    if (!(await io.openUrl(connect.url))) return null
    io.err(`확인 코드: ${connect.code}`)
    io.err('브라우저에 같은 코드가 표시되면 승인하세요')
    io.err('')
    io.err('브라우저가 열리지 않으면 이 주소를 여세요')
    io.err(connect.url)
    io.err('')
    const connected = await back.receive(
      connect.tag,
      async (came) => {
        if ('denied' in came) return { page: '거부했습니다. 이 탭은 닫아도 됩니다.', value: null }
        return { page: '로그인했습니다. 이 탭은 닫아도 됩니다.', value: await finish(connect, came.code) }
      },
      { signal: AbortSignal.timeout(WAIT_MS), failed: '로그인하지 못했습니다. 터미널을 확인하세요.' },
    )
    if (connected === null) throw serverError('브라우저에서 로그인을 거부했습니다')
    return connected
  } finally {
    await back.close()
  }
}

/** 다른 컴퓨터의 브라우저에서 승인하고, 거기 나온 숫자를 사람이 옮겨 적는다. */
async function throughNumber(io: Io, input: ConnectInput, finish: Finish): Promise<Connected> {
  const connect = await startConnect<Issued>(input)
  io.err('내 컴퓨터의 브라우저에서 이 주소를 열어 승인하세요')
  io.err(connect.url)
  io.err('')
  for (;;) {
    const code = await io.prompt('브라우저에 나온 숫자: ')
    if (code === null) throw expired()
    try {
      return await finish(connect, code)
    } catch (error) {
      if (!(error instanceof ConnectError) || error.kind !== 'connect_code_invalid') throw error
      io.err('숫자가 일치하지 않습니다. 다시 입력하세요')
    }
  }
}

/** 로그인한 브라우저에서 승인받아 토큰을 받고 `save` 에 넘긴다. 이 길이 없는 서버면 null. */
export async function connectInBrowser(
  io: Io,
  wanted: { server: string; projectId: string; name?: string; noBrowser: boolean },
  save: (token: string) => Promise<void>,
): Promise<Connected | null> {
  const { server, projectId, name } = wanted
  const input: ConnectInput = {
    server,
    name: io.hostname,
    data: { projectId, ...(name === undefined ? {} : { tokenName: name }) },
    fetch: async (url, init) => {
      const { method, body, headers } = init as HttpRequestInit
      const answer = await io.fetch(String(url), { method, body, headers: { ...headers, [CLIENT_KIND_HEADER]: io.client } })
      const text = await answer.text()
      return new Response(text === '' ? null : text, { status: answer.status })
    },
  }
  const finish: Finish = async (connect, code) => {
    const { user, result } = await connect.finish(code)
    try {
      await save(result.token)
    } catch (error) {
      const reason = error instanceof CliError ? error.message : '토큰을 저장하지 못했습니다'
      throw new CliError(EXIT.config, `${reason}\n발급한 토큰을 ${server}/account 화면에서 폐기하세요: ‘${result.name}’`)
    }
    return { account: user.email ?? user.username, issued: result }
  }
  try {
    const here = !wanted.noBrowser && io.env.SSH_CONNECTION === undefined
    return (here ? await throughThisComputer(io, input, finish) : null) ?? (await throughNumber(io, input, finish))
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') throw expired()
    if (!(error instanceof ConnectError)) throw error
    if (error.kind === 'unsupported') return null
    throw explain(error, server)
  }
}

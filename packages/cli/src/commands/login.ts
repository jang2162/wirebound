/**
 * `wireb login` — **유일하게 자격을 만드는 명령**. 토큰을 받아 홈 아래에 쓴다(`credentials.ts` — 리포가 아니다).
 *
 * # 길이 둘이다
 *
 * | 어디서 | 어떻게 |
 * |---|---|
 * | 사람이 앞에 있는 터미널 | 로그인한 브라우저에서 승인한다(`connect.ts`) |
 * | `WIREB_PASSWORD` 가 있거나, 표준입력으로 비밀번호가 왔다 | 비밀번호로 세션을 만들고, 그것으로 토큰을 받고, 세션을 정리한다 |
 * | 승인하는 길이 없는 서버(0.3 까지) | 비밀번호를 에코 없이 묻는다 |
 *
 * 사람이 없는 자리에서는 브라우저를 열지도, 묻지도 않는다 — 그 작업이 영원히 멈춘다.
 *
 * **세션을 정리하는 이유:** 여기서 만든 세션은 이 실행 뒤로 쓸 곳이 없다. **실패해도 로그인 자체를 실패로 만들지 않는다** — 토큰은 이미 손에 있고,
 * 정리하지 못한 세션은 만료로 사라진다.
 *
 * # 비밀번호는 argv에 오지 않는다
 *
 * **`--password` 플래그를 만들지 않는다.** 셸 히스토리와 프로세스 목록(`ps`)에 원문이 남는다. `parseArgs`가 strict라 그 플래그를 주면
 * *"인식할 수 없는 옵션"*으로 죽는다 — **없는 것을 케이스가 든다**(`test/login.test.ts`).
 *
 * **이메일은 표준입력에서 읽지 않는다.** 둘 다 거기서 읽으면 *"첫 줄이 무엇인가"*라는 규칙이 하나 더 생기고, 순서를 틀린 사람이 자기 비밀번호를
 * 이메일 자리에 넣게 된다.
 */
import { requireBinding, normalizeServer } from '../binding'
import { callApi, cookieHeader, parseJson, projectApi } from '../client'
import { connectInBrowser } from '../connect'
import { saveToken } from '../credentials'
import { EXIT, configError, serverError, usageError } from '../exit'
import type { Io } from '../io'

export interface LoginOptions {
  server?: string
  project?: string
  email?: string
  /** 발급할 토큰의 꼬리표. 서버는 이름에 유일 제약을 걸지 않는다. */
  name?: string
  /** 브라우저를 열지 않고 주소를 보인다. 다른 컴퓨터의 브라우저에서 승인할 때 쓴다. */
  noBrowser?: boolean
}

export async function runLogin(io: Io, options: LoginOptions): Promise<number> {
  const { server, projectId } = await resolveTarget(io, options)
  const email = options.email ?? nonEmpty(io.env.WIREB_EMAIL)
  // 비밀번호가 이미 주어졌거나(환경 변수) 사람이 없는 자리(파이프)면 브라우저를 열지 않는다.
  const given = nonEmpty(io.env.WIREB_PASSWORD) ?? (io.interactive ? undefined : await pipedPassword(io))
  if (given === undefined) {
    if (!io.interactive) {
      throw configError(
        '터미널이 아니어서 브라우저로 로그인할 수 없습니다. WIREB_EMAIL과 WIREB_PASSWORD를 설정하거나, 다른 컴퓨터에서 발급한 토큰을 WIREB_TOKEN에 설정하세요. 2단계 인증을 켠 계정은 토큰만 사용할 수 있습니다.',
      )
    }
    io.err(`로그인할 서버: ${server}`)
    if (options.email !== undefined)
      io.err('브라우저에서 승인하는 계정으로 로그인합니다. --email은 WIREB_PASSWORD와 함께 쓸 때만 필요합니다.')
    let path = ''
    const connected = await connectInBrowser(
      io,
      { server, projectId, name: options.name, noBrowser: options.noBrowser === true },
      async (token) => void (path = await saveToken(io, { server, projectId, token })),
    )
    if (connected !== null) {
      io.out(`로그인했습니다: ${connected.account}`)
      io.out(`토큰을 저장했습니다: ${path}`)
      io.out(`이 토큰은 프로젝트 ‘${connected.issued.project}’에서만 쓸 수 있습니다`)
      return EXIT.ok
    }
    io.err('이 서버는 브라우저 로그인을 지원하지 않아 비밀번호로 로그인합니다')
  }
  if (email === undefined) {
    throw usageError('--email이나 WIREB_EMAIL에 이메일을 입력하세요')
  }
  const password = given ?? nonEmpty((await io.promptSecret('비밀번호: ')) ?? undefined)
  if (password === undefined) {
    throw configError('비밀번호를 읽을 수 없습니다. 터미널이 아니면 표준 입력으로 전달하거나 WIREB_PASSWORD를 설정하세요.')
  }

  const login = await callApi(io, server, {
    method: 'POST',
    path: '/api/auth/login',
    body: { email, password },
  })

  // **쿠키를 손으로 나른다** — Node의 전역 `fetch`에 쿠키 저장소가 없다(재는 법은 `client.ts`의 머리말).
  const cookie = cookieHeader(login.setCookie)
  if (cookie.length === 0) {
    throw serverError('로그인 응답에 세션 쿠키가 없습니다')
  }

  try {
    const issued = await callApi(io, server, {
      method: 'POST',
      path: `${projectApi(projectId)}/tokens`,
      body: { name: options.name ?? 'wireb' },
      cookie,
    })

    const body = parseJson(issued, '토큰 발급') as { value?: unknown; name?: unknown }
    if (typeof body.value !== 'string' || body.value.length === 0) {
      throw serverError('토큰 발급 응답에 value가 없습니다')
    }

    const path = await saveToken(io, { server, projectId, token: body.value })
    io.out(`토큰을 저장했습니다: ${path}`)
    io.out(`이 토큰은 프로젝트 ${projectId}에서만 쓸 수 있습니다`)
  } finally {
    // **세션을 정리한다.** 실패해도 이 명령은 실패가 아니다(위 머리말).
    await releaseSession(io, server, cookie)
  }

  return EXIT.ok
}

/** 플래그가 바인딩을 덮는다. **둘 다 플래그로 주면 `.wirebound.json`이 없어도 된다.** */
async function resolveTarget(io: Io, options: LoginOptions): Promise<{ server: string; projectId: string }> {
  const flagServer = nonEmpty(options.server)
  const flagProject = nonEmpty(options.project)
  if (flagServer !== undefined && flagProject !== undefined) {
    return { server: normalizeServer(flagServer), projectId: flagProject }
  }

  const binding = await requireBinding(io)
  return {
    server: flagServer === undefined ? binding.server : normalizeServer(flagServer),
    projectId: flagProject ?? binding.projectId,
  }
}

/** 파이프로 준 비밀번호의 첫 줄 */
async function pipedPassword(io: Io): Promise<string | undefined> {
  return nonEmpty((await io.readStdin())?.split('\n')[0]?.trim())
}

async function releaseSession(io: Io, server: string, cookie: string): Promise<void> {
  try {
    await callApi(io, server, { method: 'POST', path: '/api/auth/logout', cookie })
  } catch {
    // 여기서 끊기면 서버에 세션 행 하나가 만료까지 남는다. 그것을 이유로 방금 받은
    // 토큰을 버리는 것이 더 나쁘다.
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  return value !== undefined && value.length > 0 ? value : undefined
}

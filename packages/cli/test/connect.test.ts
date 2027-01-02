/**
 * `wireb login` 의 브라우저 승인. **진짜 브라우저를 띄우지 않는다** — 여는 것과 돌아오는 것은 가짜 `Io` 가 하고, 서버는 `connect` 의 두 주소만 흉내
 * 낸다. 진짜 서버와 진짜 화면에 붙여 보는 것은 `apps/web/build-test` 가 한다.
 */
import { describe, expect, it } from 'vitest'
import { CLIENT_KIND_HEADER } from '../src/client'
import { EXIT } from '../src/exit'
import type { CameBack, WayBack } from '../src/io'
import { run } from '../src/run'
import { createFakeIo, stub, type FakeIo, type FakeIoOptions, type StubResponse } from './fake-io'

const SERVER = 'https://wb.example.com'
const PROJECT = 'prj_a1b2'
const CREDENTIALS = '/home/tester/.wirebound/credentials.json'
const BACK = 'http://127.0.0.1:50123'

const problem = (status: number, reason: string, userMessage?: string): StubResponse => ({
  status,
  body: { code: 'x', reason, userMessage },
})

interface Board {
  io: FakeIo
  opened: string[]
  closed: () => number
}

/** `came` 을 주면 그것을 들고 돌아오는 브라우저가 있다. */
function board(options: FakeIoOptions & { came?: CameBack; finish?: (code: string, tries: number) => StubResponse } = {}): Board {
  const opened: string[] = []
  let closed = 0
  const wayBack = async (): Promise<WayBack> => ({
    address: BACK,
    receive: async (tag, handle) => {
      expect(tag).toBe('tag-1')
      return (await handle(options.came ?? { code: '123456' })).value
    },
    close: async () => void (closed += 1),
  })
  const io = createFakeIo({
    files: { '/repo/.wirebound.json': JSON.stringify({ server: SERVER, projectId: PROJECT }) },
    interactive: true,
    wayBack,
    browser: (url) => {
      opened.push(url)
      return options.came !== undefined
    },
    ...options,
  })
  stub(io, 'POST', '/api/auth/connect/start', (request) => {
    const { returnTo } = JSON.parse(request.body ?? '{}')
    return {
      status: 200,
      body: {
        request: 'REQ',
        url: `${SERVER}/connect#REQ`,
        tag: 'tag-1',
        expiresIn: 600,
        ...(returnTo === undefined ? {} : { code: 'ABCD-EFGH' }),
      },
    }
  })
  let tries = 0
  const issued: StubResponse = {
    status: 200,
    body: {
      user: { id: 'u1', username: 'kim', name: '김', email: null, role: 'user' },
      result: { token: 'RAWTOKEN', project: '주문 관리자', name: 'wireb@tester-mac' },
    },
  }
  stub(io, 'POST', '/api/auth/connect/finish', (request) => options.finish?.(JSON.parse(request.body ?? '{}').code, ++tries) ?? issued)
  return { io, opened, closed: () => closed }
}

const said = (io: FakeIo): string => [...io.stdout, ...io.stderr].join('\n')
const asked = (io: FakeIo, at: number) => JSON.parse(io.requests[at]?.body ?? '{}')
const ISSUED = undefined as unknown as StubResponse

describe('이 컴퓨터의 브라우저', () => {
  it('브라우저를 열고 승인받아 토큰을 저장한다 — 비밀번호도 이메일도 묻지 않는다', async () => {
    const { io, opened, closed } = board({ came: { code: '123456' } })
    expect(await run(['login'], io), said(io)).toBe(EXIT.ok)
    expect(opened).toEqual([`${SERVER}/connect#REQ`])
    expect(closed()).toBe(1)
    expect(asked(io, 0)).toMatchObject({ name: 'tester-mac', returnTo: BACK, data: { projectId: PROJECT } })
    expect(asked(io, 1)).toMatchObject({ request: 'REQ', code: '123456' })
    expect(io.requests.map((request) => request.headers[CLIENT_KIND_HEADER])).toEqual(['cli', 'cli'])
    expect(JSON.parse(io.text(CREDENTIALS) ?? '')).toEqual({
      version: 1,
      credentials: [{ server: SERVER, projectId: PROJECT, token: 'RAWTOKEN' }],
    })
    expect(io.modes.get(CREDENTIALS)).toEqual({ mode: 0o600, dirMode: 0o700 })
    expect(io.stderr).toContain('확인 코드: ABCD-EFGH')
    // 이메일이 없는 계정이면 사용자 이름이다.
    expect(io.stdout[0]).toBe('로그인했습니다: kim')
    expect(io.stdout).toContain('이 토큰은 프로젝트 ‘주문 관리자’에서만 쓸 수 있습니다')
    expect(said(io)).not.toContain('RAWTOKEN')
  })

  it('비밀값은 서버에 해시로만 먼저 가고, 숫자와 함께 원문이 간다 — 출력에는 없다', async () => {
    const { io } = board({ came: { code: '123456' } })
    await run(['login'], io)
    const { verifierHash } = asked(io, 0)
    const { verifier } = asked(io, 1)
    expect(verifierHash).toBeTruthy()
    expect(verifier).toBeTruthy()
    expect(verifier).not.toBe(verifierHash)
    expect(JSON.stringify(asked(io, 0))).not.toContain(verifier)
    expect(said(io)).not.toContain(verifier)
  })

  it('--name 은 토큰의 이름으로 함께 간다', async () => {
    const { io } = board({ came: { code: '123456' } })
    await run(['login', '--name', '내 노트북'], io)
    expect(asked(io, 0).data).toEqual({ projectId: PROJECT, tokenName: '내 노트북' })
  })

  it('거부하면 3 이고 아무것도 저장하지 않는다', async () => {
    const { io, closed } = board({ came: { denied: true } })
    expect(await run(['login'], io)).toBe(EXIT.server)
    expect(said(io)).toContain('브라우저에서 로그인을 거부했습니다')
    expect(io.fs.has(CREDENTIALS)).toBe(false)
    expect(closed()).toBe(1)
  })

  it('--email 을 주어도 브라우저로 가고, 쓰이지 않는다고 알린다', async () => {
    const { io, opened } = board({ came: { code: '123456' } })
    expect(await run(['login', '--email', 'a@example.com'], io)).toBe(EXIT.ok)
    expect(opened).toHaveLength(1)
    expect(said(io)).toContain('--email은 WIREB_PASSWORD와 함께 쓸 때만 필요합니다')
  })

  it('저장하지 못하면 어느 토큰을 어디서 폐기할지 알린다', async () => {
    const { io } = board({ came: { code: '123456' }, readFailures: { [CREDENTIALS]: new Error('EACCES') } })
    expect(await run(['login'], io)).toBe(EXIT.config)
    expect(said(io)).toContain(`발급한 토큰을 ${SERVER}/account 화면에서 폐기하세요: ‘wireb@tester-mac’`)
    expect(said(io)).not.toContain('RAWTOKEN')
  })
})

describe('다른 컴퓨터의 브라우저', () => {
  it.each([
    ['SSH 로 들어왔다', { env: { SSH_CONNECTION: '10.0.0.1 1 10.0.0.2 22' } }, ['login'], 0],
    ['--no-browser', {}, ['login', '--no-browser'], 0],
    ['브라우저가 열리지 않는다', {}, ['login'], 1],
  ] as const)('%s — 주소를 보이고 숫자를 묻는다', async (_name, options, argv, opens) => {
    const { io, opened } = board({ ...options, answers: ['123 456'] })
    expect(await run([...argv], io), said(io)).toBe(EXIT.ok)
    expect(opened).toHaveLength(opens)
    // 숫자를 손으로 옮기는 요청에는 돌아올 주소가 없다. 견줄 코드도 없다.
    const starts = io.requests.filter((request) => request.url.endsWith('/connect/start'))
    expect(JSON.parse(starts.at(-1)?.body ?? '{}').returnTo).toBeUndefined()
    expect(io.stderr).toContain(`${SERVER}/connect#REQ`)
    expect(io.text(CREDENTIALS)).toContain('RAWTOKEN')
  })

  it('숫자를 틀리면 다시 묻고, 다섯 번이면 그만둔다', async () => {
    const wrong = problem(400, 'connect_code_invalid')
    const twice = board({
      env: { SSH_CONNECTION: '1' },
      answers: ['1', '2', '3'],
      finish: (code) => (code === '3' ? ISSUED : wrong),
    })
    expect(await run(['login'], twice.io), said(twice.io)).toBe(EXIT.ok)
    expect(twice.io.stderr.filter((line) => line.includes('숫자가 일치하지 않습니다'))).toHaveLength(2)

    const five = board({
      env: { SSH_CONNECTION: '1' },
      answers: ['1', '2', '3', '4', '5', '6'],
      finish: (_code, tries) => (tries < 5 ? wrong : problem(400, 'connect_code_exhausted')),
    })
    expect(await run(['login'], five.io)).toBe(EXIT.server)
    expect(said(five.io)).toContain('숫자를 다섯 번 틀렸습니다')
    expect(five.io.fs.has(CREDENTIALS)).toBe(false)
  })

  it('묻는 동안 그만두거나 시간이 지나면 다시 로그인하라고 한다', async () => {
    const quit = board({ env: { SSH_CONNECTION: '1' }, answers: [] })
    expect(await run(['login'], quit.io)).toBe(EXIT.server)
    const late = board({ env: { SSH_CONNECTION: '1' }, answers: ['1'], finish: () => problem(400, 'connect_expired') })
    expect(await run(['login'], late.io)).toBe(EXIT.server)
    for (const { io } of [quit, late]) expect(said(io)).toContain('다시 로그인하세요')
  })
})

describe('서버가 받지 않을 때', () => {
  it('닿지 못하면 4, 거절하면 서버의 글을 그대로 보이고 3 이다', async () => {
    const off = board({ came: { code: '1' } })
    stub(off.io, 'POST', '/api/auth/connect/start', () => new Error('ECONNREFUSED'))
    expect(await run(['login'], off.io)).toBe(EXIT.unreachable)

    const refused = board({ came: { code: '1' } })
    stub(refused.io, 'POST', '/api/auth/connect/start', problem(403, 'https_required', '서버 관리자가 TRUSTED_PROXIES를 설정해야 합니다.'))
    expect(await run(['login'], refused.io)).toBe(EXIT.server)
    expect(said(refused.io)).toContain('TRUSTED_PROXIES를 설정해야 합니다')
    for (const { io } of [off, refused]) expect(io.fs.has(CREDENTIALS)).toBe(false)
  })

  it('https 서버를 http 로 적어 두었으면 바인딩을 고치라고 한다 — 토큰이 암호화되지 않은 채 오지 않는다', async () => {
    const { io, opened } = board({ came: { code: '1' } })
    io.fs.set('/repo/.wirebound.json', JSON.stringify({ server: 'http://wb.example.com', projectId: PROJECT }))
    expect(await run(['login'], io)).toBe(EXIT.server)
    expect(said(io)).toContain('https 주소로 연결해야 합니다')
    expect([opened, io.requests.length]).toEqual([[], 1])
  })
})

describe('사람이 없는 자리', () => {
  it('브라우저를 열지도 묻지도 않고, 무엇을 설정할지 말하고 2 로 끝난다', async () => {
    const { io, opened } = board({ interactive: false })
    expect(await run(['login'], io)).toBe(EXIT.config)
    expect(said(io)).toMatch(/WIREB_EMAIL[^]*WIREB_PASSWORD[^]*WIREB_TOKEN/)
    expect([opened, io.requests]).toEqual([[], []])
  })

  it('터미널이어도 WIREB_PASSWORD 가 있으면 비밀번호로 간다', async () => {
    const { io, opened } = board({ came: { code: '1' }, env: { WIREB_PASSWORD: 'pw', WIREB_EMAIL: 'a@example.com' } })
    stub(io, 'POST', '/api/auth/login', { status: 200, body: {}, setCookie: ['wb_cli_session=S; Path=/'] })
    stub(io, 'POST', `/api/v1/orgs/default/projects/${PROJECT}/tokens`, { status: 201, body: { value: 'FROM_PASSWORD' } })
    stub(io, 'POST', '/api/auth/logout', { status: 204 })
    expect(await run(['login'], io), said(io)).toBe(EXIT.ok)
    expect(opened).toEqual([])
    expect(io.text(CREDENTIALS)).toContain('FROM_PASSWORD')
  })
})

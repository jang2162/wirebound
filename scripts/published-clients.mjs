/**
 * npm 에 공개한 `@wirebound/cli` · `@wirebound/mcp` 가 주어진 서버에서 끝까지 도는가. 서버를 바꾼 뒤 **옛 판의 클라이언트로** 돌려 본다.
 *
 *   npm i --prefix <폴더> @wirebound/cli@0.1.2 @wirebound/mcp@0.1.2
 *   WIREB_EMAIL=… WIREB_PASSWORD=… node scripts/published-clients.mjs <서버 주소> <폴더>
 *
 * 프로젝트 하나를 새로 만들어 쓰고 지운다. 하나라도 어긋나면 종료 1 이다.
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

const [server, installed] = process.argv.slice(2)
const { WIREB_EMAIL: email, WIREB_PASSWORD: password } = process.env
if (!server || !installed || !email || !password) {
  console.error('사용법: WIREB_EMAIL=… WIREB_PASSWORD=… node scripts/published-clients.mjs <서버 주소> <설치한 폴더>')
  process.exit(1)
}
const bin = (name) => join(resolve(installed), 'node_modules/.bin', name)
const cwd = mkdtempSync(join(tmpdir(), 'wb-published-'))
const env = { ...process.env, WIREB_CREDENTIALS: join(cwd, 'credentials.json') }

let failed = 0
const check = (what, ok, detail = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? '✓' : '✗'} ${what}${ok ? '' : ` — ${detail}`}`)
}

let cookie = ''
async function rest(method, path, body) {
  const headers = { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }
  const res = await fetch(server + path, { method, headers, body: body && JSON.stringify(body) })
  if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${await res.text()}`)
  if (path === '/api/auth/login') cookie = res.headers.getSetCookie()[0].split(';')[0]
  return res.status === 204 ? null : res.json()
}

function wireb(...args) {
  const run = spawnSync(bin('wireb'), args, { cwd, env, encoding: 'utf8', timeout: 60_000 })
  check(`wireb ${args.slice(0, 2).join(' ')}`, run.status === 0, `종료 ${run.status} ${run.stderr.trim()}`)
  return run.stdout
}

/** MCP 서버를 띄워 도구를 차례로 부른다. */
async function mcp(calls) {
  const child = spawn(bin('wireb-mcp'), [], { cwd, env, stdio: ['pipe', 'pipe', 'inherit'] })
  const waiting = new Map()
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line)
    waiting.get(message.id)?.(message)
  })
  let id = 0
  const request = (method, params) =>
    new Promise((done, fail) => {
      id += 1
      const timer = setTimeout(() => fail(new Error(`MCP 가 ${method} 에 답하지 않는다`)), 30_000)
      waiting.set(id, (message) => (clearTimeout(timer), done(message)))
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
  try {
    await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '0' } })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
    for (const [name, args, inspect] of calls) {
      const { result, error } = await request('tools/call', { name, arguments: typeof args === 'function' ? args() : args })
      const text = result?.content?.[0]?.text ?? JSON.stringify(error)
      check(`mcp ${name}`, result !== undefined && result.isError !== true, text)
      if (result !== undefined && result.isError !== true) inspect?.(JSON.parse(text))
    }
  } finally {
    child.kill()
  }
}

let projectId
try {
  await rest('POST', '/api/auth/login', { email, password })
  projectId = (await rest('POST', '/api/projects', { name: '공개한 도구', slug: `published-${process.pid}-${Date.now()}` })).id
  const menu = await rest('POST', `/api/projects/${projectId}/menu`, { parentId: null, title: '회원' })
  const page = await rest('POST', `/api/projects/${projectId}/pages`, { menuNodeId: menu.id, title: '목록' })

  wireb('init', '--server', server, '--project', projectId)
  wireb('login', '--email', email, '--name', '공개한 도구')
  wireb('codes', 'set-group', 'STATUS', '--name', '상태')
  wireb('codes', 'set-item', 'STATUS', 'ON', '--name', '사용')
  check('codes list 에 방금 만든 항목', wireb('codes', 'list', '--json').includes('사용'))
  wireb('codes', 'usage', 'STATUS')
  let headSeq
  const rootId = page.schema.root.id
  await mcp([
    ['list_pages', {}, (r) => check('list_pages 에 페이지', JSON.stringify(r).includes(page.id))],
    ['get_page', { path: '회원/목록' }, (r) => (headSeq = r.headSeq ?? r.page?.headSeq)],
    [
      'patch_page',
      () => ({
        path: '회원/목록',
        baseSeq: headSeq,
        ops: [{ op: 'add', path: '/root/children/-', value: { id: 'n_button1', type: 'Button', props: { label: '저장' } } }],
      }),
    ],
    ['add_comment', { path: '회원/목록', nodeId: rootId, body: '옛 도구가 남긴 말' }],
    ['validate', {}],
    ['list_codes', {}],
    ['code_usage', { group: 'STATUS' }],
    ['edit_codes', { ops: [{ op: 'update-item', group: 'STATUS', item: 'ON', name: '켜짐' }] }],
  ])
  const saved = await rest('GET', `/api/projects/${projectId}/pages/${page.id}`)
  check('MCP 의 편집이 저장됐다', JSON.stringify(saved.schema).includes('저장'))
  const got = wireb('page', 'get', '회원/목록')
  check('page get 에 단추와 코멘트', got.includes('저장') && got.includes('옛 도구가 남긴 말'), got)
  wireb('pull', '-o', 'snapshot.json')
  check('pull 한 스냅샷', readFileSync(join(cwd, 'snapshot.json'), 'utf8').includes('켜짐'))
  wireb('lint')
  wireb('export', '--format', 'html', '-o', 'html')
  check(
    'export html 의 파일',
    readdirSync(join(cwd, 'html'), { recursive: true }).some((f) => String(f).endsWith('index.html')),
  )
  wireb('codes', 'delete', 'STATUS')
} catch (error) {
  check('흐름', false, error.stack)
} finally {
  if (projectId) await rest('DELETE', `/api/projects/${projectId}`).catch((error) => check('프로젝트 지우기', false, error.message))
  await rest('POST', '/api/auth/logout').catch(() => {})
  rmSync(cwd, { recursive: true, force: true })
}
console.log(failed === 0 ? '모두 됐다' : `${failed}개가 어긋났다`)
process.exit(failed === 0 ? 0 : 1)

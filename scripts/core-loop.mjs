/**
 * 떠 있는 서버 하나에서 핵심 흐름을 끝까지 돈다 — 계정, 프로젝트, 편집, 코멘트, 그림, 모듈, 공통코드, 스냅샷과 복원, 테마, 내보내기, 실시간.
 * 스키마나 배포를 바꾼 뒤 앞 버전과 새 버전의 서버에 똑같이 돌려 본다.
 *
 *   WIREB_EMAIL=<관리자> WIREB_PASSWORD=… node scripts/core-loop.mjs <서버 주소> [--org default] [--keep] [--pptx]
 *
 * `--org` 를 주면 조직 주소(`/api/v1/orgs/<이름>/…`)로 부른다. `--keep` 이면 만든 것을 지우지 않는다(업그레이드 표본을 만들 때).
 * 하나라도 어긋나면 종료 1 이다.
 */
import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { signIn } from './sign-in.mjs'

const args = process.argv.slice(2)
const server = args[0]?.replace(/\/$/, '')
const org = args.includes('--org') ? args[args.indexOf('--org') + 1] : null
const keep = args.includes('--keep')
const { WIREB_EMAIL: email, WIREB_PASSWORD: password } = process.env
if (!server || !email || !password) {
  console.error('사용법: WIREB_EMAIL=… WIREB_PASSWORD=… node scripts/core-loop.mjs <서버 주소> [--org default] [--keep] [--pptx]')
  process.exit(1)
}

const prefix = org === null ? '/api' : `/api/v1/orgs/${org}`
const at = {
  projects: `${prefix}/projects`,
  myModules: org === null ? '/api/me/modules' : `${prefix}/personal-modules`,
  myAssets: org === null ? '/api/me/assets' : `${prefix}/personal-assets`,
  themes: `${prefix}/theme-packages`,
  uploadTheme: org === null ? '/api/admin/theme-packages' : `${prefix}/theme-packages`,
  allProjects: org === null ? '/api/admin/projects' : `${prefix}/admin-projects`,
}

let done = 0
function expect(what, ok, detail) {
  if (!ok) throw new Error(`${what}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)?.slice(0, 600)}`)
  done += 1
}
/** 목록 — 옛 주소는 배열이나 이름 붙은 배열, 조직 주소는 `{ data }`. */
const items = (body, key) => (Array.isArray(body) ? body : (body.data ?? body[key]))

class Person {
  cookie = ''
  async send(method, path, body, headers = {}) {
    const raw = body instanceof Uint8Array
    const res = await fetch(server + path, {
      method,
      headers: { cookie: this.cookie, ...(body === undefined || raw ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined || raw ? body : JSON.stringify(body),
    })
    return res
  }
  async call(method, path, body, status, headers) {
    const res = await this.send(method, path, body, headers)
    const text = await res.text()
    const wanted = status ?? (method === 'POST' ? 201 : 200)
    expect(`${method} ${path}`, res.status === wanted, `${res.status}(기대 ${wanted}) ${text}`)
    return text === '' ? null : JSON.parse(text)
  }
}

/** 한 색으로 채운 PNG. 색이 다르면 해시가 다르다. */
function png(side, seed) {
  const crc = (bytes) => {
    let c = ~0
    for (const b of bytes) {
      c ^= b
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
    }
    return ~c >>> 0
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(side, 0)
  head.writeUInt32BE(side, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(side * 3, seed)])
  const pixels = deflateSync(Buffer.concat(Array(side).fill(row)))
  const magic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return new Uint8Array(Buffer.concat([magic, chunk('IHDR', head), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))]))
}

/** 실시간 연결. 받은 프레임을 모으고 기다린다. */
async function connect(person, projectId) {
  const socket = new WebSocket(`${server.replace(/^http/, 'ws')}${at.projects}/${projectId}/ws`, { headers: { cookie: person.cookie } })
  const frames = []
  socket.addEventListener('message', (event) => frames.push(JSON.parse(event.data)))
  const waitFor = async (type) => {
    for (let i = 0; i < 100; i++) {
      const found = frames.find((frame) => frame.type === type)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw new Error(`실시간 ${type} 이 오지 않는다: ${JSON.stringify(frames).slice(0, 400)}`)
  }
  const joined = await waitFor('joined')
  return { socket, frames, waitFor, connectionId: joined.connectionId }
}

const run = `${Date.now().toString(36)}${process.pid.toString(36)}`
const admin = new Person()
const mate = new Person()
const created = []

async function main() {
  admin.cookie = await signIn(server, email, password)
  expect('관리자다', (await admin.call('GET', '/api/auth/me')).isInstanceAdmin, '계정에 관리자 표시가 없다')

  // 초대로 들어온 동료
  const invite = await admin.call('POST', '/api/admin/invites', { name: `동료 ${run}`, kind: 'multi' })
  const signup = { email: `mate-${run}@example.com`, name: '동료', password: `sunny-ladder-${run}` }
  const mateUser = await mate.call('POST', `/api/auth/invites/${invite.token}/signup`, signup)
  // 0.4 부터 가입은 계정만 만든다. 로그인은 따로다.
  mate.cookie = await signIn(server, signup.email, signup.password)

  // 프로젝트 둘 — 그림을 나눠 쓴다
  const [one, two] = [
    await admin.call('POST', at.projects, { name: '쇼핑몰', slug: `shop-${run}`, description: '설명' }),
    await admin.call('POST', at.projects, { name: '관리자', slug: `admin-${run}` }),
  ]
  created.push(one.id, two.id)
  const taken = await admin.send('POST', at.projects, { name: '겹침', slug: `shop-${run}` })
  expect('겹친 주소 이름은 409', taken.status === 409, taken.status)
  const p = `${at.projects}/${one.id}`
  await admin.call('POST', `${p}/members`, { email: signup.email, role: 'editor' })
  expect('멤버 둘', items(await admin.call('GET', `${p}/members`), 'members').length === 2, '')
  expect('목록에 둘', items(await admin.call('GET', at.projects), 'projects').filter((x) => created.includes(x.id)).length === 2, '')

  const menu = await admin.call('POST', `${p}/menu`, { parentId: null, title: '회원' })
  const child = await admin.call('POST', `${p}/menu`, { parentId: menu.id, title: '등급' })
  const page = await admin.call('POST', `${p}/pages`, { menuNodeId: menu.id, title: '목록', layout: 'subpage' })
  await admin.call('POST', `${p}/pages`, { menuNodeId: child.id, title: '등급 고르기', layout: 'popup' })
  const rootId = page.schema.root.id

  // 실시간: 동료가 붙어 있고 관리자가 고친다
  const live = await connect(mate, one.id)
  await live.waitFor('presence')

  const image = await admin.call('POST', `${p}/assets`, png(8, 10), 201, { 'x-asset-name': encodeURIComponent('로고.png') })
  const same = await admin.send('POST', `${p}/assets`, png(8, 10))
  expect('같은 그림은 200', same.status === 200 && (await same.json()).id === image.id, same.status)
  const claimed = await admin.call('POST', `${at.projects}/${two.id}/assets/claim`, { ids: [image.id], from: { projectId: one.id } }, 200)
  expect('다른 프로젝트로 나눠 쓴다', claimed.claimed.length === 1, claimed)
  await admin.call('POST', `${at.myAssets}/claim`, { ids: [image.id], from: { projectId: one.id } }, 200)
  for (const url of [`${p}/assets/${image.id}`, `${at.projects}/${two.id}/assets/${image.id}`, `${at.myAssets}/${image.id}`]) {
    const got = await admin.send('GET', url)
    expect(`그림 바이트 ${url}`, got.status === 200 && Buffer.from(await got.arrayBuffer()).equals(Buffer.from(png(8, 10))), got.status)
  }
  expect('그림 목록', items(await admin.call('GET', `${p}/assets`), 'assets').length === 1, '')

  // 공통코드와 그것을 쓰는 노드
  await admin.call('POST', `${p}/codes`, { key: 'STATUS', name: '상태' })
  await admin.call('POST', `${p}/codes/STATUS/items`, { value: 'ON', name: '사용' })
  await admin.call('PATCH', `${p}/codes/STATUS/items/ON`, { name: '켜짐' })

  const button = { id: 'n_button01', type: 'Button', props: { label: '저장' } }
  const picture = { id: 'n_image001', type: 'Placeholder', props: { label: '로고', image: image.id } }
  const before = await admin.call('GET', `${p}/pages/${page.id}`)
  const edit = await admin.call('PATCH', `${p}/pages/${page.id}/ops`, {
    baseSeq: before.headSeq,
    ops: [
      { op: 'add', path: '/root/children/-', value: button },
      { op: 'add', path: '/root/children/-', value: picture },
    ],
  })
  expect('편집이 순번을 올린다', edit.seq === before.headSeq + 1, edit)
  expect('동료에게 편집이 온다', (await live.waitFor('page-changed')).pageId === page.id, '')
  const stale = await admin.send('PATCH', `${p}/pages/${page.id}/ops`, {
    baseSeq: before.headSeq,
    ops: [{ op: 'remove', path: '/root/children/0' }],
  })
  expect('낡은 편집은 409', stale.status === 409, stale.status)

  // 동료가 실시간으로 고친다
  live.socket.send(
    JSON.stringify({
      type: 'patch',
      pageId: page.id,
      baseSeq: edit.seq,
      clientOpId: 'loop-1',
      ops: [{ op: 'replace', path: '/root/children/0/props/label', value: '등록' }],
    }),
  )
  expect('실시간 편집의 답', (await live.waitFor('patch-ack')).seq === edit.seq + 1, live.frames.at(-1))
  const history = items(await admin.call('GET', `${p}/pages/${page.id}/revisions?limit=10`), 'revisions')
  expect('이력 둘', history.length === 2 && history[0].actorLabel === '동료', history)

  // 코멘트: 달고, 고치고, 하나는 지운다(지운 자국이 남는다)
  const comments = `${p}/pages/${page.id}/comments`
  const first = await mate.call('POST', comments, { nodeId: 'n_button01', body: '이 단추는?', idempotencyKey: `key-${run}-1` })
  expect('번호가 붙는다', first.marker === 1, first)
  const second = await admin.call('POST', comments, { nodeId: rootId, body: '지울 말', idempotencyKey: `key-${run}-2` })
  await mate.call('PATCH', `${comments}/${first.comment.id}`, { body: '이 단추는 무엇인가?' })
  await admin.call('DELETE', `${comments}/${second.comment.id}`)
  expect('코멘트 하나', items(await admin.call('GET', comments), 'comments').length === 1, '')

  // 모듈
  const kept = await admin.call('POST', `${p}/modules`, { name: '저장 단추', nodes: [button] })
  await mate.call('POST', at.myModules, { name: '내 단추', nodes: [button] })
  expect(
    '개인 모듈은 나만',
    items(await admin.call('GET', at.myModules), 'modules').every((m) => m.name !== '내 단추'),
    '',
  )
  await admin.call('PATCH', `${p}/modules/${kept.module.id}`, { name: '큰 단추' })

  await mate.call('PUT', `${p}/view-prefs`, { hiddenRegions: ['subpage.gnb'] })
  await mate.call('PUT', `${p}/view-prefs`, { hiddenRegions: ['subpage.lnb'] })

  // 테마: 올리고, 고르고, 파일을 받는다
  const pack = new Uint8Array(readFileSync(new URL('../apps/api/test/fixtures/0.1.2/sample.wbtheme', import.meta.url)))
  const uploaded = await admin.send('POST', at.uploadTheme, pack, { 'content-type': 'application/zip' })
  expect('테마 올리기(다시 올리면 409)', [201, 409].includes(uploaded.status), uploaded.status)
  const sample = items(await admin.call('GET', at.themes), 'themes').find((theme) => !theme.themeId.startsWith('system-'))
  const bound = await admin.call('GET', `${p}/theme`)
  await admin.call('PUT', `${p}/theme`, { themeId: sample.themeId, version: sample.latest, tokens: {}, rev: bound.rev })
  const script = await mate.send('GET', `${at.themes}/${sample.themeId}/${sample.latest}/files/theme.js`)
  expect('테마 파일', script.status === 200 && (await script.text()).length > 0, script.status)

  // 스냅샷을 뜨고, 고치고, 되돌린다
  const shot = await admin.call('POST', `${p}/snapshots`, { tag: 'v1', description: '첫 판' })
  await admin.call('PATCH', `${p}/pages/${page.id}`, { title: '회원 목록' })
  await admin.call('POST', `${p}/snapshots/${shot.id}/restore`, undefined, 200)
  const tree = await admin.call('GET', `${p}/tree`)
  expect('복원이 제목을 되돌린다', tree.menu[0].pages[0].title === '목록', tree)
  expect('스냅샷 둘(복원 앞의 것까지)', items(await admin.call('GET', `${p}/snapshots`), 'snapshots').length === 2, '')
  const dump = await admin.call('GET', `${p}/snapshot`)
  expect('덤프에 다 있다', dump.pages.length === 2 && dump.comments.length === 1 && dump.codes.length === 1, dump)

  // 토큰으로 읽고 쓴다
  const token = await admin.call('POST', `${p}/tokens`, { name: '도구' })
  const tool = new Person()
  const bearer = { authorization: `Bearer ${token.value}` }
  await tool.call('GET', `${p}/codes`, undefined, 200, bearer)
  const elsewhere = await tool.send('GET', `${at.projects}/${two.id}`, undefined, bearer)
  expect('다른 프로젝트는 404', elsewhere.status === 404, elsewhere.status)
  expect(
    '내 토큰 목록',
    (await admin.call('GET', '/api/auth/tokens')).some((t) => t.id === token.id),
    '',
  )

  // 내보내기
  const zip = await admin.send('GET', `${p}/export?format=html`)
  expect('HTML 내보내기', zip.status === 200 && (await zip.arrayBuffer()).byteLength > 1000, zip.status)
  if (args.includes('--pptx')) {
    const res = await admin.send('GET', `${p}/export?format=pptx`)
    const failures = res.headers.get('x-wb-screen-failures')
    expect(
      'PPTX 내보내기(화면 실패 0)',
      res.status === 200 && failures === '0' && (await res.arrayBuffer()).byteLength > 1000,
      `${res.status} ${failures}`,
    )
  }

  // 관리자의 일
  const users = await admin.call('GET', '/api/admin/users')
  expect('동료가 든 프로젝트 수', users.find((u) => u.id === mateUser.id).projectCount === 1, users)
  expect('모든 프로젝트', items(await admin.call('GET', at.allProjects), 'projects').filter((x) => created.includes(x.id)).length === 2, '')
  await admin.call('POST', `/api/admin/users/${mateUser.id}/reset-links`)
  await admin.call('POST', `/api/admin/users/${mateUser.id}/deactivate`, undefined, 200)
  expect('비활성화하면 세션이 끝난다', (await mate.send('GET', '/api/auth/me')).status === 401, '')
  const audit = await admin.call('GET', '/api/admin/audit?limit=20')
  expect(
    '기록',
    audit.entries.some((entry) => entry.action === 'user.deactivate'),
    audit,
  )
  live.socket.close()
}

let failure
try {
  await main()
} catch (error) {
  failure = error
}
if (!keep) for (const id of created) await admin.send('DELETE', `${at.projects}/${id}`).catch(() => {})
if (failure) {
  console.error(`✗ ${done}개 뒤에 멈췄다 — ${failure.message}`)
  process.exit(1)
}
console.log(`✓ ${done}개를 확인했다 (${org === null ? '옛 주소' : `조직 주소 ${org}`})`)
process.exit(0)

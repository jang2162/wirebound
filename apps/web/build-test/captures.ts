/**
 * 이 앱의 화면을 찍어 저장소 뿌리의 `tmp/captures/` 에 둔다. 시험이 아니다 — `pnpm captures` 만 돌린다. 폴더 안의 경로가 Capturebound 의 화면
 * 키다(`docs/guides/captures.md`).
 *
 * **코드가 같으면 그림도 같아야 한다.** 조금이라도 다르면 고치지 않은 화면이 새 버전으로 올라간다. 그래서 브라우저의 시계를 세우고, DB 에 든 시각을
 * 줄의 차례로 다시 적는다. **자료는 모두 지어낸 것이다** — 올린 캡처는 지울 수 없다.
 */
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright-core'
import { it } from 'vitest'
import { canvasFrame, canvasSettled, editorStackPrerequisite, modeTool, startEditorStack, type EditorStack } from './editor-stack'

const OUT = join(import.meta.dirname, '../../../tmp/captures')
/** 화면을 보는 시각. 초대 링크의 상태는 서버의 시계로 정해져 앞날로 둔다. */
const NOW = '2030-01-07T03:00:00Z'
const PROFILES: Record<string, BrowserContextOptions> = {
  'desktop-1440': { viewport: { width: 1440, height: 900 } },
  'mobile-390': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
}

interface Shot {
  path: string
  /** 로그인하지 않고 연다. */
  signedOut?: true
  /** 창 높이 그대로 찍는다. 나머지는 화면 끝까지 찍는다. */
  fixed?: true
  ready?: (page: Page) => Promise<unknown>
}

it('captures', async () => {
  const prerequisite = await editorStackPrerequisite()
  if (!prerequisite.ok) throw new Error(prerequisite.reason)
  const stack = await startEditorStack(prerequisite)
  // 바뀐 자리만 다시 그리면 그림이 오는 순서에 따라 가장자리의 색이 달라진다.
  const browser = await chromium.launch({ args: ['--disable-partial-raster', '--num-raster-threads=1', '--disable-gpu'] })
  try {
    const { cookie, shots } = await seed(stack)
    rmSync(OUT, { recursive: true, force: true })
    for (const [profile, options] of Object.entries(PROFILES)) {
      for (const [key, shot] of Object.entries(shots)) await snap(stack, browser, options, cookie, shot, `${OUT}/${key}~${profile}.png`)
    }
  } finally {
    await browser.close()
    await stack.close()
  }
})

/** 한 화면을 찍는다. 그림과 글꼴이 다 오고 움직임이 멎은 뒤다. */
async function snap(stack: EditorStack, browser: Browser, options: BrowserContextOptions, cookie: string, shot: Shot, path: string) {
  const context = await browser.newContext({
    ...options,
    baseURL: stack.webUrl,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    reducedMotion: 'reduce',
  })
  try {
    if (shot.signedOut !== true) {
      const [name, value] = cookie.split(';')[0]!.split(/=(.*)/s)
      await context.addCookies([{ name: name!, value: value!, url: stack.webUrl }])
    }
    const page = await context.newPage()
    await page.clock.setFixedTime(new Date(NOW))
    await page.goto(shot.path)
    if (shot.ready === undefined) await page.getByRole('heading', { level: 1 }).first().waitFor()
    else await shot.ready(page)
    await page.waitForLoadState('networkidle')
    if (shot.fixed !== true) {
      // `fullPage` 는 찍는 동안 폭이 바뀌어 폰의 머리가 틀어진다. 창을 화면 길이로 늘려 찍는다.
      const { width, height } = page.viewportSize()!
      const hidden = await page.evaluate(() =>
        Math.max(
          ...Array.from(document.querySelectorAll('html, body, body *'), (one) =>
            one.clientHeight * 2 > innerHeight ? one.scrollHeight - one.clientHeight : 0,
          ),
        ),
      )
      if (hidden > 0) await page.setViewportSize({ width, height: height + hidden })
    }
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all(Array.from(document.images, (image) => image.decode().catch(() => undefined)))
    })
    mkdirSync(dirname(path), { recursive: true })
    await page.screenshot({ path, animations: 'disabled' })
  } finally {
    await context.close()
  }
}

/** 지어낸 자료를 넣고, 찍을 화면을 돌려준다. 키는 한 번 올리면 바꾸지 않는다. 보이는 이름은 `capturebound.yaml` 에 적는다. */
async function seed(stack: EditorStack): Promise<{ cookie: string; shots: Record<string, Shot> }> {
  const session = await stack.login(stack.users.alice)
  const call = async (method: string, path: string, body?: unknown) => {
    const answer = await stack.request(session, method, path, body)
    if (answer.status >= 300) throw new Error(`준비하지 못했다: ${method} ${path} ${answer.status} ${JSON.stringify(answer.body)}`)
    return answer.body
  }
  const { alice, bob } = stack.users
  await stack.query('update users set name = $2, email = $3, is_instance_admin = true where email = $1', [
    alice.email,
    '김민아',
    'mina@example.com',
  ])
  await stack.query('update users set name = $2, email = $3 where email = $1', [bob.email, '박준호', 'junho@example.com'])
  for (const [name, email] of [
    ['이서연', 'seoyeon@example.com'],
    ['최도현', 'dohyun@example.com'],
  ]) {
    const { token } = await call('POST', '/admin/invites', { name: `${name} 초대`, kind: 'single' })
    await call('POST', `/auth/invites/${token}/signup`, { email, name, password: bob.password })
  }
  const team = await call('POST', '/admin/invites', { name: '기획팀 공용', kind: 'multi', expiresInDays: 30 })
  const vendor = await call('POST', '/admin/invites', { name: '외주 개발자', kind: 'single' })
  await call('POST', `/admin/invites/${vendor.invite.id}/revoke`, {})

  const project = await call('POST', '/projects', {
    name: '주문 관리자',
    slug: 'order-admin',
    description: '주문과 배송을 처리하는 관리자 화면',
  })
  const portal = await call('POST', '/projects', { name: '회원 포털', slug: 'member-portal' })
  await call('POST', '/projects', { name: '재고 관리', slug: 'inventory' })
  const base = `/projects/${project.id}`
  await call('POST', `${base}/members`, { email: 'junho@example.com', role: 'editor' })
  await call('POST', `${base}/members`, { email: 'seoyeon@example.com', role: 'viewer' })
  await call('POST', `/projects/${portal.id}/members`, { email: 'junho@example.com', role: 'owner' })
  for (const [key, name, items] of [
    ['ORDER_STATUS', '주문 상태', ['접수', '결제 완료', '배송 중', '배송 완료']],
    ['PAY_METHOD', '결제 수단', ['카드', '계좌 이체']],
    ['CARRIER', '배송사', []],
  ] as const) {
    await call('POST', `${base}/codes`, { key, name })
    for (const [at, item] of items.entries()) await call('POST', `${base}/codes/${key}/items`, { value: `${at + 1}0`, name: item })
  }

  const menu = (title: string) => call('POST', `${base}/menu`, { parentId: null, title })
  const [orders, delivery] = [await menu('주문'), await menu('배송')]
  const page = (menuNodeId: string, title: string) => call('POST', `${base}/pages`, { menuNodeId, title, layout: 'subpage' })
  const list = await page(orders.id, '주문 목록')
  await page(orders.id, '주문 상세')
  await page(delivery.id, '배송 현황')
  const text = (id: string, content: string) => ({ id, type: 'Text', props: { content } })
  const field = (id: string, label: string, children: unknown[]) => ({ id, type: 'Field', props: { label }, children })
  const column = (id: string, label: string, content: string) => ({
    id,
    type: 'GridColumn',
    props: { label },
    children: [text(`${id}_t`, content)],
  })
  const nodes = [
    {
      id: 'n_search',
      type: 'SearchForm',
      children: [
        field('n_no', '주문 번호', [{ id: 'n_no_in', type: 'Input' }]),
        field('n_status', '주문 상태', [{ id: 'n_status_in', type: 'Select', code: { group: 'ORDER_STATUS' } }]),
      ],
    },
    {
      id: 'n_grid',
      type: 'DataGrid',
      alias: '주문 표',
      zones: { rows: [{ id: 'n_row', type: 'GridRow', props: { repeat: 6 } }] },
      children: [
        column('n_c1', '주문 번호', 'A-1024'),
        column('n_c2', '주문자', '홍길동'),
        column('n_c3', '금액', '39,000원'),
        column('n_c4', '상태', '결제 완료'),
      ],
    },
  ]
  const onPage = `${base}/pages/${list.id}`
  await call('PATCH', `${onPage}/ops`, {
    baseSeq: list.headSeq,
    ops: nodes.map((value, at) => ({ op: 'add', path: `/root/children/${at}`, value })),
  })
  await call('PATCH', onPage, { description: '주문을 조건으로 검색하고 상세로 이동합니다.' })
  await call('POST', `${onPage}/comments`, { nodeId: 'n_search', body: '기간의 기본값은 최근 7일입니다.' })
  await call('POST', `${onPage}/comments`, { nodeId: 'n_grid', body: '행을 선택하면 주문 상세로 이동합니다.' })
  await call('POST', `${base}/snapshots`, { tag: '1차 검토', description: '주문 화면 초안' })
  await call('POST', `${base}/tokens`, { name: '작업용 노트북' })
  await settleTimes(stack)

  const drawn = async (current: Page) => {
    await canvasFrame(current).locator('[data-wb-id="n_grid"]').waitFor()
    await canvasSettled(current)
  }
  return {
    cookie: session.cookie,
    shots: {
      login: { path: '/login', signedOut: true },
      invite: { path: `/invite/${team.token}`, signedOut: true },
      projects: { path: '/' },
      account: { path: '/account' },
      'project/editor': { path: onPage, fixed: true, ready: drawn },
      'project/editor@view': {
        path: onPage,
        fixed: true,
        ready: async (current) => {
          await drawn(current)
          await modeTool(current, '뷰 모드').click()
          await canvasSettled(current)
        },
      },
      'project/codes': { path: `${base}/codes`, ready: (current) => current.getByLabel('공통코드 항목', { exact: true }).waitFor() },
      'project/settings': { path: `${base}/settings` },
      'admin/users': { path: '/admin/users' },
      'admin/invites': { path: '/admin/invites' },
      'admin/projects': { path: '/admin/projects' },
      // 컴포넌트 갤러리가 길다.
      'admin/themes': { path: '/admin/themes', fixed: true },
      'admin/audit': { path: '/admin/audit' },
    },
  }
}

/** DB 에 든 시각을 줄의 차례대로 7분 간격으로 다시 적는다. 만료는 보는 시각의 열흘 뒤로 둔다. 세션의 만료는 로그인이 풀리지 않게 그대로 둔다. */
async function settleTimes(stack: EditorStack): Promise<void> {
  const columns = await stack.query<{ table: string; column: string }>(
    `select table_name as table, column_name as column from information_schema.columns
     join information_schema.tables using (table_schema, table_name)
     where table_schema = 'public' and table_type = 'BASE TABLE' and data_type = 'timestamp with time zone'
       and (table_name, column_name) <> ('sessions', 'expires_at') order by 1, 2`,
  )
  for (const { table, column } of columns) {
    const value =
      column === 'expires_at'
        ? `timestamptz '${NOW}' + interval '10 days'`
        : `timestamptz '2030-01-06T01:00:00Z' + place * interval '7 minutes'`
    await stack.query(
      `update "${table}" t set "${column}" = ${value}
       from (select ctid, row_number() over (order by "${column}", ctid) as place from "${table}" where "${column}" is not null) o where o.ctid = t.ctid`,
    )
  }
}

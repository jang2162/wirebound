/**
 * **휴대폰 폭의 편집기를 WebKit 의 터치 화면으로 잰다**(가로 402 · 360, 세로는 Safari 의 막대를 뺀 714 — `src/shell/head-fold.ts` 의 `phone` ·
 * `src/editor.css` 의 `.wb-shell-header-phone` · `.wb-shell-palette-toggle-text`). iPhone 의 Safari 에서 찾은 문제들이라 Chrome 이 아니라 WebKit 으로
 * 띄우고, 부품이 `pointer: coarse` 에서만 키우는 단추 · 칸의 크기를 같은 조건으로 받는다. Playwright 의 WebKit 이 없는 기계에서는 건너뛴다.
 *
 * | 케이스 | 무엇이 거짓이면 죽나 |
 * |---|---|
 * | «로그아웃» | 셸 `…` 의 메뉴가 화면보다 긴데 안이 스크롤되지 않아 끝 항목이 상자 밖에 선다 · 눌러도 로그인 화면으로 안 간다 |
 * | 도구 줄 | 머리가 두 줄을 넘는다 · 넘치거나 덮인 도구가 있다 · 화면 너비를 `…` 에서 못 고른다 |
 * | «컴포넌트» | 오른쪽 패널을 편 좁은 칸에서 글자가 잘린다 · 이름이 사라진다 |
 * | 입력 칸의 글자 | 16px 보다 작은 칸이 있다(Safari 가 칸을 누를 때 화면을 확대한다) |
 */
import { webkit, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { canvasFrame, editorStackPrerequisite, menuBox, modeTool, SHELL_MORE, startEditorStack, type EditorStack } from './editor-stack'

const 전제 = await editorStackPrerequisite()
/** 경로가 아니라 띄워 보고 정한다. */
const 웹킷 = await webkit.launch().then(
  async (browser) => {
    await browser.close()
    return true
  },
  () => false,
)
if (!전제.ok || !웹킷) {
  // eslint-disable-next-line no-console
  console.log(`[휴대폰 폭 판] 건너뛴다 — ${전제.ok ? 'WebKit 을 못 띄운다' : 전제.reason}`)
}

describe.skipIf(!전제.ok || !웹킷)('휴대폰 폭의 편집기 — WebKit 터치', () => {
  let stack: EditorStack
  let browser: Browser
  let projectId: string
  let editorPath: string

  beforeAll(async () => {
    if (!전제.ok) return
    stack = await startEditorStack(전제)
    browser = await webkit.launch()
    const alice = await stack.login(stack.users.alice)
    const call = async (method: string, path: string, body?: unknown) => (await stack.request(alice, method, path, body)).body
    const project = await call('POST', '/projects', { name: '주문 관리자', slug: `phone-${Date.now().toString(36)}` })
    const menu = await call('POST', `/projects/${project.id}/menu`, { parentId: null, title: '메뉴' })
    const made = await call('POST', `/projects/${project.id}/pages`, { menuNodeId: menu.id, title: '첫째' })
    // 멤버가 둘이어야 역할 고르개가 선다.
    await call('POST', `/projects/${project.id}/members`, { email: stack.users.bob.email, role: 'editor' })
    projectId = project.id
    editorPath = `/projects/${project.id}/pages/${made.id}`
    await call('PATCH', `${editorPath}/ops`, {
      baseSeq: 0,
      ops: [{ op: 'add', path: '/root/children/0', value: { id: 'n_text0000001', type: 'Text', props: { content: '글' } } }],
    })
  })

  afterAll(async () => {
    await browser?.close()
    await stack?.close()
  })

  async function open(path: string, width = 402): Promise<{ page: Page; close: () => Promise<void> }> {
    const context = await browser.newContext({
      baseURL: stack.webUrl,
      viewport: { width, height: 714 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    })
    // 케이스마다 새로 로그인한다 — «로그아웃» 이 그 세션을 지운다.
    const [name, value] = (await stack.login(stack.users.alice)).cookie.split(';')[0]!.split(/=(.*)/s)
    await context.addCookies([{ name: name!, value: value!, url: stack.webUrl }])
    const page = await context.newPage()
    await page.goto(path)
    if (path === editorPath) await canvasFrame(page).locator('[data-wb-id]').first().waitFor()
    return { page, close: () => context.close() }
  }

  it('셸 `…` 의 끝 항목 «로그아웃» 까지 스크롤해 눌러 나간다', async () => {
    const { page, close } = await open(editorPath)
    try {
      await page.locator(SHELL_MORE).tap()
      const logout = page.getByRole('menuitem', { name: '로그아웃', exact: true })
      await logout.waitFor()
      // 메뉴가 화면보다 길어야 재는 판이다.
      const long = await page.getByRole('menu').evaluate((menu) => menu.scrollHeight)
      // 여는 움직임이 끝나며 부품이 첫 항목으로 포커스를 옮긴다 — 그 앞에 민 것은 되돌아가므로 설 때까지 다시 민다.
      await expect
        .poll(
          async () => {
            await logout.evaluate((item) => item.scrollIntoView({ block: 'nearest' }))
            const box = await menuBox(page)
            const at = (await logout.boundingBox())!
            return {
              long: long > box.height,
              insideBox: at.y + at.height <= box.y + box.height + 1,
              insideScreen: box.y + box.height <= 714,
              reached: await logout.evaluate((item) => {
                const r = item.getBoundingClientRect()
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
                return hit !== null && item.contains(hit)
              }),
            }
          },
          { timeout: 5000 },
        )
        .toEqual({ long: true, insideBox: true, insideScreen: true, reached: true })
      await logout.tap()
      await page.waitForURL(/\/login/)
    } finally {
      await close()
    }
  })

  it('머리의 도구는 두 줄에 들고 넘치지 않으며, 화면 너비는 `…` 에서 고른다', async () => {
    const seen: Record<string, unknown> = {}
    const expected: Record<string, unknown> = {}
    for (const width of [402, 360]) {
      const { page, close } = await open(editorPath, width)
      try {
        for (const mode of ['편집 모드', '뷰 모드'] as const) {
          await modeTool(page, mode).tap()
          seen[`${width} ${mode}`] = await page.locator('.wb-shell-header').evaluate((head) => {
            const tools = [...head.querySelectorAll('button, select, a')].filter((el) => (el as HTMLElement).offsetParent !== null)
            const boxes = tools.map((el) => el.getBoundingClientRect())
            const tops = [...new Set(boxes.map((r) => Math.round((r.top + r.height / 2) / 12)))]
            return {
              rows: tops.length,
              low: head.getBoundingClientRect().height <= 120,
              overflow: boxes.some((r) => r.right > innerWidth || r.left < 0),
              covered: tools.filter((el, at) => {
                const r = boxes[at]!
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
                return hit === null || !el.contains(hit)
              }).length,
            }
          })
          expected[`${width} ${mode}`] = { rows: 2, low: true, overflow: false, covered: 0 }
        }
        await page.locator(SHELL_MORE).tap()
        await page.getByRole('menuitemradio', { name: '화면 너비: 375px', exact: true }).tap()
        seen[`${width} 너비`] = await page.locator('.wb-shell-canvas-frame').evaluate((el) => (el as HTMLElement).style.width)
        expected[`${width} 너비`] = '375px'
      } finally {
        await close()
      }
    }
    expect(seen).toEqual(expected)
  })

  it('오른쪽 패널을 펴면 «컴포넌트» 는 아이콘만 보이고 이름은 남는다', async () => {
    const { page, close } = await open(editorPath)
    try {
      const button = page.getByRole('contentinfo').getByRole('button', { name: '컴포넌트', exact: true })
      const shape = () =>
        button.evaluate((el) => {
          const text = document.createRange()
          text.selectNodeContents(
            [...el.querySelectorAll('*')].find((one) => one.childElementCount === 0 && one.textContent === '컴포넌트') ?? el,
          )
          const box = el.getBoundingClientRect()
          const footer = el.closest('footer')!.getBoundingClientRect()
          const icon = el.querySelector('svg')!.getBoundingClientRect()
          const clip = getComputedStyle(text.startContainer as Element).clipPath
          return {
            text: clip === 'none',
            cut: clip === 'none' && text.getBoundingClientRect().right > Math.min(box.right, footer.right),
            iconInside: icon.left >= box.left && icon.right <= box.right,
            inside: box.left >= footer.left && box.right <= footer.right,
          }
        })
      const wide = await shape()
      await page.getByRole('button', { name: '오른쪽 패널 펼치기' }).tap()
      await page.getByRole('button', { name: '오른쪽 패널 접기' }).waitFor()
      expect({ wide, narrow: await shape() }).toEqual({
        wide: { text: true, cut: false, iconInside: true, inside: true },
        narrow: { text: false, cut: false, iconInside: true, inside: true },
      })
    } finally {
      await close()
    }
  })

  it('입력 칸과 고르개의 글자가 16px 아래로 내려가지 않는다', async () => {
    const small: string[] = []
    let counted = 0
    async function count(page: Page, where: string): Promise<void> {
      const found = await page.evaluate(() =>
        [...document.querySelectorAll('input, select, textarea, [contenteditable="true"]')]
          .filter((el) => !/^(checkbox|radio|file|color|range|hidden)$/.test((el as HTMLInputElement).type ?? ''))
          .filter((el) => el.getClientRects().length > 0)
          .map((el) => ({
            name: el.getAttribute('aria-label') ?? el.id ?? el.tagName,
            size: Number.parseFloat(getComputedStyle(el).fontSize),
          })),
      )
      counted += found.length
      for (const one of found) if (one.size < 16) small.push(`${where} · ${one.name} ${one.size}px`)
    }
    const editor = await open(editorPath)
    try {
      await editor.page.getByRole('contentinfo').getByRole('button', { name: '컴포넌트', exact: true }).tap()
      await count(editor.page, '컴포넌트 판')
      await editor.page.getByRole('contentinfo').getByRole('button', { name: '컴포넌트', exact: true }).tap()
      await canvasFrame(editor.page).locator('[data-wb-id="n_text0000001"]').tap()
      await editor.page.getByRole('button', { name: '오른쪽 패널 펼치기' }).tap()
      for (const tab of await editor.page.getByRole('tablist', { name: '오른쪽 패널 탭' }).getByRole('tab').all()) {
        await tab.tap()
        await count(editor.page, (await tab.textContent()) ?? '')
      }
    } finally {
      await editor.close()
    }
    for (const path of [`/projects/${projectId}/settings`, `/projects/${projectId}/codes`, '/account', '/']) {
      const { page, close } = await open(path)
      try {
        await page.getByRole('heading').first().waitFor({ timeout: 10_000 })
        await page.waitForLoadState('networkidle')
        const where = path.replace(projectId, ':id')
        await count(page, where)
        // 설정은 탭 안에 칸이 있다 — 멤버의 역할 고르개가 여기 선다.
        if (path.endsWith('/settings')) {
          let roles = 0
          for (const tab of await page.getByRole('tab').all()) {
            await tab.tap()
            await expect.poll(() => tab.getAttribute('aria-selected')).toBe('true')
            await count(page, `${where} · ${(await tab.textContent()) ?? ''}`)
            roles += await page.getByRole('combobox', { name: /의 역할$/ }).count()
          }
          expect(roles).toBe(2)
        }
      } finally {
        await close()
      }
    }
    expect(small).toEqual([])
    expect(counted).toBeGreaterThan(5)
  })
})

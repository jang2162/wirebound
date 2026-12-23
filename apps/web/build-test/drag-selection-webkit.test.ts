/**
 * **WebKit 에서 하단 판의 카드를 끌어도 화면의 글자가 골라지지 않는다**(`src/drag/use-pointer-drag.ts` 머리말 «끄는 동안 글자를 고르지 않는다»).
 * WebKit 은 `user-select: none` 인 카드에서 누른 끌기도 카드 밖의 글자에 닿으면 거기서부터 고르기를 시작한다 — Chrome · Firefox 는 안 그래 이 판만
 * WebKit 으로 띄운다. Playwright 의 WebKit 이 없는 기계(`pnpm --filter @wirebound/web exec playwright-core install webkit`)에서는 건너뛴다.
 */
import { webkit, type Browser } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { editorStackPrerequisite, startEditorStack, type EditorStack } from './editor-stack'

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
  console.log(`[WebKit 끌기 판] 건너뛴다 — ${전제.ok ? 'WebKit 을 못 띄운다' : 전제.reason}`)
}

describe.skipIf(!전제.ok || !웹킷)('카드 끌기와 글자 고르기 — WebKit', () => {
  let stack: EditorStack
  let browser: Browser

  beforeAll(async () => {
    if (!전제.ok) return
    stack = await startEditorStack(전제)
    browser = await webkit.launch()
  })

  afterAll(async () => {
    await browser?.close()
    await stack?.close()
  })

  it('컴포넌트 카드를 캔버스 위까지 끌어도 고른 글자가 없다 · 놓으면 넣어진다', async () => {
    const alice = await stack.login(stack.users.alice)
    const call = async (method: string, path: string, body?: unknown) => (await stack.request(alice, method, path, body)).body
    const project = await call('POST', '/projects', { name: '글자 고르기', slug: `sel-${Date.now().toString(36)}` })
    const menu = await call('POST', `/projects/${project.id}/menu`, { parentId: null, title: '메뉴' })
    const made = await call('POST', `/projects/${project.id}/pages`, { menuNodeId: menu.id, title: '페이지' })
    const context = await browser.newContext({ baseURL: stack.webUrl, viewport: { width: 1440, height: 900 } })
    try {
      const [name, value] = alice.cookie.split(';')[0]!.split(/=(.*)/s)
      await context.addCookies([{ name: name!, value: value!, url: stack.webUrl }])
      const page = await context.newPage()
      await page.goto(`/projects/${project.id}/pages/${made.id}`)
      await page.getByRole('contentinfo').getByRole('button', { name: '컴포넌트', exact: true }).click()
      const card = page.locator('[data-wb-palette-card]').first()
      await card.waitFor()
      const from = (await card.boundingBox())!
      const canvas = (await page.locator('.wb-shell-canvas-frame').boundingBox())!
      const x = from.x + from.width / 3
      const y = from.y + from.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 20, y + 10, { steps: 4 })
      await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 3, { steps: 12 })
      const dragging = await page.evaluate(() => ({
        selected: getSelection()!.toString(),
        tag: document.querySelectorAll('.wb-shell-palette-dragtag').length,
      }))
      await page.mouse.up()
      await expect
        .poll(async () => (await call('GET', `/projects/${project.id}/pages/${made.id}`)).schema.root.children?.length ?? 0)
        .toBe(1)
      expect(dragging).toEqual({ selected: '', tag: 1 })
    } finally {
      await context.close()
    }
  })
})

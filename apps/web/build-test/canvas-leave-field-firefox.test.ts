/**
 * **Firefox 에서 우측 패널에 치다 캔버스의 다른 노드 · 빈 곳을 눌러도 친 글이 저장된다**(`src/canvas/canvas-iframe.tsx` 의 `leave`). 캔버스는
 * iframe 이라 Firefox 는 그 안을 누를 때 바깥 칸에 `blur` 를 안 보낸다 — 고르기가 칸을 내려 blur 에 저장하는 칸이 글을 잃는다. Chrome 은 누르는 순간
 * `blur` 가 와서 이 판만 Firefox 로 띄운다. «라벨» 은 저장이 캔버스를 다시 그리는 칸이다 — 그 사이의 누름이 엉뚱한 것을 안 고른다. Playwright 의 Firefox 가 없는 기계(`pnpm --filter @wirebound/web exec playwright-core
 * install firefox`)에서는 건너뛴다.
 */
import { firefox, type Browser } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { canvasFrame, editorStackPrerequisite, poll, RIGHT_TABS, startEditorStack, type EditorStack, type Session } from './editor-stack'

const 전제 = await editorStackPrerequisite()
/** 경로가 아니라 띄워 보고 정한다. */
const 파이어폭스 = await firefox.launch().then(
  async (browser) => {
    await browser.close()
    return true
  },
  () => false,
)
if (!전제.ok || !파이어폭스) {
  // eslint-disable-next-line no-console
  console.log(`[Firefox 캔버스 판] 건너뛴다 — ${전제.ok ? 'Firefox 를 못 띄운다' : 전제.reason}`)
}

describe.skipIf(!전제.ok || !파이어폭스)('우측 패널에서 치다가 캔버스를 누른다 — Firefox', () => {
  let stack: EditorStack
  let browser: Browser
  let alice: Session

  beforeAll(async () => {
    if (!전제.ok) return
    stack = await startEditorStack(전제)
    browser = await firefox.launch()
    alice = await stack.login(stack.users.alice)
  })

  afterAll(async () => {
    await browser?.close()
    await stack?.close()
  })

  const call = async (method: string, path: string, body?: unknown) => {
    const answer = await stack.request(alice, method, path, body)
    if (answer.status >= 300) throw new Error(`${method} ${path} ${answer.status} ${JSON.stringify(answer.body)}`)
    return answer.body
  }

  it.each([
    ['상호작용', '페이지 경로', '다른 노드', '[data-wb-id="n_two"]', 'n_two'],
    ['상호작용', '페이지 경로', '꺼진 단추 뒤 다른 노드', '[data-wb-id="n_two"]', 'n_two'],
    ['상호작용', '페이지 경로', '빈 곳(문서 뿌리)', 'html', 'root'],
    ['컴포넌트', '라벨', '다른 노드', '[data-wb-id="n_two"]', 'n_two'],
  ] as const)('%s 탭의 «%s»에 치다 캔버스의 %s — 친 글은 저장되고 누른 것이 골라진다', async (tab, field, name, spot, picked) => {
    const project = await call('POST', '/projects', { name: '치던 글', slug: `ff-${Date.now().toString(36)}` })
    const menu = await call('POST', `/projects/${project.id}/menu`, { parentId: null, title: '메뉴' })
    const made = await call('POST', `/projects/${project.id}/pages`, { menuNodeId: menu.id, title: '페이지' })
    const P = `/projects/${project.id}/pages/${made.id}`
    const button = (id: string, target: string) => ({
      id,
      type: 'Button',
      props: { label: id },
      interactions: [{ on: 'click', actions: [{ type: 'navigate', target }] }],
    })
    const off = { id: 'n_off', type: 'Button', props: { label: '꺼짐', disabled: true } }
    await call('PATCH', `${P}/ops`, {
      baseSeq: 0,
      ops: [button('n_one', '/하나'), button('n_two', '/둘'), off].map((value, at) => ({
        op: 'add',
        path: `/root/children/${at}`,
        value,
      })),
    })
    const context = await browser.newContext({ baseURL: stack.webUrl, viewport: { width: 1440, height: 900 } })
    try {
      const { email, password } = stack.users.alice
      expect((await context.request.post('/api/auth/login', { data: { email, password } })).ok()).toBe(true)
      const page = await context.newPage()
      await page.goto(P)
      await page.locator('[data-tree-id="n_one"] .wb-shell-structure-node').click()
      await page.locator(RIGHT_TABS, { hasText: tab }).click()
      const input = page.getByRole('tabpanel').getByRole('textbox', { name: field, exact: true })
      await input.click()
      await page.keyboard.press('End')
      await page.keyboard.type('새글')
      if (name.startsWith('꺼진 단추')) {
        const off = canvasFrame(page).locator('[data-wb-id="n_off"]')
        expect(await off.isDisabled()).toBe(true)
        const at = (await off.boundingBox())!
        await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
      }
      const target = canvasFrame(page).locator(spot)
      const box = (await target.boundingBox())!
      await target.click({ position: { x: box.width / 2, y: box.height - 4 } })

      const saved = async (): Promise<string[]> =>
        (await call('GET', P)).schema.root.children
          .slice(0, 2)
          .map((node: { props: { label: string }; interactions: { actions: { target: string }[] }[] }) =>
            tab === '컴포넌트' ? node.props.label : node.interactions[0]!.actions[0]!.target,
          )
      const want = tab === '컴포넌트' ? ['n_one새글', 'n_two'] : ['/하나새글', '/둘']
      expect(await poll('친 글이 저장된다', saved, (value) => value[0] === want[0], 4_000).catch(saved)).toEqual(want)
      const rows = await page.evaluate(() =>
        [...document.querySelectorAll('[data-tree-kind="node"] [aria-current="true"]')].map((one) =>
          one.closest('[data-tree-id]')!.getAttribute('data-tree-id'),
        ),
      )
      expect(rows).toEqual([picked === 'root' ? (await call('GET', P)).schema.root.id : picked])
    } finally {
      await context.close()
    }
  })
})

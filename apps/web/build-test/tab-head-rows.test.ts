/**
 * **우측 패널 탭 머리 줄 — 실브라우저**(`src/editor.css` 의 `.wb-shell-panel-tabs`). 탭 줄은 늘 한 줄이고, 글 폭 합이 줄 폭을 넘으면(다른 글꼴 ·
 * 브라우저 최소 글자 크기) **줄 안에서 가로로 구른다** — 탭이 잘린 채 못 닿거나 패널을 밀어 넓히지 않는다.
 *
 * | 판 | 세우는 법 |
 * |---|---|
 * | 그대로 | 창 1280 · 패널 기본 폭 — 글꼴 그대로 · 구르지 않는다 |
 * | 큰 글자 | 탭에 큰 글자를 주입 · 18px · 36px |
 *
 * 고른 표시(밑줄)는 **찍은 그림의 픽셀로** 잰다 — 고른 탭의 바닥 띠가 고르기 전의 같은 탭과 다르다.
 */
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { canvasFrame, editorStackPrerequisite, poll, startEditorStack, type EditorStack, type Session } from './editor-stack'

const 전제 = await editorStackPrerequisite()
if (!전제.ok) {
  // eslint-disable-next-line no-console
  console.log(`[에디터 실브라우저 판] 건너뛴다 — ${전제.reason}`)
}

const TAB_NAMES = ['페이지 정보', '컴포넌트', '코멘트', '상호작용']

describe.skipIf(!전제.ok)('우측 탭 머리 줄 — 실브라우저', () => {
  let stack: EditorStack
  let alice: Session
  let P: string

  beforeAll(async () => {
    if (!전제.ok) return
    stack = await startEditorStack(전제)
    alice = await stack.login(stack.users.alice)
    const call = (m: string, p: string, b?: unknown) => stack.request(alice, m, p, b)
    const project = (await call('POST', '/projects', { name: '탭 머리', slug: `tab-head-${Date.now().toString(36)}` })).body
    const menu = (await call('POST', `/projects/${project.id}/menu`, { parentId: null, title: '가' })).body
    const pageId = (await call('POST', `/projects/${project.id}/pages`, { menuNodeId: menu.id, title: '쪽' })).body.id as string
    P = `/projects/${project.id}/pages/${pageId}`
    const seeded = await call('PATCH', `${P}/ops`, {
      baseSeq: 0,
      ops: [{ op: 'add', path: '/root/children/0', value: { id: 'm_first', type: 'Text', props: { content: '처음 글' } } }],
    })
    if (seeded.status >= 300) throw new Error(`seed ${seeded.status} ${JSON.stringify(seeded.body)}`)
  })

  afterAll(async () => {
    if (stack === undefined) return
    const { before, after } = await stack.close()
    expect(before.processes).toBeGreaterThan(0)
    expect(after).toEqual({ processes: 0, listeningPorts: [], databases: 0 })
  })

  async function open(fontSize: number | null): Promise<{ page: Page; close: () => Promise<void> }> {
    const { context, page } = await stack.openTab(stack.users.alice, { viewport: { width: 1280, height: 900 } })
    await page.goto(P)
    await canvasFrame(page).locator('[data-wb-id]').first().waitFor({ state: 'attached' })
    if (fontSize !== null)
      await page.addStyleTag({
        content: `[role="tablist"][aria-label="오른쪽 패널 탭"] [role="tab"] { font-size: ${fontSize}px !important; }`,
      })
    return { page, close: () => context.close() }
  }

  const rightTabs = (page: Page) => page.getByRole('tablist', { name: '오른쪽 패널 탭', exact: true })

  async function pick(page: Page, name: string): Promise<void> {
    await rightTabs(page).getByRole('tab', { name, exact: true }).click()
    await poll(
      `${name} 탭`,
      // 탭 이름 글만 — «코멘트» 탭은 곁에 수 배지를 단다(`routes/editor.tsx` 의 `CommentTabLabel`).
      async () =>
        (
          await rightTabs(page)
            .locator('[role="tab"][aria-selected="true"]')
            .evaluate((el) => el.firstChild?.textContent ?? '')
        ).trim(),
      (v) => v === name,
    )
  }

  /** 탭 줄과 고른 탭의 자리, 고른 탭 바닥 3px 띠의 그림. */
  async function measure(page: Page) {
    // 두 프레임 — 주입한 글자 · 고른 탭의 굵은 글이 그려진 뒤.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    return page.evaluate(() => {
      const list = document.querySelector('[role="tablist"][aria-label="오른쪽 패널 탭"]') as HTMLElement
      const strip = list.closest('.wb-shell-panel-tabs') as HTMLElement
      const panel = list.closest('.wb-shell-panel') as HTMLElement
      const tabs = [...list.querySelectorAll('[role="tab"]')]
      const chosen = list.querySelector('[role="tab"][aria-selected="true"]')!.getBoundingClientRect()
      const box = strip.getBoundingClientRect()
      // 줄을 굴리는 상자 — 부품의 탭 줄(`TabList`)이 스스로 굴리고, 감싼 칸도 굴릴 수 있다.
      const scrollers: Element[] = []
      for (let el: Element = list; ; el = el.parentElement!) {
        if (/auto|scroll/.test(getComputedStyle(el).overflowX)) scrollers.push(el)
        if (el === strip) break
      }
      return {
        rows: new Set(tabs.map((tab) => Math.round(tab.getBoundingClientRect().top))).size,
        scrolls: scrollers.some((el) => el.scrollWidth > el.clientWidth + 1),
        panelOver: panel.scrollWidth - panel.clientWidth,
        // 고른 탭이 줄 안에 보인다(줄보다 넓은 탭은 줄을 다 채운다).
        shown: Math.min(chosen.right, box.right) - Math.max(chosen.left, box.left) >= Math.min(chosen.width, box.width) - 1,
      }
    })
  }

  /** 그 탭 바닥 3px 띠의 그림. */
  async function floor(page: Page, name: string): Promise<string> {
    const box = (await rightTabs(page).getByRole('tab', { name, exact: true }).boundingBox())!
    const clip = { x: Math.ceil(box.x) + 2, y: Math.floor(box.y + box.height) - 3, width: 20, height: 3 }
    return (await page.screenshot({ clip })).toString('base64')
  }

  it.each([null, 18, 36])(
    '탭 글자 %s px — 탭 줄은 한 줄이고, 넘치면 줄 안에서 굴러 고른 탭이 보인다 · 패널은 안 넓어진다',
    async (fontSize) => {
      const opened = await open(fontSize)
      const { page } = opened
      try {
        const seen: Record<string, unknown> = {}
        for (const name of [...TAB_NAMES].reverse()) {
          await pick(page, name)
          seen[name] = await measure(page)
        }
        const one = { rows: 1, scrolls: fontSize !== null, panelOver: 0, shown: true }
        expect(seen).toEqual(Object.fromEntries(TAB_NAMES.map((name) => [name, one])))
      } finally {
        await opened.close()
      }
    },
  )

  it('고른 탭은 바닥에 밑줄이 선다 — 고르기 전의 같은 탭과 그림이 다르다', async () => {
    const opened = await open(null)
    const { page } = opened
    try {
      for (const [name, other] of [
        ['페이지 정보', '코멘트'],
        ['상호작용', '컴포넌트'],
      ] as const) {
        await pick(page, other)
        await page.mouse.move(0, 0)
        await page.waitForTimeout(250)
        const before = await floor(page, name)
        await pick(page, name)
        await page.mouse.move(0, 0)
        await page.waitForTimeout(250)
        expect(await floor(page, name), name).not.toBe(before)
      }
    } finally {
      await opened.close()
    }
  })
})

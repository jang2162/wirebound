/**
 * **지우기 전에 묻고, 끝난 뒤 초점이 제자리에 남는가 — Chromium · WebKit**. Safari 에서 찾은 자리들이라 같은 케이스를 두 엔진으로 돈다.
 * Playwright 의 WebKit 이 없는 기계(`pnpm --filter @wirebound/web exec playwright-core install webkit`)에서는 WebKit 쪽만 건너뛴다.
 *
 * | 판 | 무엇이 거짓이면 죽나 |
 * |---|---|
 * | 코멘트 삭제 | 휴지통 한 번(· 빠른 두 번)으로는 안 지워진다 · 첫 초점은 취소 · 취소하면 휴지통으로 · 지우면 다음 코멘트의 휴지통으로 |
 * | 프로젝트 추가 | 빈 칸의 오류가 그 칸에 서고 초점이 간다 · 요청은 안 나간다 |
 * | 캔버스 | 노드 몸통에서 끌어도 고른 글자가 없다 · 뷰 모드에서는 고를 수 있다 |
 * | 트리 | 이름을 바꾸거나(Enter · Esc) 삭제 확인을 닫으면(Esc · 취소) 그 줄에 초점이 있다 · 지우면 이웃 줄이다 |
 * | 공통코드 삭제 | 안 쓰이는 그룹 · 항목도 묻는다 · 첫 초점은 취소 · 취소하면 «…» 로 · 지우면 이웃 줄로 |
 * | 공통코드 표 | 창 1440 · 본문 1205px 에서 줄이 카드로 안 접힌다 · 창 390 에서는 접힌다 |
 * | 비밀번호 보기 | 누른 뒤 이어 친 글이 끝에 붙는다 |
 */
import { chromium, webkit, type Browser, type BrowserContext, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { canvasFrame, canvasSettled, editorStackPrerequisite, modeTool, startEditorStack, type EditorStack } from './editor-stack'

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
  console.log(`[지우기 · 초점 판] 건너뛴다 — ${전제.ok ? 'WebKit 을 못 띄운다(WebKit 쪽만)' : 전제.reason}`)
}

describe.skipIf(!전제.ok)('지우기 전 확인과 초점 — 실브라우저', () => {
  let stack: EditorStack

  beforeAll(async () => {
    if (!전제.ok) return
    stack = await startEditorStack(전제)
  })
  afterAll(async () => {
    await stack?.close()
  })

  describe.each([
    { engine: 'chromium', ready: true },
    { engine: 'webkit', ready: 웹킷 },
  ] as const)('$engine', ({ engine, ready }) => {
    let browser: Browser

    beforeAll(async () => {
      if (!전제.ok || !ready) return
      browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({ executablePath: 전제.executablePath, headless: true })
    })
    afterAll(async () => {
      await browser?.close()
    })

    const call = async (method: string, path: string, body?: unknown) => {
      const answer = await stack.request(await stack.login(stack.users.alice), method, path, body)
      if (answer.status >= 300) throw new Error(`${method} ${path} ${answer.status} ${JSON.stringify(answer.body)}`)
      return answer.body
    }

    async function open(
      path: string,
      viewport = { width: 1440, height: 900 },
      signedIn = true,
    ): Promise<{ page: Page; context: BrowserContext }> {
      const context = await browser.newContext({ baseURL: stack.webUrl, viewport })
      if (signedIn) {
        const [name, value] = (await stack.login(stack.users.alice)).cookie.split(';')[0]!.split(/=(.*)/s)
        await context.addCookies([{ name: name!, value: value!, url: stack.webUrl }])
      }
      const page = await context.newPage()
      await page.goto(path)
      return { page, context }
    }

    /** 메뉴 하나와 페이지 둘(첫째에 글 노드 둘 · 코멘트 셋). */
    async function seed(): Promise<{ projectId: string; pageId: string }> {
      const project = await call('POST', '/projects', { name: '초점', slug: `care-${engine}-${Date.now().toString(36)}` })
      const menu = await call('POST', `/projects/${project.id}/menu`, { parentId: null, title: '메뉴' })
      const made = await call('POST', `/projects/${project.id}/pages`, { menuNodeId: menu.id, title: '첫째' })
      await call('POST', `/projects/${project.id}/pages`, { menuNodeId: menu.id, title: '둘째' })
      const base = `/projects/${project.id}/pages/${made.id}`
      const text = (id: string) => ({ id, type: 'Text', props: { content: '끌어도 골라지지 않는 긴 글입니다. '.repeat(6) } })
      await call('PATCH', `${base}/ops`, {
        baseSeq: 0,
        ops: [
          { op: 'add', path: '/root/children/0', value: text('n_a') },
          { op: 'add', path: '/root/children/1', value: text('n_b') },
        ],
      })
      for (const [nodeId, body] of [
        ['n_a', '하나'],
        ['n_a', '둘'],
        ['n_b', '셋'],
      ]) {
        await call('POST', `${base}/comments`, { nodeId, body })
      }
      return { projectId: project.id, pageId: made.id }
    }

    const active = (page: Page) =>
      page.evaluate(() => {
        const at = document.activeElement
        return {
          label: at?.getAttribute('aria-label') ?? at?.textContent?.trim() ?? '',
          comment: at?.closest('.wb-shell-comment')?.querySelector('p + *')?.textContent?.trim() ?? null,
          row: at?.closest('[data-tree-row]')?.getAttribute('data-tree-id') ?? null,
        }
      })

    it.skipIf(!ready)('코멘트의 휴지통은 묻고 나서 지운다 · 초점은 휴지통과 다음 코멘트로 간다', async () => {
      const { projectId, pageId } = await seed()
      const { page, context } = await open(`/projects/${projectId}/pages/${pageId}`)
      try {
        const count = async () => (await call('GET', `/projects/${projectId}/pages/${pageId}/comments`)).length
        await canvasFrame(page).locator('[data-wb-id="n_a"]').waitFor()
        await page.getByRole('tab', { name: /^코멘트/ }).click()
        const trash = page.locator('.wb-shell-comment').getByRole('button', { name: '삭제', exact: true })
        await expect.poll(() => trash.count()).toBe(3)
        await trash.first().dblclick()
        const ask = page.getByRole('alertdialog')
        await ask.waitFor()
        expect((await active(page)).label).toBe('취소')
        await page.waitForTimeout(500)
        expect(await count()).toBe(3)
        await page.keyboard.press('Escape')
        await ask.waitFor({ state: 'detached' })
        await expect.poll(() => active(page)).toMatchObject({ label: '삭제', comment: '하나' })
        expect(await count()).toBe(3)

        await trash.first().click()
        await ask.waitFor()
        await page.waitForTimeout(500)
        await ask.getByRole('button', { name: '삭제', exact: true }).click()
        await expect.poll(() => trash.count()).toBe(2)
        await expect.poll(() => active(page)).toMatchObject({ label: '삭제', comment: '둘' })
        expect(await count()).toBe(2)
      } finally {
        await context.close()
      }
    })

    it.skipIf(!ready)('프로젝트 추가에서 슬러그를 비우면 그 칸이 까닭을 말하고 초점을 받는다', async () => {
      const { page, context } = await open('/')
      try {
        const posts: string[] = []
        page.on('request', (request) => {
          if (request.method() === 'POST') posts.push(request.url())
        })
        await page.getByRole('button', { name: '프로젝트 추가' }).click()
        const slug = page.getByLabel('슬러그', { exact: true })
        await page.getByLabel('이름', { exact: true }).fill('고객 포털')
        for (const send of ['click', 'enter']) {
          if (send === 'click') await page.getByRole('button', { name: '만들기', exact: true }).click()
          else await page.getByLabel('이름', { exact: true }).press('Enter')
          await page.getByText('슬러그를 입력하세요').waitFor({ timeout: 5_000 })
          await expect.poll(() => slug.evaluate((element) => element === document.activeElement)).toBe(true)
          expect(await slug.getAttribute('aria-invalid')).toBe('true')
        }
        await page.keyboard.type('p')
        await page.getByText('슬러그를 입력하세요').waitFor({ state: 'detached' })
        expect(posts).toEqual([])
      } finally {
        await context.close()
      }
    })

    it.skipIf(!ready)('편집 모드의 캔버스에서 노드 몸통을 끌어도 글자가 골라지지 않는다 · 뷰 모드에서는 골라진다', async () => {
      const { projectId, pageId } = await seed()
      const { page, context } = await open(`/projects/${projectId}/pages/${pageId}`)
      try {
        const node = canvasFrame(page).locator('[data-wb-id="n_a"]')
        await node.waitFor()
        await canvasSettled(page)
        const drag = async (): Promise<string> => {
          const box = (await node.boundingBox())!
          const below = (await canvasFrame(page).locator('[data-wb-id="n_b"]').boundingBox())!
          await page.mouse.move(box.x + 40, box.y + 8)
          await page.mouse.down()
          await page.mouse.move(box.x + 140, box.y + 10, { steps: 6 })
          await page.mouse.move(below.x + 260, below.y + 8, { steps: 10 })
          const picked = await node.evaluate((element) => element.ownerDocument.getSelection()!.toString())
          const host = await page.evaluate(() => getSelection()!.toString())
          await page.mouse.up()
          return picked + host
        }
        expect(await drag()).toBe('')
        await modeTool(page, '뷰 모드').click()
        await canvasSettled(page)
        expect(await drag()).not.toBe('')
        await modeTool(page, '편집 모드').click()
        await canvasSettled(page)
        expect(await drag()).toBe('')
      } finally {
        await context.close()
      }
    })

    it.skipIf(!ready)('트리에서 이름 바꾸기와 삭제 확인을 닫으면 그 줄에 초점이 있다', async () => {
      const { projectId, pageId } = await seed()
      const { page, context } = await open(`/projects/${projectId}/pages/${pageId}`)
      try {
        await canvasFrame(page).locator('[data-wb-id="n_a"]').waitFor()
        const row = page.locator(`[data-tree-row][data-tree-id="${pageId}"]`)
        const choose = async (item: string) => {
          // 앞 누름에서 더블클릭 간격을 넘긴다 — 같은 자리의 둘째 누름은 메뉴가 삼킨다(`src/shell/action-menu.tsx`).
          await page.waitForTimeout(600)
          await row.hover()
          await row.getByRole('button', { name: /더 보기$/ }).click()
          await page.getByRole('menuitem', { name: item }).click()
        }
        const input = page.locator('.wb-shell-tree-input input')
        const rowFocused = () => expect.poll(async () => (await active(page)).row, { timeout: 5_000 }).toBe(pageId)

        await choose('이름 바꾸기')
        await input.waitFor()
        await page.keyboard.press('Escape')
        await input.waitFor({ state: 'detached' })
        await rowFocused()

        await choose('이름 바꾸기')
        await input.waitFor()
        await input.fill('새 이름')
        await page.keyboard.press('Enter')
        await row.getByText('새 이름').waitFor()
        await rowFocused()

        const confirm = page.getByRole('button', { name: '삭제할까요?' })
        await choose('삭제')
        await confirm.waitFor()
        await page.keyboard.press('Escape')
        await confirm.waitFor({ state: 'detached' })
        await rowFocused()

        await choose('삭제')
        await page.locator('.wb-shell-tree-confirm').getByRole('button', { name: '취소' }).click()
        await confirm.waitFor({ state: 'detached' })
        await rowFocused()

        await choose('삭제')
        await confirm.click()
        await row.waitFor({ state: 'detached' })
        await expect.poll(async () => (await active(page)).row, { timeout: 5_000 }).not.toBeNull()
      } finally {
        await context.close()
      }
    })

    it.skipIf(!ready)('공통코드 항목 표는 본문 1205px 에서 표로 서고 좁은 창에서만 접힌다', async () => {
      const { projectId } = await seed()
      await call('POST', `/projects/${projectId}/codes`, { key: 'STATUS', name: '상태' })
      for (const [value, name] of [
        ['WAIT', '승인 대기'],
        ['DONE', '승인 완료'],
      ]) {
        await call('POST', `/projects/${projectId}/codes/STATUS/items`, { value, name })
      }
      const { page, context } = await open(`/projects/${projectId}/codes?group=STATUS`)
      try {
        const table = page.locator('table[aria-label="공통코드 항목"]')
        await table.waitFor()
        const measure = () =>
          table.evaluate((element) => ({
            row: getComputedStyle(element.querySelector('tbody tr')!).display,
            over: document.documentElement.scrollWidth - innerWidth,
            cut: element.parentElement!.scrollWidth - element.parentElement!.clientWidth,
          }))
        const seen: Record<number, string> = {}
        for (const width of [1440, 1205, 1100, 390, 1205]) {
          await page.setViewportSize({ width, height: 900 })
          await page.waitForTimeout(200)
          const got = await measure()
          expect(got.over, `창 ${width} 넘침`).toBeLessThanOrEqual(0)
          expect(got.cut, `창 ${width} 표 잘림`).toBeLessThanOrEqual(0)
          seen[width] = got.row
        }
        expect(seen).toEqual({ 1440: 'table-row', 1205: 'table-row', 1100: 'table-row', 390: 'block' })
      } finally {
        await context.close()
      }
    })

    it.skipIf(!ready)('안 쓰이는 공통코드도 묻고 나서 지운다 · 초점은 이웃 항목 · 이웃 그룹으로 간다', async () => {
      const { projectId } = await seed()
      for (const [key, name] of [
        ['A', '첫 그룹'],
        ['B', '둘째 그룹'],
        ['C', '셋째 그룹'],
      ]) {
        await call('POST', `/projects/${projectId}/codes`, { key, name })
      }
      for (const [value, name] of [
        ['X', '대기'],
        ['Y', '완료'],
        ['Z', '취소됨'],
      ]) {
        await call('POST', `/projects/${projectId}/codes/B/items`, { value, name })
      }
      const groups = async () =>
        ((await call('GET', `/projects/${projectId}/codes`)).groups as { key: string; items: { value: string }[] }[]).map(
          (group) => `${group.key}:${group.items.map((item) => item.value).join('')}`,
        )
      const { page, context } = await open(`/projects/${projectId}/codes?group=B`)
      try {
        const ask = page.getByRole('alertdialog')
        /** 줄이나 그룹의 «…» 에서 «삭제» 를 누른다. 창이 선 직후의 누름은 버리므로 기다렸다 답한다. */
        const askDelete = async (more: string) => {
          await page.waitForTimeout(600)
          await page.getByRole('button', { name: more, exact: true }).click()
          await page.getByRole('menuitem', { name: '삭제', exact: true }).click()
          await ask.waitFor({ timeout: 5_000 })
          await page.waitForTimeout(400)
          expect((await active(page)).label).toBe('취소')
        }
        const confirm = () => ask.getByRole('button', { name: '삭제', exact: true }).click()
        const focused = (label: string | RegExp) =>
          expect.poll(async () => (await active(page)).label.replace(/[\u2066-\u2069]/g, ''), { timeout: 5_000 }).toMatch(label)

        await askDelete('‘완료’ 더 보기')
        expect(await ask.textContent()).toContain('항목입니다. 삭제하면 되돌릴 수 없습니다.')
        await page.keyboard.press('Escape')
        await ask.waitFor({ state: 'detached' })
        await focused(/^‘완료’ 더 보기$/)
        expect(await groups()).toEqual(['A:', 'B:XYZ', 'C:'])

        await askDelete('‘완료’ 더 보기')
        await confirm()
        await focused(/^‘취소됨’ 더 보기$/)
        await askDelete('‘취소됨’ 더 보기')
        await confirm()
        // 끝 줄을 지우면 앞 줄이다.
        await focused(/^‘대기’ 더 보기$/)
        expect(await groups()).toEqual(['A:', 'B:X', 'C:'])

        await askDelete('‘둘째 그룹’ 그룹 더 보기')
        expect(await ask.textContent()).toContain('그룹입니다. 항목 1개도 함께 삭제되며 되돌릴 수 없습니다.')
        await confirm()
        await focused(/^셋째 그룹/)
        await page.getByRole('heading', { name: '셋째 그룹' }).waitFor()
        expect(await groups()).toEqual(['A:', 'C:'])

        await askDelete('‘셋째 그룹’ 그룹 더 보기')
        expect(await ask.textContent()).toContain('그룹입니다. 삭제하면 되돌릴 수 없습니다.')
        await confirm()
        await focused(/^첫 그룹/)
        await askDelete('‘첫 그룹’ 그룹 더 보기')
        await confirm()
        // 남은 그룹이 없으면 만드는 버튼이다.
        await focused(/^그룹 만들기$/)
      } finally {
        await context.close()
      }
    })

    it.skipIf(!ready)('«비밀번호 보기» 를 누른 뒤 이어 친 글이 끝에 붙는다', async () => {
      const { page, context } = await open('/login', undefined, false)
      try {
        const box = page.getByLabel('비밀번호', { exact: true })
        await box.click()
        await page.keyboard.type('abc')
        await page.getByRole('button', { name: '비밀번호 보기' }).click()
        await page.keyboard.type('def')
        expect(await box.inputValue()).toBe('abcdef')
        await page.getByRole('button', { name: '비밀번호 숨기기' }).click()
        await page.keyboard.type('ghi')
        expect(await box.inputValue()).toBe('abcdefghi')
      } finally {
        await context.close()
      }
    })
  })
})

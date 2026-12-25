/**
 * **공통코드 화면 — 실브라우저**(`src/codes/codes-screen.tsx`). 관리자 칸과 같은 꼴(목록 | 상세 · 좁은 자리의 표 → 카드)이 긴 영문 이름 · 코드값 ·
 * 페이지 제목에서도 창 밖으로 안 넘는지 잰다. jsdom 의 흐름 판(만들기 · 지우기 · 사용처 이동)은 `apps/web/test/codes/codes-screen.test.tsx`.
 *
 * | 판 | 무엇이 거짓이면 죽나 |
 * |---|---|
 * | 창 390 · 720 · 899 · 900 · 1000 · 1099 · 1100 · 1920 | 문서 · 뼈대 상자의 가로 넘침 0 · 창 밖 글자 노드 0(`docs/guides/testing-browser.md` «화면 넘침은 요소 상자로만 세지 않는다») |
 * | 접힘 | 표가 놓인 자리가 480px 보다 좁으면 줄이 카드(칸마다 열 이름)이고 넓으면 표다 · 어느 쪽이든 긴 이름으로도 옆으로 안 구른다 |
 *
 * 긴 낱말은 끊을 자리 없는 영문이고 붙임표가 없다(`docs/guides/testing-browser.md` 의 같은 절 — 한글 · 붙임표는 Chrome 이 스스로 꺾어 넘침을 못 낸다).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'playwright-core'
import { editorStackPrerequisite, poll, startEditorStack, type EditorStack, type Session } from './editor-stack'

const 전제 = await editorStackPrerequisite()
if (!전제.ok) {
  // eslint-disable-next-line no-console
  console.log(`[에디터 실브라우저 판] 건너뛴다 — ${전제.reason}`)
}

const LONG_KEY = 'AVERYLONGCOMMONCODEGROUPKEYFORWIDTHCHECK'
const LONG_NAME = 'Averyverylongenglishcommoncodenamewithoutanyspacesatall'
const LONG_VALUE = 'averylongcodevaluewithoutbreakpointsxyz'
const LONG_TITLE = 'Averyverylongpagetitlethatneverbreaksanywhereforoverflow'

describe.skipIf(!전제.ok)('공통코드 화면 — 실브라우저', () => {
  let stack: EditorStack
  let alice: Session
  let projectId: string
  let pageId: string

  beforeAll(async () => {
    if (!전제.ok) return
    stack = await startEditorStack(전제)
    alice = await stack.login(stack.users.alice)
    const project = (await stack.request(alice, 'POST', '/projects', { name: '공통코드 넘침', slug: `codes-${Date.now().toString(36)}` }))
      .body
    projectId = project.id
    const base = `/projects/${projectId}`
    expect((await stack.request(alice, 'POST', `${base}/codes`, { key: LONG_KEY, name: LONG_NAME })).status).toBe(201)
    for (let i = 0; i < 3; i += 1) {
      const res = await stack.request(alice, 'POST', `${base}/codes/${LONG_KEY}/items`, {
        value: `${LONG_VALUE.slice(0, 38)}${i}`,
        name: `${LONG_NAME}${i}`,
      })
      expect(res.status).toBe(201)
    }
    const menu = (await stack.request(alice, 'POST', `${base}/menu`, { parentId: null, title: '메뉴' })).body
    const page = (await stack.request(alice, 'POST', `${base}/pages`, { menuNodeId: menu.id, title: LONG_TITLE })).body
    pageId = page.id
    const bound = await stack.request(alice, 'PATCH', `${base}/pages/${page.id}/ops`, {
      baseSeq: 0,
      ops: [
        {
          op: 'add',
          path: '/root/children/0',
          value: {
            id: 'n_codewidth01',
            type: 'Affix',
            alias: LONG_NAME,
            props: { text: 'x' },
            code: { group: LONG_KEY, item: `${LONG_VALUE.slice(0, 38)}0` },
          },
        },
      ],
    })
    expect(bound.status).toBe(200)
  })

  afterAll(async () => {
    if (stack === undefined) return
    const { before, after } = await stack.close()
    expect(before.processes).toBeGreaterThan(0)
    expect(after).toEqual({ processes: 0, listeningPorts: [], databases: 0 })
  })

  it('창 390 · 720 · 899 · 900 · 1000 · 1099 · 1100 · 1920 — 화면 넘침 0 · 창 밖 글자 0 · 표 자리가 480px 보다 좁으면 줄이 카드로 접힌다 · 표도 옆으로 안 구른다', async () => {
    const seen: Record<string, unknown>[] = []
    for (const width of [390, 720, 899, 900, 1000, 1099, 1100, 1920]) {
      const { context, page } = await stack.openTab(stack.users.alice, { viewport: { width, height: 900 } })
      try {
        await page.goto(`/projects/${projectId}/codes?group=${LONG_KEY}`)
        await page.locator('table[aria-label="공통코드 항목"]').waitFor()
        await page.getByRole('list', { name: '사용처 목록' }).waitFor()
        const got = await measure(page)
        seen.push({ width, ...got })
        expect({ width, doc: got.doc, workspace: got.workspace, texts: got.texts }).toEqual({ width, doc: 0, workspace: 0, texts: [] })
        const folded = got.tableRoom < 480
        expect({ width, row: got.row, sideways: got.sideways }).toEqual({
          width,
          row: folded ? 'block' : 'table-row',
          sideways: 0,
        })
        // 카드의 칸은 열 이름이 앞에 서고, 단추가 든 칸은 이름이 없다.
        if (folded) expect({ width, labels: got.labels }).toEqual({ width, labels: ['순서', '코드값', null, '사용 여부', '사용 수', ''] })
        // 판 카나리아 — 긴 글이 실제로 그려졌다.
        expect(got.counted).toBeGreaterThan(5)
        expect(got.longSeen).toBe(true)
      } finally {
        await context.close()
      }
    }
    // eslint-disable-next-line no-console
    console.log(`[codes-screen 넘침] ${JSON.stringify(seen)}`)
  })

  /**
   * 이 화면은 룸에 안 든다 — 사용 수는 연 때의 값이다. 연 뒤 다른 길(여기서는 REST 편집 — 다른 탭 · 다른 사람과 같은 길)로 그 항목을 묶고
   * «삭제» 를 누르면, 지우기 직전에 사용처를 다시 물어 확인 상자가 서야 한다. 낡은 0 으로 정하면 확인 없이 `DELETE` 가 나간다.
   */
  it('연 뒤 다른 길로 묶인 항목의 «삭제» 는 확인 상자가 서고, 확인 전에는 지워지지 않는다', async () => {
    const base = `/projects/${projectId}`
    const value = `${LONG_VALUE.slice(0, 38)}1`
    const hasItem = async (): Promise<boolean> =>
      ((await stack.request(alice, 'GET', `${base}/codes`)).body.groups as { key: string; items: { value: string }[] }[])
        .find((group) => group.key === LONG_KEY)!
        .items.some((item) => item.value === value)
    const { context, page } = await stack.openTab(stack.users.alice, { viewport: { width: 1280, height: 900 } })
    try {
      await page.goto(`${base}/codes?group=${LONG_KEY}`)
      const row = page.locator('table[aria-label="공통코드 항목"]').locator('tbody tr').filter({ hasText: value })
      await row.waitFor()
      // 판 카나리아 — 화면이 아는 사용 수는 0 이다.
      expect(await row.locator('td').nth(4).textContent()).toBe('0곳')

      const headSeq = (await stack.request(alice, 'GET', `${base}/pages/${pageId}`)).body.headSeq as number
      const late = await stack.request(alice, 'PATCH', `${base}/pages/${pageId}/ops`, {
        baseSeq: headSeq,
        ops: [
          {
            op: 'add',
            path: '/root/children/0',
            value: { id: 'n_codelate001', type: 'Affix', props: { text: 'y' }, code: { group: LONG_KEY, item: value } },
          },
        ],
      })
      expect(late.status).toBe(200)
      // 화면은 그 편집을 모른다.
      expect(await row.locator('td').nth(4).textContent()).toBe('0곳')

      await row.getByRole('button', { name: /더 보기$/ }).click()
      await page.getByRole('menuitem', { name: '삭제', exact: true }).click()
      const dialog = page
        .getByRole('dialog', { name: '공통코드 항목을 삭제할까요?' })
        .or(page.getByRole('alertdialog', { name: '공통코드 항목을 삭제할까요?' }))
      const outcome = await poll(
        '상자가 서거나 항목이 지워진다',
        async () => ((await dialog.count()) > 0 ? 'asked' : (await hasItem()) ? 'pending' : 'deleted'),
        (state) => state !== 'pending',
      )
      expect(outcome).toBe('asked')
      expect(await dialog.textContent()).toContain('사용처 1곳')
      expect(await hasItem()).toBe(true)
    } finally {
      await context.close()
    }
  })
})

/** 문서 · 뼈대 상자의 가로 넘침, 창 오른끝을 넘는 글자 노드, 표 자리의 폭과 옆 넘침, 첫 줄의 칸 이름과 `display`. */
function measure(page: Page): Promise<{
  doc: number
  workspace: number
  texts: string[]
  counted: number
  longSeen: boolean
  tableRoom: number
  sideways: number
  labels: (string | null)[]
  row: string
}> {
  return page.evaluate(
    ([long]) => {
      const width = document.documentElement.clientWidth
      const box = document.querySelector('[data-wb-scroller]')!
      const texts: string[] = []
      let counted = 0
      let longSeen = false
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent?.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(n)
        const rects = [...range.getClientRects()]
        if (rects.length === 0) continue
        counted += 1
        if (n.textContent.includes(long!)) longSeen = true
        const right = Math.max(...rects.map((r) => r.right))
        // 옆으로 구르는 상자 안의 글은 굴려서 읽는다 — 상자째 창 안이면 넘침이 아니다.
        const scroller = n.parentElement!.closest('table')?.parentElement
        if (scroller && scroller.getBoundingClientRect().right <= width + 0.5 && getComputedStyle(scroller).overflowX === 'auto') continue
        if (right > width + 0.5) texts.push(`${n.textContent.trim().slice(0, 24)} +${Math.round(right - width)}px`)
      }
      const table = document.querySelector('table[aria-label="공통코드 항목"]')!
      return {
        doc: document.documentElement.scrollWidth - width,
        workspace: box.scrollWidth - box.clientWidth,
        texts,
        counted,
        longSeen,
        tableRoom: table.parentElement!.clientWidth,
        sideways: table.parentElement!.scrollWidth - table.parentElement!.clientWidth,
        labels: [...table.querySelector('tbody tr')!.children].map((cell) => cell.getAttribute('data-label')),
        row: getComputedStyle(table.querySelector('tbody tr')!).display,
      }
    },
    [LONG_NAME],
  )
}

/**
 * **캔버스 도구(뷰포트 폭 · 줌)가 에디터 머리에 서고 하단 바에는 «컴포넌트»만 남는가를 실브라우저로 잰다**(`src/routes/editor.tsx` 의
 * `wb-shell-head-tools` · `src/shell/head-fold.ts`). jsdom 은 배치 · 미디어 쿼리가 없어 «머리가 넘치는가»를 못 잰다.
 *
 * | 케이스 | 무엇이 거짓이면 죽나 |
 * |---|---|
 * | 자리 · 차례 | 뷰포트 폭 · 줌이 머리에 없거나 «편집 / 뷰» 앞이거나 `…` 뒤다 · 하단 바에 «컴포넌트» 말고 단추 · 고르개가 있다 · 뷰 모드에서 폭 · 줌이 사라진다 |
 * | 창 1440 · 900 · 700 | 머리가 두 줄이 되거나 창 밖으로 넘친다 · 머리의 단추 · 고르개가 덮인다 · 줌을 접은 판에서 `…` 의 줌 항목이 배율을 안 바꾼다 |
 * | 하단 바 높이 | «컴포넌트»만 남은 하단 바가 도구가 있던 때의 높이와 다르다(편집 · 뷰 모드) |
 */
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { canvasFrame, modeTool, editorStackPrerequisite, startEditorStack, type EditorStack, type Session } from './editor-stack'

const 전제 = await editorStackPrerequisite()
if (!전제.ok) {
  // eslint-disable-next-line no-console
  console.log(`[에디터 실브라우저 판] 건너뛴다 — ${전제.reason}`)
}

/** 머리 · 하단 바의 모양 — 높이 · 넘침 · 덮인 컨트롤 · 컨트롤 이름(고르개는 감싼 `<label>` 글의 첫 낱말).*/
interface Shape {
  /** 머리 높이(px) · 한 줄 높이와 같은가는 케이스가 견준다. */
  head: number
  /** 머리의 가로 넘침(px) — 머리 상자 오른끝 밖으로 나간 자식의 끝. */
  overflow: number
  /** 머리의 단추 · 고르개 가운데 가운데 점이 그것이 아닌 것의 이름. */
  covered: string[]
  /** 하단 바 높이(px). */
  footer: number
  /** 하단 바의 단추 · 고르개 이름. */
  footerControls: string[]
  /** 머리의 컨트롤 이름 — DOM 차례. */
  headControls: string[]
}

async function shape(page: Page): Promise<Shape> {
  return page.evaluate(() => {
    const head = document.querySelector('.wb-shell-header')!
    const footer = document.querySelector('.wb-shell-footer')!
    const name = (element: Element): string =>
      element.getAttribute('aria-label') ??
      element.closest('label')?.textContent?.trim().split(/\s/)[0] ??
      element.textContent?.trim() ??
      ''
    const controls = (box: Element): Element[] =>
      [...box.querySelectorAll('button, select, a')].filter((element) => (element as HTMLElement).offsetParent !== null)
    const box = head.getBoundingClientRect()
    let right = box.right
    for (const element of controls(head)) right = Math.max(right, element.getBoundingClientRect().right)
    const covered = controls(head)
      .filter((element) => {
        const r = element.getBoundingClientRect()
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return hit === null || !element.contains(hit)
      })
      .map(name)
    return {
      head: Math.round(box.height),
      overflow: Math.round(Math.max(right, head.scrollWidth + box.left) - Math.min(box.right, document.documentElement.clientWidth)),
      covered,
      footer: Math.round(footer.getBoundingClientRect().height),
      footerControls: controls(footer).map(name),
      headControls: controls(head).map(name),
    }
  })
}

describe.skipIf(!전제.ok)('머리의 캔버스 도구 — 실브라우저', () => {
  let stack: EditorStack
  let alice: Session

  beforeAll(async () => {
    if (!전제.ok) return
    stack = await startEditorStack(전제)
    alice = await stack.login(stack.users.alice)
  })

  afterAll(async () => {
    if (stack === undefined) return
    const { before, after } = await stack.close()
    expect(before.processes).toBeGreaterThan(0)
    expect(after).toEqual({ processes: 0, listeningPorts: [], databases: 0 })
  })

  async function fixture(slug: string): Promise<string> {
    const call = (m: string, p: string, b?: unknown) => stack.request(alice, m, p, b)
    const project = (await call('POST', '/projects', { name: '관리자 콘솔 설계서', slug: `${slug}-${Date.now().toString(36)}` })).body
    const menu = (await call('POST', `/projects/${project.id}/menu`, { parentId: null, title: '메뉴' })).body.id
    const pageId = (await call('POST', `/projects/${project.id}/pages`, { menuNodeId: menu, title: '첫째' })).body.id
    const P = `/projects/${project.id}/pages/${pageId}`
    await call('PATCH', `${P}/ops`, {
      baseSeq: 0,
      ops: [{ op: 'add', path: '/root/children/0', value: { id: 'n_text0000001', type: 'Text', props: { content: '글' } } }],
    })
    return P
  }

  async function open(P: string, viewport: { width: number; height: number }): Promise<{ page: Page; close: () => Promise<void> }> {
    const { context, page } = await stack.openTab(stack.users.alice, { viewport })
    await page.goto(P)
    await canvasFrame(page).locator('[data-wb-id]').first().waitFor()
    return { page, close: () => context.close() }
  }

  /** 창 셋 × 두 모드 — 머리 한 줄(48) · 넘침 0 · 덮인 컨트롤 없음, 차례, 하단 바는 판 토글뿐이고(편집 «컴포넌트» · 뷰 «모듈») 높이 40. 접힌 창(700)에는 줌이 머리에 없다. */
  it('창 1440 · 900 · 700 × 편집 · 뷰 — 머리는 한 줄이고 넘치지 않으며, 캔버스 도구는 «편집 / 뷰» 뒤 · `…` 앞에 선다', async () => {
    const P = await fixture('head-shape')
    const seen: Record<string, Shape> = {}
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 900, height: 700 },
      { width: 700, height: 700 },
    ]) {
      const { page, close } = await open(P, viewport)
      try {
        for (const mode of ['편집 모드', '뷰 모드'] as const) {
          await modeTool(page, mode).click()
          await page.waitForTimeout(100)
          seen[`${viewport.width} ${mode}`] = await shape(page)
        }
      } finally {
        await close()
      }
    }
    // eslint-disable-next-line no-console
    console.log('[머리 · 하단 바 모양]', JSON.stringify(seen))

    const zoom = ['축소', '확대', '화면에 맞추기']
    // 상태 전환기 · «보기»(편집 모드)는 창 1440 에만 머리에 선다 — 900 · 700 은 `…` 로 접힌다(`src/shell/head-fold.ts` 의 `tight`).
    // «보기» 는 이 판(빈 레이아웃)에서 꺼진 채 선다 — 꺼져도 자리는 같다.
    const head = (mode: '편집 모드' | '뷰 모드', folded: boolean, switcher: boolean): string[] => [
      '왼쪽 패널 접기',
      'wirebound 프로젝트 목록',
      ...(switcher ? ['화면 상태: 기본'] : []),
      ...(mode === '편집 모드' ? ['실행 취소', '다시 실행', '배치 가이드', ...(switcher ? ['보기'] : [])] : []),
      '편집 모드',
      '뷰 모드',
      '화면 너비',
      ...(folded ? [] : zoom),
      '오른쪽 패널 접기',
      '더 보기',
    ]
    const expected: Record<string, Shape> = {}
    for (const width of [1440, 900, 700]) {
      for (const mode of ['편집 모드', '뷰 모드'] as const) {
        expected[`${width} ${mode}`] = {
          head: 48,
          overflow: 0,
          covered: [],
          footer: 40,
          // 뷰 모드의 하단 판은 «모듈» 하나라 토글 이름도 «모듈» 이다(`src/palette/component-palette.tsx` 의 `paletteNames`).
          footerControls: mode === '편집 모드' ? ['컴포넌트'] : ['모듈'],
          headControls: head(mode, width === 700, width === 1440),
        }
      }
    }
    expect(seen).toEqual(expected)
  })

  /** 고르개의 이름은 «뷰포트 폭» 그대로다 — 글을 감춘 창(900)에서도 이름으로 찾아 고른다. 글이 보이는가는 창마다 다르다. */
  it('«화면 너비» 글은 900 에서 눈에서만 감추고 이름은 그대로다', async () => {
    const P = await fixture('head-label')
    const seen: Record<number, { visible: number; frame: string }> = {}
    for (const width of [1440, 900]) {
      const { page, close } = await open(P, { width, height: 700 })
      try {
        await page.getByLabel('화면 너비').selectOption('375')
        const visible = await page.locator('.wb-shell-header').evaluate((header) => {
          const text = [...header.querySelectorAll('*')].find((el) => el.childElementCount === 0 && el.textContent === '화면 너비')
          if (text === undefined) return 0
          return Math.round(text.getBoundingClientRect().width)
        })
        const frame = await page.locator('.wb-shell-canvas-frame').evaluate((el) => (el as HTMLElement).style.width)
        seen[width] = { visible: visible > 1 ? 1 : 0, frame }
      } finally {
        await close()
      }
    }
    expect(seen).toEqual({ 1440: { visible: 1, frame: '375px' }, 900: { visible: 0, frame: '375px' } })
  })

  /**
   * 접힌 창(700) — `…` 의 첫 항목 셋이 줌이고, 누르면 배율이 바뀐다(배율은 캔버스 프레임의 `scale`). 같은 자리를 다시 누를 때는 더블클릭 간격을 넘긴다.
   * 페이지는 폭 맞춤으로 열려 배율 줄이 «배율 N% · 폭 맞춤» 이고, «화면 맞춤» 은 같은 칸이라 처음 배율로 돌아온다.
   */
  it('창 700 — 줌은 셸 `…` 의 첫 항목 셋(앞에 눌리지 않는 배율 한 줄)이고 누르면 배율이 바뀐다', async () => {
    const P = await fixture('head-folded')
    const { page, close } = await open(P, { width: 700, height: 700 })
    try {
      const scale = () => page.locator('.wb-shell-canvas-frame').evaluate((el) => (el as HTMLElement).style.transform)
      const menu = page.locator('.wb-shell-header').getByRole('button', { name: '더 보기', exact: true })
      await menu.click()
      const items = (await page.getByRole('menuitem').allTextContents()).slice(0, 4)
      const before = await scale()
      // 창 700 의 칸은 1280 문서보다 좁다 — 페이지는 폭 맞춤(25% 아래)으로 열리고 배율 줄이 그것을 말한다. 확대는 눈금 25% · 50%, 축소는 한 칸 아래.
      await page.getByRole('menuitem', { name: '확대', exact: true }).click()
      const afterIn = await scale()
      await page.waitForTimeout(600)
      await menu.click()
      await page.getByRole('menuitem', { name: '확대', exact: true }).click()
      const afterIn2 = await scale()
      await page.waitForTimeout(600)
      await menu.click()
      await page.getByRole('menuitem', { name: '축소', exact: true }).click()
      const afterOut = await scale()
      await page.waitForTimeout(600)
      await menu.click()
      await page.getByRole('menuitem', { name: '화면에 맞추기', exact: true }).click()
      const afterFit = await scale()
      const fitted = Number(/scale\(([\d.]+)\)/.exec(before)?.[1] ?? NaN)
      expect({
        items: [/^배율 \d+% · 너비 맞춤$/.test(items[0] ?? ''), ...items.slice(1)],
        fittedBelowQuarter: fitted < 0.25,
        afterIn,
        afterIn2,
        afterOut,
        fitBack: afterFit === before,
      }).toEqual({
        items: [true, '축소', '확대', '화면에 맞추기'],
        fittedBelowQuarter: true,
        afterIn: 'scale(0.25)',
        afterIn2: 'scale(0.5)',
        afterOut: 'scale(0.25)',
        fitBack: true,
      })
    } finally {
      await close()
    }
  })

  /**
   * **문턱 둘레의 창 폭마다 머리가 한 줄이고 단계가 문턱대로 선다** — 위 케이스의 창 셋(1440 · 900 · 700)은 문턱에서 멀어 문턱 상수를 낮춰도
   * (`HEAD_SHORT_BELOW` 1143 → 1100 등) 같은 단계라 머리가 한 줄이다. 문턱 바로 밑(문턱 − 2)과 문턱에서 단계(«뷰포트 폭» 글 · 상태 전환기 · «보기» · 줌이 머리에
   * 있는가 · 줌 앞의 구분선이 있는가)와 한 줄을 함께 단언한다 — 단계로 가르므로 문턱이 어느 쪽으로 얼마를 움직여도 문턱 − 2 · 문턱 한쪽이 다른 단계가 되어 죽는다(머리가 두 줄이
   * 되는 것은 문턱을 잰 값의 여유(20 남짓)보다 더 내렸을 때뿐이라 높이로는 못 가른다).
   * 문턱을 새로 재면 아래 표의 창 폭을 같이 옮긴다(`src/shell/head-fold.ts` 의 «다시 재는 길»).
   */
  it('문턱 둘레의 창 폭 — 머리는 한 줄이고 상태 전환기 · «보기» · 줌은 문턱대로 머리에 선다', async () => {
    const P = await fixture('head-edge')
    const seen: Record<
      string,
      { head: number; overflow: number; label: boolean; switcher: boolean; view: boolean; zoom: boolean; divider: number }
    > = {}
    const expected: typeof seen = {}
    const widths = [1143, 1141, 1050, 1009, 1007, 878, 876]
    for (const width of widths) {
      const { page, close } = await open(P, { width, height: 700 })
      try {
        for (const mode of ['편집 모드', '뷰 모드'] as const) {
          await modeTool(page, mode).click()
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
          const s = await shape(page)
          // «뷰포트 폭» 글이 눈에 보이는가 — `wide` 단계에서만 선다(`short` 부터 눈에서만 감춘다).
          const label = await page.locator('.wb-shell-header').evaluate((el) => {
            const text = [...el.querySelectorAll('*')].find((one) => one.childElementCount === 0 && one.textContent === '화면 너비')
            return text !== undefined && text.getBoundingClientRect().width > 1
          })
          seen[`${width} ${mode}`] = {
            head: s.head,
            overflow: s.overflow,
            label,
            switcher: s.headControls.includes('화면 상태: 기본'),
            view: s.headControls.includes('보기'),
            zoom: s.headControls.includes('축소'),
            divider: await page.locator('.wb-shell-header .wb-shell-head-tools > [role="separator"]').count(),
          }
          expected[`${width} ${mode}`] = {
            head: 48,
            overflow: 0,
            label: width >= 1143,
            switcher: width >= 1009,
            // «보기» 는 편집 모드에만 선다 — 전환기와 같은 단계에서 접힌다.
            view: mode === '편집 모드' && width >= 1009,
            zoom: width >= 878,
            divider: width >= 878 ? 1 : 0,
          }
        }
      } finally {
        await close()
      }
    }
    expect(seen).toEqual(expected)
  })

  /**
   * **문턱을 재는 자** — 머리 한 줄에 드는 최소 창 폭을 이분 탐색해 로그로 낸다(단언은 수가 섰는지만 — 글꼴이 기계마다 달라 수는 로그의
   * 값이다). 지금 문턱의 단계로 재므로 단계마다 재려면 `src/shell/head-fold.ts` 의 두 상수를 바꿔 돌린다(그 파일 «다시 재는 길»). 창을 바꾼
   * 뒤 두 프레임을 기다린다 — 미디어 쿼리의 바뀜은 다음 그리기 때 온다.
   */
  it('머리 한 줄에 드는 최소 창 폭을 로그로 낸다(편집 · 뷰)', async () => {
    const P = await fixture('head-least')
    const { page, close } = await open(P, { width: 2400, height: 900 })
    try {
      const height = () => page.locator('.wb-shell-header').evaluate((el) => el.getBoundingClientRect().height)
      const least: Record<string, number> = {}
      for (const mode of ['편집 모드', '뷰 모드'] as const) {
        await page.setViewportSize({ width: 2400, height: 900 })
        await modeTool(page, mode).click()
        const one = await height()
        let narrow = 300
        let wide = 2400
        while (wide - narrow > 1) {
          const mid = Math.floor((narrow + wide) / 2)
          await page.setViewportSize({ width: mid, height: 900 })
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
          if ((await height()) <= one) wide = mid
          else narrow = mid
        }
        least[mode] = wide
      }
      // eslint-disable-next-line no-console
      console.log(`[머리 한 줄 최소 창 폭] ${JSON.stringify(least)}`)
      expect(Object.keys(least).length).toBe(2)
    } finally {
      await close()
    }
  })
})

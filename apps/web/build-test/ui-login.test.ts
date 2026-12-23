/**
 * **로그인 화면 — 실브라우저 판**(`src/routes/login.tsx` · `src/account/password-input.tsx`). jsdom 은 포커스를 누름으로 옮기지 않아(`fireEvent.click`)
 * «토글을 눌러도 포커스가 칸에 남는다» 를 못 잰다 — 칸 구조 · 이름 · `type` 은 `test/routes/login.test.tsx`.
 *
 * | 케이스 | 재는 값 |
 * |---|---|
 * | «보기» 토글 | 칸에 글을 치고 토글을 실클릭하면 `activeElement` 가 칸 그대로 · 이어 친 글이 끝에 붙는다 · 토글이 칸 상자 안 오른쪽에 서고 친 글 자리(칸의 안쪽 여백 밖)와 안 겹친다 |
 * | 보인 채 제출이 실패하면 | 로그인 — 토글로 보인 채 틀린 비밀번호로 Enter → 오류 문장 뒤 칸 `type` password · 토글 이름 «비밀번호 보기». 초대 — 두 칸을 보인 채 «이메일» 빈 채로 Enter(화면이 거절) → 두 칸 다 password |
 * | 키보드 초점 | Tab 으로 칸 · 글 단추 · 채운 단추에 서면 테두리 색이 강조색이고 두께 > 0 — 브라우저 기본 파랑이 아니다(`src/shell-focus.css`) |
 * | 가운데 카드 | 창 1280×800 에서 카드 가운데가 창 가운데(±2px) · 라벨 · 칸 높이가 `ui` 의 값(`--ui-text-sub` · `--ui-h`) · 재설정 안내가 카드 안. 창 390×320(카드가 창보다 길다)에서 카드 위끝이 창 안(가운데 맞춤이 넘쳐도 위가 안 잘린다 — `safe`) · 가로 넘침 0 |
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'playwright-core'
import { editorStackPrerequisite, startEditorStack, type EditorStack } from './editor-stack'
import { makeAdmin } from './theme-fixtures'

const 전제 = await editorStackPrerequisite()
if (!전제.ok) {
  // eslint-disable-next-line no-console
  console.log(`[에디터 실브라우저 판] 건너뛴다 — ${전제.reason}`)
}

describe.skipIf(!전제.ok)('로그인 화면 — 실브라우저', () => {
  let stack: EditorStack

  beforeAll(async () => {
    if (!전제.ok) return
    stack = await startEditorStack(전제)
  })

  afterAll(async () => {
    if (stack === undefined) return
    const { before, after } = await stack.close()
    expect(before.processes).toBeGreaterThan(0)
    expect(after).toEqual({ processes: 0, listeningPorts: [], databases: 0 })
  })

  it('«보기» 를 누르면 칸이 글로 보이고 포커스는 칸에 남아 이어 친 글이 끝에 붙는다', async () => {
    const context = await stack.browser.newContext({ viewport: { width: 1280, height: 800 } })
    try {
      const page = await context.newPage()
      await page.goto(`${stack.webUrl}/login`)
      const field = page.getByLabel('비밀번호', { exact: true })
      await field.click()
      await page.keyboard.type('abc')
      const toggle = page.getByRole('button', { name: '비밀번호 보기', exact: true })
      await toggle.click()
      await page.getByRole('button', { name: '비밀번호 숨기기', exact: true }).waitFor()
      const focused = await field.evaluate((el) => el === document.activeElement)
      await page.keyboard.type('def')
      const after = await field.evaluate((el) => ({ type: (el as HTMLInputElement).type, value: (el as HTMLInputElement).value }))
      const boxes = await field.evaluate((input) => {
        // 칸의 상자 — 입력과 토글을 함께 든 가장 작은 상자다.
        let box = input.parentElement!
        while (box.querySelector('button') === null) box = box.parentElement!
        const outer = box.getBoundingClientRect()
        const b = box.querySelector('button')!.getBoundingClientRect()
        const textRight = input.getBoundingClientRect().right - parseFloat(getComputedStyle(input).paddingRight)
        return {
          inside: b.left >= outer.left && b.right <= outer.right && b.top >= outer.top && b.bottom <= outer.bottom,
          clearOfText: b.left >= textRight,
        }
      })
      expect({ focused, ...after, ...boxes }).toEqual({
        focused: true,
        type: 'text',
        value: 'abcdef',
        inside: true,
        clearOfText: true,
      })
    } finally {
      await context.close()
    }
  })

  /** 비밀번호 칸의 `type` · 토글 이름 · 고른 자리. */
  async function fieldState(
    page: Page,
    label: string,
  ): Promise<{ type: string; toggle: string | null; selection: [number | null, number | null] }> {
    return page.getByLabel(label, { exact: true }).evaluate((el) => {
      const input = el as HTMLInputElement
      let box = input.parentElement!
      while (box.querySelector('button') === null) box = box.parentElement!
      return {
        type: input.type,
        toggle: box.querySelector('button')!.getAttribute('aria-label'),
        selection: [input.selectionStart, input.selectionEnd],
      }
    })
  }

  it('보인 채 로그인이 실패하면 칸이 다시 가려진다 — 오류 뒤 `type` password', async () => {
    const context = await stack.browser.newContext({ viewport: { width: 1280, height: 800 } })
    try {
      const page = await context.newPage()
      await page.goto(`${stack.webUrl}/login`)
      await page.getByLabel('이메일', { exact: true }).fill(stack.users.alice.email)
      await page.getByLabel('비밀번호', { exact: true }).fill('abcdXef')
      await page.getByRole('button', { name: '비밀번호 보기', exact: true }).click()
      const shown = await fieldState(page, '비밀번호')
      await page.getByLabel('비밀번호', { exact: true }).press('Enter')
      await page.getByRole('alert').waitFor()
      const failed = await fieldState(page, '비밀번호')
      const value = await page.getByLabel('비밀번호', { exact: true }).inputValue()
      // eslint-disable-next-line no-console
      console.log(`[로그인] 보인 채 실패 — 누르기 전 ${JSON.stringify(shown)} · 실패 뒤 ${JSON.stringify(failed)}`)
      expect({ shown: shown.type, type: failed.type, toggle: failed.toggle, value }).toEqual({
        shown: 'text',
        type: 'password',
        toggle: '비밀번호 보기',
        value: 'abcdXef',
      })
    } finally {
      await context.close()
    }
  })

  it('보인 채 가입이 실패하면 두 칸이 다 다시 가려진다(초대 화면)', async () => {
    await makeAdmin(stack, stack.users.alice)
    const alice = await stack.login(stack.users.alice)
    const made = await stack.request(alice, 'POST', '/admin/invites', { name: '보인 채 가입', kind: 'single' })
    expect(made.status).toBe(201)
    const context = await stack.browser.newContext({ viewport: { width: 1280, height: 800 } })
    try {
      const page = await context.newPage()
      await page.goto(`${stack.webUrl}/invite/${made.body.token}`)
      await page.getByLabel('비밀번호(8자 이상)', { exact: true }).fill('abcdefgh')
      await page.getByLabel('비밀번호 확인', { exact: true }).fill('abcdefgh')
      await page.getByRole('button', { name: '비밀번호 보기', exact: true }).click()
      await page.getByRole('button', { name: '비밀번호 확인 보기', exact: true }).click()
      const shown = [(await fieldState(page, '비밀번호(8자 이상)')).type, (await fieldState(page, '비밀번호 확인')).type]
      // 이메일이 비어 화면이 거절한다(서버에 안 간다) — 제출은 제출이다.
      await page.getByLabel('비밀번호 확인', { exact: true }).press('Enter')
      await page.getByRole('alert').waitFor()
      const failed = [(await fieldState(page, '비밀번호(8자 이상)')).type, (await fieldState(page, '비밀번호 확인')).type]
      expect({ shown, failed, alert: await page.getByRole('alert').textContent() }).toEqual({
        shown: ['text', 'text'],
        failed: ['password', 'password'],
        alert: '이메일을 입력하세요',
      })
    } finally {
      await context.close()
    }
  })

  it('키보드 초점의 테두리가 칸 · 단추 모두 같은 초점 색이다', async () => {
    const context = await stack.browser.newContext({ viewport: { width: 1280, height: 800 } })
    try {
      const page = await context.newPage()
      await page.goto(`${stack.webUrl}/login`)
      await page.getByLabel('이메일', { exact: true }).focus()
      await page.waitForTimeout(300)
      const rings: Record<string, { color: string; drawn: boolean }> = {}
      for (let i = 0; i < 4; i += 1) {
        const at = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement
          const ring = (at: Element) => {
            const style = getComputedStyle(at)
            return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
          }
          // 칸은 테두리를 그리는 바깥 상자가 초점을 보인다 — 입력을 감싼 상자 몇 겹까지 본다.
          let box: Element = el
          for (let i = 0; i < 3 && !ring(box) && el.tagName === 'INPUT' && box.parentElement !== null; i += 1) box = box.parentElement
          const style = getComputedStyle(box)
          const drawn = ring(box)
          return {
            name: (el as HTMLInputElement).labels?.[0]?.textContent ?? el.getAttribute('aria-label') ?? el.textContent ?? '',
            color: style.outlineColor,
            drawn,
          }
        })
        rings[at.name] = { color: at.color, drawn: at.drawn }
        await page.keyboard.press('Tab')
        // 초점 테두리는 짧게 움직이며 선다.
        await page.waitForTimeout(300)
      }
      const accent = {
        color: await page.evaluate(() => {
          const probe = document.createElement('i')
          probe.style.color = 'var(--ui-focus)'
          document.body.append(probe)
          const color = getComputedStyle(probe).color
          probe.remove()
          return color
        }),
        drawn: true,
      }
      expect(rings).toEqual({
        이메일: accent,
        비밀번호: accent,
        '비밀번호 보기': accent,
        로그인: accent,
      })
    } finally {
      await context.close()
    }
  })

  it('카드가 창 가운데에 서고 라벨 · 칸 높이가 `ui` 의 값이며, 짧은 창에서도 위가 안 잘린다', async () => {
    const seen: Record<string, unknown> = {}
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 390, height: 320 },
    ]) {
      const context = await stack.browser.newContext({ viewport })
      try {
        const page = await context.newPage()
        await page.goto(`${stack.webUrl}/login`)
        await page.getByLabel('이메일', { exact: true }).waitFor()
        seen[`${viewport.width}x${viewport.height}`] = await page.evaluate(() => {
          const card = document.querySelector('main > div')!.getBoundingClientRect()
          const label = document.querySelector('main label')!
          const field = document.querySelector('main form input')!
          // 칸의 상자 — 테두리가 있는 가장 가까운 상자다.
          const boxOf = (el: Element): Element => (parseFloat(getComputedStyle(el).borderTopWidth) > 0 ? el : boxOf(el.parentElement!))
          const input = boxOf(field).getBoundingClientRect()
          const hint = [...document.querySelectorAll('main p')].find((p) => p.textContent?.startsWith('비밀번호를 잊었으면')) ?? null
          return {
            dx: Math.round(card.left + card.width / 2 - window.innerWidth / 2),
            dy: Math.round(card.top + card.height / 2 - window.innerHeight / 2),
            top: Math.round(card.top),
            labelPx:
              getComputedStyle(label).fontSize === getComputedStyle(document.documentElement).getPropertyValue('--ui-text-sub').trim(),
            inputH: Math.round(input.height),
            uiH: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-h')),
            hintInCard: hint !== null && hint.closest('main > div') !== null,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
          }
        })
      } finally {
        await context.close()
      }
    }
    // eslint-disable-next-line no-console
    console.log('[로그인 카드]', JSON.stringify(seen))
    const wide = seen['1280x800'] as {
      dx: number
      dy: number
      labelPx: boolean
      inputH: number
      uiH: number
      hintInCard: boolean
      overflowX: number
    }
    const short = seen['390x320'] as { top: number; overflowX: number; labelPx: boolean }
    expect({
      centered: Math.abs(wide.dx) <= 2 && Math.abs(wide.dy) <= 2,
      labelPx: wide.labelPx,
      tall: wide.inputH === wide.uiH,
      hintInCard: wide.hintInCard,
      shortTopInView: short.top >= 0,
      overflowX: [wide.overflowX, short.overflowX],
    }).toEqual({ centered: true, labelPx: true, tall: true, hintInCard: true, shortTopInView: true, overflowX: [0, 0] })
  })
})

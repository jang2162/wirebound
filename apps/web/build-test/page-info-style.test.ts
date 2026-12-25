/**
 * **«페이지 정보» 탭의 입력 · 단추가 «컴포넌트» 탭의 것과 한 꼴이다**(`src/panels/page-description.tsx` · `src/panels/page-states.tsx`) — Chrome 의
 * 계산된 스타일로 잰다. 꼴의 값은 `@develma/ui` 가 정하므로 숫자를 적지 않고 같은 부품끼리 견준다. 부품을 안 쓰고 맨 `<input>` · `<button>` 을 두면
 * 브라우저 기본 꼴이라 갈린다.
 *
 * | 케이스 | 무엇이 거짓이면 죽나 |
 * |---|---|
 * | 페이지 이름 칸 · 설명 상자 | «속성» 묶음의 칸과 다른 글꼴 · 테두리 · 모서리 · 바탕 · 글 색이다 |
 * | «이름 저장» · «설명 저장» | 두 저장 단추의 꼴이 갈린다 · 꺼진 판이 켜진 판과 같아 보인다 |
 * | «상태 추가» | 한도(20)에서 `aria-disabled` 로 끈 꼴이 켜진 꼴과 같아 보인다 |
 * | 상태 설명 상자 | 상자가 칸 꼴이 아니다 · «상태 설명 저장» 과 «취소» 가 단추 꼴이 아니다 |
 * | 지워진 상태의 쓰던 설명 | 남이 상태를 지운 뒤 남는 읽기 상자 · «버리기» 가 그렇다 |
 */
import type { Locator, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { canvasFrame, editorStackPrerequisite, startEditorStack, type EditorStack, type Session } from './editor-stack'

const 전제 = await editorStackPrerequisite()
if (!전제.ok) {
  // eslint-disable-next-line no-console
  console.log(`[에디터 실브라우저 판] 건너뛴다 — ${전제.reason}`)
}

/** 견주는 계산된 스타일. 글 상자의 줄 높이 · 칸의 폭 · 높이는 자리마다 다르므로 안 본다. */
interface Look {
  font: string
  border: string
  radius: string
  background: string
  color: string
}

async function lookOf(target: Locator): Promise<Look> {
  // 색의 전이가 끝난 값을 읽는다.
  await target.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((one) => one.finished.catch(() => null))))
  await target.page().waitForTimeout(250)
  return target.evaluate((element) => {
    // 칸의 테두리와 바탕은 입력을 감싼 상자가 그린다.
    let box: Element = element
    while (getComputedStyle(box).borderTopWidth === '0px' && box.parentElement !== null) box = box.parentElement
    const s = getComputedStyle(box)
    return {
      font: `${s.fontFamily} ${s.fontSize}`,
      border: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`,
      radius: s.borderTopLeftRadius,
      background: s.backgroundColor,
      color: s.color,
    }
  })
}

/** 저장은 주 단추다 — 바탕 · 글 색 · 테두리 색만 다르고 나머지 꼴은 보조 단추와 같다. */
const PRIMARY = { background: expect.any(String), color: expect.any(String), border: expect.any(String) }

describe.skipIf(!전제.ok)('«페이지 정보» 탭의 입력 꼴 — 실브라우저', () => {
  let stack: EditorStack
  let alice: Session
  /** «컴포넌트» 탭 «속성» 묶음의 칸 꼴 — 글 노드의 «글» 상자. */
  let control: Look
  /** 켜진 보조 단추(«상태 추가») 꼴. */
  let plain: Look

  beforeAll(async () => {
    if (!전제.ok) return
    stack = await startEditorStack(전제)
    alice = await stack.login(stack.users.alice)
    const { P } = await fixture('look-ref')
    const tab = await open(P)
    try {
      await tab.page.locator('li button', { hasText: 'Text' }).first().click()
      await tab.page.getByRole('tab', { name: '컴포넌트', exact: true }).click()
      const box = tab.page.getByRole('tabpanel').getByRole('region', { name: '속성', exact: true }).locator('textarea').first()
      await box.waitFor()
      control = await lookOf(box)
      const panel = await infoTab(tab.page)
      plain = await lookOf(panel.getByRole('button', { name: '상태 추가', exact: true }))
      // eslint-disable-next-line no-console
      console.log(`[속성 묶음 칸] ${JSON.stringify(control)} · 단추 ${JSON.stringify(plain)}`)
    } finally {
      await tab.close()
    }
  })

  afterAll(async () => {
    if (stack === undefined) return
    const { before, after } = await stack.close()
    expect(before.processes).toBeGreaterThan(0)
    expect(after).toEqual({ processes: 0, listeningPorts: [], databases: 0 })
  })

  const call = (m: string, p: string, b?: unknown) => stack.request(alice, m, p, b)

  async function fixture(slug: string, extraStates = 0): Promise<{ P: string }> {
    const project = (await call('POST', '/projects', { name: '페이지 정보 꼴', slug: `${slug}-${Date.now().toString(36)}` })).body
    const menu = (await call('POST', `/projects/${project.id}/menu`, { parentId: null, title: '가' })).body
    const pageId = (await call('POST', `/projects/${project.id}/pages`, { menuNodeId: menu.id, title: '첫째' })).body.id
    const P = `/projects/${project.id}/pages/${pageId}`
    const seeded = await call('PATCH', `${P}/ops`, {
      baseSeq: 0,
      ops: [
        {
          op: 'add',
          path: '/viewStates',
          value: [
            { id: 's_login', name: '로그인', description: '로그인한 판' },
            ...Array.from({ length: extraStates }, (_, at) => ({ id: `s_more${at}`, name: `상태 ${at + 2}` })),
          ],
        },
        { op: 'add', path: '/root/children/0', value: { id: 'n_text0000001', type: 'Text', props: { content: '글' } } },
      ],
    })
    if (seeded.status >= 300) throw new Error(`seed ${seeded.status} ${JSON.stringify(seeded.body)}`)
    return { P }
  }

  async function open(P: string): Promise<{ page: Page; close: () => Promise<void> }> {
    const { context, page } = await stack.openTab(stack.users.alice, { viewport: { width: 1440, height: 900 } })
    await page.goto(P)
    await canvasFrame(page).locator('[data-wb-id]').first().waitFor({ state: 'attached' })
    return { page, close: () => context.close() }
  }

  async function infoTab(page: Page): Promise<Locator> {
    await page.getByRole('tab', { name: '페이지 정보', exact: true }).click()
    const panel = page.getByRole('tabpanel')
    await panel.getByRole('textbox', { name: '페이지 이름', exact: true }).waitFor()
    return panel
  }

  /** 견줄 값이 UA 꼴이 아닌가의 카나리아 — «속성» 묶음 칸이 셸 꼴로 쟀다. */
  function controlCanary(): void {
    expect(control.border).toMatch(/^1px solid /)
    expect(control.radius).not.toBe('0px')
  }

  it('페이지 이름 칸은 «속성» 묶음의 칸과 같은 꼴이다', async () => {
    controlCanary()
    const { P } = await fixture('look-title')
    const tab = await open(P)
    try {
      const panel = await infoTab(tab.page)
      expect(await lookOf(panel.getByRole('textbox', { name: '페이지 이름', exact: true }))).toEqual(control)
    } finally {
      await tab.close()
    }
  })

  it('페이지 설명 글 상자는 «속성» 묶음의 칸과 같은 꼴이다', async () => {
    controlCanary()
    const { P } = await fixture('look-desc')
    const tab = await open(P)
    try {
      const panel = await infoTab(tab.page)
      expect(await lookOf(panel.getByRole('textbox', { name: '페이지 설명', exact: true }))).toEqual(control)
    } finally {
      await tab.close()
    }
  })

  it('«이름 저장» · «설명 저장» 은 한 꼴이고, 꺼진 판은 바탕과 글 색이 갈린다', async () => {
    const { P } = await fixture('look-save')
    const tab = await open(P)
    try {
      const panel = await infoTab(tab.page)
      const titleSave = panel.getByRole('button', { name: '이름 저장', exact: true })
      const descriptionSave = panel.getByRole('button', { name: '설명 저장', exact: true })
      const off = { 이름: await lookOf(titleSave), 설명: await lookOf(descriptionSave) }
      await panel.getByRole('textbox', { name: '페이지 이름', exact: true }).fill('첫째 고침')
      await panel.getByRole('textbox', { name: '페이지 설명', exact: true }).fill('새 설명')
      const on = { 이름: await lookOf(titleSave), 설명: await lookOf(descriptionSave) }
      expect(off.이름).toEqual(off.설명)
      expect(on.이름).toEqual(on.설명)
      expect(off.이름.background).not.toBe(on.이름.background)
      expect(off.이름.color).not.toBe(on.이름.color)
    } finally {
      await tab.close()
    }
  })

  it('상태가 한도(20)면 «상태 추가» 는 켜진 단추와 글 색 · 바탕이 갈린다', async () => {
    const { P } = await fixture('look-add-full', 19)
    const tab = await open(P)
    try {
      const panel = await infoTab(tab.page)
      const add = panel.getByRole('button', { name: '상태 추가', exact: true })
      expect(await add.getAttribute('aria-disabled')).toBe('true')
      const look = await lookOf(add)
      expect(look.color).not.toBe(plain.color)
      expect(look.background).not.toBe(plain.background)
    } finally {
      await tab.close()
    }
  })

  it('상태 설명 상자 · «상태 설명 저장» · «취소» 가 셸 꼴이다', async () => {
    controlCanary()
    const { P } = await fixture('look-describe')
    const tab = await open(P)
    try {
      const panel = await infoTab(tab.page)
      await panel.getByRole('button', { name: '상태 로그인 더 보기', exact: true }).click()
      await tab.page.getByRole('menuitem', { name: '설명 작성', exact: true }).click()
      const box = panel.getByRole('textbox', { name: '상태 설명', exact: true })
      await box.waitFor()
      // 열리면 칸에 포커스가 선다 — 포커스의 테두리 색을 빼고 잰다.
      await box.blur()
      expect({
        상자: await lookOf(box),
        저장: await lookOf(panel.getByRole('button', { name: '상태 설명 저장', exact: true })),
        취소: await lookOf(panel.getByRole('button', { name: '취소', exact: true })),
      }).toEqual({ 상자: control, 저장: { ...plain, ...PRIMARY }, 취소: plain })
    } finally {
      await tab.close()
    }
  })

  it('남이 상태를 지운 뒤 남는 «작성 중인 설명» 상자 · «삭제» 가 셸 꼴이다', async () => {
    controlCanary()
    const { P } = await fixture('look-gone')
    const tab = await open(P)
    try {
      const panel = await infoTab(tab.page)
      await panel.getByRole('button', { name: '상태 로그인 더 보기', exact: true }).click()
      await tab.page.getByRole('menuitem', { name: '설명 작성', exact: true }).click()
      await panel.getByRole('textbox', { name: '상태 설명', exact: true }).fill('쓰던 글')
      const head = (await call('GET', P)).body.headSeq as number
      const removed = await call('PATCH', `${P}/ops`, { baseSeq: head, ops: [{ op: 'remove', path: '/viewStates/0' }] })
      if (removed.status >= 300) throw new Error(`remove ${removed.status} ${JSON.stringify(removed.body)}`)
      const gone = panel.getByRole('group', { name: '삭제된 상태의 설명', exact: true })
      await gone.waitFor()
      expect({
        상자: await lookOf(gone.getByRole('textbox', { name: '작성 중인 설명', exact: true })),
        버리기: await lookOf(gone.getByRole('button', { name: '삭제', exact: true })),
      }).toEqual({ 상자: control, 버리기: plain })
    } finally {
      await tab.close()
    }
  })
})

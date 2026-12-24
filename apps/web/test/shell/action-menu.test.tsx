/**
 * **행동 메뉴**(`src/shell/action-menu.tsx`) — 에디터 머리 · 목록 머리의 `…` 와 트리 줄의 `+` · `…` 가 함께 쓰는 부품.
 *
 * 최소 숙주로 잰다 — 머리에 붙어 무엇을 여는지는 그 화면의 파일이 잰다
 * (`editor-header.test.tsx` · `routes/project-list.test.tsx`).
 *
 * # 이 자가 못 보는 것
 *
 * **자리와 바깥 누름** — jsdom 은 레이아웃이 없다. `build-test/action-menu-place.test.ts` · `action-menu-portal.test.ts` 가 잰다.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { UIProvider } from '@develma/ui'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ActionMenu, DOUBLE_CLICK_MS, DOUBLE_CLICK_SLOP, type ActionMenuItem } from '../../src/shell/action-menu'
import { keyHeldByWidget, shortcutsBlocked } from '../../src/edit/editor-shortcuts'
import { descriptionOf, escapeFrom, isOff, labelOf, pressKey, pressMouse } from '../shell-ui'

/** 앱의 뿌리가 하는 이음 — 링크 항목이 라우터로 옮긴다(`src/app.tsx`). */
function Linked(props: { children: ReactNode }): ReactElement {
  const navigate = useNavigate()
  return <UIProvider navigate={(to) => void navigate(to)}>{props.children}</UIProvider>
}

function Where(): ReactElement {
  return <span data-testid="where">{useLocation().pathname}</span>
}

/** 끈 항목이 **맨 앞 · 가운데 · 맨 끝**에 있다 — 화살표가 세 자리에 다 서고 그 자리의 Enter · Space · 누름이 아무것도 안 해야 한다. */
function items(onSelect: (key: string) => void): ActionMenuItem[] {
  return [
    { key: 'x', label: '맨 앞 끔', disabled: true, onSelect: () => onSelect('x') },
    { key: 'a', label: '가', onSelect: () => onSelect('a') },
    { key: 'b', label: '가운데 끔', disabled: true, description: '가운데가 꺼진 이유', onSelect: () => onSelect('b') },
    { key: 'c', label: '다', onSelect: () => onSelect('c') },
    { key: 'go', label: '가기', to: '/elsewhere' },
    { key: 'd', label: '맨 끝 끔', disabled: true, onSelect: () => onSelect('d') },
  ]
}

function host(onSelect = vi.fn<(key: string) => void>(), heading?: string): typeof onSelect {
  render(
    <MemoryRouter initialEntries={['/here']}>
      <Linked>
        <ActionMenu label="더 보기" heading={heading} items={items(onSelect)} />
        <Where />
      </Linked>
    </MemoryRouter>,
  )
  return onSelect
}

function toggle(): HTMLElement {
  return screen.getByRole('button', { name: '더 보기', hidden: true })
}

function menu(): HTMLElement {
  return screen.getByRole('menu')
}

/** 포커스가 선 항목 · 단추의 이름 — 목록 상자(`role="menu"`) 자신이면 «목록». */
function focused(): string {
  const active = document.activeElement
  if (active === null || active === document.body) return ''
  return active.getAttribute('role') === 'menu' ? '목록' : labelOf(active)
}

function key(name: string): void {
  pressKey(document.activeElement ?? document.body, name)
}

/** 단추에 포커스를 두고 키로 연다 — 첫 항목에 포커스가 설 때까지 기다린다. */
async function openByKey(name = 'Enter'): Promise<void> {
  act(() => toggle().focus())
  key(name)
  await waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('menuitem'))
}

describe('여닫기', () => {
  it('단추를 누르면 메뉴가 열리고 항목이 차례대로 선다 — 끈 항목도 까닭과 함께 남는다', () => {
    host()
    expect(toggle().getAttribute('aria-haspopup')).toMatch(/^(menu|true)$/)
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('menu')).toBeNull()

    fireEvent.click(toggle())

    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    const drawn = screen.getAllByRole('menuitem')
    expect(drawn.map((item) => [labelOf(item), isOff(item)])).toEqual([
      ['맨 앞 끔', true],
      ['가', false],
      ['가운데 끔', true],
      ['다', false],
      ['가기', false],
      ['맨 끝 끔', true],
    ])
    expect(descriptionOf(drawn[2]!)).toBe('가운데가 꺼진 이유')
    expect(screen.getByText('가운데가 꺼진 이유')).toBeTruthy()
  })

  it('단추에서 Enter · ↓ 는 첫 항목, ↑ 는 끝 항목에 포커스를 준다 — 끈 항목은 건너뛴다', async () => {
    host()
    for (const [name, at] of [
      ['Enter', '가'],
      ['ArrowDown', '가'],
      ['ArrowUp', '가기'],
    ] as const) {
      await openByKey(name)
      expect({ name, at: focused() }).toEqual({ name, at })
      await escapeFrom(menu())
    }
  })

  it('열린 동안 `openWhile` 이 거짓이 되면 닫는다 — 참인 채 다시 그리면 그대로다', async () => {
    const view = (openWhile: boolean) => (
      <MemoryRouter>
        <ActionMenu label="더 보기" items={items(vi.fn())} openWhile={openWhile} />
      </MemoryRouter>
    )
    const { rerender } = render(view(true))
    fireEvent.click(toggle())
    rerender(view(true))
    expect(screen.queryAllByRole('menu')).toHaveLength(1)
    rerender(view(false))
    await waitFor(() => expect(screen.queryAllByRole('menu')).toHaveLength(0))
  })

  /** 편집기 단축키의 두 판정(`shortcutsBlocked` · `keyHeldByWidget`)으로 잰다. */
  it('열린 목록 안의 키(Delete · Backspace · 화살표 · 글자)는 메뉴의 것이고 명령 키 조합은 단축키로 간다 — 메뉴는 모달이 아니다', async () => {
    host()
    const held = (element: Element, name: string, ctrlKey = false) => keyHeldByWidget({ key: name, target: element, ctrlKey })
    expect(held(toggle(), 'Delete')).toBe(false)
    await openByKey()
    const inside = document.activeElement!
    expect(['ArrowDown', 'Delete', 'Backspace', 'Escape', '?'].map((name) => held(inside, name))).toEqual([true, true, true, true, true])
    expect(held(inside, 'v', true)).toBe(false)
    expect(shortcutsBlocked(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }))).toBe(false)
  })
})

describe('키보드', () => {
  it('↓ ↑ Home End 는 켠 항목 사이를 옮기고 끝에서 돈다', async () => {
    host()
    await openByKey()
    const seen: string[] = []
    for (const name of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'Home', 'End']) {
      key(name)
      seen.push(focused())
    }
    expect(seen).toEqual(['다', '가기', '가', '가기', '가', '가기'])
  })

  it.each(['Enter', ' '])('«%s» 는 그 항목을 한 번 부르고 닫고 포커스를 단추로 돌려준다', async (name) => {
    const onSelect = host()
    await openByKey()
    key('ArrowDown')
    key(name)
    expect(onSelect.mock.calls).toEqual([['c']])
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(document.activeElement).toBe(toggle())
  })

  it('부르기 전에 단추로 돌려준다 — 항목이 여는 칸이 «연 자리» 로 단추를 기억한다', async () => {
    let opener: Element | null = null
    host(vi.fn(() => (opener = document.activeElement)))
    await openByKey()
    key('Enter')
    expect(opener).toBe(toggle())
  })

  it.each(['Enter', ' '])('누른 채인 «%s» 의 반복(`repeat`)은 항목을 안 고른다', async (name) => {
    const onSelect = host()
    await openByKey()
    fireEvent.keyDown(document.activeElement!, { key: name, repeat: true })
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('링크 항목은 진짜 링크이고, 고르면 새로 고치지 않고 그 주소로 옮긴다', async () => {
    const onSelect = host()
    await openByKey()
    key('End')
    expect(focused()).toBe('가기')
    expect(document.activeElement?.getAttribute('href')).toBe('/elsewhere')
    // 링크의 Enter 는 브라우저가 `click` 으로 바꾼다 — jsdom 은 안 한다.
    fireEvent.click(document.activeElement!)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/elsewhere'))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('Escape 는 아무것도 안 부르고 닫고 포커스를 단추로 돌려준다', async () => {
    const onSelect = host()
    await openByKey()
    await escapeFrom(menu())
    await waitFor(() => expect(document.activeElement).toBe(toggle()))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('목록 안의 Tab 은 닫고 단추로 온다 — Shift+Tab 만 그 자리에 붙든다(Tab 은 브라우저가 다음 자리로 옮긴다)', async () => {
    host()
    for (const shiftKey of [false, true]) {
      await openByKey()
      const passed = fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey })
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
      expect({ shiftKey, at: document.activeElement === toggle(), passed }).toEqual({ shiftKey, at: true, passed: !shiftKey })
    }
  })
})

describe('켜고 끄는 항목 · 제 단축키를 받는 상자', () => {
  it.each(['Enter', ' '])('켜고 끄는 항목을 «%s» 로 골라도 메뉴가 열린 채다 — 그 뒤 Escape 는 닫는다', async (name) => {
    const onSelect = vi.fn()
    render(<ActionMenu label="더 보기" items={[{ key: 't', label: '머리', toggled: true, onSelect }]} />)
    act(() => toggle().focus())
    key('Enter')
    await waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('menuitemcheckbox'))
    key(name)
    expect(onSelect).toHaveBeenCalledTimes(1)
    await act(async () => new Promise((done) => setTimeout(done, 20)))
    expect(screen.queryByRole('menu')).not.toBeNull()
    escapeFrom(document.activeElement as HTMLElement)
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  it.each([true, false])('단추가 `data-wb-own-shortcuts` 안(%s)이면 목록의 Cmd 조합 · 잘라내기가 창에 안 닿는다', async (own) => {
    const heard: string[] = []
    const hear = (event: Event): void => void heard.push(event.type)
    for (const type of ['keydown', 'cut', 'copy', 'paste']) document.addEventListener(type, hear)
    try {
      render(
        <div {...(own ? { 'data-wb-own-shortcuts': '' } : {})}>
          <ActionMenu label="더 보기" items={items(vi.fn())} />
        </div>,
      )
      await openByKey()
      heard.length = 0
      const item = document.activeElement!
      fireEvent.keyDown(item, { key: 'd', metaKey: true })
      for (const type of ['cut', 'copy', 'paste']) fireEvent(item, new Event(type, { bubbles: true, cancelable: true }))
      expect(heard).toEqual(own ? [] : ['keydown', 'cut', 'copy', 'paste'])
    } finally {
      for (const type of ['keydown', 'cut', 'copy', 'paste']) document.removeEventListener(type, hear)
    }
  })
})

describe('누름', () => {
  it('항목을 누르면 한 번 부르고 닫고 포커스를 단추로 돌려준다', async () => {
    const onSelect = host()
    fireEvent.click(toggle())
    fireEvent.click(screen.getByRole('menuitem', { name: '다' }))
    expect(onSelect.mock.calls).toEqual([['c']])
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(document.activeElement).toBe(toggle())
  })

  it('끈 항목은 눌러도 안 부르고 메뉴가 열린 채다', () => {
    const onSelect = host()
    fireEvent.click(toggle())
    const off = screen.getByRole('menuitem', { name: '가운데 끔' })
    expect(isOff(off)).toBe(true)
    fireEvent.click(off)
    expect(onSelect).not.toHaveBeenCalled()
    expect(menu()).toBeTruthy()
  })
})

describe('머리', () => {
  it('머리는 목록 위에 선다', () => {
    host(vi.fn(), '홍길동')
    fireEvent.click(toggle())
    const heading = screen.getByText('홍길동')
    const first = screen.getAllByRole('menuitem')[0]!
    expect(heading.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 머리는 항목이 아니다 — 화살표가 거기 서지 않는다.
    expect(heading.closest('[role="menuitem"]')).toBeNull()
  })

  it('머리가 있어도 고르는 항목은 고른 표시를 갖는다', () => {
    render(
      <MemoryRouter>
        <ActionMenu
          label="더 보기"
          heading="홍길동"
          items={[
            { key: 'a', label: '기본', checked: true },
            { key: 'b', label: '로그인', checked: false },
            { key: 'c', label: '설정' },
          ]}
        />
      </MemoryRouter>,
    )
    fireEvent.click(toggle())
    expect(screen.getAllByRole('menuitemradio').map((item) => [labelOf(item), item.getAttribute('aria-checked')])).toEqual([
      ['기본', 'true'],
      ['로그인', 'false'],
    ])
    expect(screen.getByRole('menuitem', { name: '설정' })).toBeTruthy()
  })
})

/**
 * **포인터로 고른 뒤 한 더블클릭 간격 동안 오는 클릭 하나를 삼킨다**(`action-menu.tsx` 머리말 · C2 리뷰 발견 3). jsdom 은 좌표가 없어
 * «닫힌 자리 밑의 요소»를 못 세운다 — 여기서는 삼키는 시간 · 하나만 · 키보드는 안 삼킴을 재고, 실브라우저의 폭 · 자리 판은
 * `build-test/tree-drag-review.test.ts` «삭제 항목의 둘째 누름 …»이 잰다.
 */
describe('고른 뒤의 둘째 누름', () => {
  function hostWithOutside(): { onSelect: ReturnType<typeof vi.fn>; outside: ReturnType<typeof vi.fn> } {
    const onSelect = vi.fn()
    const outside = vi.fn()
    render(
      <MemoryRouter initialEntries={['/here']}>
        <ActionMenu label="더 보기" items={items(onSelect)} />
        <button type="button" onClick={outside}>
          밑
        </button>
      </MemoryRouter>,
    )
    return { onSelect, outside }
  }

  it('포인터로 고르면(`detail` 1) 같은 자리에 곧이어 온 클릭 하나는 밑의 요소에 안 닿는다 — 그다음 클릭은 닿는다', () => {
    vi.useFakeTimers()
    try {
      const { onSelect, outside } = hostWithOutside()
      fireEvent.click(toggle())
      pressMouse(screen.getByRole('menuitem', { name: '가' }), { detail: 1, clientX: 40, clientY: 60 })
      // 더블클릭의 둘째 누름 — 첫 누름 자리에서 손 떨림만큼.
      pressMouse(screen.getByRole('button', { name: '밑', hidden: true }), { detail: 2, clientX: 43, clientY: 64 })
      expect({ select: onSelect.mock.calls, outside: outside.mock.calls.length }).toEqual({ select: [['a']], outside: 0 })

      pressMouse(screen.getByRole('button', { name: '밑', hidden: true }), { detail: 1 })
      expect(outside).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('다른 자리의 클릭은 곧이어 와도 삼키지 않는다 — 고른 항목이 연 확인 · 대화 상자를 곧바로 누르는 판', () => {
    vi.useFakeTimers()
    try {
      const { outside } = hostWithOutside()
      fireEvent.click(toggle())
      pressMouse(screen.getByRole('menuitem', { name: '가' }), { detail: 1, clientX: 40, clientY: 60 })
      pressMouse(screen.getByRole('button', { name: '밑', hidden: true }), { detail: 1, clientX: 40, clientY: 60 + DOUBLE_CLICK_SLOP + 1 })
      expect(outside).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('더블클릭 간격이 지나면 삼키지 않는다', () => {
    vi.useFakeTimers()
    try {
      const { outside } = hostWithOutside()
      fireEvent.click(toggle())
      pressMouse(screen.getByRole('menuitem', { name: '가' }), { detail: 1 })
      vi.advanceTimersByTime(DOUBLE_CLICK_MS)
      pressMouse(screen.getByRole('button', { name: '밑', hidden: true }), { detail: 1 })
      expect(outside).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('키보드로 고르면(Enter — `detail` 0) 삼키지 않는다', async () => {
    const { onSelect, outside } = hostWithOutside()
    await openByKey()
    key('Enter')
    pressMouse(screen.getByRole('button', { name: '밑', hidden: true }), { detail: 1 })
    expect({ select: onSelect.mock.calls, outside: outside.mock.calls.length }).toEqual({ select: [['a']], outside: 1 })
  })
})

describe('무거운 부품은 보이는 것이 바뀔 때만 그린다', () => {
  // 트리는 줄마다 이 메뉴를 달고 끌기 한 걸음마다 모든 줄을 다시 그린다 — 닫힌 메뉴까지 따라 그리면 프레임이 빠진다.
  it('닫힌 메뉴는 품은 상자가 새 항목 · 새 콜백으로 다시 그려도 안 그린다 — 연 뒤에는 새 항목이 보이고 고르면 마지막 콜백이 불린다', () => {
    let drawn = 0
    const Counted = (() => {
      drawn += 1
      return null
    }) as unknown as NonNullable<ActionMenuItem['icon']>
    const first = vi.fn()
    const last = vi.fn()
    const at = (onSelect: () => void, label: string) => (
      <MemoryRouter>
        <ActionMenu label="더 보기" icon={Counted} items={[{ key: 'a', label, onSelect }]} />
      </MemoryRouter>
    )
    const view = render(at(first, '옛 글'))
    const once = drawn
    expect(once).toBeGreaterThan(0)
    for (let step = 0; step < 5; step += 1) view.rerender(at(last, '새 글'))
    expect(drawn).toBe(once)

    fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '새 글' }))
    expect({ first: first.mock.calls.length, last: last.mock.calls.length }).toEqual({ first: 0, last: 1 })
  })

  it('`resting` 이면 단추만 서고, 그대로 눌러도 `onOpen` 을 부르고 열린다', () => {
    const onOpen = vi.fn()
    render(
      <MemoryRouter>
        <ActionMenu label="더 보기" items={[{ key: 'a', label: '가' }]} onOpen={onOpen} resting />
      </MemoryRouter>,
    )
    const toggle = screen.getByRole('button', { name: '더 보기' })
    expect([toggle.getAttribute('aria-haspopup'), toggle.getAttribute('aria-expanded')]).toEqual(['menu', 'false'])
    fireEvent.click(toggle)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('menuitem', { name: '가' })).toBeDefined()
  })
})

/**
 * 셸의 도구를 **역할과 이름**으로 찾는 길. 부품의 태그 · 클래스에 기대지 않는다 — 모드는 누름 단추여도 라디오여도, 메뉴 단추의
 * `aria-haspopup` 은 `menu` 여도 `true` 여도(같은 뜻이다), 꺼진 까닭은 `aria-description` 이어도 `aria-describedby` 여도 받는다.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'

export type ModeName = '편집 모드' | '뷰 모드'

/** 머리의 모드 단추. */
export function modeTool(name: ModeName, box?: HTMLElement): HTMLElement {
  const view = box === undefined ? screen : within(box)
  return view.queryByRole('radio', { name, hidden: true }) ?? view.getByRole('button', { name, hidden: true })
}

/** 켜졌나 — 누름 단추 · 라디오 · 켜고 끄는 항목. */
export function isOn(element: Element): boolean {
  return ['aria-pressed', 'aria-checked', 'aria-selected'].some((name) => element.getAttribute(name) === 'true')
}

/** 꺼졌나 — `disabled` 든, 까닭을 읽히려고 포커스를 받는 `aria-disabled` 든. */
export function isOff(element: Element): boolean {
  return (element as HTMLButtonElement).disabled === true || element.getAttribute('aria-disabled') === 'true'
}

/** 행동 메뉴를 여는 단추. */
export const MENU_TOGGLE = ':is([aria-haspopup="menu"], [aria-haspopup="true"])'

export function isMenuToggle(element: Element): boolean {
  return element.matches(MENU_TOGGLE)
}

/** 보조 기술이 읽는 설명 — 없으면 `null`. */
export function descriptionOf(element: Element): string | null {
  const own = element.getAttribute('aria-description')
  if (own !== null) return own
  const ids = (element.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
  const text = ids.map((id) => element.ownerDocument.getElementById(id)?.textContent ?? '').join(' ')
  if (text !== '') return text
  // 메뉴 항목이 열린 채 꺼지면 부품이 설명을 잇지 못한다(까닭 글은 보인다) — 보이는 글을 읽는다.
  return element.querySelector('[slot="description"]')?.textContent ?? null
}

/** 보이는 이름 — 항목의 까닭 글을 품지 않는다(부품이 이름과 설명을 `aria-labelledby` · `aria-describedby` 로 가른다). */
export function labelOf(element: Element): string {
  const own = element.getAttribute('aria-label')
  if (own !== null) return own
  const ids = (element.getAttribute('aria-labelledby') ?? '').split(' ').filter(Boolean)
  const text = ids.map((id) => element.ownerDocument.getElementById(id)?.textContent ?? '').join(' ')
  return text === '' ? (element.textContent ?? '') : text
}

export type NoticeKind = 'info' | 'edit' | 'remote' | 'warnings' | 'theme'

/** 하단 바 통지 칸의 통지 상자. 칸이 같은 역할(`status` · `alert`)을 여럿 세우므로 갈래 표지(`data-wb-notice`)로 가른다. */
export function noticeSelector(kind: NoticeKind): string {
  return `[data-wb-notice="${kind}"]`
}

export function notice(kind: NoticeKind): HTMLElement | null {
  return document.body.querySelector<HTMLElement>(noticeSelector(kind))
}

/** 하나를 고르는 줄(탭 줄이든 라디오 줄이든)의 칸들 — 줄의 이름으로 찾는다. 줄이 없으면 `null`. */
export function choicesOf(box: HTMLElement, name: string): HTMLElement[] | null {
  const tabs = within(box).queryByRole('tablist', { name })
  if (tabs !== null) return within(tabs).getAllByRole('tab')
  const radios = within(box).queryByRole('radiogroup', { name })
  return radios === null ? null : within(radios).getAllByRole('radio')
}

/** 상자의 제목(`h2`) — 우측 패널 탭 본문의 머리다. */
export function headingIn(box: ParentNode | null): string | null {
  return box?.querySelector('h2')?.textContent ?? null
}

/** 마우스로 누른다 — 누름 · 뗌 · `click` 을 차례로 낸다. 부품은 누름이 앞서지 않은 마우스 `click`(`detail` ≥ 1)을 버린다. */
export function pressMouse(element: Element, init: { detail?: number; clientX?: number; clientY?: number } = {}): void {
  const mouse = { button: 0, detail: 1, ...init }
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const)
    fireEvent(element, new MouseEvent(type, { bubbles: true, cancelable: true, ...mouse, buttons: type.endsWith('down') ? 1 : 0 }))
}

/** 키를 눌렀다 뗀다 — 부품은 뗄 때 고른다. */
export function pressKey(element: Element, key: string): void {
  fireEvent.keyDown(element, { key })
  if (element.isConnected) fireEvent.keyUp(element, { key })
}

/** 하나를 고르는 줄에서 화살표로 옆 칸을 고른다 — 화살표가 곧바로 고르지 않는 부품이면 옮겨 간 칸을 누른다. */
export function moveChoice(from: HTMLElement, key: 'ArrowLeft' | 'ArrowRight'): HTMLElement {
  act(() => from.focus())
  fireEvent.keyDown(from, { key })
  const to = document.activeElement as HTMLElement
  if (!isOn(to)) fireEvent.click(to)
  return to
}

/** 열린 상자(메뉴 · 대화 상자)를 Escape 로 닫는다 — 부품은 포커스가 상자 안에 든 뒤의 키만 받으므로 그때를 기다린다. */
export async function escapeFrom(box: HTMLElement): Promise<void> {
  await waitFor(() => {
    if (!box.contains(document.activeElement)) throw new Error('포커스가 아직 상자 밖이다')
  })
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await waitFor(() => {
    if (box.isConnected) throw new Error('상자가 안 닫힌다')
  })
}

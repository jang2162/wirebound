/**
 * 부품이 바뀌어도 같은 것을 묻는 자 — 태그나 클래스가 아니라 사람과 낭독기가 받는 상태를 읽는다.
 */

import { fireEvent } from '@testing-library/react'

/** 눌리지 않는 단추인가. 까닭을 읽을 수 있게 초점을 남기는 단추는 `disabled` 대신 `aria-disabled` 다. */
export function isOff(button: HTMLElement): boolean {
  return (button as HTMLButtonElement).disabled || button.getAttribute('aria-disabled') === 'true'
}

/** 라디오 · 체크의 글. */
export function labelOf(control: HTMLElement): string {
  return (control as HTMLInputElement).labels?.[0]?.textContent ?? control.textContent ?? ''
}

/** 고른 라디오 · 켠 체크인가. */
export function isPicked(control: HTMLElement): boolean {
  return (control as HTMLInputElement).checked ?? control.getAttribute('aria-checked') === 'true'
}

/** 이 요소나 그 위의 상자가 `hidden` 인가(jsdom 은 CSS 를 안 읽는다). */
export function isHidden(element: HTMLElement): boolean {
  return element.closest('[hidden]') !== null
}

/**
 * 마우스로 한 번 누른다. `detail` 은 연달아 누른 차례다(1 = 첫 누름). `fireEvent.click(…, { detail: 1 })` 만 내면 누름(`mousedown`) 없는 클릭이라
 * react-aria 가 버린다 — 브라우저의 마우스 클릭에는 늘 누름이 앞선다.
 */
export function press(element: HTMLElement, detail = 1): void {
  fireEvent.mouseDown(element, { button: 0, detail })
  fireEvent.mouseUp(element, { button: 0, detail })
  fireEvent.click(element, { button: 0, detail })
}

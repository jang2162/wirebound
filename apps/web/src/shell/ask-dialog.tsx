/**
 * **되돌릴 수 없는 일의 확인** — `@develma/ui` 의 `ConfirmDialog` 에 «창이 선 직후의 누름을 버린다» 하나를 더한 것이다.
 *
 * 줄의 단추를 두 번 빠르게 누르면 둘째 누름이 막 뜬 창의 단추에 떨어질 수 있다. 부품은 **묻던 자리 가까이**(24px)에 떨어진 둘째만 버린다. 손이
 * 움직이며 누른 둘째는 그보다 멀리, 가운데에 선 창의 확정에 떨어질 수 있다 — 되돌릴 수 없는 일이라, 창이 선 뒤 `SETTLE_MS` 동안은 자리를 안
 * 가리고 포인터 누름을 버린다. 그 안에 읽고 누르는 사람은 없다. 키보드로 누른 `click` 은 `detail` 이 0 이라 지난다.
 *
 * TODO(develma-ui): 부품이 창이 선 직후의 누름을 자리와 상관없이 버리면 `dropEarly` 를 지운다. 0.11.0 도 버리지 않는다. 지운 뒤
 * `build-test/members-confirm.test.ts` 의 «창이 선 직후 확정 자리에 떨어진 누름은 …»이 통과해야 한다.
 */
import { useEffect, useRef, type ReactElement } from 'react'
import { ConfirmDialog, type ConfirmDialogProps } from '@develma/ui'
import { useFallbackRef, useSwallowFiles } from './shell-dialog'

/** 창이 선 뒤 이만큼은 포인터 누름을 안 받는다. */
const SETTLE_MS = 350

export function AskDialog({
  staysOpen = false,
  focusFallback,
  ...props
}: Omit<ConfirmDialogProps, 'fallbackFocusRef'> & {
  /**
   * 확정을 눌러도 닫지 않는다 — 부르는 쪽이 답을 보고 닫는다(메뉴 · 상태 삭제: 묻는 사이 목록이 바뀌면 새 목록으로
   * 다시 묻는다).
   */
  staysOpen?: boolean
  /** 연 요소가 그 사이 사라졌을 때 포커스를 돌려줄 자리(`./shell-dialog.tsx`). */
  focusFallback?: () => HTMLElement | null
}): ReactElement {
  const { isOpen } = props
  const fallbackFocusRef = useFallbackRef(focusFallback)
  useSwallowFiles(isOpen)
  /** 닫히는 움직임 동안 글이 바뀌지 않게 열려 있을 때의 글을 든다. */
  const said = useRef({ title: props.title, description: props.description, confirmLabel: props.confirmLabel })
  if (isOpen) said.current = { title: props.title, description: props.description, confirmLabel: props.confirmLabel }
  useEffect(() => {
    if (!isOpen) return
    const opened = performance.now()
    const guard = (event: MouseEvent): void => {
      if (performance.now() - opened <= SETTLE_MS) dropEarly(event)
    }
    document.addEventListener('click', guard, true)
    return () => document.removeEventListener('click', guard, true)
  }, [isOpen])
  return <ConfirmDialog {...props} {...said.current} fallbackFocusRef={fallbackFocusRef} closesOnConfirm={!staysOpen} />
}

/**
 * 창 안의 단추에 떨어진 포인터 누름을 부품에 닿기 전에 버린다.
 *
 * **`document` 에서 `stopPropagation` 으로 막는다.** 부품(react-aria)은 뗀 뒤 80ms 안에 `document` 에서 `click` 을 못 보면 스스로 `click()` 을
 * 부른다. 창(`window`)에서 끊거나 `stopImmediatePropagation` 을 쓰면 부품이 못 보아, 버린 누름이 잠시 뒤 확정된다
 * (`build-test/members-confirm.test.ts` «창이 선 직후 …»). 클릭을 삼키는 다른 자리(`./action-menu.tsx` · `../drag/use-pointer-drag.ts`)도 같다.
 */
function dropEarly(event: MouseEvent): void {
  if (event.detail === 0 || !(event.target instanceof Element)) return
  if (event.target.closest('[role="alertdialog"] button, [role="dialog"] button') === null) return
  event.preventDefault()
  event.stopPropagation()
}

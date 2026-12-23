/**
 * **되돌릴 수 없는 일의 확인** — `@develma/ui` 의 `ConfirmDialog` 에 «연타의 둘째 누름을 버린다» 하나를 더한 것이다.
 *
 * 줄의 단추를 두 번 빠르게 누르면 첫 누름이 창을 열고 둘째 누름이 그 창의 단추에 떨어질 수 있다. 그 `click` 은 `detail` 이 2 이상이라
 * 거른다. 조금 늦은 둘째 누름은 `detail` 이 1 로 오므로 창이 선 직후(`SETTLE_MS`)의 누름도 거른다 — 창은 가운데에 서서 줄에 따라 확정이
 * 묻던 자리와 겹친다. 키보드로 누른 `click` 은 `detail` 이 0 이라 지난다.
 *
 * TODO(develma-ui): `ConfirmDialog` 가 연타를 스스로 버리면 지운다. 0.8.0 에는 없다.
 */
import { useEffect, useRef, type ReactElement } from 'react'
import { ConfirmDialog, type ConfirmDialogProps } from '@develma/ui'

/** 창이 선 뒤 이만큼은 포인터 누름을 안 받는다. */
const SETTLE_MS = 350

export function AskDialog(props: ConfirmDialogProps): ReactElement {
  const { isOpen } = props
  /** 닫히는 움직임 동안 글이 바뀌지 않게 열려 있을 때의 글을 든다. */
  const said = useRef({ title: props.title, description: props.description, confirmLabel: props.confirmLabel })
  if (isOpen) said.current = { title: props.title, description: props.description, confirmLabel: props.confirmLabel }
  useEffect(() => {
    if (!isOpen) return
    const opened = performance.now()
    const guard = (event: MouseEvent) => dropRepeat(event, opened)
    window.addEventListener('click', guard, true)
    return () => window.removeEventListener('click', guard, true)
  }, [isOpen])
  return <ConfirmDialog {...props} {...said.current} />
}

/** 창 안의 단추에 떨어진 연타의 둘째 누름을 부품에 닿기 전에 버린다. */
function dropRepeat(event: MouseEvent, opened: number): void {
  if (event.detail === 0 || (event.detail === 1 && performance.now() - opened > SETTLE_MS) || !(event.target instanceof Element)) return
  if (event.target.closest('[role="alertdialog"] button, [role="dialog"] button') === null) return
  event.preventDefault()
  event.stopImmediatePropagation()
}

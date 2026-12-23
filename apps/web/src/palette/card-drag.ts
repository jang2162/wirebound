/**
 * 카드의 끌기를 **안의 단추에서 시작해도** 받게 묶는다 — «넣기» 를 잡고 끌어도 끌기다(정본 «하단 컴포넌트 목록»).
 *
 * 부품 단추(`IconButton`)는 `pointerdown` 을 제 자리에서 멈춰 카드의 버블 핸들러에 안 올려 보낸다. 그래서 내려가는 단계에서 받는다. 카드 안의
 * 입력 상자(`[data-wb-holds-keys]` — 모듈 이름 바꾸기)는 뺀다 — 글자를 끌어 고르는 누름이 카드를 끌면 안 된다.
 */
import type { DragEvent, PointerEvent } from 'react'

export function cardDrag(bound: {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void
  onDragStart: (event: DragEvent<HTMLElement>) => void
}): {
  onPointerDownCapture: (event: PointerEvent<HTMLElement>) => void
  onDragStart: (event: DragEvent<HTMLElement>) => void
} {
  return {
    onPointerDownCapture: (event) => {
      if ((event.target as Element).closest('[data-wb-holds-keys]') === null) bound.onPointerDown(event)
    },
    onDragStart: bound.onDragStart,
  }
}

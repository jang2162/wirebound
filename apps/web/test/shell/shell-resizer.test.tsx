/**
 * 셸이 쓰는 손잡이(`@develma/ui` 의 `ResizeHandle`)가 **사람의 몸짓을 픽셀로 옮기는 약속**. 부품을 올릴 때 이 약속이 바뀌면 여기서 먼저 안다.
 * 셸의 배선(저장 · 한계 · 배분)은 `../routes/sidebar-resizer.test.tsx`, 포인터를 따라가는 실제 좌표는 실브라우저 시험이 잰다.
 */
import { ResizeHandle, type ResizeHandleProps } from '@develma/ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { installPointerEvents } from '../pointer-events'

installPointerEvents()

function setup(overrides: Partial<ResizeHandleProps> = {}) {
  const onChange = vi.fn<(value: number) => void>()
  function Host(): ReactElement {
    const [value, setValue] = useState(overrides.value ?? 264)
    return (
      <ResizeHandle
        label="왼쪽 패널 너비"
        minValue={200}
        maxValue={811}
        defaultValue={264}
        {...overrides}
        value={value}
        onChange={(next) => {
          onChange(next)
          setValue(next)
        }}
      />
    )
  }
  render(<Host />)
  return { onChange, handle: screen.getByRole('separator', { name: overrides.label ?? '왼쪽 패널 너비' }) }
}

describe('접근성 — window splitter 모양', () => {
  it('`separator`이고 초점을 받고 값 셋을 말한다', () => {
    const { handle } = setup()
    expect(['aria-orientation', 'aria-valuenow', 'aria-valuemin', 'aria-valuemax'].map((name) => handle.getAttribute(name))).toEqual([
      'vertical',
      '264',
      '200',
      '811',
    ])
    // 초점을 못 받으면 화살표가 오지 않는다 — 키보드 사용자에게는 기능이 없는 것과 같다.
    expect(handle.tabIndex).toBe(0)
  })

  it('가로 손잡이는 `horizontal`이다', () => {
    expect(setup({ orientation: 'horizontal' }).handle.getAttribute('aria-orientation')).toBe('horizontal')
  })
})

describe('키보드', () => {
  it('세로 손잡이는 ←→로 한 칸(16px)씩 움직인다', () => {
    const { handle, onChange } = setup()
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    fireEvent.keyDown(handle, { key: 'ArrowLeft' })
    fireEvent.keyDown(handle, { key: 'ArrowLeft' })
    expect(onChange.mock.calls).toEqual([[280], [264], [248]])
  })

  it('가로 손잡이는 ↑↓로 움직인다', () => {
    const { handle, onChange } = setup({ orientation: 'horizontal', value: 400 })
    fireEvent.keyDown(handle, { key: 'ArrowDown' })
    fireEvent.keyDown(handle, { key: 'ArrowUp' })
    expect(onChange.mock.calls).toEqual([[416], [400]])
  })

  it('축이 다른 화살표와 그 밖의 키는 지나간다', () => {
    const { handle, onChange } = setup()
    for (const key of ['ArrowUp', 'ArrowDown', 'a', 'Tab', 'Escape', ' ']) fireEvent.keyDown(handle, { key })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('`Home`·`End`가 양 끝으로, `Enter`가 기본값으로 보낸다', () => {
    const { handle, onChange } = setup()
    for (const key of ['Home', 'End', 'Enter']) fireEvent.keyDown(handle, { key })
    expect(onChange.mock.calls).toEqual([[200], [811], [264]])
  })
})

describe('마우스', () => {
  it('두 번 누르면 기본값이다', () => {
    const { handle, onChange } = setup({ value: 420 })
    fireEvent.doubleClick(handle)
    expect(onChange.mock.calls).toEqual([[264]])
  })

  it('잡고 밀면 시작값 + 델타로 부르고 한계를 넘지 않는다', () => {
    const { handle, onChange } = setup()
    fireEvent.pointerDown(handle, { button: 0, clientX: 265, clientY: 400 })
    for (const clientX of [321, 205, 9000]) fireEvent.pointerMove(handle, { clientX, clientY: 400 })
    expect(onChange.mock.calls).toEqual([[320], [204], [811]])
  })

  it('가로 손잡이는 세로 좌표를, 뒤쪽 패널(`panel="end"`)은 반대 방향을 본다', () => {
    const row = setup({ orientation: 'horizontal', value: 400, label: '배분' })
    fireEvent.pointerDown(row.handle, { button: 0, clientX: 130, clientY: 471 })
    fireEvent.pointerMove(row.handle, { clientX: 999, clientY: 371 })
    expect(row.onChange.mock.calls).toEqual([[300]])
    const end = setup({ panel: 'end', value: 300, label: '오른쪽 패널 너비' })
    fireEvent.pointerDown(end.handle, { button: 0, clientX: 700, clientY: 400 })
    fireEvent.pointerMove(end.handle, { clientX: 640, clientY: 400 })
    expect(end.onChange.mock.calls).toEqual([[360]])
  })

  it.each(['pointerUp', 'pointerCancel'] as const)('%s 뒤의 움직임은 따라오지 않는다', (end) => {
    const { handle, onChange } = setup()
    fireEvent.pointerDown(handle, { button: 0, clientX: 265, clientY: 400 })
    fireEvent[end](handle)
    fireEvent.pointerMove(handle, { clientX: 600, clientY: 400 })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('주 버튼이 아니면 시작하지 않는다', () => {
    const { handle, onChange } = setup()
    fireEvent.pointerDown(handle, { button: 2, clientX: 265, clientY: 400 })
    fireEvent.pointerMove(handle, { clientX: 600, clientY: 400 })
    expect(onChange).not.toHaveBeenCalled()
  })
})

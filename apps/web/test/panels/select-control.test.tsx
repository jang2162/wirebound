/** 세그먼트 고르개(`src/panels/controls/select-control.tsx`)가 «값이 갈렸다» 를 고른 것 없음으로 비추는가. */
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { SelectControl } from '../../src/panels/controls/select-control'

const FIELD = { prop: 'width', control: 'select', label: '폭', options: ['short', 'medium', 'long'] } as const

function picked(): string[] {
  return screen
    .getAllByRole('radio')
    .filter((el) => el.getAttribute('aria-checked') === 'true')
    .map((el) => el.textContent ?? '')
}

it('한 값이던 판이 갈리면(되돌리기) 앞에 고른 값을 남기지 않는다', () => {
  const draw = (value: string | undefined, mixed: boolean) => (
    <SelectControl
      field={{ ...FIELD, options: [...FIELD.options] }}
      value={value}
      id="w"
      disabled={false}
      onCommit={vi.fn()}
      mixed={mixed}
    />
  )
  const { rerender } = render(draw(undefined, true))
  expect(picked()).toEqual([])
  rerender(draw('long', false))
  expect(picked()).toEqual(['long'])
  rerender(draw(undefined, true))
  expect(picked()).toEqual([])
})

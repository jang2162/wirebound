/**
 * 편집기 밖 화면의 표 — `@develma/ui` 의 `Table` 에 «열 이름 배열 · 마지막 행동 열» 의 꼴을 준 것이다. 좁은 자리에서는 줄이 카드로
 * 접히고 칸마다 열 이름이 선다. 행동 칸은 부르는 쪽이 `<Cell label="">` 로 이름을 뗀다.
 *
 * 부품이 접는 폭은 640px 로 정해져 있다. 열이 짧아 더 좁은 자리에도 드는 표는 `stackUnder` 로 그 폭을 낮춘다 — 표의 자리를 재어 그보다 넓으면
 * 접지 않는 표로 둔다. 그 표의 칸은 긴 글을 아무 데서나 끊어(`pages.css` 의 `.wb-table-fit`) 옆으로 밀리지 않는다.
 */
import { useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Column, Table, TableBody, TableHeader } from '@develma/ui'

export function PageTable(props: {
  label: string
  /** 열 이름. 첫 열이 줄의 이름이다(`rowHeader` 로 바꾼다). */
  columns: readonly string[]
  rowHeader?: string
  /** 줄마다 «…» 가 서는 마지막 열이 있는가. 이름은 낭독기에만 들린다. */
  actions?: boolean
  /** 이 폭(px)보다 좁을 때만 접는다. 없으면 부품의 640px 다. */
  stackUnder?: number
  /** `Row` 들. */
  children: ReactNode
}): ReactElement {
  const { stackUnder } = props
  const box = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  useLayoutEffect(() => {
    const element = box.current
    if (element === null || stackUnder === undefined) return
    const measure = (): void => setWide(element.clientWidth >= stackUnder)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [stackUnder])
  const table = (
    <Table aria-label={props.label} narrow={wide ? 'scroll' : 'stack'}>
      <TableHeader>
        {props.columns.map((name, index) => (
          <Column key={name} id={name} isRowHeader={props.rowHeader === undefined ? index === 0 : name === props.rowHeader}>
            {name}
          </Column>
        ))}
        {props.actions === true && (
          <Column key="작업" id="작업" align="end">
            <span className="wb-sr">작업</span>
          </Column>
        )}
      </TableHeader>
      <TableBody>{props.children}</TableBody>
    </Table>
  )
  return stackUnder === undefined ? (
    table
  ) : (
    <div ref={box} className="wb-table-fit">
      {table}
    </div>
  )
}

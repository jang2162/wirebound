/**
 * 편집기 밖 화면의 표 — `@develma/ui` 의 `Table` 에 «열 이름 배열 · 마지막 행동 열» 의 꼴을 준 것이다. 좁은 자리에서는 줄이 카드로
 * 접히고 칸마다 열 이름이 선다. 행동 칸은 부르는 쪽이 `<Cell label="">` 로 이름을 뗀다.
 */
import type { ReactElement, ReactNode } from 'react'
import { Column, Table, TableBody, TableHeader } from '@develma/ui'

export function PageTable(props: {
  label: string
  /** 열 이름. 첫 열이 줄의 이름이다(`rowHeader` 로 바꾼다). */
  columns: readonly string[]
  rowHeader?: string
  /** 줄마다 «…» 가 서는 마지막 열이 있는가. 이름은 낭독기에만 들린다. */
  actions?: boolean
  /** `Row` 들. */
  children: ReactNode
}): ReactElement {
  return (
    <Table aria-label={props.label} narrow="stack">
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
}

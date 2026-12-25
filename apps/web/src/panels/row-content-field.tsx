/**
 * 속성 패널의 그리드 행 칸 **«행 내용: 기본 / 커스텀»**(`edit/row-content.ts` 머리말). 고른 노드가 `GridRow` 일 때만 선다. 문서의 값이 아니라 칸 유무를
 * 비추는 단추 꼴 라디오 둘이고(«상태 보임» 의 첫 줄과 같은 꼴 — `./visibility-field.tsx`), 고르면 편집 하나를 낸다(되돌리기 한 번).
 *
 * - **못 옮기는 쪽은 꺼진 채 칸 아래에 까닭 한 줄** — 첫 행 · 생략 띠 · 위 행 세로 칸 · 셀 틀을 읽는 열을 남이 쥠.
 * - **커스텀 → 기본에서 잃을 것이 있으면 칸 아래에 확인 줄**(인라인 — 모달은 셸의 대화 상자 몫이다). 확인을 누른 때 칸이 물은 때와 다르면(남의 고침이
 *   닿음) 걷지 않고 지금 칸으로 다시 묻는다 — 물은 것과 다른 칸을 걷지 않는다.
 * - 고칠 수 없는 판(남의 잠금 · viewer)은 둘 다 꺼진다 — 까닭은 패널 머리가 이미 말한다.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from 'react'
import { Button, Segment, SegmentedControl, Text } from '@develma/ui'
import { PropNote } from './prop-note'
import { BODY_ZONE, zoneList, type PageDocument, type PatchOp } from '@wirebound/schema'
import { buildCellsOps, buildCellsReads, buildCellsRefusal } from '../edit/grid-row-actions'
import {
  cellsToLose,
  clearCellsOps,
  clearCellsQuestion,
  ROW_CONTENT_HINT,
  ROW_CONTENT_LABEL,
  ROW_CONTENT_LABELS,
  rowContentOf,
  toBasicRefusal,
  type RowContent,
} from '../edit/row-content'
import { findNodeSafely } from '../edit/safe-walk'

const CONTENTS: RowContent[] = ['basic', 'custom']
export const CLEAR_CELLS_CONFIRM = '기본으로 변경'
export const CLEAR_CELLS_CANCEL = '취소'

export function RowContentField(props: {
  document: PageDocument
  rowId: string
  /** 남의 잠금 · viewer — 둘 다 꺼진다. */
  disabled: boolean
  /** 셀 틀을 읽는 열의 남의 잠금 까닭 — 기본 → 커스텀만 막는다. 부르는 쪽이 `buildCellsReads` 로 묻는다. */
  readLock: (columnIds: readonly string[]) => string | null
  /** 편집 하나를 낸다 — 보내기 전의 잠금 물음(서버와 같은 물음 · 셀 틀을 읽는 열)은 부르는 쪽이 한다. `reads` 는 셀 틀을 읽는 열. */
  commit: (ops: PatchOp[], reads: readonly string[]) => void
}): ReactElement | null {
  const id = useId()
  const labelId = `${id}-label`
  const modes = useRef<HTMLDivElement>(null)
  /** 확인 줄 — 물은 때의 칸(글로) · 칸 수. */
  const [asking, setAsking] = useState<{ cells: string; count: number } | null>(null)
  /** 확인 줄이 서면 확인 단추로 포커스를 옮긴다(메뉴 트리의 삭제 확인과 같다 — `./menu-tree.tsx`). Escape 는 취소다. */
  const confirmButton = useRef<HTMLButtonElement>(null)
  const askingNow = asking !== null
  useEffect(() => {
    if (askingNow) confirmButton.current?.focus()
  }, [askingNow])

  const current = rowContentOf(props.document, props.rowId)
  if (current === null) return null
  const cellsNow = JSON.stringify(zoneList(findNodeSafely(props.document.root, props.rowId), BODY_ZONE))
  const reads = current === 'basic' ? buildCellsReads(props.document, props.rowId) : []
  const refusal =
    current === 'basic'
      ? (buildCellsRefusal(props.document, props.rowId) ?? props.readLock(reads))
      : toBasicRefusal(props.document, props.rowId)
  // 확인 줄은 그 행이 아직 커스텀일 때만 — 남이 먼저 걷었으면 걷힌다.
  const question = asking !== null && current === 'custom' ? asking : null

  const clear = (): void => {
    const edit = clearCellsOps(props.document, props.rowId)
    if (!('reason' in edit)) props.commit(edit.ops, [])
  }
  const choose = (next: RowContent): void => {
    if (props.disabled || next === current || refusal !== null) return
    if (next === 'custom') {
      const edit = buildCellsOps(props.document, props.rowId)
      if (!('reason' in edit)) props.commit(edit.ops, reads)
      return
    }
    const count = cellsToLose(props.document, props.rowId)
    if (count === 0) clear()
    else setAsking({ cells: cellsNow, count })
  }
  const confirm = (): void => {
    if (question === null) return
    // 물은 뒤 칸이 바뀌었으면(남의 고침이 닿음) 지금 칸으로 다시 묻는다.
    if (question.cells !== cellsNow) {
      const count = cellsToLose(props.document, props.rowId)
      setAsking(count === 0 ? null : { cells: cellsNow, count })
      if (count === 0) clear()
      return
    }
    setAsking(null)
    clear()
  }
  return (
    <div className="wb-shell-prop" data-wb-row-content="">
      <dt className="wb-shell-prop-label">
        <span id={labelId}>{ROW_CONTENT_LABEL}</span>
      </dt>
      <dd className="wb-shell-prop-value">
        <div ref={modes}>
          <SegmentedControl
            aria-label={ROW_CONTENT_LABEL}
            value={current}
            isDisabled={props.disabled}
            onChange={(key) => choose(key as typeof current)}
          >
            {CONTENTS.map((key) => (
              <Segment key={key} value={key} isDisabled={key !== current && refusal !== null}>
                {ROW_CONTENT_LABELS[key]}
              </Segment>
            ))}
          </SegmentedControl>
        </div>
        {!props.disabled && refusal !== null && (
          <div data-wb-row-content-why="">
            <PropNote>{refusal}</PropNote>
          </div>
        )}
        {question !== null && (
          <div
            className="wb-shell-group"
            role="group"
            aria-label="기본으로 변경 확인"
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              event.preventDefault()
              setAsking(null)
              modes.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
            }}
          >
            <Text as="p" className="wb-grow">
              {clearCellsQuestion(question.count)}
            </Text>
            <Button ref={confirmButton} size="sm" color="danger" disabled={props.disabled} onClick={confirm}>
              {CLEAR_CELLS_CONFIRM}
            </Button>
            <Button size="sm" color="neutral" onClick={() => setAsking(null)}>
              {CLEAR_CELLS_CANCEL}
            </Button>
          </div>
        )}
        <PropNote>{ROW_CONTENT_HINT}</PropNote>
      </dd>
    </div>
  )
}

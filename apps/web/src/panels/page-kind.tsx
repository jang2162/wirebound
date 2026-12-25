/**
 * 페이지 정보 탭의 **«레이아웃»** — `[빈] [서브페이지] [팝업]` 단추 꼴 라디오(설계 `docs/superpowers/specs/2026-11-25-page-layout-design.md`
 * 「«페이지 정보» 탭의 «레이아웃»」). 레이아웃은 문서의 `layout` 이라 열린 문서에서 읽고, 바꾸면 편집 묶음 하나를 낸다(`edit/page-kind-ops.ts`).
 * 팝업으로 바꾸면 팝업 제목이 지금 페이지 이름으로 선다.
 *
 * **팝업 경계를 넘는 단추만 잠금을 본다** — 그 바꿈은 뿌리를 갈아 끼워 남이 뿌리를 쥐었으면 꺼지고 까닭을 말한다(속성 패널과 같은 문장).
 * 빈 ↔ 서브페이지는 `/layout` 하나라 켜진 채다. 읽기만 하는 판(뷰 모드 · viewer)은 레이아웃을 글로 보인다.
 */
import type { ReactElement } from 'react'
import { Segment, SegmentedControl, Text } from '@develma/ui'
import type { PageLayout } from '@wirebound/schema'
import { crossesPopup, documentLayout, layoutOps } from '../edit/page-kind-ops'
import { useEditCommit } from '../edit/use-edit-commit'
import { useOpenDocument } from '../store/use-editor-store'
import { useLockedBy } from '../store/use-locked-by'
import { blockedNotice } from './property-panel'

const LAYOUTS: readonly { value: PageLayout; label: string }[] = [
  { value: 'blank', label: '빈 페이지' },
  { value: 'subpage', label: '서브페이지' },
  { value: 'popup', label: '팝업' },
]

export function PageLayoutField(props: { projectId: string; pageId: string; title: string; canEdit: boolean }): ReactElement | null {
  const document = useOpenDocument(props.pageId)
  const { commitOps } = useEditCommit({ projectId: props.projectId, pageId: props.pageId })
  const lockOf = useLockedBy()
  if (document === null) return null
  const layout = documentLayout(document)
  if (!props.canEdit) {
    return (
      <Text as="p" color="muted">
        레이아웃 · {LAYOUTS.find((item) => item.value === layout)?.label}
      </Text>
    )
  }
  const rootId = typeof document.root?.id === 'string' ? document.root.id : null
  const notice = blockedNotice(true, rootId === null ? null : lockOf(rootId))
  const blocked = (next: PageLayout): boolean => notice !== null && crossesPopup(layout, next)
  const choose = (next: PageLayout): void => {
    if (next !== layout && !blocked(next)) commitOps(layoutOps(document, next, props.title))
  }
  return (
    <div className="wb-lines" title={notice ?? undefined}>
      <Text size="sm" weight="semibold" aria-hidden="true">
        레이아웃
      </Text>
      <SegmentedControl aria-label="레이아웃" value={layout} onChange={(next) => choose(next as typeof layout)}>
        {LAYOUTS.map((item) => (
          <Segment key={item.value} value={item.value} isDisabled={blocked(item.value)}>
            {item.label}
          </Segment>
        ))}
      </SegmentedControl>
      {notice !== null && <span className="wb-sr">{notice}</span>}
    </div>
  )
}

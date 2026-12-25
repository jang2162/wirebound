/**
 * **«컴포넌트» 탭의 «코멘트» 묶음 접힘**(`src/panels/component-panel.tsx`)과 **«코멘트» 탭 이름의 수**(`src/routes/editor.tsx` 의 `CommentTabLabel`) —
 * jsdom. 묶음을 펴서 달고 · 초안을 탭 왕복에 지키는 것은 실브라우저 `build-test/component-tab.test.ts`.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { WbNode } from '@wirebound/schema'
import { describe, expect, it } from 'vitest'
import type { Comment } from '../../src/api/types'
import { canvasQuery, openPage, pageDoc } from '../editor-harness'
import { descriptionOf } from '../shell-ui'
import '../../src/catalog-setup'

const ROOT: WbNode = {
  id: 'n_root',
  type: 'Page',
  children: [
    { id: 'n_a', type: 'Text', props: { content: '가' } },
    { id: 'n_b', type: 'Text', props: { content: '나' } },
  ],
}

const comment = (id: string, nodeId: string): Comment => ({
  id,
  nodeId,
  body: `${id} 말`,
  authorId: 'u-1',
  authorName: '앨리스',
  createdAt: '2026-11-18T00:00:00Z',
  updatedAt: '2026-11-18T00:00:00Z',
})

const COMMENTS = [comment('c-1', 'n_a'), comment('c-2', 'n_a')]

function pick(nodeId: string): void {
  fireEvent.click(canvasQuery(`[data-wb-id="${nodeId}"]`) as HTMLElement)
}

const toggle = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('button[aria-controls="wb-component-comments-body"]')!
const body = (): HTMLElement => document.getElementById('wb-component-comments-body')!
const count = (): string | null => /\d+개/.exec(document.querySelector('.wb-shell-component-part-head')?.textContent ?? '')?.[0] ?? null

describe('«컴포넌트» 탭 — «코멘트» 묶음 접힘', () => {
  it('기본으로 접혀 수만 말하고, «코멘트» 탭 이름 곁에 그 노드의 수가 서되 탭의 이름은 «코멘트» 그대로다', async () => {
    await openPage(pageDoc(ROOT), { apiOverrides: { listComments: async () => COMMENTS } })
    pick('n_a')
    await waitFor(() => expect(count()).toBe('2개'))
    const tab = screen.getByRole('tab', { name: /^코멘트/ })
    expect({
      expanded: toggle().getAttribute('aria-expanded'),
      label: toggle().textContent,
      hidden: body().hidden,
      // 수는 눈에만 보이고, 읽는 사람에게는 글로 준다 — 이름에 이어지든 설명으로 붙든.
      badge: tab.querySelector('[aria-hidden="true"]')?.textContent ?? null,
      spoken: `${tab.textContent} ${descriptionOf(tab) ?? ''}`.includes('선택한 노드의 코멘트 2개'),
    }).toEqual({ expanded: 'false', label: '펼치기', hidden: true, badge: '2', spoken: true })

    // 코멘트가 없는 노드 — 0 은 안 적는다 · 탭 이름의 수도 안 선다.
    pick('n_b')
    await waitFor(() => expect(count()).toBeNull())
    expect(screen.getByRole('tab', { name: /^코멘트/ }).querySelector('[aria-hidden="true"]')).toBeNull()
  })

  it('펼치면 본문이 보이고, 다른 노드를 골라도 · 탭을 다녀와도 편 채다', async () => {
    await openPage(pageDoc(ROOT), { apiOverrides: { listComments: async () => COMMENTS } })
    pick('n_a')
    await waitFor(() => expect(count()).toBe('2개'))
    fireEvent.click(toggle())
    expect({ expanded: toggle().getAttribute('aria-expanded'), label: toggle().textContent, hidden: body().hidden }).toEqual({
      expanded: 'true',
      label: '접기',
      hidden: false,
    })
    pick('n_b')
    await waitFor(() => expect(count()).toBeNull())
    expect({ expanded: toggle().getAttribute('aria-expanded'), hidden: body().hidden }).toEqual({ expanded: 'true', hidden: false })
    // 탭 본문은 탭을 옮기면 내려간다 — 편 상태는 우측 패널이 든다(`ComponentCommentsOpenProvider`).
    fireEvent.click(screen.getByRole('tab', { name: '페이지 정보' }))
    fireEvent.click(screen.getByRole('tab', { name: '컴포넌트' }))
    await waitFor(() => expect(toggle()).not.toBeNull())
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
  })

  it('그 노드에 쓰던 초안이 있으면 접혀 있어도 펴 두고 접기 단추를 끈다', async () => {
    await openPage(pageDoc(ROOT), { apiOverrides: { listComments: async () => COMMENTS } })
    pick('n_a')
    await waitFor(() => expect(count()).toBe('2개'))
    // «코멘트» 탭에서 n_a 에 쓴다 — 같은 칸의 초안이다.
    fireEvent.click(screen.getByRole('tab', { name: /^코멘트/ }))
    fireEvent.change(await screen.findByLabelText('새 코멘트'), { target: { value: '쓰던 말' } })
    fireEvent.click(screen.getByRole('tab', { name: '컴포넌트' }))
    await waitFor(() => expect(toggle()).not.toBeNull())
    expect({ expanded: toggle().getAttribute('aria-expanded'), disabled: toggle().disabled, hidden: body().hidden }).toEqual({
      expanded: 'true',
      disabled: true,
      hidden: false,
    })
  })
})

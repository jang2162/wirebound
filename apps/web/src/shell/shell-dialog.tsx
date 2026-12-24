/**
 * **앱의 모달 하나**(spec `docs/superpowers/specs/2026-09-30-editor-shell-design.md` 「대화 상자」). 스냅샷 · 프로젝트 내보내기(셸이 그린다) ·
 * 페이지 가져오기(메뉴 트리가 그린다 — `panels/page-import-dialog.tsx`)가
 * 에디터 위에서 이 안에 선다. 되돌릴 수 없는 일의 확인(메뉴 · 상태 삭제 · 복원 · 토큰 폐기 …)은 `./ask-dialog.tsx` 이고, 페이지 · 빈 메뉴 삭제는 트리 줄
 * 아래의 인라인 확인이다.
 *
 * ## 상자 안의 키는 React 트리를 따라 버블된다 — 키 핸들러가 붙은 상자 안에 그리지 마라
 *
 * 모달은 뒤 화면의 누름 · 포커스를 막지만, 상자 안에서 난 React 합성 이벤트는 top layer 에 떠 있어도 **이 상자를 그린 컴포넌트의 조상
 * 핸들러**로 올라간다. 그 조상이 단축키를 받으면 상자 안 단추에서 친 키가 뒤 화면의 조작을 건다(Chrome — 메뉴 트리의 단축키 상자 안에
 * 그리면 상자 단추의 `Delete`가 고른 메뉴의 삭제 확인을 건다: `build-test/page-json-dialog.test.ts`). 그런 자리에서 열 때는 핸들러가
 * 붙은 상자의 **형제**로 그린다(`panels/menu-tree.tsx`의 `outside`).
 *
 * ## `@develma/ui` 의 `Dialog` 다
 *
 * TODO(develma-ui): 아래 이펙트는 둘 다 임시다. 초점이 `body` 로 떨어진 동안의 Escape 를 `Dialog` 가 받으면(0.10.0 예정) `fromBody` 를 지운다.
 * 사라지는 창이 Escape 를 안 먹으면 `fromExiting` 을 지운다 — 0.10.0 에서는 안 풀린다. 지운 뒤 `build-test/editor-shell-modal.test.ts` 의 «확인
 * 창이 닫히는 사이의 Escape»가 통과해야 한다.
 *
 * 포커스 가둠 · 뒤 화면의 `inert`(캔버스 iframe 까지) · Escape · 닫힌 뒤의 포커스를 부품이 한다. **한글 조합 중의 Escape 로는 닫지 않는다** — 그
 * Escape 는 조합을 취소하는 키이고 `isComposing` 으로 온다. **바깥(막) 누름으로도 닫지 않는다**(`isDismissable` 을 안 준다) — 스냅샷 폼에 친
 * 태그 · 설명을 잘못 누른 한 번에 잃지 않게 한다.
 *
 * **열려 있는 동안만 DOM 에 둔다.** 안의 몸체(`SnapshotsBody` · 내보내기 몸체)는 마운트가 곧 조회다 — 열 때마다 지금 목록 · 지금 미리보기를
 * 받는다. 닫으면 확인 단계 · 폼 · 알림이 함께 초기화된다.
 *
 * ## 닫히면 연 요소로 포커스를 돌려준다
 *
 * `…` 메뉴의 항목에서 열었으면 메뉴가 먼저 닫히며 포커스를 `…` 로 돌려준 뒤라 `…` 로 간다. 연 요소가 그 사이 사라졌으면(남이 대상 메뉴를
 * 지움) `focusFallback` 이 고른 자리로 간다 — 안 주면 포커스가 `body` 로 떨어진다.
 */
import { useEffect, useMemo, useRef, type ReactElement, type ReactNode } from 'react'
import { Dialog } from '@develma/ui'

export function ShellDialog(props: {
  open: boolean
  /** 제목 — 대화 상자의 접근 이름이다. */
  title: string
  /** Escape · 닫기 단추. 부르는 쪽이 `open`을 거짓으로 내린다. */
  onClose: () => void
  /** 상자의 설명이 되는 요소의 id(`aria-describedby` — 띄어 여럿). 열릴 때 제목과 함께 읽힌다. */
  describedBy?: string
  /** 폭. 글과 단추뿐이면 `sm`, 목록 · 표가 있으면 `lg`. 기본은 `md` 다. */
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /**
   * 연 요소가 그 사이 사라졌을 때 포커스를 돌려줄 자리(머리말 «닫히면 연 요소로 포커스를 돌려준다»). 닫는 순간에 부른다 — `null` 이면 돌려주지
   * 않는다. 없으면 안 돌려준다.
   */
  focusFallback?: () => HTMLElement | null
  children: ReactNode
}): ReactElement | null {
  if (!props.open) return null
  return <OpenDialog {...props} />
}

/** 부품이 사라지는 움직임을 도는 동안 그 상자에 다는 표지. */
const EXITING = '[data-exiting]'

function OpenDialog(props: Parameters<typeof ShellDialog>[0]): ReactElement {
  /** 이 상자의 몸 — 맨 위 상자가 이것인지 가린다. */
  const anchor = useRef<HTMLSpanElement>(null)
  const fallbackRef = useFallbackRef(props.focusFallback)
  const close = useRef(props.onClose)
  close.current = props.onClose
  useEffect(() => {
    // 초점이 상자에 없는 두 사이에 Escape 를 대신 받는다. 위에 다른 상자가 열려 있으면 그 상자의 것이다. 누르고 있어
    // 되풀이된 키는 뺀다: 한 번 누른 Escape 는 하나만 닫는다.
    const onTop = (): boolean => {
      const boxes = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')]
      return (
        boxes
          .filter((box) => box.closest(EXITING) === null)
          .at(-1)
          ?.contains(anchor.current) === true
      )
    }
    // 보내는 동안 꺼진 단추가 초점을 쥐고 있었으면 초점이 `body` 로 떨어진다.
    const fromBody = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing || event.repeat || event.defaultPrevented) return
      if (document.activeElement === document.body && onTop()) close.current()
    }
    // 위의 확인 창 · 목록이 사라지는 움직임 동안에는 초점이 아직 그 안이라 그것이 Escape 를 먹고 아무것도 안 한다 — 닿기 전에 받는다.
    const fromExiting = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing || event.repeat || event.defaultPrevented) return
      if (document.activeElement?.closest(EXITING) == null || !onTop()) return
      event.preventDefault()
      event.stopPropagation()
      close.current()
    }
    window.addEventListener('keydown', fromBody)
    window.addEventListener('keydown', fromExiting, true)
    return () => {
      window.removeEventListener('keydown', fromBody)
      window.removeEventListener('keydown', fromExiting, true)
    }
  }, [])
  useSwallowFiles(true)
  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
      title={props.title}
      size={props.size ?? 'md'}
      aria-describedby={props.describedBy}
      fallbackFocusRef={fallbackRef}
    >
      <span ref={anchor} hidden />
      {props.children}
    </Dialog>
  )
}

/** 부품은 포커스를 돌려줄 자리로 `ref` 를 받는다 — 닫는 순간에 읽으므로 그때의 자리를 준다. */
export function useFallbackRef(find: (() => HTMLElement | null) | undefined): { readonly current: HTMLElement | null } {
  const latest = useRef(find)
  latest.current = find
  return useMemo(
    () => ({
      get current() {
        return latest.current?.() ?? null
      },
    }),
    [],
  )
}

/** 열려 있는 동안 창에 놓은 파일을 버린다(`swallowFiles`) — 확인 창(`./ask-dialog.tsx`)도 쓴다. */
export function useSwallowFiles(open: boolean): void {
  useEffect(() => {
    if (!open) return
    window.addEventListener('dragover', swallowFiles)
    window.addEventListener('drop', swallowFiles)
    return () => {
      window.removeEventListener('dragover', swallowFiles)
      window.removeEventListener('drop', swallowFiles)
    }
  }, [open])
}

/**
 * 안의 받는 자리(가져오기 상자의 파일 칸)를 빗나간 파일은 버린다 — 안 막으면 브라우저가 그 파일로 옮겨 가 앱을 떠난다. 받는 자리가 이미 받은
 * 것(`defaultPrevented`)은 건드리지 않는다.
 */
function swallowFiles(event: DragEvent): void {
  if (event.defaultPrevented || event.dataTransfer?.types.includes('Files') !== true) return
  event.preventDefault()
  if (event.type === 'dragover') event.dataTransfer.dropEffect = 'none'
}

/**
 * **행동 메뉴** — 단추 하나 뒤에 항목 목록을 여는 부품. 에디터 머리 · 트리 줄 · 표 줄의 `…` 와 `+` 가 쓴다. 여닫기 · 화살표 · 자리 · 포커스는
 * `@develma/ui` 의 `Menu` 가 한다. 여기는 앱의 항목 모양(`ActionMenuItem`)을 그 부품에 싣고 아래 넷을 더한다.
 *
 * | 더하는 것 | 까닭 |
 * |---|---|
 * | `onOpen` — 열 때 먼저 부른다 | 트리 줄의 명령은 **고른 줄**에 대해 돈다. 항목의 켜고 끔도 고른 뒤의 판정으로 그려져야 한다 |
 * | `openWhile` — 거짓이 되면 닫는다 | 열린 채 선택이 다른 길로 옮으면 연 줄의 이름을 단 메뉴가 새 노드의 명령을 든다(`panels/tree-row-actions.tsx`) |
 * | 포인터로 고른 뒤 같은 자리의 클릭 하나를 삼킨다 | 목록이 곧바로 닫혀 연타의 둘째 누름이 밑의 줄을 누른다(`build-test/tree-drag-review.test.ts`) |
 * | 목록 안의 키를 품은 상자로 안 올린다 | 목록은 `document.body` 에 서지만 React 이벤트는 트리를 따라 올라간다 — 메뉴 안의 Delete 가 트리 줄을 지운다 |
 *
 * **끈 항목은 남기고 까닭을 글 아래에 보인다** — 할 수 없는 일이 목록에 있다는 것도 정보다. 화살표는 끈 항목을 건너뛴다.
 *
 * **무거운 부품은 보이는 것이 바뀔 때만 다시 그린다**(`MenuBody`). 트리는 줄마다 이 메뉴를 하나씩 달고, 고르기 · 끌기 한 걸음마다 모든 줄을 다시
 * 그린다. 부품(메뉴 · 단추 · 말풍선)까지 따라 그리면 줄 수백 개에서 프레임이 빠진다. 항목과 콜백은 렌더마다 새 값이라, 항목은 열린 동안만
 * 넘기고 콜백은 늘 같은 함수가 마지막 것을 부른다(`test/shell/action-menu.test.tsx` «닫힌 메뉴는 …»).
 *
 * TODO(develma-ui): 닫힌 `Menu` 와 말풍선을 부품이 다시 안 그리면 `MenuBody` 의 `memo` · `shown` · `steady` 와 `resting` 을 지운다. 0.10.0 에 들어갈
 * 예정이다. 지운 뒤 `build-test/tree-edge-scroll.test.ts` 의 끝 띠 거리(0.5s 에 224 ~ 256px)와 큰 트리의 줄 고르기가 느려지지 않아야 한다.
 *
 * **항목의 갈래.** `checked` 는 하나를 고르는 무리, `toggled` 는 켜고 끄는 항목이다(골라도 안 닫힌다). 이어진 같은 갈래가 한 묶음이 된다.
 */
import { memo, useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactElement } from 'react'
import { flushSync } from 'react-dom'
import { Button, Icon, IconButton, Menu, MenuItem, MenuSection, SystemIcon } from '@develma/ui'
import type { LucideIcon } from 'lucide-react'
import { useCanvasDocument } from '../canvas/canvas-document'
import { ICONS } from './icons'
import { isolate } from './isolate'

/** 포인터로 고른 뒤 둘째 누름으로 보고 삼키는 시간(ms) — 흔한 OS 의 더블클릭 간격. */
export const DOUBLE_CLICK_MS = 500
/** 둘째 누름으로 보는 거리(px) — 첫 누름 자리에서 이만큼 안이면 같은 자리다(손 떨림). */
export const DOUBLE_CLICK_SLOP = 8

export interface ActionMenuItem {
  /** 목록 안에서 갈리는 이름. */
  key: string
  label: string
  /** 고르면 부른다. `to`가 있으면 쓰지 않는다. */
  onSelect?: () => void
  /** 링크 항목의 주소. */
  to?: string
  /** 할 수 없는 항목 — 목록에 남되 고를 수 없다(머리말). */
  disabled?: boolean
  /** 되돌리기 어려운 일(삭제) — 색만 바뀐다. */
  danger?: boolean
  /** 끈 항목이 왜 꺼졌는지. */
  description?: string
  /** 글자 앞의 아이콘 — 셸의 아이콘 표(`./icons.ts`)의 것. */
  icon?: LucideIcon
  /** 하나를 고르는 무리의 항목 — 참이 지금 고른 것이다. */
  checked?: boolean
  /** 트리의 깊이 — 글자 앞에 깊이만큼 들여 쓴다(머리 상태 전환기의 하위 상태). */
  depth?: number
  /** 켜고 끄는 항목 — 참이 켬이다. 골라도 메뉴가 닫히지 않는다. */
  toggled?: boolean
}

type Kind = 'action' | 'pick' | 'toggle'
const kindOf = (item: ActionMenuItem): Kind => (item.toggled !== undefined ? 'toggle' : item.checked !== undefined ? 'pick' : 'action')

export function ActionMenu(props: {
  /** 단추의 접근 이름. */
  label: string
  items: readonly ActionMenuItem[]
  /** 목록 위 머리(로그인한 사람의 이름). */
  heading?: string
  /** 단추의 아이콘. 기본은 `…`. */
  icon?: LucideIcon
  /** 열 때 부른다 — 항목을 그리기 전에(머리말). */
  onOpen?: () => void
  /** 열린 채 남는 조건 — 열린 동안 거짓이 되면 닫는다(머리말). 없으면 늘 참이다. */
  openWhile?: boolean
  /**
   * 단추가 지금 안 보인다 — 메뉴와 말풍선 없이 단추만 그린다. 줄 수백 개를 펼 때 부품을 줄마다 세우는 값이 크다. 거짓이 되면 단추가 새로
   * 서므로, 보이거나 포커스를 받기 **전에** 거짓으로 바꾼다. 그대로 눌려도 열린다.
   */
  resting?: boolean
  /** 단추에 보이는 글 — 지금 고른 값(머리 상태 전환기). 이름은 그대로 `label` 이다 — `label` 이 이 글을 품게 짓는다. */
  text?: string
  /** 단추를 끈다 — 열린 동안 참이 되면 닫는다. */
  disabled?: boolean
  /** 단추가 꺼진 까닭 — 주면 단추를 끄고 이 문장을 말풍선과 설명으로 낸다. */
  reason?: string
}): ReactElement {
  const [open, setOpen] = useState(false)
  const canvasDocument = useCanvasDocument()
  const boxRef = useRef<HTMLSpanElement>(null)
  /** 마지막으로 누른 항목의 자리 — 항목 밖을 눌렀거나 키보드로 고르면 `null` 이다. */
  const pressed = useRef<{ x: number; y: number } | null>(null)
  /** 켜고 끄는 항목을 방금 골랐다 — 부품은 Enter 로 고르면 닫으라고 하는데 그 한 번을 버린다. */
  const keep = useRef(false)

  const off = props.disabled === true || props.reason !== undefined
  const stale = open && (props.openWhile === false || off)
  useEffect(() => {
    if (stale) setOpen(false)
  })

  useEffect(() => {
    if (!open) return
    pressed.current = null
    const pointer = (event: PointerEvent): void => {
      const item = event.target instanceof Element ? event.target.closest('[role^="menuitem"]') : null
      pressed.current = item === null ? null : { x: event.clientX, y: event.clientY }
    }
    const key = (): void => {
      pressed.current = null
    }
    window.addEventListener('pointerdown', pointer, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', pointer, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [open])

  // 부품은 사라지는 움직임이 끝나야 포커스를 돌려준다 — 그 사이의 키가 `body` 로 가 편집기의 단축키가 된다. 닫힌 그 커밋에서 단추에 준다.
  // layout effect 로 하지 않는다 — 부품이 열린 동안 바깥에 건 `inert` 를 effect 의 정리에서 풀어, 그 앞에서 준 포커스는 버려진다.
  const wasOpen = useRef(false)
  useEffect(() => {
    if (wasOpen.current && !open) boxRef.current?.querySelector('button')?.focus({ preventScroll: true })
    wasOpen.current = open
  }, [open])

  function change(next: boolean): void {
    if (!next && keep.current) return
    if (next) props.onOpen?.()
    setOpen(next)
  }

  function choose(item: ActionMenuItem): void {
    if (item.toggled === undefined && pressed.current !== null)
      swallowFollowingClick(canvasDocument === null ? [document] : [document, canvasDocument], pressed.current)
    // 링크는 부품이 옮긴다 — 먼저 닫으면 누른 `<a>` 가 사라져 이동이 안 난다.
    if (item.toggled === undefined && item.to === undefined) {
      // 먼저 닫고 단추로 돌려준다 — 항목이 여는 것(이름 칸 · 고르개)이 «연 자리» 로 단추를 기억해야 닫을 때 돌아올 곳이 있다.
      flushSync(() => setOpen(false))
      boxRef.current?.querySelector('button')?.focus({ preventScroll: true })
    }
    if (item.toggled !== undefined) {
      keep.current = true
      setTimeout(() => (keep.current = false))
    }
    item.onSelect?.()
  }

  /** 목록 안의 Tab 은 닫고 단추에서 나간다 — Shift+Tab 은 단추에 선다. 부품은 Tab 을 목록 안에 가둔다. */
  function onMenuKey(event: KeyboardEvent): void {
    if (!keepMenuKeys(event, ownShortcuts()) || event.key !== 'Tab' || event.nativeEvent.isComposing) return
    flushSync(() => setOpen(false))
    boxRef.current?.querySelector('button')?.focus({ preventScroll: true })
    if (event.shiftKey) event.preventDefault()
  }
  /** 단추가 제 단축키를 받는 상자(메뉴 트리 · 코멘트 묶음) 안인가 — 목록은 `body` 에 서서 편집기의 판정이 그 상자를 못 본다. */
  function ownShortcuts(): boolean {
    return boxRef.current?.closest('[data-wb-own-shortcuts]') != null
  }
  function keepClipboard(event: ClipboardEvent): void {
    if (ownShortcuts() && (event.target as Element).closest('[role="menu"]') !== null) event.stopPropagation()
  }
  const isOpen = open && !stale
  /** 그릴 항목 — 닫힌 동안은 마지막으로 연 때의 것이다. 닫히는 움직임 동안 목록이 비지 않는다. */
  const shown = useRef<Pick<MenuBodyProps, 'items' | 'heading'>>(NEVER_OPENED)
  if (isOpen) shown.current = { items: props.items, heading: props.heading }
  const latest = useRef({ change, choose })
  latest.current = { change, choose }
  const [steady] = useState(() => ({
    change: (next: boolean) => latest.current.change(next),
    choose: (item: ActionMenuItem) => latest.current.choose(item),
  }))
  return (
    <span className="wb-menu" ref={boxRef} onKeyDown={onMenuKey} onCopy={keepClipboard} onCut={keepClipboard} onPaste={keepClipboard}>
      <MenuBody
        open={isOpen}
        resting={props.resting === true && !open}
        label={props.label}
        text={props.text}
        glyph={props.icon ?? ICONS.more}
        disabled={off}
        reason={props.reason}
        items={shown.current.items}
        heading={shown.current.heading}
        onOpenChange={steady.change}
        onChoose={steady.choose}
      />
    </span>
  )
}

const NEVER_OPENED: Pick<MenuBodyProps, 'items' | 'heading'> = { items: [], heading: undefined }

interface MenuBodyProps {
  open: boolean
  resting: boolean
  label: string
  text: string | undefined
  glyph: LucideIcon
  disabled: boolean
  reason: string | undefined
  items: readonly ActionMenuItem[]
  heading: string | undefined
  onOpenChange: (next: boolean) => void
  onChoose: (item: ActionMenuItem) => void
}

/** 메뉴와 그 단추 — 받은 값이 그대로면 다시 그리지 않는다(머리말). */
const MenuBody = memo(function MenuBody(props: MenuBodyProps): ReactElement {
  const Glyph = props.glyph
  const glyph = (
    <Icon>
      <Glyph strokeWidth={2} />
    </Icon>
  )
  const shared = {
    disabled: props.disabled,
    disabledMode: props.reason === undefined ? undefined : 'aria',
    'aria-description': props.reason,
  } as const
  if (props.resting) {
    return (
      <IconButton
        size="sm"
        label={props.label}
        tooltip={false}
        icon={glyph}
        aria-haspopup="menu"
        aria-expanded={false}
        onClick={() => props.onOpenChange(true)}
        {...shared}
      />
    )
  }
  return (
    <Menu
      isOpen={props.open}
      onOpenChange={props.onOpenChange}
      trigger={
        props.text === undefined ? (
          <IconButton size="sm" label={props.label} tooltip={props.reason ?? isolate(props.label)} icon={glyph} {...shared} />
        ) : (
          <Button
            size="sm"
            color="neutral"
            aria-label={props.label}
            title={props.label}
            startIcon={glyph}
            endIcon={<SystemIcon name="chevronDown" />}
            {...shared}
          >
            <span className="wb-menu-value">{props.text}</span>
          </Button>
        )
      }
    >
      {groups(props.items).map((group, at) => itemGroup(group, props.label, at === 0 ? props.heading : undefined, props.onChoose))}
    </Menu>
  )
})

/** 이어진 같은 갈래끼리 묶는다. */
function groups(items: readonly ActionMenuItem[]): ActionMenuItem[][] {
  const out: ActionMenuItem[][] = []
  for (const item of items) {
    const last = out.at(-1)
    if (last !== undefined && kindOf(last[0]!) === kindOf(item)) last.push(item)
    else out.push([item])
  }
  return out
}

function itemGroup(
  items: ActionMenuItem[],
  label: string,
  heading: string | undefined,
  choose: (item: ActionMenuItem) => void,
): ReactElement | ReactElement[] {
  const kind = kindOf(items[0]!)
  const nodes = items.map((item) => menuItem(item, choose))
  if (kind === 'action' && heading === undefined) return nodes
  return (
    <MenuSection
      key={`${kind}-${items[0]!.key}`}
      {...(heading === undefined ? { 'aria-label': label } : { label: heading })}
      {...(kind === 'action'
        ? {}
        : {
            selectionMode: kind === 'pick' ? ('single' as const) : ('multiple' as const),
            selectedKeys: items.filter((item) => item.toggled ?? item.checked).map((item) => item.key),
          })}
    >
      {nodes}
    </MenuSection>
  )
}

function menuItem(item: ActionMenuItem, choose: (item: ActionMenuItem) => void): ReactElement {
  const Glyph = item.toggled === undefined ? item.icon : undefined
  return (
    <MenuItem
      key={item.key}
      id={item.key}
      textValue={item.label}
      color={item.danger === true ? 'danger' : undefined}
      isDisabled={item.disabled}
      disabledReason={item.description}
      href={item.disabled === true ? undefined : item.to}
      icon={
        Glyph && (
          <Icon>
            <Glyph strokeWidth={2} />
          </Icon>
        )
      }
      onAction={() => choose(item)}
    >
      {item.depth === undefined || item.depth === 0 ? (
        item.label
      ) : (
        <span style={{ paddingInlineStart: item.depth * MENU_INDENT_PX }}>{item.label}</span>
      )}
    </MenuItem>
  )
}

/** 항목 들여쓰기 한 단의 폭(px). */
const MENU_INDENT_PX = 12

/**
 * 목록 안에서 난 키를 메뉴를 품은 상자(트리)의 키 처리로 안 올린다(머리말). 목록 안의 키였나를 돌려준다. 명령 키 조합(되돌리기 · 복제)은
 * 지나 보낸다 — 여기서 멈추면 창에 건 편집기 단축키에도 안 닿는다. `all` 이면 그것도 멈춘다 — 제 단축키를 받는 상자의 메뉴에서 친 Cmd+D 가
 * 캔버스의 고른 노드를 복제하면 안 된다.
 */
function keepMenuKeys(event: KeyboardEvent, all: boolean): boolean {
  if ((event.target as Element).closest('[role="menu"]') === null) return false
  if (all || (!event.ctrlKey && !event.metaKey)) event.stopPropagation()
  return true
}

/**
 * `targets` 에서 다음 `DOUBLE_CLICK_MS` 안에 `at`(호스트 창 좌표)에서 `DOUBLE_CLICK_SLOP` 안에 오는 클릭을 붙잡는 단계에서 막는다 — 둘째
 * 누름(`detail` ≥ 2)을 막으면 모두에서 걷는다. 시간이 지나면 걷는다. 다른 자리의 클릭은 막지도 걷지도 않는다. 창이 아니라
 * 문서에 건다 — 부품이 `click` 을 못 보면 스스로 누른다(`./ask-dialog.tsx` 의 `dropRepeat`).
 */
function swallowFollowingClick(targets: readonly EventTarget[], at: { x: number; y: number }): void {
  const swallow = (raw: Event): void => {
    const event = raw as globalThis.MouseEvent
    // 캔버스 iframe 문서의 좌표는 iframe 안의 것이다 — 그 상자만큼 옮겨 호스트 좌표로 견준다.
    const frame = event.view?.frameElement?.getBoundingClientRect()
    const x = event.clientX + (frame?.left ?? 0)
    const y = event.clientY + (frame?.top ?? 0)
    if (Math.hypot(x - at.x, y - at.y) > DOUBLE_CLICK_SLOP) return
    // 고른 그 누름의 `click` 은 고른 뒤에 온다 — 목록 안의 것이면 지나 보낸다.
    if (event.detail < 2 && (event.target as Element | null)?.closest?.('[role="menu"]')) return
    event.preventDefault()
    event.stopPropagation()
    if (event.detail > 1) release()
  }
  const release = (): void => {
    clearTimeout(timer)
    for (const target of targets) target.removeEventListener('click', swallow, true)
  }
  for (const target of targets) target.addEventListener('click', swallow, true)
  const timer = setTimeout(release, DOUBLE_CLICK_MS)
}

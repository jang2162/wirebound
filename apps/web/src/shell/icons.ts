/**
 * **셸의 아이콘 표** — 동작 하나에 lucide 아이콘 하나. 단추 · 메뉴 항목은 아이콘을 여기서만 받는다.
 *
 * ## 같은 동작은 어디서나 같은 아이콘이다
 *
 * 삭제는 트리 줄 «삭제» · 속성 목록 «N번째 지우기» · 상호작용 · 코멘트가 다 `remove`(휴지통)다. 자리마다 lucide 를 직접 고르면 같은
 * 동작이 자리마다 다른 그림이 되고, 그림으로 뜻을 읽는 사람에게는 다른 동작으로 보인다. 그래서 자리는 lucide 를 직접 들이지 않고 이
 * 표의 열쇠를 쓴다 — 아이콘을 바꿀 때 고칠 곳이 한 줄이다. 열쇠는 **그림이 아니라 동작**의 이름이다(`remove` 이지 `trash` 가 아니다).
 *
 * ## 이름은 아이콘이 나르지 않는다
 *
 * 아이콘은 늘 `aria-hidden` 이다. 글과 함께 서는 자리(메뉴 항목 · 주 단추)는 글이 이름이고, 아이콘만 남는 단추는 `aria-label` 과
 * `title` 이 그 자리의 글을 그대로 든다 — 접근 이름은 아이콘을 얹기 전의 글과 글자까지 같다. 꺼진 단추가 까닭을 말하면(머리 «보기») `title` 은
 * 그 까닭이고 `aria-description` 도 같은 글이다 — 이름은 그대로다(`shell/action-menu.tsx` 머리말 «꺼진 단추의 까닭»). 둘 다 `test/shell/icon-census.test.tsx` 가
 * 센다(아이콘만 남은 단추의 이름 · `title`, 행동 메뉴 항목의 아이콘).
 *
 * ## 크기 · 선 굵기 · 색은 자리가 정한다
 *
 * 표는 그림만 고른다. 크기는 그 자리의 꼴이 정하고(메뉴 항목 14 — `shell/action-menu.tsx` 머리말 «항목의 아이콘» · 촘촘한 단추 14 ·
 * 머리 · 하단 바 · 대화 상자 머리의 단추 16), 선 굵기는 2(가져오기 상자 파일 칸의 24px 그림만 1.75), 색은 글자색(`currentColor` —
 * lucide 의 기본값)이라 끈 단추 · 위험 단추의 색을 그대로 받는다.
 *
 * **lucide 를 들이는 곳은 이 파일 하나다**(`ActionMenuItem.icon` 의 타입 `LucideIcon` 만 빼고) — 자리마다 직접 들이면 위 «같은 동작은
 * 어디서나 같은 아이콘»이 지켜지는지 이 표만 봐서는 모른다. `test/shell/icon-census.test.tsx` 가 센다.
 */
import { Icon } from '@develma/ui'
import {
  AppWindow,
  AppWindowMac,
  ArrowDown,
  ArrowUpRight,
  ArrowUp,
  Blocks,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleCheck,
  CircleUser,
  CircleX,
  Copy,
  CopyPlus,
  Crown,
  Download,
  Eye,
  Ellipsis,
  FileDown,
  FilePlus,
  FileUp,
  FolderInput,
  FolderOpen,
  FolderCog,
  FolderPlus,
  GripVertical,
  History,
  KeyRound,
  LayoutGrid,
  Link,
  Layers,
  Link2,
  Link2Off,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  LogOut,
  Menu,
  MessageSquarePlus,
  MousePointerClick,
  MoveHorizontal,
  PanelLeft,
  PanelRight,
  PackagePlus,
  Palette,
  Pencil,
  ScrollText,
  ShieldMinus,
  ShieldPlus,
  PackageOpen,
  Plus,
  Redo2,
  Replace,
  Settings,
  PanelsTopLeft,
  Square,
  SquareCheck,
  SquareDashed,
  TableCellsSplit,
  TableRowsSplit,
  Tags,
  Trash2,
  TriangleAlert,
  Undo2,
  Unlink,
  Upload,
  UserCheck,
  UserCog,
  UserPlus,
  UserX,
  Users,
  X,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react'
import { createElement, type ReactElement } from 'react'

export const ICONS = {
  /** 무엇을 더한다 — 트리 줄 · 뿌리의 `+`, 컴포넌트 카드의 «넣기», 목록 · 상호작용의 «추가». */
  add: Plus,
  /** 행동 메뉴를 연다 — 트리 줄 · 머리의 `…`. */
  more: Ellipsis,
  /** 지운다 — 메뉴의 «삭제» · 속성 목록의 «N번째 지우기» · 상호작용 · 코멘트의 지우기. */
  remove: Trash2,
  /** 통지 · 대화 상자를 닫는다. */
  close: X,
  /** 끌어 옮긴다 — 캔버스 손잡이. */
  drag: GripVertical,
  undo: Undo2,
  redo: Redo2,
  zoomOut: ZoomOut,
  zoomIn: ZoomIn,
  /** 캔버스 폭에 맞춘다(«화면 맞춤» — 폭 기준). */
  fitWidth: MoveHorizontal,
  /** 좌측(메뉴 · 구조 트리)을 접고 편다 — 머리 왼쪽 끝의 토글(`shell/panel-fold.tsx`). */
  foldSide: PanelLeft,
  /** 우측 패널을 접고 편다 — 머리 오른쪽 끝(`…` 앞)의 토글. */
  foldPanel: PanelRight,
  /** 접힌 것을 편다 · 편 것을 접는다 — 펼침 단추의 머리. */
  expand: ChevronRight,
  collapse: ChevronDown,
  /** 트리의 줄을 모두 접는다 · 모두 편다 — 트리 머리. */
  collapseAll: ChevronsDownUp,
  expandAll: ChevronsUpDown,
  /** 이름 · 글을 고친다 — «이름 변경» · 코멘트 «수정». */
  rename: Pencil,
  moveUp: ArrowUp,
  moveDown: ArrowDown,
  indent: ListIndentIncrease,
  outdent: ListIndentDecrease,
  /** 다른 부모 밑으로 옮긴다 — 페이지의 «옮기기». */
  reparent: FolderInput,
  /** 메뉴를 만든다 — «하위 메뉴» · «최상위 메뉴 추가». */
  addMenu: FolderPlus,
  addPage: FilePlus,
  /** 팝업 페이지를 만든다 — 메뉴 줄 `+` 의 «팝업 페이지 추가». */
  addPopup: AppWindow,
  /** 팝업 페이지 줄의 표지 — 메뉴 트리 · 페이지 정보의 «종류»(이름은 « — 팝업»). */
  popupPage: AppWindowMac,
  /** 입력 조각의 종류를 바꾼다 — 구조 트리 줄 `…` 의 «종류 바꾸기…»(`panels/change-kind-dialog.tsx`). */
  changeKind: Replace,
  /** 되풀이 행에서 한 행을 떼어 낸다 — 그리드 행 줄 `…` 의 «한 행 떼어 내기»(`edit/grid-row-actions.ts`). */
  splitRow: TableRowsSplit,
  /** 칸 없는 행에 열마다 칸을 짓는다 — 그리드 행 줄 `…` 의 «열 틀로 칸 짓기»(`edit/grid-row-actions.ts`). */
  buildCells: TableCellsSplit,
  /** 고른 노드를 모듈로 남긴다 — 구조 트리 줄 `…` 의 «모듈로 저장…»(`panels/save-module-dialog.tsx`). */
  saveModule: PackagePlus,
  /** 모듈을 다른 묶음에 사본으로 남긴다 — «모듈» 탭 카드의 «프로젝트 모듈로 복사» · «개인 모듈로 복사»(`palette/module-tab.tsx`). */
  copyModule: CopyPlus,
  importJson: FileUp,
  exportJson: FileDown,
  account: CircleUser,
  projectSettings: Settings,
  /** 공통코드 화면(`routes/codes.tsx`) — 에디터 머리 메뉴 · 프로젝트 카드 메뉴의 입구. */
  codes: Tags,
  /** 속성 패널의 공통코드 묶기 · 풀기(`panels/code-binding.tsx`). */
  bindCode: Link,
  unbindCode: Unlink,
  themes: Palette,
  snapshots: History,
  exportProject: Download,
  logout: LogOut,
  /** 하단 컴포넌트 판을 연다 · 닫는다. */
  palette: Blocks,
  /** 코멘트를 단다. */
  comment: MessageSquarePlus,
  /** 번호를 문서 순서로 다시 매긴다. */
  renumber: ListOrdered,
  /** 캔버스의 배치 선(Flex · Grid 의 경계와 방향)을 켜고 끈다 — 머리. */
  layoutGuides: SquareDashed,
  /** 캔버스의 레이아웃 영역(GNB · LNB …)을 켜고 끄는 «보기» 메뉴 — 머리(`shell/view-menu.tsx`). */
  viewRegions: PanelsTopLeft,
  /** 켜고 끄는 항목의 지금 값 — 켬 · 끔(`ActionMenuItem.toggled` — «보기» 메뉴의 영역 항목). 그림이 상태를 보이고 이름은 `aria-checked` 가 든다. */
  toggledOn: SquareCheck,
  toggledOff: Square,
  /** 동작이 아니라 결과의 표지 — 읽은 것 · 들어간 것(성공) · 실패 · 경고(페이지 가져오기 상자). */
  succeeded: CircleCheck,
  failed: CircleX,
  warning: TriangleAlert,
  /** 화면 상태를 고른다 — 머리 상태 전환기(`shell/view-state-switcher.tsx`). */
  viewStates: Layers,
  /** 빈 캔버스 안내(`routes/editor.tsx` 의 `EmptyCanvas`) — 트리에서 페이지를 누르라는 그림. */
  pickPage: MousePointerClick,
  /** 프로젝트 목록 카드의 «열기» — 에디터로 들어간다(`routes/project-list.tsx`). */
  openProject: ArrowUpRight,
  /** 빈 프로젝트 목록의 그림(`routes/project-list.tsx`). */
  noProjects: FolderOpen,
  /** 프로젝트 설정의 «멤버» 탭(`routes/settings.tsx`). */
  members: Users,
  /** 테마 관리 «테마 패키지 올리기»(`routes/admin-themes.tsx`). */
  uploadTheme: Upload,
  /** 테마 관리 «스타터 템플릿 받기». */
  themeTemplate: PackageOpen,
  /** 테마 관리 판 줄의 «미리보기». */
  preview: Eye,
  /** 작업 공간 사이드바(`shell/workspace-layout.tsx`)의 칸 — 프로젝트 목록 · 관리자의 사용자 · 초대 링크 · 프로젝트 · 기록. 계정 · 테마는 위의
   * `account` · `themes` 를 그대로 쓴다(같은 곳으로 가는 같은 동작이다). */
  navProjects: LayoutGrid,
  navUsers: UserCog,
  navInvites: Link2,
  navAdminProjects: FolderCog,
  navAudit: ScrollText,
  /** 좁은 창에서 사이드바의 칸 목록을 펴고 접는다. */
  navMenu: Menu,
  /** 관리자 화면(`admin/*`)의 동작 — 초대 링크를 만든다 · 링크를 복사한다(`admin/link-reveal.tsx`) · 초대 링크를 거둔다. */
  createInvite: UserPlus,
  copyLink: Copy,
  revokeInvite: Link2Off,
  /** 사용자 줄 «…» — 재설정 링크 · 관리자 지정 · 해제 · 비활성화 · 다시 활성화. */
  resetLink: KeyRound,
  grantAdmin: ShieldPlus,
  revokeAdmin: ShieldMinus,
  deactivateUser: UserX,
  activateUser: UserCheck,
  /** 프로젝트 줄 «…» 의 «owner 넘기기». */
  transferOwner: Crown,
} as const satisfies Record<string, LucideIcon>

export type IconName = keyof typeof ICONS

/**
 * 표의 아이콘 하나를 그린다 — `aria-hidden` · 선 2 · 글자색(머리말 «이름은 아이콘이 나르지 않는다» · «크기 · 선 굵기 · 색은 자리가 정한다»).
 * `size` 는 그 자리의 꼴이다.
 */
export function shellIcon(name: IconName, size: number, className = 'wb-shell-icon'): ReactElement {
  return createElement(ICONS[name], { className, size, strokeWidth: 2, 'aria-hidden': 'true' })
}

/** 같은 표의 그림을 `ui` 부품의 아이콘 자리에 준다. 크기는 그 부품이 정한다. */
export function uiIcon(name: IconName): ReactElement {
  return createElement(Icon, { children: createElement(ICONS[name], { strokeWidth: 2 }) })
}

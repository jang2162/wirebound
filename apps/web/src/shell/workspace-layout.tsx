/**
 * **에디터 밖 화면의 뼈대** — 왼쪽 사이드바 + 내용 칸(설계 `docs/superpowers/specs/2026-10-31-workspace-admin-design.md` 「뼈대」). 프로젝트 목록 ·
 * 프로젝트 설정 · 계정 설정 · 관리자 화면이 이것 안에 선다. 로그인 · 초대 가입 · 재설정 화면과 에디터 셸은 밖이다(`app.tsx` 의 라우트 표).
 *
 * - **사이드바**: 머리의 로고(`shell/brand-link.tsx` — 프로젝트 목록으로), 칸 목록(`shell/workspace-nav.ts` 의 `MAIN_NAV`), 관리자면 «관리자»
 *   묶음(`ADMIN_NAV`), 맨 밑에 로그인한 사람 이름과 «로그아웃»(`session/session-menu.tsx` 의 `useLogout` — 에디터 `…` 와 같은 흐름. 기다릴
 *   편집이 없는 화면들이라 `settle` 을 안 넘긴다). 관리자 묶음은 빼지 끄지 않는다 — 판정 값은 세션 사용자의 `isInstanceAdmin`(로그인 · 초대 가입 응답 ·
 *   `/me` · 다른 탭의 로그인 소식이 싣는다). 권한의 진실은 서버다.
 * - **지금 화면의 칸**은 `aria-current="page"` 를 갖는다(프로젝트 목록 `/` 는 그 밑 주소에서 안 선다 — `isHere`).
 * - **내용 칸**: 머리(빵부스러기 · `<h1>` · 오른쪽 `actions`), 그 밑에 세션 통지(전환 · 로그아웃 실패 — `SessionAlerts`), 그 밑에 화면의 몸.
 *   폭 제한이 없다 — 좌우 여백만 둔다.
 *
 * # 좁은 창 — 위 줄로 접는다
 *
 * 창이 좁으면(< 720px · `pages.css` 의 «좁은 창») 사이드바가 위 줄(로고 · «메뉴» 단추)로 접히고 칸 목록 · 사람 줄은 «메뉴» 를
 * 눌러야 펴진다(`aria-expanded`). 넓은 창에서는 «메뉴» 단추가 없고 목록이 늘 보인다 — 접힘은 CSS 가 목록 자신의 `data-folded` 로 가른다. **주소(`pathname`)가 바뀌면 접는다** — 화면이 갈려도 같은 꼴의 부모(관리자 칸 넷의
 * `admin/admin-screen.tsx`)면 React 가 이 뼈대를 재조정으로 이어 가 펴 둔 상태가 남는다. 질의(`?q=`)만 바뀌는 것은 안 접는다 — 목록의 검색 칸에
 * 칠 때마다 접히면 안 된다(`location.key` 로 보면 `replace` 도 새 키라 그렇게 된다). [Chrome] `build-test/rv-ws-workspace.test.ts` «R-4a».
 *
 * 펴서 위 줄 밑에 쌓는 꼴을 고른 까닭: 서랍(겹쳐 띄움)은 포커스 가두기 · 바깥 누름 닫기 · Escape 를 따로 지어야 하고, 접지 않고 늘 쌓으면 390px 에서
 * 칸 아홉(관리자)이 화면 반을 먹는다. 펴는 꼴은 흐름 안이라 Tab 차례가 문서 차례 그대로다.
 */
import { useId, useState, type ReactElement, type ReactNode } from 'react'
import {
  Breadcrumb,
  BreadcrumbItem,
  Button,
  Heading,
  Sidebar,
  SidebarFooter,
  SidebarHeader,
  SidebarItem,
  SidebarNav,
  SidebarSection,
  Text,
} from '@develma/ui'
import { useLocation } from 'react-router'
import { useSessionUser } from '../session/session-context'
import { SessionAlerts, useLogout } from '../session/session-menu'
import { BrandLink } from './brand-link'
import { uiIcon } from './icons'
import { ADMIN_NAV, MAIN_NAV, type WorkspaceNavItem } from './workspace-nav'

export function WorkspaceLayout(props: {
  /** `<h1>` 글자. */
  title: string
  /** 제목 곁의 흐린 한 마디(프로젝트 목록의 수 — `routes/project-list.tsx`). `<h1>` 밖이라 제목의 이름에 안 든다. */
  titleNote?: ReactNode
  /** 제목 위 빵부스러기 — 마지막 칸(지금 화면)은 넣지 않는다, 제목이 그 자리다. */
  crumbs?: { label: string; to: string }[]
  /** 머리 오른쪽 — 화면의 주 동작(«에디터 열기» 등). */
  actions?: ReactNode
  children: ReactNode
}): ReactElement {
  const user = useSessionUser()
  const admin = user?.isInstanceAdmin === true
  const { logout, busy: loggingOut, failure: logoutFailure } = useLogout()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const [openedAt, setOpenedAt] = useState(pathname)
  // 렌더 중에 고친다 — 이펙트로 고치면 새 화면이 펴진 채 한 번 그려진다.
  if (openedAt !== pathname) {
    setOpenedAt(pathname)
    setOpen(false)
  }
  const listId = useId()

  return (
    <div className="wb-page ui-root" data-wb-scroller="">
      <aside className="wb-page-side">
        <Sidebar className="wb-page-sidebar">
          <SidebarHeader className="wb-page-sidebar-head">
            <BrandLink />
            <Button
              className="wb-page-menu"
              size="sm"
              color="neutral"
              startIcon={uiIcon('navMenu')}
              aria-expanded={open}
              aria-controls={listId}
              onClick={() => setOpen((was) => !was)}
            >
              메뉴
            </Button>
          </SidebarHeader>
          <div className="wb-page-links" id={listId} data-folded={open ? 'false' : 'true'}>
            <SidebarNav aria-label="작업 공간" className="wb-page-nav">
              <NavItems items={MAIN_NAV} pathname={pathname} />
            </SidebarNav>
            {admin && (
              <SidebarNav aria-label="관리자" className="wb-page-nav">
                <SidebarSection title="관리자">
                  <NavItems items={ADMIN_NAV} pathname={pathname} />
                </SidebarSection>
              </SidebarNav>
            )}
            <SidebarFooter className="wb-page-user">
              <Text weight="semibold" data-wb-user-name="" className="wb-page-user-name">
                {user?.name ?? ''}
              </Text>
              <Button size="sm" color="neutral" buttonStyle="plain" startIcon={uiIcon('logout')} onClick={logout} disabled={loggingOut}>
                로그아웃
              </Button>
            </SidebarFooter>
          </div>
        </Sidebar>
      </aside>
      <main className="wb-page-main">
        <header className="wb-page-head">
          <div className="wb-page-heading">
            {props.crumbs !== undefined && props.crumbs.length > 0 && (
              <Breadcrumb aria-label="상위 화면">
                {props.crumbs.map((crumb) => (
                  <BreadcrumbItem key={crumb.to} href={crumb.to}>
                    {crumb.label}
                  </BreadcrumbItem>
                ))}
              </Breadcrumb>
            )}
            <div className="wb-page-title">
              <Heading level={1} size="md">
                {props.title}
              </Heading>
              {props.titleNote}
            </div>
          </div>
          {props.actions !== undefined && <div className="wb-page-actions">{props.actions}</div>}
        </header>
        <SessionAlerts failure={logoutFailure} />
        {props.children}
      </main>
    </div>
  )
}

function NavItems(props: { items: readonly WorkspaceNavItem[]; pathname: string }): ReactElement {
  return (
    <>
      {props.items.map((item) => (
        <SidebarItem key={item.to} href={item.to} icon={uiIcon(item.icon)} isActive={isHere(item.to, props.pathname)}>
          {item.label}
        </SidebarItem>
      ))}
    </>
  )
}

/** 지금 화면의 칸인가. 프로젝트 목록(`/`)은 그 주소에서만, 나머지는 그 밑 주소에서도 선다. */
function isHere(to: string, pathname: string): boolean {
  return pathname === to || (to !== '/' && pathname.startsWith(`${to}/`))
}

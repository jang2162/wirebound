/**
 * **로고 — 프로젝트 목록으로 가는 링크**(spec `docs/superpowers/specs/2026-09-30-editor-shell-design.md` 「셸의 머리」). 에디터 머리의 왼쪽 끝이고
 * 셸 밖 화면(설정 · 계정)의 머리도 같은 것을 쓴다.
 *
 * **접근 이름은 «wirebound 프로젝트 목록»이다** — 보이는 글자(서비스 이름)와 갈 곳을 함께 말한다. 글자 «wirebound»만으로는 어디로 가는지
 * 모른다(링크의 글자가 목적지를 말해야 한다는 계약 — 제목을 링크로 만들지 않는 것과 같은 근거: `routes/editor.tsx` 머리). `aria-label` 이
 * 이름을 덮고, 마크는 `aria-hidden` 이라 서비스 이름을 두 번 읽지 않는다.
 *
 * **`<Link>`다** — 주소가 있는 이동이라 새 탭으로 열 수 있어야 한다.
 *
 * **마크는 작은 크기 전용이다**(24px 아래 — 원본 `brand/mark-small-current.svg`, 모양이 같은지는 `test/shell/brand.test.tsx`). 안쪽은 칠하지
 * 않고 `mask` 로 뚫어 바탕이 비친다. 색은 로고의 기본색이다(`editor.css` 의 `.wb-shell-brand-mark`) — 셸의 강조색을 따르지 않는다.
 *
 * **`compact` 면 아이콘만 그린다** — 에디터 머리가 좁은 창에서 접힌 단계(`shell/head-fold.ts` 의 `short` · `folded`)다. 이름은 `aria-label` 이
 * 들고 있어 글자를 빼도 접근 이름이 그대로다.
 */
import { useId, type ReactElement } from 'react'
import { Link } from 'react-router'

export function BrandLink(props: { compact?: boolean } = {}): ReactElement {
  // 마스크 이름은 문서에서 하나여야 한다 — 로고가 한 화면에 둘 서도 서로의 마스크를 가리키지 않는다.
  const cut = useId()
  return (
    <Link className="wb-shell-brand" to="/" aria-label="wirebound 프로젝트 목록">
      <svg className="wb-shell-brand-mark" viewBox="0 0 64 64" width="18" height="18" aria-hidden="true" focusable="false">
        <defs>
          <mask id={cut} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
            <g fill="none" stroke="#fff" strokeWidth="5" strokeDasharray="9 4">
              <path d="M21 13H43" />
              <path d="M51 21V43" />
              <path d="M43 51H21" />
              <path d="M13 43V21" />
            </g>
            <rect x="23" y="23" width="18" height="18" rx="4" fill="#fff" />
            <g fill="#000" stroke="#fff" strokeWidth="5">
              <rect x="6" y="6" width="13" height="13" rx="2" />
              <rect x="45" y="6" width="13" height="13" rx="2" />
              <rect x="6" y="45" width="13" height="13" rx="2" />
              <rect x="45" y="45" width="13" height="13" rx="2" />
            </g>
          </mask>
        </defs>
        <rect width="64" height="64" fill="currentColor" mask={`url(#${cut})`} />
      </svg>
      {props.compact !== true && <span className="wb-shell-brand-name">wirebound</span>}
    </Link>
  )
}

/**
 * **계정 설정** — `/account`. 셸 밖 라우트다(`routes/settings.tsx` 와 같은 자리): 프로젝트가 아니라 로그인한 사람의 것을 다룬다.
 *
 * 절은 셋이다 — **내 정보**(이름 · 이메일 — 읽기만 · 세션 문맥의 `me` 값), **비밀번호 바꾸기**(`account/password-section.tsx`),
 * **API 토큰**(`account/tokens-section.tsx`). 옛 주소 `/tokens` 는 여기로 넘어온다(`app.tsx`). 뼈대(`shell/workspace-layout.tsx`) 안에 서고, 몸은
 * 절(카드)의 꼴은 설정 페이지와 같다(`shell/page-parts.tsx` 의 `PageSection`).
 */
import type { ReactElement } from 'react'
import { DescriptionItem, DescriptionList } from '@develma/ui'
import { PasswordSection } from '../account/password-section'
import { TokensSection } from '../account/tokens-section'
import { useSessionUser } from '../session/session-context'
import { PageSection } from '../shell/page-parts'
import { WorkspaceLayout } from '../shell/workspace-layout'

export function AccountRoute(): ReactElement {
  return (
    <WorkspaceLayout title="계정 설정">
      <div className="wb-page-stack">
        <ProfileSection />
        <PasswordSection />
        <TokensSection />
      </div>
    </WorkspaceLayout>
  )
}

/** 내 정보 — 문지기(`routes/require-auth.tsx`)를 지난 화면이라 세션 사용자가 있다. 없으면(그 사이 세션이 바뀌는 중) 칸을 비운다. */
function ProfileSection(): ReactElement {
  const user = useSessionUser()
  return (
    <PageSection title="내 정보">
      <DescriptionList>
        <DescriptionItem term="이름">{user?.name ?? ''}</DescriptionItem>
        <DescriptionItem term="이메일">{user?.email ?? ''}</DescriptionItem>
      </DescriptionList>
    </PageSection>
  )
}

/**
 * **로그인 전 화면의 제목** — 로고 마크와 제품 이름(`routes/login.tsx` · `invite.tsx` · `reset.tsx`).
 *
 * 마크는 장식이다(`alt=""`) — 이름은 곁의 글자가 들고, 제목의 접근 이름은 «wirebound» 하나다. 크기는 28px 이라 큰 마크(`brand/mark.svg`)를 쓴다 —
 * 24px 아래에서는 작은 크기 전용 마크다(`shell/brand-link.tsx`).
 */
import type { ReactElement } from 'react'
import { Heading } from '@develma/ui'
import mark from '../brand/mark.svg'

export function BrandTitle(): ReactElement {
  return (
    <Heading level={1} size="md" className="wb-gate-title">
      <img src={mark} width={28} height={28} alt="" />
      wirebound
    </Heading>
  )
}

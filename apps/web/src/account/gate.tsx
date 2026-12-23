/**
 * 로그인 전 화면(로그인 · 초대 가입 · 재설정)의 틀 — 창 가운데의 카드 하나와 제목.
 */
import type { ReactElement, ReactNode } from 'react'
import { Alert, Card, CardBody } from '@develma/ui'
import { BrandTitle } from '../shell/brand-title'

export function Gate(props: { children: ReactNode }): ReactElement {
  return (
    <main className="wb-gate ui-root">
      <Card className="wb-gate-card">
        <CardBody className="wb-page-stack">
          <BrandTitle />
          {props.children}
        </CardBody>
      </Card>
    </main>
  )
}

/** 폼 전체의 실패 — 어느 칸의 것인지 모르는 문장이라 폼 밑에 선다. */
export function GateFailure(props: { message: string | null }): ReactElement | null {
  if (props.message === null) return null
  return (
    <Alert color="danger" live="assertive">
      {props.message}
    </Alert>
  )
}

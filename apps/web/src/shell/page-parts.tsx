/**
 * 편집기 밖 화면이 함께 쓰는 조각 — `@develma/ui` 부품의 조립이다. 모양은 부품이 정하고, 여기는 역할과 문구의 규칙만 갖는다.
 */
import { useId, type ReactElement, type ReactNode } from 'react'
import { Alert, Button, Card, CardBody, Heading, Spinner, Text } from '@develma/ui'

/** 읽는 중. 낭독기에도 전해진다. */
export function Loading(props: { children?: ReactNode }): ReactElement {
  return (
    <Text as="p" color="muted" role="status" className="wb-page-loading">
      <Spinner decorative size="control" />
      {props.children ?? '불러오는 중'}
    </Text>
  )
}

/** 화면을 못 불러왔다. 다시 읽을 길이 있으면 `onRetry` 를 준다. */
export function LoadFailed(props: { children: ReactNode; onRetry?: () => void }): ReactElement {
  return (
    <Alert
      color="danger"
      action={props.onRetry === undefined ? undefined : <Button size="sm" color="neutral" label="다시 시도" onClick={props.onRetry} />}
    >
      {/* 알리는 것은 문장만이다 — 상자째 알리면 단추 이름까지 읽는다. */}
      <span role="alert">{props.children}</span>
    </Alert>
  )
}

/** 제목이 이름인 구역 하나. */
export function PageSection(props: { title: string; titleHidden?: boolean; children: ReactNode }): ReactElement {
  const heading = useId()
  return (
    <section aria-labelledby={heading}>
      <Card>
        <CardBody className="wb-page-stack">
          <Heading level={2} size="title" id={heading} className={props.titleHidden ? 'wb-sr' : undefined}>
            {props.title}
          </Heading>
          {props.children}
        </CardBody>
      </Card>
    </section>
  )
}

/**
 * `Field` 의 오류 — 화면의 한 문장이 이 칸의 것이면 칸 밑에 낸다. `Field` 의 오류 글은 스스로 알리지 않으므로 `role="alert"` 를 안에 둔다.
 */
export function fieldError(shown: string | null, mine: string): { isInvalid: boolean; errorMessage?: ReactNode } {
  return shown === mine ? { isInvalid: true, errorMessage: <span role="alert">{mine}</span> } : { isInvalid: false }
}

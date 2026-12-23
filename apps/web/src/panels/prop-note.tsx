/** 속성 칸 밑의 작은 글 — 안내(`PropNote`)와 막힌 까닭(`PropWhy`). */
import type { ReactElement, ReactNode } from 'react'
import { Text } from '@develma/ui'

export function PropNote(props: { children: ReactNode; id?: string }): ReactElement {
  return (
    <Text as="p" size="sm" color="muted" data-wb-note="" {...(props.id === undefined ? {} : { id: props.id })}>
      {props.children}
    </Text>
  )
}

export function PropWhy(props: {
  children: ReactNode
  /** 방금 한 일의 답이면 곧바로 읽힌다. */
  live?: boolean
}): ReactElement {
  return (
    <Text as="p" size="sm" color="danger" data-wb-why="" {...(props.live === true ? { role: 'alert' } : {})}>
      {props.children}
    </Text>
  )
}

/** 고른 것이 없거나 고칠 것이 없을 때 패널 몸에 서는 한 문장. */
export function PanelNotice(props: { children: ReactNode; live?: boolean }): ReactElement {
  return (
    <Text as="p" color="muted" {...(props.live === true ? { role: 'status' } : {})}>
      {props.children}
    </Text>
  )
}

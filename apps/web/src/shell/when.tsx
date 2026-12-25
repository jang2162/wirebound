/**
 * 화면의 날짜와 시각 — 앱 전체가 `YYYY-MM-DD HH:mm`(브라우저 시간대) 하나로 적는다. 서버는 UTC ISO 문자열을 준다. 읽지 못한 값은 그대로 보인다.
 */
import type { ReactElement } from 'react'

const pad = (value: number): string => String(value).padStart(2, '0')

function parts(iso: string): readonly [string, string] | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return [`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`, `${pad(date.getHours())}:${pad(date.getMinutes())}`]
}

/** 문장 안에 잇는 글. */
export function formatWhen(iso: string): string {
  return parts(iso)?.join(' ') ?? iso
}

/**
 * 표의 칸. **날짜와 시각은 각각 끊지 않는다** — 좁은 칸에서도 꺾이는 자리는 둘 사이 하나뿐이다
 * («2026-11-01» 의 붙임표 뒤에서 Chrome 이 끊는다 — `docs/guides/testing-browser.md` «표 칸의 글은 넘침과 함께 꺾인 줄 수로 잰다»).
 */
export function When(props: { iso: string }): ReactElement {
  const when = parts(props.iso)
  if (when === null) return <>{props.iso}</>
  return (
    <time dateTime={props.iso}>
      <span className="wb-nowrap">{when[0]}</span> <span className="wb-nowrap">{when[1]}</span>
    </time>
  )
}

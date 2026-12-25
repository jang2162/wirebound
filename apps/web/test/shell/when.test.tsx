/** 날짜와 시각의 꼴(`src/shell/when.tsx`) — 문장에 잇는 글과 표의 칸이 같은 글이고, 화면이 다른 꼴을 따로 만들지 않는다. */
import { render } from '@testing-library/react'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatWhen, When } from '../../src/shell/when'

const LOCAL = new Date(2026, 7, 2, 9, 5).toISOString()

describe('날짜와 시각', () => {
  it('문장의 글과 표의 칸이 같다 — YYYY-MM-DD HH:mm', () => {
    expect(formatWhen(LOCAL)).toBe('2026-08-02 09:05')
    expect(render(<When iso={LOCAL} />).container.textContent).toBe('2026-08-02 09:05')
  })

  it('읽지 못한 값은 그대로 보인다', () => {
    expect(formatWhen('모름')).toBe('모름')
    expect(render(<When iso="모름" />).container.textContent).toBe('모름')
  })

  it('다른 날짜 꼴을 만드는 소스가 없다', () => {
    const src = join(process.cwd(), 'apps/web/src/')
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name))
    expect(files.length).toBeGreaterThan(100)
    expect(files.filter((name) => /DateTimeFormat|toLocale(Date|Time)String/.test(readFileSync(src + name, 'utf8')))).toEqual([])
  })
})

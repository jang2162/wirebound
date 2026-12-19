/**
 * **셸 팔레트의 대비가 WCAG 문턱을 넘는가** — 글자 4.5:1 · 테두리와 초점 3:1. 토큰 값을 `shell.css` 에서 읽어 셈한다.
 *
 * 못 재는 것: 규칙이 어느 바탕 위에 실제로 서는지(아래 짝 표는 손으로 고른다) · `opacity` 로 흐린 글.
 */
import { describe, expect, it } from 'vitest'
import shellCss from '../src/shell.css?raw'

const token = (name: string): string => {
  const value = new RegExp(`--wb-shell-${name}: (#[0-9a-f]{6});`).exec(shellCss)?.[1]
  if (value === undefined) throw new Error(`--wb-shell-${name} 이 여섯 자리 색이 아니다`)
  return value
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}

const WHITE = '#ffffff'

describe('셸 팔레트의 대비', () => {
  it('셈이 맞다 — 검정과 흰색은 21:1', () => {
    expect(contrast('#000000', WHITE)).toBeCloseTo(21, 5)
  })

  it.each([
    ['accent-ink', WHITE],
    ['accent-ink', 'chrome'],
    ['accent-ink', 'accent-soft'],
    [WHITE, 'accent'],
    [WHITE, 'accent-hover'],
    [WHITE, 'accent-press'],
    [WHITE, 'comment'],
    ['muted', WHITE],
    ['muted', 'chrome'],
    ['muted', 'accent-soft'],
    ['ink', 'accent-soft'],
  ])('글자 %s / 바탕 %s — 4.5:1 이상', (text, ground) => {
    const of = (name: string) => (name === WHITE ? WHITE : token(name))
    expect(contrast(of(text), of(ground))).toBeGreaterThanOrEqual(4.5)
  })

  it.each([WHITE, 'chrome', 'accent-soft', 'line'])('초점 · 선택 테두리 accent / 바탕 %s — 3:1 이상', (ground) => {
    expect(contrast(token('accent'), ground === WHITE ? WHITE : token(ground))).toBeGreaterThanOrEqual(3)
  })

  /** 글자로 쓰면 셸 바탕에서 4.5:1 에 못 미치는 기본색이 글자 자리에 다시 들어오는 것을 막는다. */
  it('글자색에는 accent 가 아니라 accent-ink 를 쓴다', () => {
    expect(shellCss.match(/^\s+color: var\(--wb-shell-accent\);/gm) ?? []).toEqual([])
    expect((shellCss.match(/^\s+color: var\(--wb-shell-accent-ink\);/gm) ?? []).length).toBeGreaterThan(20)
  })
})

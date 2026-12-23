/**
 * **앱이 바꾼 색(`src/brand.css`)의 대비가 WCAG 문턱을 넘는가** — 글자 4.5:1 · 테두리와 초점 3:1. 값을 그 파일에서 읽어 셈한다.
 *
 * 못 재는 것: 규칙이 어느 바탕 위에 실제로 서는지(아래 짝 표는 손으로 고른다) · `opacity` 로 흐린 글.
 */
import { describe, expect, it } from 'vitest'
import brandCss from '../src/brand.css?raw'
import shellCss from '../src/editor.css?raw'

const token = (name: string): string => {
  const value = new RegExp(`--ui-${name}: (#[0-9a-f]{6});`).exec(brandCss)?.[1]
  if (value === undefined) throw new Error(`--ui-${name} 이 여섯 자리 색이 아니다`)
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

describe('앱 색의 대비', () => {
  it('셈이 맞다 — 검정과 흰색은 21:1', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
  })

  it.each([
    ['on-accent', 'accent'],
    ['on-accent', 'accent-hover'],
    ['on-accent', 'accent-press'],
    ['on-danger', 'danger-fill'],
    ['accent-text', 'card'],
    ['accent-text', 'bg'],
    ['accent-text', 'accent-soft'],
    ['muted', 'card'],
    ['muted', 'bg'],
    ['muted', 'sunken'],
    ['fg', 'bg'],
    ['fg', 'sunken'],
    ['accent-text', 'sunken'],
    ['danger-text', 'danger-soft'],
    ['warn-text', 'warn-soft'],
    ['success-text', 'success-soft'],
    ['info-text', 'info-soft'],
    ['muted', 'accent-soft'],
    ['fg', 'accent-soft'],
  ])('글자 %s / 바탕 %s — 4.5:1 이상', (text, ground) => {
    expect(contrast(token(text), token(ground))).toBeGreaterThanOrEqual(4.5)
  })

  it.each([
    ['focus', 'card'],
    ['focus', 'bg'],
    ['focus', 'accent-soft'],
    ['accent', 'card'],
    ['accent', 'bg'],
    ['control', 'card'],
    ['control', 'bg'],
    ['control', 'sunken'],
    ['focus', 'sunken'],
  ])('초점 · 테두리 %s / 바탕 %s — 3:1 이상', (line, ground) => {
    expect(contrast(token(line), token(ground))).toBeGreaterThanOrEqual(3)
  })

  /** 글자로 쓰면 앱 바탕에서 4.5:1 에 못 미치는 강조색이 글자 자리에 들어오는 것을 막는다. */
  it('글자색에는 accent 가 아니라 accent-text 를 쓴다', () => {
    expect(shellCss.match(/^\s+color: var\(--ui-accent\);/gm) ?? []).toEqual([])
    expect((shellCss.match(/^\s+color: var\(--ui-accent-text\);/gm) ?? []).length).toBeGreaterThan(3)
  })
})

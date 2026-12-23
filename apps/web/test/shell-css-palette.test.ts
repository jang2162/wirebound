/**
 * **앱 CSS 가 쓰는 색 · 크기 이름이 실제로 있는가.** `var(--이름)` 은 이름이 없으면 계산 시점에 무효가 되어 그 속성이 **아무 말 없이** 사라진다
 * (`color` 는 상속값인 검정이 된다). 앱은 `@develma/ui` 의 `--ui-*` 만 쓰고 제 커스텀 프로퍼티를 선언하지 않는다 — 상속 속성이라 셸이
 * 감싼 것까지 내려간다.
 *
 * 못 보는 것: 값이 옳은지 · `.tsx` 의 인라인 `style`(아래 마지막 케이스가 이름만 본다) · 캔버스 iframe 의 시트(테마의 어휘다).
 */
import tokensCss from '@develma/ui/tokens.css?raw'
import { describe, expect, it } from 'vitest'
import brandCss from '../src/brand.css?raw'
import shellCss from '../src/editor.css?raw'
import pagesCss from '../src/pages.css?raw'
import { declaredVariables, variableUses } from './shell-css-guard'

const APP: [string, string][] = [
  ['editor.css', shellCss],
  ['pages.css', pagesCss],
]
const KNOWN = new Set([...tokensCss.matchAll(/(--ui-[\w-]+)\s*:/g)].map((match) => match[1]!))

/** 쓰는 이름 가운데 어디에도 선언이 없는 것. 대체값이 있는 자리는 무효가 되지 않으므로 뺀다. */
function missing(css: string): string[] {
  const own = declaredVariables(css)
  return [
    ...new Set(
      variableUses(css)
        .filter((use) => !use.hasFallback && !own.has(use.name) && !KNOWN.has(use.name))
        .map((use) => use.name),
    ),
  ]
}

describe('이름이 실제로 닿는가', () => {
  it('카나리아 — 진짜 토큰과 진짜 앱 CSS 를 읽는다', () => {
    expect(KNOWN.size).toBeGreaterThan(50)
    expect(KNOWN.has('--ui-accent')).toBe(true)
    expect(variableUses(shellCss).length).toBeGreaterThan(50)
  })

  it.each(APP)('%s 가 `var()` 로 쓰는 이름이 전부 있다', (_file, css) => {
    expect(missing(css)).toEqual([])
  })

  it.each(APP)('%s 는 커스텀 프로퍼티를 선언하지 않는다', (_file, css) => {
    expect([...declaredVariables(css)]).toEqual([])
  })

  it('강조색 파일은 있는 이름만 바꾼다', () => {
    const names = [...brandCss.matchAll(/(--ui-[\w-]+)\s*:/g)].map((match) => match[1]!)
    expect(names.length).toBeGreaterThan(20)
    expect(names.filter((name) => !KNOWN.has(name))).toEqual([])
  })

  it('코드가 문자열로 쓰는 `var(--ui-…)` 도 있는 이름이다', () => {
    const sources = import.meta.glob('../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    const used = Object.values(sources).flatMap((source) => [...source.matchAll(/var\((--ui-[\w-]+)/g)].map((match) => match[1]!))
    expect(used.filter((name) => !KNOWN.has(name))).toEqual([])
  })
})

describe('구분력 — 이름이 갈리면 운다', () => {
  it('오타를 심으면 잡는다 — 함수 이름이 대문자여도', () => {
    expect(missing(`${shellCss}\n.wb-shell-x { color: var(--ui-acent) }`)).toEqual(['--ui-acent'])
    expect(missing(`${shellCss}\n.wb-shell-x { color: VAR(--ui-nowhere) }`)).toEqual(['--ui-nowhere'])
  })

  it('대체값이 있으면 넘어간다', () => {
    expect(missing('.wb-shell-x { color: var(--ui-nowhere, red) }')).toEqual([])
  })

  it('선언을 심으면 둘째 규칙이 잡는다', () => {
    expect([...declaredVariables(`${shellCss}\n.wb-shell-x { --brand: red }`)]).toEqual(['--brand'])
  })
})

/** `focus.css` 는 셸 CSS 의 선택자 검사(`./shell-css.test.ts`) 밖이다 — 앱 이름을 가진 요소의 초점 색 하나만 정하는지 글자로 잠근다. */
import { expect, it } from 'vitest'
import focusCss from '../src/focus.css?raw'

it('셸 요소의 초점 색 하나만 정한다', () => {
  const rules = focusCss
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .trim()
  expect(rules).toBe("[class*='wb-']:focus-visible { outline-color: var(--ui-focus); }")
})

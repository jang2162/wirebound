import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { GALLERY_SAMPLES, PLACEHOLDER_SET_PROPS, PLACEHOLDER_SET_SAMPLE } from '@wirebound/theme-gallery'
import { CAPTURE_CSS } from '@wirebound/theme-sdk'
import { LIST_LAYOUT_QUERY } from './client/protocol'
import { loadProject } from './config'
import { startDev } from './dev'

export interface ShotOverflow {
  /** 넘친 요소가 든 갤러리 칸(`type/variant/표본 id`). 칸 밖이면 `null`. */
  item: string | null
  /** 요소를 알아볼 꼴 — `div.sample-card[data-wb-component=Card]`. */
  element: string
  left: number
  right: number
}

export interface ShotWrapped {
  /** 꺾인 글이 든 갤러리 칸(`type/variant/표본 id`). 칸 밖이면 `null`. */
  item: string | null
  /** 조각과 글 — `div[data-wb-component=DateInput] "YYYY-MM-DD"`. */
  element: string
  /** 글자 노드의 줄 수(2 이상). */
  lines: number
}

/** 값을 한 줄로 그리는 입력 조각 — 그 글이 꺾이면 `wrapped` 다. 여러 줄 입력(`TextArea`)은 뺀다. */
export const ONE_LINE_PIECES: readonly string[] = ['Input', 'Select', 'DateInput', 'TimeInput']

export interface ShotWidthReport {
  width: number
  /**
   * 출력 디렉터리 안의 PNG 이름 — 위에서 아래 차례. 페이지가 한 구간(`SHOT_SEGMENT_PX`)보다 길면 여럿이다(`<id>-<폭>-1.png` …), 아니면
   * `<id>-<폭>.png` 하나.
   */
  pngs: string[]
  /** 문서 전체 높이(px) — PNG 높이의 합과 같다. */
  pageHeight: number
  /** `console.error` · 잡히지 않은 예외. */
  consoleErrors: string[]
  wbErrors: { item: string | null; message: string }[]
  /**
   * 창 폭을 넘는 요소 — 넘친 조상이 이미 든 것은 뺀다(뿌리만). 스크롤 · 잘림(`overflow-x` 가 `visible` 이 아닌) 조상 안에 갇힌 것도 뺀다.
   * 그리고 **창이나 잘라 숨기는 조상 밖으로 나간 글자 노드**(`element` 가 `… "글자"` 꼴) — 끊을 자리 없는 낱말은 제 요소 상자 안에 선 채
   * 글자만 넘치고, `overflow: hidden` 조상은 그 글자를 잘라 숨겨 요소 상자로는 안 보인다.
   */
  overflow: ShotOverflow[]
  /**
   * 한 줄 입력 조각(`ONE_LINE_PIECES`)의 글이 칸 안에서 꺾인 자리 — 글자 노드 하나의 `Range.getClientRects()` 가 서로 다른 `top` 을 둘 이상
   * 낸다. 칸을 안 넘으니 `overflow` 에는 안 든다 — 고정 폭이 제 기본 안내(«YYYY-MM-DD»)보다 좁으면 그 안내가 두 줄로 선다.
   */
  wrapped: ShotWrapped[]
  pageScrollWidth: number
  pageClientWidth: number
  /**
   * 갤러리 프레임의 `document.compatMode`. 번들 · PPTX 는 표준 모드(`CSS1Compat`)라 다른 모드면 이 판의 레이아웃이 그 판과 갈린다 — 그때
   * `shotsProblems` 가 적는다.
   */
  compatMode: string
  /**
   * **사람이 정한 그리기 값을 테마가 안 따른 자리** — 그 자리표시자 표본(`PLACEHOLDER_SET_PROPS`)의 계산된 값이 정한 값과 다른 속성. 테마 CSS 가
   * `--wb-node-placeholder-*` 변수를 안 읽고 덮으면 선다. 표본을 하나도 못 찾았으면 `item` 이 `null` 인 한 줄이다(자가 아무것도 안 잰 판).
   */
  placeholder: { item: string | null; property: string; want: string; got: string }[]
  /**
   * **폼 표에서 같은 줄인데 라벨 칸과 값 칸의 높이가 다른 필드** — 쌍 격자는 `Field` 를 subgrid 로 두어 두 칸이 그 줄 높이를 채워야 한다(값 칸에
   * 여러 줄 · 그리드가 들면 라벨 칸이 따라 늘어난다). 라벨이 값 위에 선 판(좁은 창)은 같은 줄이 아니라 안 잰다.
   */
  pairs: { item: string | null; element: string; label: number; value: number }[]
  /** 위를 잰 필드 수 — 0 이면 아무것도 안 잰 판이다(폼 표 표본이 없거나 모두 라벨 위이거나 `pairsOffGrid` 뿐). */
  pairsMeasured: number
  /**
   * **폼 표 몸통의 `Field` 인데 쌍 격자의 꼴(`[FormTable] > [cells] > [Field]` · 두 조각 직계)로 안 선 것** — 꼴을 안 보고 찾는다(가장 가까운 노드 ·
   * 구역 상자가 폼 표 뿌리인 `Field`). 칸을 감싸거나 `cells` 조각 이름을 바꾼 테마에서는 `pairs` 가 그 필드를 못 찾아 `pairsMeasured` 가 0 인 채
   * 아무것도 안 잰다 — 그 판을 문제로 세운다. 라벨이 값 위에 선 판(좁은 창)은 꼴이 맞아 여기 안 든다.
   */
  pairsOffGrid: { item: string | null; element: string }[]
  /** 그리드의 잣대 셋(`measureGrids`). */
  grids: ShotGrids
  /**
   * **연 프레임의 꼴** — 갤러리 칸 · 그룹 머리(`[data-wb-gallery-group]`) · 예제 페이지(`[data-wb-examples]`) 수. 이 명령은 «한 줄에 하나» 목록 판을
   * 잰다(프레임 주소의 `LIST_LAYOUT_QUERY`) — 격자에서는 칸 폭이 좁아 칸 폭 탓의 깨짐이 테마 실패로 잡히고, 칸을 넘어 이웃을 덮는 넘침은 창 폭을
   * 안 넘어 놓친다. 그룹 · 예제가 0 이 아니면 `shotsProblems` 가 적는다.
   */
  frame: { items: number; groups: number; examples: number }
}

/**
 * **그리드의 잣대 셋** — ① 고정 열이 스크롤 상자를 끝까지 굴려도 화면 자리가 그대로다(테마가 고정을 푼 폭 — 기본테마의 640 아래 — 은 안 잰다:
 * `position` 이 `sticky` 인 칸만) ② 머리 · 칸 글이 제 칸 밖으로 안 나간다(글자 노드의 `Range` 끝 — 스크롤 상자 안이라 문서 넘침에 안 뜬다)
 * ③ 찍는 판 표지(`<html data-wb-capture>` — PPTX 의 화면 그림)를 달면 그리드 안에 가로로 굴러가는 상자가 없고 표 전체 폭이 문서 폭에 든다. 잰 수가 0 이면 아무것도
 * 안 잰 판이다(그리드 표본이 없거나 고정 열이 다 풀린 폭).
 */
export interface ShotGrids {
  fixed: { item: string | null; element: string; before: number; after: number }[]
  fixedMeasured: number
  text: { item: string | null; element: string }[]
  capture: { item: string | null; element: string; scrollWidth: number; clientWidth: number; tableRight: number; pageWidth: number }[]
  captureMeasured: number
}

export interface ShotsReport {
  theme: { id: string; version: string }
  widths: ShotWidthReport[]
}

/** Chromium 을 못 띄웠다 — 후보마다 까닭을 든다. 아무것도 쓰지 않았다. */
export class ShotsBrowserError extends Error {
  constructor(failures: readonly string[]) {
    super(
      `Chromium 을 띄우지 못했습니다 — ${failures.join(' · ')}\n` +
        '  --browser <경로> 로 Chrome · Chromium 실행 파일을 주거나 `npx playwright install chromium` 으로 받습니다',
    )
    this.name = 'ShotsBrowserError'
  }
}

export const DEFAULT_SHOT_WIDTHS: readonly number[] = [390, 1280]

/**
 * PNG 한 장의 높이 한도. **Chromium 의 전체 페이지 캡처는 16384px 부근을 넘으면 크기는 맞게 내고 내용을 틀리게 낸다** — 그 아래를 되풀이해
 * 그려 오류가 없다. 다시 재는 법: 높이 40000px 의 세로 기울기 한 장을 `fullPage` 로 찍으면 맨 아래 띠의 색이 안 나온다 · 이 값으로 `clip`
 * 을 잘라 찍으면 구간마다 위아래 색이 이어진다.
 */
export const SHOT_SEGMENT_PX = 8000

const MAC_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/**
 * `--browser` 가 있으면 그것만, 없으면 설치된 Chrome(macOS) → playwright-core 캐시 차례. **띄워 보고** 정한다 — 경로가 있다는 것은 뜨는 것이
 * 아니다(`.ruler/20-verification.md` «건너뛸 전제는 실물로»와 같은 까닭).
 */
async function launch(browserPath: string | undefined): Promise<Browser> {
  const { chromium } = await import('playwright-core')
  const candidates: (string | undefined)[] =
    browserPath !== undefined ? [browserPath] : [...(existsSync(MAC_CHROME) ? [MAC_CHROME] : []), undefined]
  const failures: string[] = []
  for (const candidate of candidates) {
    try {
      return await chromium.launch({ executablePath: candidate, headless: true })
    } catch (error) {
      failures.push(`${candidate ?? 'playwright-core 캐시'}: ${(error as Error).message.split('\n')[0]}`)
    }
  }
  throw new ShotsBrowserError(failures)
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer()
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => done(port))
    })
  })
}

/** 갤러리 칸이 서고 그 수가 두 번 잰 사이에 안 바뀔 때까지 — vite 가 첫 적재에 의존을 다시 묶으면 프레임을 한 번 새로 싣는다. */
async function galleryReady(page: Page): Promise<void> {
  const deadline = Date.now() + 60_000
  let last = -1
  for (;;) {
    const count = await page.evaluate(() => document.querySelectorAll('[data-wb-gallery-item]').length).catch(() => 0)
    if (count > 0 && count === last) break
    last = count
    if (Date.now() > deadline) throw new Error('갤러리가 60s 안에 서지 않았습니다')
    await page.waitForTimeout(300)
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
}

/** `#rrggbb` → Chromium 의 계산 값 꼴(`rgb(r, g, b)`). */
function rgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

/** 정한 값 표본의 노드 id 와, 계산 값이 그대로 나와야 할 속성 → 값. 길이는 `px` 정수다(확대 없는 창). */
export function placeholderExpectations(): { nodeId: string; want: Record<string, string> } {
  const sample = GALLERY_SAMPLES.Placeholder?.find((entry) => entry.label === PLACEHOLDER_SET_SAMPLE)
  if (sample === undefined) throw new Error('갤러리에 정한 값 자리표시자 표본이 없습니다')
  const p = PLACEHOLDER_SET_PROPS
  return {
    nodeId: sample.node.id,
    want: {
      'background-color': rgb(p.background),
      'border-top-color': rgb(p.borderColor),
      'border-top-style': p.border,
      color: rgb(p.color),
      'border-top-left-radius': `${p.radius}px`,
      'font-size': `${p.fontSize}px`,
      'padding-top': `${p.padding}px`,
    },
  }
}

/** 페이지 안에서 돈다 — 폴백 · 넘침 · 한 줄 조각의 꺾임 · 정한 값 자리표시자를 잰다. 인자로 넘기는 함수라 바깥 이름을 쓰지 않는다. */
function measure(expect: {
  onePieces: readonly string[]
  nodeId: string
  want: Record<string, string>
}): Omit<ShotWidthReport, 'width' | 'pngs' | 'pageHeight' | 'consoleErrors' | 'grids'> {
  const itemOf = (el: Element) => el.closest('[data-wb-gallery-item]')?.getAttribute('data-wb-gallery-item') ?? null
  const describe = (el: Element) => {
    const classes = typeof el.className === 'string' && el.className.trim() !== '' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''
    const component = el.getAttribute('data-wb-component')
    return `${el.tagName.toLowerCase()}${classes}${component === null ? '' : `[data-wb-component=${component}]`}`
  }
  const vw = document.documentElement.clientWidth
  const outside = (r: DOMRect) => r.right > vw + 0.5 || r.left < -0.5
  const overflowing = new Set<Element>()
  const overflow: ShotOverflow[] = []
  for (const el of document.querySelectorAll('body *')) {
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) continue
    if (!outside(rect)) continue
    let contained = false
    for (let up = el.parentElement; up !== null && up !== document.body; up = up.parentElement) {
      if (getComputedStyle(up).overflowX !== 'visible' && !outside(up.getBoundingClientRect())) {
        contained = true
        break
      }
    }
    if (contained) continue
    overflowing.add(el)
    if (el.parentElement !== null && overflowing.has(el.parentElement)) continue
    overflow.push({ item: itemOf(el), element: describe(el), left: Math.round(rect.left), right: Math.round(rect.right) })
  }
  // 글자 노드 — 요소 상자는 안 넘치고 글자만 넘친다. 잘라 숨기는 조상(`hidden` · `clip`)은 그 글자를 지우므로 그 조상의 상자 밖도 넘침이다.
  // 스크롤 조상(`auto` · `scroll`)은 닿을 수 있고 `text-overflow` 로 자른 것은 작성자가 고른 것이라 뺀다. 넘친 요소 뿌리 안의 글자는 이미 들었다.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
    const parent = text.parentElement
    const content = (text.textContent ?? '').trim()
    if (parent === null || content === '') continue
    let inside = false
    for (let up: Element | null = parent; up !== null && !inside; up = up.parentElement) inside = overflowing.has(up)
    if (inside) continue
    const range = document.createRange()
    range.selectNodeContents(text)
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 || r.height > 0)
    if (rects.length === 0) continue
    const left = Math.min(...rects.map((r) => r.left))
    const right = Math.max(...rects.map((r) => r.right))
    let low = 0
    let high = vw
    let reachable = false
    for (let up: Element | null = parent; up !== null && up !== document.body && !reachable; up = up.parentElement) {
      const style = getComputedStyle(up)
      if (style.overflowX === 'visible') continue
      if (style.overflowX === 'auto' || style.overflowX === 'scroll' || style.textOverflow !== 'clip') {
        reachable = true
        continue
      }
      const box = up.getBoundingClientRect()
      low = Math.max(low, box.left)
      high = Math.min(high, box.right)
    }
    if (reachable || (right <= high + 0.5 && left >= low - 0.5)) continue
    overflow.push({
      item: itemOf(parent),
      element: `${describe(parent)} "${content.slice(0, 24)}"`,
      left: Math.round(left),
      right: Math.round(right),
    })
  }
  // 한 줄 입력 조각의 글 — 칸 안에서 꺾였는가. 줄은 글자 노드 하나의 사각 `top` 으로 센다(요소의 사각은 블록 상자 하나다).
  const wrapped: ShotWrapped[] = []
  for (const piece of document.querySelectorAll('[data-wb-component]')) {
    if (!expect.onePieces.includes(piece.getAttribute('data-wb-component') ?? '')) continue
    const texts = document.createTreeWalker(piece, NodeFilter.SHOW_TEXT)
    for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
      const content = (text.textContent ?? '').trim()
      if (content === '') continue
      const range = document.createRange()
      range.selectNodeContents(text)
      const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top)))
      if (tops.size > 1) wrapped.push({ item: itemOf(piece), element: `${describe(piece)} "${content.slice(0, 24)}"`, lines: tops.size })
    }
  }
  const placeholder: ShotWidthReport['placeholder'] = []
  const samples = [...document.querySelectorAll(`[data-wb-gallery-item^="Placeholder/"] [data-wb-id="${expect.nodeId}"]`)]
  if (samples.length === 0) placeholder.push({ item: null, property: '(표본)', want: expect.nodeId, got: '(없음)' })
  for (const el of samples) {
    const style = getComputedStyle(el)
    for (const [property, want] of Object.entries(expect.want)) {
      const got = style.getPropertyValue(property)
      if (got !== want) placeholder.push({ item: itemOf(el), property, want, got })
    }
  }
  const pairs: ShotWidthReport['pairs'] = []
  const pairsOffGrid: ShotWidthReport['pairsOffGrid'] = []
  let pairsMeasured = 0
  const gridded = new Set(
    document.querySelectorAll('[data-wb-component="FormTable"] > [data-wb-part="cells"] > [data-wb-component="Field"]'),
  )
  for (const field of document.querySelectorAll('[data-wb-component="Field"]')) {
    const owner = field.parentElement?.closest('[data-wb-id], [data-wb-zone]')
    if (owner?.getAttribute('data-wb-component') !== 'FormTable') continue
    const label = field.querySelector(':scope > [data-wb-part="label"]')
    const value = field.querySelector(':scope > [data-wb-part="value"]')
    if (!gridded.has(field) || label === null || value === null) {
      pairsOffGrid.push({ item: itemOf(field), element: describe(field) })
      continue
    }
    const [a, b] = [label.getBoundingClientRect(), value.getBoundingClientRect()]
    if (Math.abs(a.top - b.top) > 0.5) continue
    pairsMeasured += 1
    if (Math.abs(a.height - b.height) > 1) {
      pairs.push({ item: itemOf(field), element: describe(field), label: Math.round(a.height), value: Math.round(b.height) })
    }
  }
  return {
    placeholder,
    pairs,
    pairsMeasured,
    pairsOffGrid,
    wbErrors: [...document.querySelectorAll('[data-wb-error]')].map((el) => ({
      item: itemOf(el),
      message: el.getAttribute('data-wb-error') ?? '',
    })),
    overflow,
    wrapped,
    pageScrollWidth: document.documentElement.scrollWidth,
    pageClientWidth: vw,
    compatMode: document.compatMode,
    frame: {
      items: document.querySelectorAll('[data-wb-gallery-item]').length,
      groups: document.querySelectorAll('[data-wb-gallery-group]').length,
      examples: document.querySelectorAll('[data-wb-examples]').length,
    },
  }
}

/**
 * 페이지 안에서 돈다 — 그리드의 잣대 셋(`ShotGrids`). 찍는 판은 PPTX 의 화면 그림과 같게 표지와 SDK 의 찍는 판 시트(`CAPTURE_CSS`)를 함께 단다.
 * 굴린 스크롤 · 단 표지 · 시트는 되돌린다(뒤에 찍는 PNG 가 안 바뀌게).
 */
function measureGrids(captureCss: string): ShotGrids {
  const itemOf = (el: Element) => el.closest('[data-wb-gallery-item]')?.getAttribute('data-wb-gallery-item') ?? null
  const describe = (el: Element) => {
    const id = el.getAttribute('data-wb-id') ?? el.getAttribute('data-wb-copy-of')
    return `${el.tagName.toLowerCase()}${id === null ? '' : `[${id}]`}`
  }
  const grids = [...document.querySelectorAll('[data-wb-component="DataGrid"]')]
  const own = (grid: Element, selector: string) =>
    [...grid.querySelectorAll(selector)].filter((el) => el.closest('[data-wb-component="DataGrid"]') === grid)
  const out: ShotGrids = { fixed: [], fixedMeasured: 0, text: [], capture: [], captureMeasured: 0 }
  for (const grid of grids) {
    const scroll = grid.querySelector(':scope > [data-wb-part="scroll"]')
    if (scroll === null) continue
    const fixed = own(grid, '[data-wb-fixed]').filter((cell) => getComputedStyle(cell).position === 'sticky')
    if (fixed.length > 0 && scroll.scrollWidth > scroll.clientWidth + 1) {
      const before = fixed.map((cell) => cell.getBoundingClientRect().left)
      scroll.scrollLeft = scroll.scrollWidth
      fixed.forEach((cell, at) => {
        const after = cell.getBoundingClientRect().left
        out.fixedMeasured += 1
        if (Math.abs(after - before[at]!) > 1)
          out.fixed.push({ item: itemOf(cell), element: describe(cell), before: Math.round(before[at]!), after: Math.round(after) })
      })
      scroll.scrollLeft = 0
    }
    for (const cell of own(grid, 'th, td')) {
      const box = cell.getBoundingClientRect()
      const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
      for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
        if ((node.textContent ?? '').trim() === '' || node.parentElement?.closest('th, td') !== cell) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        const rects = [...range.getClientRects()].filter((r) => r.width > 0)
        if (rects.some((r) => r.right > box.right + 0.5 || r.left < box.left - 0.5)) {
          out.text.push({ item: itemOf(cell), element: `${describe(cell)} "${(node.textContent ?? '').trim().slice(0, 24)}"` })
        }
      }
    }
  }
  const html = document.documentElement
  const captureSheet = new CSSStyleSheet()
  captureSheet.replaceSync(captureCss)
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, captureSheet]
  html.setAttribute('data-wb-capture', '')
  try {
    for (const grid of grids) {
      const scroll = grid.querySelector(':scope > [data-wb-part="scroll"]')
      const table = scroll?.querySelector(':scope > table')
      if (scroll === null || table === null || table === undefined) continue
      out.captureMeasured += 1
      const tableRight = table.getBoundingClientRect().right + window.scrollX
      // 스크롤 상자만이 아니라 그리드 안 어느 상자든(테마가 표를 제 상자로 굴리는 판) 가로로 굴러가면 그림이 자른다.
      const rolling = [grid, ...grid.querySelectorAll('*')].some(
        (el) =>
          el.closest('[data-wb-component="DataGrid"]') === grid &&
          getComputedStyle(el).overflowX !== 'visible' &&
          el.scrollWidth > el.clientWidth + 1,
      )
      if (rolling || tableRight > html.scrollWidth + 1) {
        out.capture.push({
          item: itemOf(grid),
          element: describe(grid),
          scrollWidth: scroll.scrollWidth,
          clientWidth: scroll.clientWidth,
          tableRight: Math.round(tableRight),
          pageWidth: html.scrollWidth,
        })
      }
    }
  } finally {
    html.removeAttribute('data-wb-capture')
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== captureSheet)
  }
  return out
}

/**
 * `wb-theme shots` — kit dev 의 갤러리 프레임(`/frame.html`)을 폭마다 실 Chromium 으로 열어 전체 페이지 PNG(길면 구간마다 한 장)와
 * `report.json` 을 낸다.
 * 토큰은 기본값이다(셸 없이 프레임만 연다). `report.json` 은 폭마다 콘솔 오류 · `data-wb-error` · 가로 넘침을 싣는다.
 */
export async function takeShots(opts: {
  root: string
  entry?: string
  outDir: string
  widths?: readonly number[]
  browserPath?: string
}): Promise<ShotsReport> {
  const root = resolve(opts.root)
  const { project, issues } = await loadProject(root, opts.entry)
  if (project === null) throw new Error(`manifest 가 검증을 못 지났습니다 — ${issues.map((i) => `${i.path} ${i.message}`).join(' · ')}`)
  const widths = opts.widths ?? DEFAULT_SHOT_WIDTHS
  const browser = await launch(opts.browserPath)
  const server = await startDev({ root, entry: opts.entry, port: await freePort() }).catch(async (error: unknown) => {
    await browser.close()
    throw error
  })
  try {
    const frameUrl = new URL(`frame.html?${LIST_LAYOUT_QUERY}`, server.url).href
    // 첫 적재에 vite 가 의존을 묶는다 — 한 번 열어 데워 두고 폭마다 새 페이지로 잰다.
    const warm = await browser.newPage()
    await warm.goto(frameUrl)
    await galleryReady(warm)
    await warm.close()

    const outDir = resolve(opts.outDir)
    mkdirSync(outDir, { recursive: true })
    const report: ShotsReport = { theme: { id: project.manifest.id, version: project.manifest.version }, widths: [] }
    for (const width of widths) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      const consoleErrors: string[] = []
      page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(message.text().split('\n')[0]!)
      })
      page.on('pageerror', (error) => consoleErrors.push(error.message.split('\n')[0]!))
      try {
        await page.goto(frameUrl)
        await galleryReady(page)
        const measured = await page.evaluate(measure, { onePieces: ONE_LINE_PIECES, ...placeholderExpectations() })
        const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight)
        const count = Math.max(1, Math.ceil(pageHeight / SHOT_SEGMENT_PX))
        const pngs: string[] = []
        for (let index = 0; index < count; index++) {
          const png = count === 1 ? `${project.manifest.id}-${width}.png` : `${project.manifest.id}-${width}-${index + 1}.png`
          const y = index * SHOT_SEGMENT_PX
          const clip = { x: 0, y, width, height: Math.min(SHOT_SEGMENT_PX, pageHeight - y) }
          await page.screenshot({ path: join(outDir, png), fullPage: true, clip })
          pngs.push(png)
        }
        const grids = await page.evaluate(measureGrids, CAPTURE_CSS)
        report.widths.push({ width, pngs, pageHeight, consoleErrors, ...measured, grids })
      } finally {
        await page.close()
      }
    }
    writeFileSync(join(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
    return report
  } finally {
    await browser.close().catch(() => {})
    await server.close().catch(() => {})
  }
}

/** 보고에 무엇이 있나 — 명령의 종료 코드를 가른다. */
export function shotsProblems(report: ShotsReport): string[] {
  const lines: string[] = []
  for (const w of report.widths) {
    if (w.compatMode !== 'CSS1Compat') lines.push(`✗ ${w.width}px 문서 모드 ${w.compatMode} — 번들 · PPTX(표준 모드)와 레이아웃이 갈립니다`)
    if (w.frame.groups > 0 || w.frame.examples > 0 || w.frame.items === 0) {
      lines.push(
        `✗ ${w.width}px 연 프레임이 목록 판 갤러리가 아닙니다(칸 ${w.frame.items} · 그룹 머리 ${w.frame.groups} · 예제 ${w.frame.examples}) — kit 의 프레임과 명령의 판이 갈렸습니다`,
      )
    }
    for (const line of w.consoleErrors) lines.push(`✗ ${w.width}px 콘솔: ${line}`)
    for (const e of w.wbErrors) lines.push(`✗ ${w.width}px 폴백 ${e.item ?? '(칸 밖)'}: ${e.message}`)
    for (const o of w.overflow) lines.push(`✗ ${w.width}px 넘침 ${o.item ?? '(칸 밖)'}: ${o.element} (${o.left}–${o.right}px)`)
    for (const o of w.wrapped) lines.push(`✗ ${w.width}px 꺾임 ${o.item ?? '(칸 밖)'}: ${o.element} (${o.lines}줄)`)
    for (const p of w.pairs) {
      lines.push(
        `✗ ${w.width}px 폼 표 ${p.item ?? '(칸 밖)'}: 같은 줄의 라벨 칸 ${p.label}px · 값 칸 ${p.value}px — 두 칸이 줄 높이를 채우지 않습니다(${p.element})`,
      )
    }
    for (const p of w.pairsOffGrid) {
      lines.push(
        `✗ ${w.width}px 폼 표 ${p.item ?? '(칸 밖)'}: 몸통의 Field 가 [FormTable] > [cells] > [Field] · 두 조각 직계로 안 섰습니다 — 쌍 격자에 안 서고 쌍 높이를 못 잽니다(${p.element})`,
      )
    }
    for (const g of w.grids.fixed) {
      lines.push(
        `✗ ${w.width}px 그리드 ${g.item ?? '(칸 밖)'}: 고정 열 ${g.element} 이 굴린 뒤 ${g.before}px → ${g.after}px 로 움직였습니다`,
      )
    }
    for (const g of w.grids.text) lines.push(`✗ ${w.width}px 그리드 ${g.item ?? '(칸 밖)'}: 칸 글이 제 칸 밖으로 나갔습니다 — ${g.element}`)
    for (const g of w.grids.capture) {
      lines.push(
        `✗ ${w.width}px 그리드 ${g.item ?? '(칸 밖)'}: 찍는 판(data-wb-capture)에서도 스크롤 상자가 굴러갑니다(${g.scrollWidth} > ${g.clientWidth}px) · 표 끝 ${g.tableRight}px · 문서 ${g.pageWidth}px — PPTX 그림이 표를 자릅니다`,
      )
    }
    for (const p of w.placeholder) {
      lines.push(
        `✗ ${w.width}px 자리표시자 ${p.item ?? '(표본 없음)'}: 정한 ${p.property} ${p.want} 가 아니라 ${p.got} — 테마 CSS 가 --wb-node-placeholder-* 를 안 읽고 덮었습니다`,
      )
    }
  }
  return lines
}

/** `index.html` 과 매니페스트가 가리키는 아이콘이 모두 나가는가. 없는 주소에는 입구가 `index.html` 을 200 으로 답해 오류로 안 보인다. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const WEB = join(import.meta.dirname, '..')
const read = (path: string) => readFileSync(join(WEB, path), 'utf8')

it('가리키는 아이콘이 public 이나 vite 가 내는 묶음에 있다', () => {
  const emitted = /const FAVICONS = \[([^\]]*)\]/.exec(read('vite.config.ts'))![1]!
  const linked = [...read('index.html').matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*href="\/([^"]+)"/g)].map(
    (match) => match[1]!,
  )
  const { icons } = JSON.parse(read('public/app.webmanifest')) as { icons: { src: string }[] }
  const files = [...linked, ...icons.map((icon) => icon.src.slice(1))]
  expect(files).toHaveLength(7)
  const missing = files.filter(
    (file) => !existsSync(join(WEB, 'public', file)) && !(emitted.includes(`'${file}'`) && existsSync(join(WEB, 'brand/favicon', file))),
  )
  expect(missing).toEqual([])
})

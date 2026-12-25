/**
 * **릴리스 스크립트(`scripts/release/`)의 판정.** 레지스트리 · 실제 pack 은 안 쓴다 — `npm` 은 PATH 앞에 둔 가짜이고, 패키지는 임시 디렉터리에
 * 짓는다. 실제 패키지 여덟은 `pnpm pack` 의 `prepack` 이 같은 함수로 잰다.
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const RELEASE = fileURLToPath(new URL('../../../scripts/release/', import.meta.url))

interface PackageCheck {
  typeImports(source: string): string[]
  directoryProblems(dir: string, userAgent?: string): string[]
}
const check = (await import(pathToFileURL(join(RELEASE, 'package-check.mjs')).href)) as PackageCheck

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wb-release-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function write(path: string, body: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), body)
}

const MANIFEST = {
  name: '@x/a',
  version: '1.0.0',
  files: ['dist'],
  bin: { a: './dist/bin.js' },
  exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
}

/** 통과하는 패키지 — 케이스마다 한 곳만 어긴다. */
function packageDir(manifest: Record<string, unknown> = {}) {
  write('package.json', JSON.stringify({ ...MANIFEST, ...manifest }))
  write('src/index.ts', 'export {}\n')
  write('dist/index.js', 'export {}\n')
  write('dist/bin.js', '#!/usr/bin/env node\n')
  write('dist/index.d.ts', 'export {}\n')
  const past = new Date(Date.now() - 60_000)
  for (const f of ['package.json', 'src/index.ts']) utimesSync(join(dir, f), past, past)
}

describe('pack 전의 검사(package-check.mjs)', () => {
  it('산출물이 다 있고 소스보다 새것이면 통과한다', () => {
    packageDir()
    expect(check.directoryProblems(dir)).toEqual([])
  })

  it('빌드를 안 한 판은 빠진 파일을 이름으로 낸다', () => {
    packageDir()
    rmSync(join(dir, 'dist'), { recursive: true })
    expect(check.directoryProblems(dir).join('\n')).toContain('dist/index.js')
  })

  it('dist 가 소스보다 오래되면 막는다', () => {
    packageDir()
    const future = new Date(Date.now() + 60_000)
    utimesSync(join(dir, 'src/index.ts'), future, future)
    expect(check.directoryProblems(dir)).toEqual([expect.stringContaining('dist 가 소스보다 오래됐다')])
  })

  it('실행 파일에 shebang 이 없으면 막는다', () => {
    packageDir()
    write('dist/bin.js', 'console.log(1)\n')
    expect(check.directoryProblems(dir)).toEqual(['실행 파일에 shebang 이 없다 — dist/bin.js'])
  })

  it('npm 으로 pack 하면 workspace: 범위가 남으므로 막고, pnpm 이면 지난다', () => {
    packageDir({ dependencies: { '@x/b': 'workspace:*' } })
    expect(check.directoryProblems(dir, 'npm/11.6.0 node/v24')).toEqual([expect.stringContaining('workspace:')])
    expect(check.directoryProblems(dir, 'pnpm/10.0.0 npm/? node/v24')).toEqual([])
  })

  it('공개 .d.ts 가 쓰는 타입 패키지가 개발 의존에만 있으면 막고, dependencies 면 지난다', () => {
    const peer = { peerDependencies: { react: '>=19' } }
    packageDir({ ...peer, devDependencies: { '@types/react': '^19' } })
    write('dist/index.d.ts', "import { ReactNode } from 'react'\nexport declare const a: ReactNode\n")
    expect(check.directoryProblems(dir)).toEqual([expect.stringContaining('@types/react 가 dependencies 에 없다')])
    packageDir({ ...peer, dependencies: { '@types/react': '^19' } })
    write('dist/index.d.ts', "import { ReactNode } from 'react'\nexport declare const a: ReactNode\n")
    expect(check.directoryProblems(dir)).toEqual([])
  })

  it('공개 .d.ts 의 Node 타입은 @types/node 를 dependencies 에 둬도 막는다 — pnpm 으로 받은 쪽에서 안 풀린다', () => {
    packageDir({ dependencies: { '@types/node': '>=22' } })
    write('dist/index.d.ts', "import { ParseArgsConfig } from 'node:util'\nexport declare const a: ParseArgsConfig\n")
    expect(check.directoryProblems(dir)).toEqual([expect.stringContaining('Node 타입을 쓴다')])
  })

  it('.d.ts 의 import 꼴을 패키지 이름으로 줄인다', () => {
    const source = [
      "import { a } from './local.js'",
      "import type { b } from 'react/jsx-runtime'",
      "export * from '@x/b/sub'",
      "import { parseArgs } from 'node:util'",
      "import fs from 'fs'",
      "export declare const c: import('zod').ZodType",
      '/// <reference types="vite/client" />',
    ].join('\n')
    expect(check.typeImports(source)).toEqual(['@x/b', 'node', 'react', 'vite', 'zod'])
  })
})

/** PATH 앞의 가짜 npm — 낸 판은 `VISIBLE_AFTER` 번째 조회부터 보인다. 부른 것은 `calls` 에 한 줄씩 남는다. */
function fakeNpm(visibleAfter: number) {
  write(
    'bin/npm',
    `#!/bin/sh
echo "$*" >> "${dir}/calls"
case "$1" in
  --version) echo 11.6.0 ;;
  publish) : > "${dir}/out-$(basename "$2" .tgz)" ;;
  view)
    name=$(echo "$2" | tr -d '@/' ); f="${dir}/out-$name"
    [ -f "$f" ] || { echo 'npm error code E404' >&2; exit 1; }
    echo x >> "$f"
    [ "$(wc -l < "$f")" -ge ${visibleAfter} ] || { echo 'npm error code E404' >&2; exit 1; }
    echo '"1.0.0"' ;;
esac
`,
  )
  chmodSync(join(dir, 'bin/npm'), 0o755)
}

function publish(args: string[] = [], env: Record<string, string> = {}) {
  // 가짜 npm 은 «이름@판» 에서 @ 와 / 를 걷은 글로 낸 것을 알아본다 — tarball 이름을 그 꼴로 짓는다.
  write(
    'pack/order.json',
    JSON.stringify([
      { name: '@x/b', version: '1.0.0', tarball: 'xb1.0.0.tgz' },
      { name: '@x/a', version: '1.0.0', tarball: 'xa1.0.0.tgz' },
    ]),
  )
  const run = spawnSync(process.execPath, [join(RELEASE, 'publish.mjs'), 'publish', join(dir, 'pack'), ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
      RELEASE_VIEW_POLL_MS: '10',
      RELEASE_VIEW_TIMEOUT_MS: '20000',
      ...env,
    },
  })
  const calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n')
  return { ...run, calls, published: calls.filter((c) => c.startsWith('publish ')) }
}

describe('내기(publish.mjs publish)', () => {
  it('앱만 바뀐 태그 — 모든 판이 이미 있으면 pack 과 publish 가 아무것도 안 내고 성공하며 요약이 그렇다고 말한다', () => {
    write('bin/npm', `#!/bin/sh\necho "$*" >> "${dir}/calls"\ncase "$1" in --version) echo 11.6.0 ;; view) echo '"1.0.0"' ;; esac\n`)
    chmodSync(join(dir, 'bin/npm'), 0o755)
    const env = { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, GITHUB_STEP_SUMMARY: join(dir, 'summary.md') }
    for (const command of ['pack', 'publish']) {
      const run = spawnSync(process.execPath, [join(RELEASE, 'publish.mjs'), command, join(dir, 'out')], { encoding: 'utf8', env })
      expect([run.status, run.stderr], command).toEqual([0, ''])
    }
    expect(readFileSync(join(dir, 'calls'), 'utf8')).not.toContain('publish')
    expect(readFileSync(join(dir, 'out/order.json'), 'utf8')).toBe('[]\n')
    expect(readFileSync(join(dir, 'summary.md'), 'utf8')).toContain('낼 npm 패키지가 없다')
  })

  it('앞 패키지가 레지스트리에 보인 뒤에야 다음 것을 내고, 결과를 실행 요약에 적는다', () => {
    fakeNpm(3)
    const run = publish()
    expect(run.stderr).toBe('')
    expect(run.status).toBe(0)
    const second = run.calls.findIndex((c) => c.startsWith('publish ') && c.includes('xa1.0.0.tgz'))
    // 처음 조회(낼지) 1 + 낸 뒤 셋째에 보임 3
    expect(run.calls.slice(0, second).filter((c) => c.startsWith('view @x/b@1.0.0'))).toHaveLength(4)
    expect(readFileSync(join(dir, 'summary.md'), 'utf8')).toContain('게시 결과 — 2 / 2 개')
  })

  it('끝내 안 보이면 다시 내지 않고 멈춘다 — 다음 패키지도 안 낸다', () => {
    fakeNpm(1_000_000)
    const run = publish([], { RELEASE_VIEW_TIMEOUT_MS: '50' })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('@x/b@1.0.0 을 냈는데')
    expect(run.published).toHaveLength(1)
  })

  it('dry-run 은 아무것도 안 나가므로 기다리지 않는다', () => {
    fakeNpm(1_000_000)
    const run = publish(['--dry-run'], { RELEASE_VIEW_TIMEOUT_MS: '50' })
    expect(run.status).toBe(0)
    expect(run.published).toHaveLength(2)
    expect(run.published.every((c) => c.endsWith('--dry-run'))).toBe(true)
    expect(existsSync(join(dir, 'summary.md'))).toBe(true)
  })
})

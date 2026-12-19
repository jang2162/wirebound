#!/usr/bin/env node
// 낼 패키지 하나가 받는 쪽에서 서는 꼴인지 본다. 두 자리가 같은 규칙을 쓴다:
//
//   prepack        패키지마다 `"prepack": "node ../../scripts/release/package-check.mjs"` — `pnpm pack` 을 누가 부르든 돈다
//   publish.mjs    pack 한 tarball 을 푼 글로 한 번 더 본다
//
// prepack 은 빌드하지 않고 산출물이 있는지 · 소스보다 낡지 않았는지만 본다 — 앞에서 지은 것을 패키지마다 다시 짓지 않는다.
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const BUILTIN = new Set(builtinModules)

// manifest 가 이름으로 가리키는 파일 — main · module · types · bin · exports. 글롭(`./*`) 꼴은 한 파일로 못 짚어 뺀다.
export function entryFiles(manifest) {
  const out = []
  const walk = (v) => {
    if (typeof v === 'string') {
      if (!v.includes('*')) out.push(v.replace(/^\.\//, ''))
    } else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  for (const field of ['main', 'module', 'types', 'bin', 'exports']) walk(manifest[field])
  return [...new Set(out)]
}

// `.d.ts` 가 이름으로 끌어오는 패키지 — 상대 경로를 빼고 하위 경로(`react/jsx-runtime`)는 패키지 이름으로, Node 내장은 `node` 로 줄인다.
export function typeImports(source) {
  const out = new Set()
  const add = (spec) => {
    if (spec.startsWith('.')) return
    const name = spec
      .split('/')
      .slice(0, spec.startsWith('@') ? 2 : 1)
      .join('/')
    out.add(spec.startsWith('node:') || BUILTIN.has(name) ? 'node' : name)
  }
  for (const m of source.matchAll(/^\s*(?:import|export)\b[^'"\n]*?['"]([^'"\n]+)['"]/gm)) add(m[1])
  for (const m of source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) add(m[1])
  for (const m of source.matchAll(/^\/\/\/\s*<reference\s+types=['"]([^'"]+)['"]/gm)) add(m[1])
  return [...out].sort()
}

const typesPackage = (name) => `@types/${name.startsWith('@') ? name.slice(1).replace('/', '__') : name}`

// 문제를 글로 낸다(비면 통과). `has(파일)` · `read(파일)` · `list()` 는 디렉터리와 tarball 을 같은 꼴로 읽게 한다.
export function packageProblems(manifest, { has, read, list }) {
  const problems = []
  const missing = entryFiles(manifest).filter((f) => !has(f))
  if (missing.length > 0) problems.push(`manifest 가 가리키는 파일이 없다 — ${missing.join(', ')} (pnpm build 를 먼저 한다)`)

  const bins = typeof manifest.bin === 'string' ? [manifest.bin] : Object.values(manifest.bin ?? {})
  for (const bin of bins.map((b) => b.replace(/^\.\//, ''))) {
    if (has(bin) && !read(bin).startsWith('#!')) problems.push(`실행 파일에 shebang 이 없다 — ${bin}`)
  }

  const installed = { ...manifest.dependencies, ...manifest.peerDependencies }
  const wanted = new Set(
    list()
      .filter((f) => f.endsWith('.d.ts'))
      .flatMap((f) => typeImports(read(f))),
  )
  for (const name of [...wanted].sort()) {
    if (name === 'node') {
      // `node:*` 는 전역 선언이라 `@types/node` 가 받는 쪽 뿌리에 있어야 풀린다 — 우리 dependencies 에 둬도 pnpm 배치에서는 안 보인다.
      problems.push('공개 .d.ts 가 Node 타입을 쓴다 — 받는 쪽에서 안 풀린다. 구조 타입으로 적는다')
      continue
    }
    const types = typesPackage(name)
    // `@types/*` 가 개발 의존에만 있으면 저장소에서는 풀리고 받는 쪽에서만 TS7016 이다.
    if (types in (manifest.devDependencies ?? {}) && !(types in installed))
      problems.push(`공개 .d.ts 가 ${name} 을 쓰는데 ${types} 가 dependencies 에 없다 — 받는 쪽에 타입이 안 깔린다`)
    if (name !== manifest.name && !(name in installed))
      problems.push(`공개 .d.ts 가 ${name} 을 쓰는데 dependencies · peerDependencies 에 없다`)
  }
  return problems
}

function walk(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
}

const newest = (files) => files.reduce((max, f) => Math.max(max, statSync(f).mtimeMs), 0)
const oldest = (files) => files.reduce((min, f) => Math.min(min, statSync(f).mtimeMs), Infinity)

// pack 하기 직전의 패키지 디렉터리.
export function directoryProblems(dir, userAgent = '') {
  const source = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  // 나가는 exports 는 publishConfig 가 덮은 것이다.
  const manifest = source.publishConfig?.exports ? { ...source, exports: source.publishConfig.exports } : source
  const roots = (source.files ?? []).map((f) => join(dir, f))
  const files = roots.flatMap((r) => (existsSync(r) && statSync(r).isFile() ? [r] : walk(r)))
  const names = files.map((f) => relative(dir, f).split(sep).join('/'))
  const problems = packageProblems(manifest, {
    has: (f) => names.includes(f),
    read: (f) => readFileSync(join(dir, f), 'utf8'),
    list: () => names,
  })
  for (const f of source.files ?? []) if (!existsSync(join(dir, f))) problems.push(`files 의 «${f}» 가 없다 (pnpm build 를 먼저 한다)`)

  const built = entryFiles(manifest)
    .filter((f) => f.startsWith('dist/') && f.endsWith('.js'))
    .map((f) => join(dir, f))
    .filter((f) => existsSync(f))
  const inputs = [...walk(join(dir, 'src')), join(dir, 'package.json')].filter((f) => existsSync(f))
  if (built.length > 0 && newest(inputs) > oldest(built)) problems.push('dist 가 소스보다 오래됐다 — pnpm build 를 다시 한다')

  // `workspace:` 를 실제 판으로 바꾸는 것은 pnpm 이다. npm 은 글자 그대로 싣는다.
  const workspace = Object.entries({ ...source.dependencies, ...source.peerDependencies }).filter(([, v]) => v.startsWith('workspace:'))
  if (workspace.length > 0 && /^npm\//.test(userAgent))
    problems.push('npm 으로 pack 하면 workspace: 범위가 그대로 나간다 — pnpm pack 을 쓴다')
  return problems
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = directoryProblems(process.cwd(), process.env.npm_config_user_agent)
  for (const p of problems) console.error(`::error::${relative(join(process.cwd(), '../..'), process.cwd())}: ${p}`)
  if (problems.length > 0) process.exit(1)
}

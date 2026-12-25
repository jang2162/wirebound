#!/usr/bin/env node
// npm 에 아직 없는 판만 골라 pnpm pack 뒤 npm publish 로 낸다 — `.github/workflows/publish.yml` 이 부른다.
//
//   node scripts/release/publish.mjs plan                       낼 것을 고르고 적기만 한다
//   node scripts/release/publish.mjs pack <디렉터리>             고른 것을 pack 하고 tarball 을 검사한다. 앱만 내는 태그면 0 개다
//   node scripts/release/publish.mjs publish <디렉터리> [--dry-run]   pack 한 tarball 을 npm publish 하고 레지스트리에 보일 때까지 기다린다
//
// GitHub Actions 에서는 고른 것과 낸 결과를 실행 요약(`GITHUB_STEP_SUMMARY`)에도 적는다.
//
// 왜 pnpm publish 가 아니라 pack + npm publish 인가: pnpm 10.0.0 의 publish 는 스스로 OIDC 를 다루지 않고
// pack 한 tarball 을 PATH 의 npm 에 넘긴다. 그 길을 드러내 두면 Trusted Publishing 이 요구하는 npm 판
// (11.5.1 이상)을 이 스크립트가 직접 확인하고, `workspace:` 범위가 실제 판으로 바뀌었는지 tarball 로 잴 수 있다.
//
// 낼 집합은 `private` 가 아닌 워크스페이스 패키지 전부다(이름을 적어 두지 않는다). 차례는 의존 먼저.
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { packageProblems } from './package-check.mjs'

const MIN_NPM = [11, 5, 1]

// 받는 판은 X.Y.Z 와 X.Y.Z-next.N 뿐이다 — 프리릴리스의 dist-tag 가 `next` 하나이고, publish.yml 의 태그 꼴도 같다.
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-next\.(0|[1-9]\d*))?$/

// 낸 뒤 레지스트리에 보이기까지 보통 2–6분이다. 패키지마다 이만큼 기다린다(시험이 줄인다).
const VIEW_TIMEOUT_MS = Number(process.env.RELEASE_VIEW_TIMEOUT_MS ?? 10 * 60_000)
const VIEW_POLL_MS = Number(process.env.RELEASE_VIEW_POLL_MS ?? 10_000)

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts })
}

function summary(lines) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n\n`)
}

function workspacePackages() {
  const list = JSON.parse(run('pnpm', ['ls', '-r', '--depth', '-1', '--json']))
  return list
    .filter((p) => !p.private)
    .map((p) => {
      const manifest = JSON.parse(readFileSync(join(p.path, 'package.json'), 'utf8'))
      return { name: manifest.name, version: manifest.version, dir: p.path, manifest }
    })
}

// 의존(dependencies · peer · optional) 먼저. devDependencies 는 받는 쪽 설치에 안 들어 차례에 안 넣는다.
function dependencyOrder(pkgs) {
  const byName = new Map(pkgs.map((p) => [p.name, p]))
  const out = []
  const state = new Map()
  const visit = (p, trail) => {
    if (state.get(p.name) === 'done') return
    if (state.get(p.name) === 'open') throw new Error(`의존 고리: ${[...trail, p.name].join(' → ')}`)
    state.set(p.name, 'open')
    const m = p.manifest
    const deps = Object.keys({ ...m.dependencies, ...m.peerDependencies, ...m.optionalDependencies }).sort()
    for (const d of deps) if (byName.has(d)) visit(byName.get(d), [...trail, p.name])
    state.set(p.name, 'done')
    out.push(p)
  }
  for (const p of [...pkgs].sort((a, b) => a.name.localeCompare(b.name))) visit(p, [])
  return out
}

// 그 판이 레지스트리에 있는가. 404 만 «없다» 로 읽는다 — 다른 실패(망 · 권한)는 던진다.
function published(name, version) {
  const r = spawnSync('npm', ['view', `${name}@${version}`, 'version', '--json', '--prefer-online'], { encoding: 'utf8' })
  if (r.status === 0) return r.stdout.trim() !== ''
  if (/E404|404 Not Found/.test(`${r.stdout}\n${r.stderr}`)) return false
  throw new Error(`npm view ${name}@${version} 실패(종료 ${r.status}):\n${r.stderr || r.stdout}`)
}

// 게시의 성공은 종료 코드가 아니라 레지스트리 조회로 판정한다. 뒤 패키지가 아직 안 보이는 판을 가리키지 않게 다음 것을 내기 전에 기다린다.
async function waitVisible(name, version) {
  const until = Date.now() + VIEW_TIMEOUT_MS
  while (!published(name, version)) {
    if (Date.now() >= until)
      throw new Error(
        `${name}@${version} 을 냈는데 ${Math.round(VIEW_TIMEOUT_MS / 1000)}초 안에 레지스트리에 안 보인다 — 다시 내지 않는다. npm view ${name}@${version} version 이 나온 뒤 실패한 잡을 다시 돌리면 남은 것부터 낸다`,
      )
    await sleep(VIEW_POLL_MS)
  }
  console.log(`확인    ${name}@${version} — 레지스트리에 보인다`)
}

function plan() {
  const ordered = dependencyOrder(workspacePackages())
  const odd = ordered.filter((p) => !VERSION.test(p.version))
  if (odd.length > 0) throw new Error(`판의 꼴이 아니다(X.Y.Z 또는 X.Y.Z-next.N) — ${odd.map((p) => `${p.name}@${p.version}`).join(', ')}`)
  const pick = []
  const rows = []
  for (const p of ordered) {
    const there = published(p.name, p.version)
    rows.push(`| \`${p.name}\` | ${p.version} | ${there ? '건너뜀(이미 있다)' : '낼 것'} |`)
    if (there) console.log(`건너뜀  ${p.name}@${p.version} — 이미 레지스트리에 있다`)
    else {
      console.log(`낼 것   ${p.name}@${p.version}`)
      pick.push(p)
    }
  }
  console.log(`대상 ${ordered.length} 개 · 낼 것 ${pick.length} 개`)
  summary([`### 계획 — 대상 ${ordered.length} 개 · 낼 것 ${pick.length} 개`, '', '| 패키지 | 판 | 할 일 |', '| --- | --- | --- |', ...rows])
  return pick
}

function checkNpm() {
  const v = run('npm', ['--version']).trim()
  const parts = v.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if (parts[i] > MIN_NPM[i]) break
    if (parts[i] < MIN_NPM[i]) throw new Error(`npm ${v} — Trusted Publishing 은 npm ${MIN_NPM.join('.')} 이상이 필요하다`)
  }
  console.log(`npm ${v}`)
}

// tarball 의 package.json 에 `workspace:` 가 남았으면 받는 쪽 설치가 깨진다 — 내기 전에 멈춘다.
function checkTarball(tgz, expect) {
  const manifest = JSON.parse(run('tar', ['-xOzf', tgz, 'package/package.json']))
  if (manifest.name !== expect.name || manifest.version !== expect.version) {
    throw new Error(`${tgz}: ${manifest.name}@${manifest.version} — ${expect.name}@${expect.version} 이어야 한다`)
  }
  const left = []
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies']) {
    for (const [k, v] of Object.entries(manifest[field] ?? {})) if (String(v).startsWith('workspace:')) left.push(`${field}.${k}=${v}`)
  }
  if (left.length > 0) throw new Error(`${tgz}: workspace: 범위가 남았다 — ${left.join(', ')}`)
  // 빌드를 안 하고 pack 하면 산출물이 빠진 tarball 이 오류 없이 나온다 — manifest 가 가리키는 파일이 다 들었는지 본다.
  const files = run('tar', ['-tzf', tgz])
    .split('\n')
    .filter((f) => f.startsWith('package/'))
    .map((f) => f.slice('package/'.length))
  const problems = packageProblems(manifest, {
    has: (f) => files.includes(f),
    read: (f) => run('tar', ['-xOzf', tgz, `package/${f}`], { maxBuffer: 64 * 1024 * 1024 }),
    list: () => files,
  })
  if (problems.length > 0) throw new Error(`${tgz}: ${problems.join(' · ')}`)
  const deps = Object.entries(manifest.dependencies ?? {})
    .filter(([k]) => k.startsWith('@wirebound/'))
    .map(([k, v]) => `${k}@${v}`)
  console.log(`검사    ${manifest.name}@${manifest.version}${deps.length ? ` (${deps.join(', ')})` : ''}`)
}

function pack(dest) {
  const pick = plan()
  if (pick.length === 0) {
    const none = '낼 npm 패키지가 없다 — 모든 판이 이미 레지스트리에 있다. 패키지를 내려던 태그면 판을 올렸는지 본다'
    console.log(process.env.GITHUB_ACTIONS ? `::notice::${none}` : none)
    summary([none])
  }
  mkdirSync(dest, { recursive: true })
  const order = []
  for (const p of pick) {
    const before = new Set(readdirSync(dest))
    run('pnpm', ['pack', '--pack-destination', dest], { cwd: p.dir, stdio: ['ignore', 'pipe', 'inherit'] })
    const made = readdirSync(dest).filter((f) => f.endsWith('.tgz') && !before.has(f))
    if (made.length !== 1) throw new Error(`${p.name}: pack 이 tarball ${made.length} 개를 냈다`)
    const tgz = join(dest, made[0])
    checkTarball(tgz, p)
    order.push({ name: p.name, version: p.version, tarball: made[0] })
  }
  writeFileSync(join(dest, 'order.json'), `${JSON.stringify(order, null, 2)}\n`)
  console.log(`pack ${order.length} 개 → ${dest}/order.json`)
}

async function publish(dest, dryRun) {
  checkNpm()
  const order = JSON.parse(readFileSync(join(dest, 'order.json'), 'utf8'))
  if (order.length === 0) console.log('낼 것이 없다')
  const done = []
  for (const p of order) {
    // 일부만 나가고 죽은 실행을 다시 돌릴 때 — 이미 나간 것에서 «cannot publish over» 로 멈추지 않는다.
    if (published(p.name, p.version)) {
      console.log(`건너뜀  ${p.name}@${p.version} — 이미 레지스트리에 있다`)
      continue
    }
    // 판에 `-` 가 들면(프리릴리스) latest 를 안 옮긴다.
    const tag = p.version.includes('-') ? ['--tag', 'next'] : []
    const args = ['publish', join(dest, p.tarball), '--access', 'public', ...tag, dryRun ? '--dry-run' : '--provenance']
    console.log(`npm ${args.join(' ')}`)
    const r = spawnSync('npm', args, { stdio: 'inherit' })
    if (r.status !== 0) throw new Error(`${p.name}@${p.version} 내기 실패(종료 ${r.status})`)
    if (!dryRun) await waitVisible(p.name, p.version)
    done.push(`- \`${p.name}@${p.version}\` — ${dryRun ? 'dry-run 통과' : '레지스트리에서 확인'}`)
  }
  summary([`### ${dryRun ? 'dry-run' : '게시'} 결과 — ${done.length} / ${order.length} 개`, '', ...done])
}

const [cmd, dir, ...rest] = process.argv.slice(2)
try {
  if (cmd === 'plan') plan()
  else if (cmd === 'pack' && dir) pack(resolve(dir))
  else if (cmd === 'publish' && dir) await publish(resolve(dir), rest.includes('--dry-run'))
  else {
    console.error('쓰는 법: publish.mjs plan | pack <디렉터리> | publish <디렉터리> [--dry-run]')
    process.exit(2)
  }
} catch (e) {
  console.error(`::error::${e.message}`)
  process.exit(1)
}

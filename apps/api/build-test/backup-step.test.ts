/**
 * **업데이트 전 백업(`compose.yaml` 의 `backup`)이 맞게 가르는가.** compose 가 푼 명령을 그 이미지의 진짜 Postgres 에 대고 돌린다. 배포는 쓰던 서버를
 * 먼저 내리므로, 여기서 잘못 판정하면 서버가 내려간 채 남거나 받은 적 없는 백업을 믿고 넘어간다.
 *
 * 컨테이너 하나에 DB 와 백업 폴더를 함께 두고, 끝나면 그 컨테이너를 지운다. `docker` 가 없으면 건너뛴다.
 */
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const FILE = '/backups/before-0.4.0.dump'
const name = `wb-backup-step-${randomUUID().slice(0, 8)}`
const skip = spawnSync('docker', ['compose', 'version']).status !== 0

function docker(args: string[], input?: string): { code: number | null; out: string } {
  const run = spawnSync('docker', args, { encoding: 'utf8', ...(input === undefined ? {} : { input }) })
  return { code: run.status, out: run.stdout + run.stderr }
}
const sh = (script: string, env: string[] = []) => docker(['exec', ...env.flatMap((one) => ['-e', one]), name, 'sh', '-euc', script])
function sql(text: string): string {
  const { code, out } = sh(`psql -XAt -v ON_ERROR_STOP=1 -U wirebound -d wirebound -c "${text}"`)
  if (code !== 0) throw new Error(out)
  return out.trim()
}

let image: string
let script: string

beforeAll(async () => {
  if (skip) return
  const dir = mkdtempSync(join(tmpdir(), 'wb-backup-step-'))
  try {
    copyFileSync(join(ROOT, 'compose.yaml'), join(dir, 'compose.yaml'))
    const values = [
      'WIREBOUND_DEPLOY=1',
      'POSTGRES_PASSWORD=x',
      'PUBLIC_URL=https://a.example',
      'AUTH_SECRET=x',
      'SECRET_ENCRYPTION_KEYS=x',
    ]
    writeFileSync(join(dir, '.env'), values.join('\n'))
    const config = docker(['compose', '-f', join(dir, 'compose.yaml'), 'config', '--format', 'json'])
    const { backup } = JSON.parse(config.out).services
    image = backup.image
    // compose 는 푼 값을 낼 때 `$` 를 `$$` 로 적는다.
    script = backup.command[0].replaceAll('$$', '$')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const run = docker(['run', '-d', '--rm', '--name', name, '-e', 'POSTGRES_USER=wirebound', '-e', 'POSTGRES_PASSWORD=x', image])
  if (run.code !== 0) throw new Error(run.out)
  await vi.waitFor(() => expect(sh('pg_isready -h 127.0.0.1 -U wirebound -d wirebound').code).toBe(0), { timeout: 30_000, interval: 200 })
}, 120_000)
afterAll(() => {
  if (!skip) docker(['rm', '-f', '-v', name])
})

const backup = (...env: string[]) =>
  docker(
    [
      'exec',
      ...['PGHOST=127.0.0.1', 'PGUSER=wirebound', 'PGDATABASE=wirebound', 'PGPASSWORD=x', ...env].flatMap((one) => ['-e', one]),
      name,
    ].concat(['sh', '-euc', script]),
  )
const files = () => sh('ls /backups').out.split('\n').filter(Boolean)

describe.skipIf(skip)('업데이트 전 백업', () => {
  beforeEach(() => {
    sh('rm -rf /backups && mkdir /backups')
    sql('drop schema if exists core cascade; drop schema public cascade; create schema public')
  })
  /** 0.3 까지 쓰던 DB */
  const used = () => sql('create table public.kysely_migration (name text); create table public.pages as select 7 as id')

  it('새 설치와 이미 업데이트한 DB 에서는 만들지 않는다', () => {
    expect(backup()).toEqual({ code: 0, out: expect.stringContaining('새 설치') })
    used()
    sql('create schema core; create table core.instance (id int)')
    expect(backup()).toEqual({ code: 0, out: expect.stringContaining('이미 업데이트한 DB') })
    expect(files()).toEqual([])
  })

  it('쓰던 DB 는 백업하고, 그 파일로 되살아난다', () => {
    used()
    expect(backup()).toEqual({ code: 0, out: expect.stringMatching(/백업했습니다: \/backups\/before-0\.4\.0\.dump \(\d+바이트\)/) })
    expect(files()).toEqual(['before-0.4.0.dump'])
    expect(sh(`stat -c %a ${FILE}`).out.trim()).toBe('600')
    sql('drop table public.pages')
    expect(sh(`pg_restore -U wirebound -d wirebound --clean --if-exists ${FILE}`).code).toBe(0)
    expect(sql('select id from public.pages')).toBe('7')
  })

  it('앞의 시도가 남긴 것을 믿지 않는다 — 반만 만든 파일도, 다 만든 묵은 파일도 새로 받은 것으로 바꾼다', () => {
    used()
    sh(`echo half > ${FILE}.part; echo old > ${FILE}`)
    expect(backup().code).toBe(0)
    expect(files()).toEqual(['before-0.4.0.dump'])
    expect(sh(`pg_restore -l ${FILE}`).code).toBe(0)
  })

  it('실패하면 0 이 아니고, 반쪽을 남기지 않고, 앞의 백업을 지킨다', () => {
    used()
    expect(backup().code).toBe(0)
    const before = sh(`sha256sum ${FILE}`).out
    expect(backup('PGPASSWORD=wrong', 'PGHOST=127.0.0.2', 'PGPORT=1').code).not.toBe(0)
    // 쓰다가 잘린 파일. pg_dump 는 0 으로 끝났다고 한다.
    sh(
      'mkdir -p /fake && printf \'#!/bin/sh\\n/usr/local/bin/pg_dump "$@"; for last; do :; done; truncate -s -40 "$last"\\n\' > /fake/pg_dump && chmod +x /fake/pg_dump',
    )
    sql('insert into public.pages select generate_series(1, 20000)')
    const cut = backup('PATH=/fake:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin')
    expect(cut.code, cut.out).not.toBe(0)
    expect(files()).toEqual(['before-0.4.0.dump'])
    expect(sh(`sha256sum ${FILE}`).out).toBe(before)
  })
})

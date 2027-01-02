import { type ChildProcess, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { Pool } from 'pg'
import { TEST_DATABASE_URL, TEST_SECRETS } from './helpers'

const BIN = fileURLToPath(new URL('../bin/wirebound-server', import.meta.url))

export const WAIT = { timeout: 30_000, interval: 100 }

interface Ended {
  code: number | null
  out: string
  err: string
}

type Env = Record<string, string>

/** `wirebound-server` 를 이미지의 진입점과 같은 모양으로, 진짜 프로세스와 제 DB 로 부르는 자리. */
export interface Bench {
  name: string
  url: string
  env: Env
  onServer(database: string, text: string): Promise<Record<string, unknown>[]>
  /** 떠 있는 프로세스. 지금까지 쓴 글은 `io` 에 있다. */
  start(args: string[], more?: Env): { child: ChildProcess; io: { out: string; err: string }; done: Promise<Ended> }
  /** 끝날 때까지 기다린다. `input` 은 표준 입력이다. */
  cli(args: string[], more?: Env, input?: string): Promise<Ended>
  health(): Promise<number | undefined>
  close(): Promise<void>
}

async function freePort(): Promise<string> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  await new Promise((resolve) => server.close(resolve))
  return String(port)
}

/** `owner` 를 주면 그 로그인이 DB 의 주인이고, 서버도 그 로그인으로 붙는다. */
export async function openBench(owner?: { name: string; password: string }): Promise<Bench> {
  const on = async (database: string, text: string): Promise<Record<string, unknown>[]> => {
    const target = new URL(TEST_DATABASE_URL)
    target.pathname = `/${database}`
    const pool = new Pool({ connectionString: target.href, max: 1 })
    try {
      return (await pool.query(text)).rows
    } finally {
      await pool.end()
    }
  }
  const home = new URL(TEST_DATABASE_URL).pathname.slice(1)
  const name = `cli_${randomUUID().replaceAll('-', '')}_test`
  await on(home, `create database ${name}${owner === undefined ? '' : ` owner ${owner.name}`}`)
  const target = new URL(TEST_DATABASE_URL)
  target.pathname = `/${name}`
  if (owner !== undefined) Object.assign(target, { username: owner.name, password: owner.password })
  const env: Env = { ...TEST_SECRETS, DATABASE_URL: target.href, HOST: '127.0.0.1', PORT: await freePort(), LOG_LEVEL: 'warn' }
  const running = new Set<ChildProcess>()

  const start: Bench['start'] = (args, more = {}) => {
    const base = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR }
    const child = spawn(BIN, args, { env: { ...base, ...env, ...more } })
    running.add(child)
    const io = { out: '', err: '' }
    child.stdout.on('data', (chunk) => (io.out += chunk))
    child.stderr.on('data', (chunk) => (io.err += chunk))
    const done = new Promise<Ended>((resolve) =>
      child.on('close', (code) => {
        running.delete(child)
        resolve({ code, ...io })
      }),
    )
    return { child, io, done }
  }
  return {
    name,
    url: target.href,
    env,
    onServer: on,
    start,
    cli: (args, more, input) => {
      const { child, done } = start(args, more)
      child.stdin!.end(input)
      return done
    },
    health: async () => (await fetch(`http://127.0.0.1:${env.PORT}/health`).catch(() => null))?.status,
    close: async () => {
      for (const child of running) child.kill('SIGKILL')
      await on(home, `drop database ${name} with (force)`)
    },
  }
}

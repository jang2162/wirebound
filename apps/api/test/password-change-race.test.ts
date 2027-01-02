/**
 * **비밀번호 바꾸기 · 재설정이 그 사람의 쓰기와 겹친 판.**
 *
 * **잠금 차례는 세션 → 사용자 행이다.** 세션으로 온 쓰기는 트랜잭션을 열 때 제 세션을 붙들고(`src/tenant.ts` 의 `holding`), 관리자 쓰기는
 * 그다음 사용자 행을 `FOR SHARE` 로 본다. 로그인 꾸러미도 그 사람의 세션을 먼저 잡고 계정과 이 앱의 사용자 행을 고친다. 어느 하나라도
 * «사용자 행 → 세션» 이면 같은 관리자의 다른 세션이 낸 업로드와 고리가 서서 한쪽이 40P01 로 죽는다. 꾸러미를 올리면 여기서 드러난다.
 *
 * 판은 쓰기를 한 질의 앞에 붙잡고(`holdQuery`) 바꾸기를 보낸 뒤, 그것이 끝났는지 쓰기의 백엔드 뒤에 줄 섰는지(`pg_blocking_pids` 사슬)를 본 뒤
 * 놓는다 — 둘 다 아니면 던진다.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isInstanceAdmin, setInstanceAdmin } from '../src/repos/users'
import { admin, adminOf, GOOD_PASSWORD, heldBackend, queueBehind, recover, settledOrQueued } from './accounts-fixtures'
import {
  type AuthCookie,
  cookieOf,
  createProject,
  getTestDb,
  ORIGIN,
  resetRealData,
  sessionIds,
  signIn,
  signup,
  withProxiedRealApi,
  type SignedUpUser,
  type TestContext,
} from './helpers'
import { manifestOf, packed } from './theme-fixtures'

const db = getTestDb()
const ADMIN_RECHECK = '"is_instance_admin" from "users" where "id" = $1 for share'
const MEMBER_RECHECK = 'from "project_members" where "project_id" = $1 and "user_id" = $2 for share'
/** 쓰기가 제 세션을 붙드는 질의 */
const SESSION_HOLD = 'WHERE s.id = $1 AND s.expires_at > clock_timestamp()'
/** 꾸러미가 그 사람의 세션을 끊기 전에 먼저 잡는 질의 */
const LOCK_SESSIONS = 'FROM core.session WHERE user_id = $1'

beforeEach(resetRealData)
afterEach(resetRealData)

const anotherSession = async (ctx: TestContext, who: SignedUpUser): Promise<AuthCookie> =>
  cookieOf(await signIn(ctx, who.user.email, who.password))

function changePassword(ctx: TestContext, cookie: AuthCookie, currentPassword: string, newPassword = GOOD_PASSWORD) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/auth/change-password',
    headers: { origin: ORIGIN },
    cookies: cookie,
    payload: { currentPassword, newPassword },
  })
}

function upload(ctx: TestContext, cookie: AuthCookie, themeId: string) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/admin/theme-packages',
    headers: { 'content-type': 'application/zip' },
    cookies: cookie,
    payload: Buffer.from(packed(manifestOf(themeId, '1.0.0'))),
  })
}

describe('비밀번호 바꾸기 · 재설정 × 다른 세션의 관리자 쓰기 — 잠금 차례', () => {
  type AdminWriteKind = 'upload' | 'hide'
  type UserRowWriter = 'password' | 'reset'

  /** 관리자 쓰기 — 업로드는 새 패키지를, 숨김은 앞서 올린 패키지(`hideme`)를 숨긴다. */
  function adminWrite(ctx: TestContext, kind: AdminWriteKind, cookie: AuthCookie) {
    if (kind === 'upload') return upload(ctx, cookie, 'raced')
    return ctx.app.inject({ method: 'PATCH', url: '/api/admin/theme-packages/hideme/1.0.0', cookies: cookie, payload: { hidden: true } })
  }

  /** 관리자 쓰기가 남긴 것 — 업로드는 그 행이 있는가, 숨김은 숨겨졌는가. */
  async function adminWriteLanded(kind: AdminWriteKind): Promise<boolean> {
    if (kind === 'upload')
      return (await db.selectFrom('theme_packages').select('theme_id').where('theme_id', '=', 'raced').executeTakeFirst()) !== undefined
    const row = await db.selectFrom('theme_packages').select('hidden_at').where('theme_id', '=', 'hideme').executeTakeFirstOrThrow()
    return row.hidden_at !== null
  }

  /** 비밀번호를 고치고 세션을 지우는 쓰기 — 바꾸기(제 세션만 남긴다) 또는 재설정 링크(전부 지운다). */
  async function userRowWrite(ctx: TestContext, writer: UserRowWriter, alice: SignedUpUser, link: string): Promise<number> {
    if (writer === 'password') return (await changePassword(ctx, alice.cookie, alice.password)).statusCode
    return (await recover(ctx, link, GOOD_PASSWORD)).statusCode
  }

  async function standUp(ctx: TestContext, kind: AdminWriteKind): Promise<{ alice: SignedUpUser; second: AuthCookie }> {
    const alice = await adminOf(ctx)
    if (kind === 'hide') expect((await upload(ctx, alice.cookie, 'hideme')).statusCode).toBe(201)
    const second = await anotherSession(ctx, alice)
    return { alice, second }
  }

  const CASES: [AdminWriteKind, UserRowWriter][] = [
    ['upload', 'password'],
    ['hide', 'password'],
    ['upload', 'reset'],
    ['hide', 'reset'],
  ]

  /**
   * **관리자 쓰기가 제 세션을 붙든 채 사용자 행 앞에 선 판.** 바꾸기와 재설정은 그 세션에서 줄을 서고 사용자 행은 아직 안 쥐었다 — 그래서
   * 고리가 없다. 놓으면 관리자 쓰기가 커밋하고, 바꾸기가 그 뒤에 비밀번호를 고치고 B 의 세션까지 지운다. 세션을 나중에 잡게 바꾸면
   * 이 판이 40P01 로 죽는다.
   */
  for (const [kind, writer] of CASES) {
    it(`${writer === 'password' ? '비밀번호 바꾸기' : '재설정 링크'} × 같은 관리자의 다른 세션이 ${kind === 'upload' ? '업로드' : '숨김'} 을 쓰는 판 — 그 커밋을 기다리고 둘 다 끝난다`, async () => {
      await withProxiedRealApi(async (ctx) => {
        const { alice, second } = await standUp(ctx, kind)
        const link = (await admin(ctx, alice.cookie, 'POST', `/users/${alice.user.id}/reset-links`)).json().url
        const hold = ctx.proxy.holdQuery(ADMIN_RECHECK)
        const write = adminWrite(ctx, kind, second)
        await hold.held
        const holder = await heldBackend(db)
        const change = userRowWrite(ctx, writer, alice, link)
        expect(await settledOrQueued(db, change, holder, LOCK_SESSIONS)).toBe('queued')
        hold.release()
        const [changed, res] = await Promise.all([change.catch((error: unknown) => `threw: ${String(error)}`), write])
        expect(changed).toBe(204)
        expect(res.statusCode, res.body).toBe(kind === 'upload' ? 201 : 200)
        expect(await adminWriteLanded(kind)).toBe(true)
        expect(await sessionIds(db, alice.user.id)).toHaveLength(writer === 'password' ? 1 : 0)
      })
    })
  }

  /** 강등은 사용자 행만 잡는다 — 먼저 커밋되면 그 쓰기가 재확인에서 거짓을 읽고 403 이다. */
  it('강등 × 같은 관리자의 업로드가 재확인 앞에 선 판 — 강등이 먼저 끝나고 업로드는 403 으로 안 남는다', async () => {
    await withProxiedRealApi(async (ctx) => {
      const { alice, second } = await standUp(ctx, 'upload')
      const hold = ctx.proxy.holdQuery(ADMIN_RECHECK)
      const write = adminWrite(ctx, 'upload', second)
      await hold.held
      expect((await setInstanceAdmin(db, alice.user.email, false)).outcome).toBe('changed')
      hold.release()
      const res = await write
      expect(res.statusCode, res.body).toBe(403)
      expect(await adminWriteLanded('upload')).toBe(false)
      expect(await isInstanceAdmin(db, alice.user.id)).toBe(false)
    })
  })

  it('로그아웃 × 그 세션의 업로드가 도는 판 — 로그아웃이 그 커밋을 기다리고 업로드 201 · 로그아웃 204', async () => {
    await withProxiedRealApi(async (ctx) => {
      const { second } = await standUp(ctx, 'upload')
      const hold = ctx.proxy.holdQuery(ADMIN_RECHECK)
      const write = adminWrite(ctx, 'upload', second)
      await hold.held
      const holder = await heldBackend(db)
      const logout = ctx.app.inject({ method: 'POST', url: '/api/auth/logout', cookies: second })
      const waited = await settledOrQueued(db, logout, holder, 'from "core"."session"')
      hold.release()
      const [out, res] = await Promise.all([logout, write])
      expect(waited).toBe('queued')
      expect(out.statusCode).toBe(204)
      expect(res.statusCode, res.body).toBe(201)
      expect(await adminWriteLanded('upload')).toBe(true)
    })
  })
})

describe('비밀번호 바꾸기 × 다른 사람 · FK — 안 기다린다', () => {
  /** **대조 — 다른 관리자(bob)의 세션.** bob 의 재확인은 bob 의 세션 · bob 의 사용자 행을 쥐어 alice 의 바꾸기와 안 부딪힌다. */
  it('대조 — 다른 관리자의 업로드가 같은 자리에 선 동안이면 비밀번호 바꾸기는 기다리지 않고 204', async () => {
    await withProxiedRealApi(async (ctx) => {
      const alice = await adminOf(ctx)
      const bob = await adminOf(ctx)
      await anotherSession(ctx, alice)
      const hold = ctx.proxy.holdQuery(ADMIN_RECHECK)
      const adminWrite = upload(ctx, bob.cookie, 'raced')
      await hold.held
      const holder = await heldBackend(db)
      const pw = await changePassword(ctx, alice.cookie, alice.password)
      expect(pw.statusCode, pw.body).toBe(204)
      expect(await queueBehind(db, holder)).toEqual([])
      hold.release()
      const up = await adminWrite
      expect(up.statusCode, up.body).toBe(201)
    })
  })

  /**
   * **FK 삽입은 안 막힌다** — 비밀번호 바꾸기가 사용자 행을 쥔 동안(다른 세션을 지우는 질의에 붙잡음) 그 사람의 토큰이 스냅샷을
   * 만든다(`snapshots.created_by` FK 의 `KEY SHARE`). `UPDATE` 가 `FOR UPDATE` 로 잡았으면 여기서 선다.
   */
  it('비밀번호 바꾸기가 사용자 행을 쥔 동안 그 사람의 토큰이 낸 FK 삽입(스냅샷의 만든 사람)은 안 기다린다', async () => {
    await withProxiedRealApi(async (ctx) => {
      const alice = await signup(ctx)
      const project = await createProject(ctx, alice.cookie)
      const token = (
        await ctx.app.inject({
          method: 'POST',
          url: `/api/projects/${project.id}/tokens`,
          cookies: alice.cookie,
          payload: { name: '에이전트' },
        })
      ).json().value as string
      const hold = ctx.proxy.holdQuery('DELETE FROM core.session')
      const passwordChange = changePassword(ctx, alice.cookie, alice.password)
      await hold.held
      const started = Date.now()
      const made = await ctx.app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/snapshots`,
        headers: { authorization: `Bearer ${token}` },
        payload: { tag: '바꾸는-동안' },
      })
      expect(made.statusCode, made.body).toBe(201)
      expect(Date.now() - started).toBeLessThan(3_000)
      hold.release()
      expect((await passwordChange).statusCode).toBe(204)
    })
  })
})

describe('비밀번호 바꾸기 × 지운 세션이 들고 있던 쓰기', () => {
  function rename(ctx: TestContext, cookie: AuthCookie, projectId: string, name: string) {
    return ctx.app.inject({ method: 'PATCH', url: `/api/projects/${projectId}`, cookies: cookie, payload: { name } })
  }

  async function projectName(projectId: string): Promise<string> {
    return (await db.selectFrom('projects').select('name').where('id', '=', projectId).executeTakeFirstOrThrow()).name
  }

  it('세션을 붙들기 앞에 선 쓰기 — 바꾸기는 안 기다리고 204, 그 쓰기는 401 이고 안 남는다', async () => {
    await withProxiedRealApi(async (ctx) => {
      const alice = await signup(ctx)
      const project = await createProject(ctx, alice.cookie, { name: '처음 이름' })
      const second = await anotherSession(ctx, alice)
      const hold = ctx.proxy.holdQuery(SESSION_HOLD)
      const write = rename(ctx, second, project.id, '늦은 이름')
      await hold.held
      const pw = await changePassword(ctx, alice.cookie, alice.password)
      expect(pw.statusCode, pw.body).toBe(204)
      hold.release()
      const res = await write
      expect(res.statusCode, res.body).toBe(401)
      expect(await projectName(project.id)).toBe('처음 이름')
    })
  })

  it('세션을 붙든 채 멤버 재확인에 선 쓰기 — 바꾸기가 그 커밋을 기다리고, 쓰기 200 · 바꾸기 204 · 그 세션은 끝난다', async () => {
    await withProxiedRealApi(async (ctx) => {
      const alice = await signup(ctx)
      const project = await createProject(ctx, alice.cookie, { name: '처음 이름' })
      const second = await anotherSession(ctx, alice)
      const hold = ctx.proxy.holdQuery(MEMBER_RECHECK)
      const write = rename(ctx, second, project.id, '늦은 이름')
      await hold.held
      const holder = await heldBackend(db)
      const passwordChange = changePassword(ctx, alice.cookie, alice.password)
      expect(await settledOrQueued(db, passwordChange, holder, LOCK_SESSIONS)).toBe('queued')
      hold.release()
      const [res, pw] = await Promise.all([write, passwordChange])
      expect(res.statusCode, res.body).toBe(200)
      expect(pw.statusCode, pw.body).toBe(204)
      expect(await projectName(project.id)).toBe('늦은 이름')
      expect((await ctx.app.inject({ method: 'GET', url: '/api/auth/me', cookies: second })).statusCode).toBe(401)
    })
  })
})

describe('같은 사람의 두 세션이 겹쳐 바꾸면', () => {
  it('먼저 잡은 쪽만 204, 뒤는 401 — 500(교착) 없음', async () => {
    await withProxiedRealApi(async (ctx) => {
      const alice = await signup(ctx)
      const second = await anotherSession(ctx, alice)
      const hold = ctx.proxy.holdQuery('UPDATE public.users SET password_hash')
      const first = changePassword(ctx, alice.cookie, alice.password)
      await hold.held
      const behind = changePassword(ctx, second, alice.password, 'second-orange-tray')
      await new Promise((resolve) => setTimeout(resolve, 300))
      hold.release()
      expect((await first).statusCode).toBe(204)
      expect((await behind).statusCode).toBe(401)
      expect((await signIn(ctx, alice.user.email, GOOD_PASSWORD)).statusCode).toBe(200)
      expect((await ctx.app.inject({ url: '/api/auth/me', cookies: alice.cookie })).statusCode).toBe(200)
      expect((await ctx.app.inject({ url: '/api/auth/me', cookies: second })).statusCode).toBe(401)
    })
  })
})

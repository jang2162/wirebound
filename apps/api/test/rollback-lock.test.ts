/**
 * **되돌리기 전의 잠금**(`src/accounts/rollback.ts`). 앞 버전은 2단계 인증을 모르고 `users.password_hash` 만 본다. 그 버전의 비교 함수는 지금의
 * `auth/password.ts` 와 같아서, 앞 버전이 무엇이라고 답할지를 그것으로 본다.
 */
import { sql } from 'kysely'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adoptUsers } from '../src/accounts/adopt'
import { isLocked, lockForRollback, unlockAfterUpgrade, withoutLock } from '../src/accounts/rollback'
import { verifyPassword } from '../src/auth/password'
import { createPool } from '../src/db/client'
import { ORIGIN, resetRealData, signIn, signup, TEST_DATABASE_URL, withRealApi, type RealApiContext, type SignedUpUser } from './helpers'

beforeEach(resetRealData)
afterEach(resetRealData)

const secondFactor = (ctx: RealApiContext, who: SignedUpUser, on: boolean) =>
  sql`update core."user" set second_factor = ${on} where id = ${who.user.id}`.execute(ctx.db)
const hashOf = async (ctx: RealApiContext, who: SignedUpUser) =>
  (await ctx.db.selectFrom('users').select('password_hash').where('id', '=', who.user.id).executeTakeFirstOrThrow()).password_hash

async function withLocked(
  fn: (ctx: RealApiContext, pool: ReturnType<typeof createPool>, me: SignedUpUser, other: SignedUpUser) => Promise<void>,
) {
  const pool = createPool(TEST_DATABASE_URL)
  try {
    await withRealApi(async (ctx) => {
      const me = await signup(ctx)
      const other = await signup(ctx)
      await secondFactor(ctx, me, true)
      await fn(ctx, pool, me, other)
    })
  } finally {
    await pool.end()
  }
}

describe('되돌리기 전의 잠금', () => {
  it('2단계 인증을 켠 사람만 앞 버전에서 틀린 비밀번호가 된다 — 오류가 아니라 거절이고, 두 번 쳐도 같다', async () => {
    await withLocked(async (ctx, pool, me, other) => {
      const before = [await hashOf(ctx, me), await hashOf(ctx, other)]
      const first = await lockForRollback(pool)
      const after = await hashOf(ctx, me)
      expect(first.locked).toHaveLength(1)
      expect(await verifyPassword(me.password, before[0]!)).toBe(true)
      expect(await verifyPassword(me.password, after)).toBe(false)
      expect([isLocked(after), withoutLock(after)]).toEqual([true, before[0]])
      expect(await hashOf(ctx, other)).toBe(before[1])
      expect(await lockForRollback(pool)).toEqual(first)
      expect(await hashOf(ctx, me)).toBe(after)
    })
  })

  it('잠근 채로도 이 버전에서는 그대로다 — 로그인되고, migrate 가 다시 돌아도 비밀번호를 잃지 않는다', async () => {
    await withLocked(async (ctx, pool, me) => {
      await lockForRollback(pool)
      await adoptUsers(pool, () => {})
      const res = await signIn(ctx, me.user.email, me.password)
      expect([res.statusCode, res.json().status]).toEqual([200, 'second_factor_required'])
    })
  })

  it('잠근 뒤에 비밀번호를 바꿔도 잠긴 채이고, 풀면 새 비밀번호다', async () => {
    await withLocked(async (ctx, pool, me) => {
      await lockForRollback(pool)
      // 2단계 인증의 확인은 로그인 꾸러미의 몫이다. 여기서는 비밀번호를 저장하는 자리만 본다.
      await secondFactor(ctx, me, false)
      const changed = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/change-password',
        headers: { origin: ORIGIN },
        cookies: me.cookie,
        payload: { currentPassword: me.password, newPassword: 'sunny-ladder-5521' },
      })
      expect(changed.statusCode, changed.body).toBeLessThan(300)
      const kept = await hashOf(ctx, me)
      expect([isLocked(kept), await verifyPassword('sunny-ladder-5521', kept)]).toEqual([true, false])
      await unlockAfterUpgrade(pool)
      expect(await verifyPassword('sunny-ladder-5521', await hashOf(ctx, me))).toBe(true)
    })
  })

  it('그사이 2단계 인증을 끈 사람은 다시 치면 풀린다', async () => {
    await withLocked(async (ctx, pool, me) => {
      const before = await hashOf(ctx, me)
      await lockForRollback(pool)
      await secondFactor(ctx, me, false)
      expect((await lockForRollback(pool)).locked).toEqual([])
      expect(await hashOf(ctx, me)).toBe(before)
    })
  })

  it('남은 관리자를 센다 — 비활성 관리자는 세지 않는다', async () => {
    await withLocked(async (ctx, pool, me, other) => {
      const admin = (who: SignedUpUser, off = false) =>
        ctx.db
          .updateTable('users')
          .set({ is_instance_admin: true, deactivated_at: off ? new Date() : null })
          .where('id', '=', who.user.id)
          .execute()
      await admin(me)
      expect((await lockForRollback(pool)).adminLeft).toBe(false)
      await admin(other, true)
      expect((await lockForRollback(pool)).adminLeft).toBe(false)
      await admin(other)
      expect((await lockForRollback(pool)).adminLeft).toBe(true)
    })
  })
})

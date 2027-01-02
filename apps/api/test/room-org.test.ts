/** 룸과 잠금은 조직마다 따로다 — 다른 조직이 같은 프로젝트 ID 를 대도 닿지 않는다. 방송 하나의 권한 확인은 연결 수와 무관한 질의 하나다. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLockStore } from '../src/lock/store'
import { createTenants, DEFAULT_ORG_ID } from '../src/tenant'
import { createBroadcaster } from '../src/ws/broadcast'
import { roomOf } from '../src/ws/room-key'
import { InMemoryRoomRegistry, type RoomConnection } from '../src/ws/rooms'
import { createProject, resetRealData, signup, withProxiedRealApi, sessionIdOf } from './helpers'

const OTHER_ORG = { orgId: '00000000-0000-7000-8000-0000000000ff' }

beforeEach(resetRealData)
afterEach(resetRealData)

describe('조직마다 따로인 룸', () => {
  it('다른 조직의 같은 프로젝트 ID 로는 룸 · 잠금 · 방송에 닿지 않는다', async () => {
    await withProxiedRealApi(async (ctx) => {
      const owner = await signup(ctx)
      const project = await createProject(ctx, owner.cookie)
      const mine = { orgId: DEFAULT_ORG_ID }
      const rooms = new InMemoryRoomRegistry()
      const locks = createLockStore()
      const received: string[] = []
      const closed: string[] = []
      const join = (id: string, orgId: string): RoomConnection => {
        const tenant = createTenants(ctx.db, 'roles', async () => true)(orgId)
        const connection: RoomConnection = {
          id,
          tenant,
          projectId: project.id,
          room: roomOf(tenant, project.id),
          userId: owner.user.id,
          userName: owner.user.name,
          sessionId: 'session',
          membershipEpoch: 0,
          send: () => received.push(id),
          close: () => closed.push(id),
          closeWhenIdle: () => closed.push(id),
        }
        rooms.join(connection)
        return connection
      }
      join('mine', mine.orgId)
      join('theirs', OTHER_ORG.orgId)
      const broadcaster = createBroadcaster(rooms, locks, async (ids) => new Set(ids))

      expect(await broadcaster.send(roomOf(mine, project.id), { type: 'pong' })).toBe(1)
      expect([received, closed]).toEqual([['mine'], []])

      const claim = { pageId: 'pg', nodeIds: ['n'], connectionId: 'mine', userId: owner.user.id, userName: '나' }
      locks.hold({ ...claim, room: roomOf(mine, project.id) })
      expect(locks.liveIn(roomOf(OTHER_ORG, project.id))).toEqual([])
      expect(locks.releasePages(roomOf(OTHER_ORG, project.id), ['pg'])).toBe(false)
      expect(locks.liveIn(roomOf(mine, project.id))).toHaveLength(1)
    })
  })

  it('연결 50 에 방송해도 권한 확인의 질의는 둘이다 — 세션과 멤버', async () => {
    await withProxiedRealApi(async (ctx) => {
      const owner = await signup(ctx)
      const project = await createProject(ctx, owner.cookie)
      const { rooms, broadcast } = ctx.app.realtime
      let received = 0
      const sessionId = await sessionIdOf(ctx.db, owner.cookie)
      const tenant = createTenants(ctx.app.db as never, 'roles', async () => true)(DEFAULT_ORG_ID)
      for (let i = 0; i < 50; i += 1) {
        rooms.join({
          id: `c${i}`,
          tenant,
          projectId: project.id,
          room: roomOf(tenant, project.id),
          userId: owner.user.id,
          userName: owner.user.name,
          sessionId,
          membershipEpoch: 0,
          send: () => (received += 1),
          close: () => undefined,
          closeWhenIdle: () => undefined,
        })
      }
      const checks = ctx.proxy.countQueries('join project_members m on')
      const sessions = ctx.proxy.countQueries('from core.session s')
      const begins = ctx.proxy.countQueries('set local role')
      expect(await broadcast.send(roomOf(tenant, project.id), { type: 'pong' })).toBe(50)
      expect({ received, checks: checks.count, sessions: sessions.count, transactions: begins.count }).toEqual({
        received: 50,
        checks: 1,
        sessions: 1,
        transactions: 1,
      })
    })
  })
})

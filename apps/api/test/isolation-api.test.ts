/**
 * **한 DB 에 조직 둘을 섬기는 앱을 하나씩 세우고, 같은 사람이 둘에 로그인한다.** 세션은 서버의 것이라 두 앱이 함께 쓴다. 주소로는 아직 조직을 오갈 수
 * 없어 앱마다 조직을 정해 준다(`BuildAppOptions.orgId`).
 */
import { readFileSync } from 'node:fs'
import type { FastifyInstance } from 'fastify'
import { strFromU8, unzipSync } from 'fflate'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { buildApp } from '../src/app'
import { png } from './asset-samples'
import { getAppDb, getTestDb, resetRealData, signup, testConfig } from './helpers'

const B = '01890000-0000-7000-8000-000000000002'
const THEME = readFileSync(new URL('./fixtures/0.1.2/sample.wbtheme', import.meta.url))
const IMAGE = png(3, 2)

let apps: FastifyInstance[] = []
async function clear(): Promise<void> {
  await resetRealData()
  // 시스템 테마는 남기는 청소라 다른 조직의 것은 여기서 지운다.
  await getTestDb().deleteFrom('theme_packages').where('org_id', '=', B).execute()
}
beforeAll(clear)
afterAll(async () => {
  await Promise.all(apps.map((app) => app.close()))
  await clear()
})

it('같은 사람이 조직마다 다른 프로젝트 · 테마 · 개인 모듈 · 개인 이미지를 갖고, 다른 조직의 것은 404 다', async () => {
  const start = (orgId?: string) => buildApp({ db: getAppDb(), config: testConfig(), ...(orgId === undefined ? {} : { orgId }) })
  apps = [await start(), await start(B)]
  const boss = await signup({ app: apps[0]!, db: getTestDb() })
  await getTestDb().updateTable('users').set({ is_instance_admin: true }).where('id', '=', boss.user.id).execute()
  const as = (app: FastifyInstance) => async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: object, type?: string) => {
    const res = await app.inject({
      method,
      url: `/api${url}`,
      cookies: boss.cookie,
      ...(body === undefined ? {} : { payload: body }),
      ...(type === undefined ? {} : { headers: { 'content-type': type } }),
    })
    return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.rawPayload }
  }
  const [a, b] = [as(apps[0]!), as(apps[1]!)]

  // 두 조직이 같은 slug · 같은 테마 판 · 같은 그림을 따로 갖는다.
  const made = []
  for (const [name, call] of [
    ['가', a],
    ['나', b],
  ] as const) {
    const project = await call('POST', '/projects', { name, slug: 'shop' })
    expect([project.status, project.body.themeId ?? 'system-admin']).toEqual([201, 'system-admin'])
    const theme = await call('POST', '/admin/theme-packages', THEME, 'application/zip')
    expect(theme.status, JSON.stringify(theme.body)).toBe(201)
    const P = `/projects/${project.body.id}`
    const menu = await call('POST', `${P}/menu`, { parentId: null, title: name })
    const page = await call('POST', `${P}/pages`, { menuNodeId: menu.body.id, title: name })
    const image = await call('POST', `${P}/assets`, IMAGE, 'image/png')
    expect([menu.status, page.status, image.status]).toEqual([201, 201, 201])
    made.push({
      call,
      P,
      id: project.body.id as string,
      page: page.body.id as string,
      menu: menu.body.id as string,
      image: image.body.id as string,
    })
  }
  const [mine, theirs] = made as [(typeof made)[0], (typeof made)[0]]
  expect(theirs.image).toBe(mine.image)

  for (const [{ call, P }, other] of [
    [mine, theirs],
    [theirs, mine],
  ] as const) {
    expect((await call('GET', '/projects')).body.map((project: { id: string }) => project.id)).toEqual([P.slice('/projects/'.length)])
    for (const [method, url, body] of [
      ['GET', other.P],
      ['PATCH', other.P, { name: '바꿈' }],
      ['DELETE', other.P],
      ['GET', `${other.P}/tree`],
      ['GET', `${other.P}/members`],
      ['GET', `${other.P}/snapshots`],
      ['GET', `${other.P}/assets/${other.image}`],
      ['GET', `${other.P}/pages/${other.page}`],
      ['GET', `${P}/pages/${other.page}`],
      ['PATCH', `${P}/pages/${other.page}`, { title: '바꿈' }],
      ['DELETE', `${P}/pages/${other.page}`],
      ['DELETE', `${P}/menu/${other.menu}`],
    ] as const) {
      expect((await call(method, url, body)).status, `${method} ${url}`).toBe(404)
    }
  }

  // 개인 이미지는 한 조직에 담은 것이 다른 조직에서 안 보인다.
  expect((await a('POST', '/me/assets/claim', { ids: [mine.image], from: { projectId: mine.id } })).status).toBeLessThan(300)
  expect((await a('GET', `/me/assets/${mine.image}`)).status).toBe(200)
  expect((await b('GET', `/me/assets/${mine.image}`)).status).toBe(404)

  const nodes = [{ id: 'n_button01', type: 'Button', props: { label: '저장' } }]
  const module = await a('POST', '/me/modules', { name: '내 단추', nodes })
  expect(module.status, JSON.stringify(module.body)).toBe(201)
  expect((await a('GET', '/me/modules')).body.modules).toHaveLength(1)
  expect((await b('GET', '/me/modules')).body.modules).toEqual([])
  expect((await b('DELETE', `/me/modules/${module.body.module.id}`)).status).toBe(404)

  // 내보낸 묶음에 다른 조직의 것이 없다.
  const zip = await b('GET', `${theirs.P}/export?format=html`)
  expect(zip.status).toBe(200)
  const files = Object.entries(unzipSync(new Uint8Array(zip.body as Buffer)))
  const carrying = (id: string) => files.filter(([name, bytes]) => name.includes(id) || strFromU8(bytes).includes(id)).map(([name]) => name)
  expect(carrying(theirs.page).length).toBeGreaterThan(0)
  expect(carrying(mine.page)).toEqual([])

  // 한 조직의 프로젝트를 지워도 다른 조직의 같은 그림이 남는다.
  expect((await a('DELETE', mine.P)).status).toBeLessThan(300)
  const kept = await b('GET', `${theirs.P}/assets/${theirs.image}`)
  expect([kept.status, Buffer.compare(kept.body as Buffer, IMAGE)]).toEqual([200, 0])
}, 60_000)

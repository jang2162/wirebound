/**
 * **스냅샷 목록의 줄이 상자 안에서 접힌다.** 안전망 스냅샷의 설명은 서버가 복원마다 만드는 긴 글(끝에 끊을 자리 없는 uuid)이라, 칸들이 한 줄을
 * 다투면 설명이 몇 px 폭으로 눌려 한 글자씩 흐르고 «이 상태로 되돌리기» 가 상자 밖으로 잘린다.
 *
 * 값: 상자의 가로 넘침 0 · 설명 폭 ≥ 줄의 절반 · 되돌리기 단추가 상자 안이고 글이 한 줄 · 저장 폼의 칸 · 단추가 상자 안. 창 1440 · 390.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { editorStackPrerequisite, startEditorStack, type EditorStack } from './editor-stack'

const 전제 = await editorStackPrerequisite()
if (!전제.ok) {
  // eslint-disable-next-line no-console
  console.log(`[에디터 실브라우저 판] 건너뛴다 — ${전제.reason}`)
}

describe.skipIf(!전제.ok)('스냅샷 목록의 줄 — 실브라우저', () => {
  let stack: EditorStack

  beforeAll(async () => {
    if (!전제.ok) return
    stack = await startEditorStack(전제)
  })

  afterAll(async () => {
    if (stack === undefined) return
    const { before, after } = await stack.close()
    expect(before.processes).toBeGreaterThan(0)
    expect(before.listeningPorts.length).toBeGreaterThanOrEqual(2)
    expect(before.databases).toBe(1)
    expect(after).toEqual({ processes: 0, listeningPorts: [], databases: 0 })
  })

  it('긴 설명이 든 줄이 상자 안에서 접힌다(창 1440 · 390)', async () => {
    const alice = await stack.login(stack.users.alice)
    const call = (method: string, path: string, body?: unknown) => stack.request(alice, method, path, body)
    const project = await call('POST', '/projects', { name: '줄 접힘', slug: `snapshot-row-${Date.now().toString(36)}` })
    const id = String(project.body.id)
    const saved = await call('POST', `/projects/${id}/snapshots`, { tag: 'v1' })
    expect(saved.status).toBe(201)
    const restored = await call('POST', `/projects/${id}/snapshots/${saved.body.id}/restore`)
    expect(restored.status, JSON.stringify(restored.body)).toBe(200)

    for (const width of [1440, 390]) {
      const { context, page } = await stack.openTab(stack.users.alice, { viewport: { width, height: 900 } })
      try {
        await page.goto(`/projects/${id}`)
        await page.getByRole('button', { name: '더 보기', exact: true }).click()
        await page.getByRole('menuitem', { name: '스냅샷' }).click()
        await page.locator('section[aria-label="스냅샷 목록"] li').nth(1).waitFor()
        await page.waitForTimeout(400)
        const got = await page.evaluate(() => {
          const box = document.querySelector('[role="group"][aria-label="스냅샷"]')!
          const frame = box.closest(':is(dialog, [role="dialog"])')!.getBoundingClientRect()
          const inside = (el: Element) => {
            const rect = el.getBoundingClientRect()
            return rect.left >= frame.left - 0.5 && rect.right <= frame.right + 0.5
          }
          // 설명 — 복원 직전 상태를 말하는 가장 긴 글을 바로 든 요소.
          const desc = [...box.querySelectorAll('li *')].find(
            (el) => el.childElementCount === 0 && (el.textContent ?? '').includes('복원하기 전 상태'),
          )!
          const buttons = [...box.querySelectorAll('button')]
          return {
            over: box.scrollWidth - box.clientWidth,
            descShare: desc.getBoundingClientRect().width / desc.closest('li')!.getBoundingClientRect().width,
            buttons: buttons.length,
            outside: [...buttons, ...box.querySelectorAll('input')].filter((el) => !inside(el)).length,
            wrapped: buttons.filter((el) => el.scrollWidth > el.clientWidth + 1).length,
          }
        })
        // eslint-disable-next-line no-console
        console.log(`[스냅샷 줄 ${width}] ${JSON.stringify(got)}`)
        expect(got.buttons).toBeGreaterThanOrEqual(3)
        expect(got.descShare, `${width}`).toBeGreaterThan(0.5)
        expect({ over: got.over, outside: got.outside, wrapped: got.wrapped }, `${width}`).toEqual({ over: 0, outside: 0, wrapped: 0 })
      } finally {
        await context.close()
      }
    }
  })
})

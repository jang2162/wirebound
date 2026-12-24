/**
 * **우측 패널에서 글을 치다 마우스로 다른 탭을 눌러도 친 글이 저장된다**(`src/routes/editor.tsx` 의 `leaveField`). 상호작용 탭의 글 칸은 blur 에
 * 커밋하고 내려갈 때 초안을 넘기는 길이 없어, 본문이 blur 보다 먼저 내려가면 친 글이 사라진다. 한글은 조합 도중(CDP `Input.imeSetComposition`)도 잰다.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { editorStackPrerequisite, poll, RIGHT_TABS, startEditorStack, type EditorStack, type Session } from './editor-stack'

const 전제 = await editorStackPrerequisite()
if (!전제.ok) {
  // eslint-disable-next-line no-console
  console.log(`[에디터 실브라우저 판] 건너뛴다 — ${전제.reason}`)
}

describe.skipIf(!전제.ok)('우측 패널 — 치다가 탭을 누른다 — 실브라우저', () => {
  let stack: EditorStack
  let alice: Session

  beforeAll(async () => {
    if (!전제.ok) return
    stack = await startEditorStack(전제)
    alice = await stack.login(stack.users.alice)
  })

  afterAll(async () => {
    await stack?.close()
  })

  const call = async (method: string, path: string, body?: unknown) => {
    const answer = await stack.request(alice, method, path, body)
    if (answer.status >= 300) throw new Error(`${method} ${path} ${answer.status} ${JSON.stringify(answer.body)}`)
    return answer.body
  }

  it.each([
    ['페이지 경로', '치는 도중'],
    ['페이지 경로', '조합 도중'],
    ['값', '치는 도중'],
    ['값', '조합 도중'],
  ] as const)('상호작용의 «%s» 칸 — %s에 «페이지 정보» 탭을 눌러도 친 글이 서버에 선다', async (field, how) => {
    const project = await call('POST', '/projects', { name: '치던 글', slug: `leave-${Date.now().toString(36)}` })
    const menu = await call('POST', `/projects/${project.id}/menu`, { parentId: null, title: '메뉴' })
    const made = await call('POST', `/projects/${project.id}/pages`, { menuNodeId: menu.id, title: '페이지' })
    const P = `/projects/${project.id}/pages/${made.id}`
    const actions = [
      { type: 'navigate', target: '/옛' },
      { type: 'setProp', target: 'n_text', prop: 'content', value: '/옛' },
    ]
    await call('PATCH', `${P}/ops`, {
      baseSeq: 0,
      ops: [
        {
          op: 'add',
          path: '/root/children/0',
          value: { id: 'n_btn', type: 'Button', props: { label: '단추' }, interactions: [{ on: 'click', actions }] },
        },
        { op: 'add', path: '/root/children/1', value: { id: 'n_text', type: 'Text', props: { content: '글' } } },
      ],
    })
    const { context, page } = await stack.openTab(stack.users.alice)
    try {
      await page.goto(P)
      await page.locator('[data-tree-id="n_btn"] .wb-shell-structure-node').click()
      const tab = (name: string) => page.locator(RIGHT_TABS, { hasText: name })
      await tab('상호작용').click()
      const input = page.getByRole('textbox', { name: field, exact: true })
      await input.click()
      await page.keyboard.press('End')
      await page.keyboard.type('새')
      if (how === '조합 도중') {
        const cdp = await context.newCDPSession(page)
        await cdp.send('Input.imeSetComposition', { selectionStart: 1, selectionEnd: 1, text: '글' })
      } else {
        await page.keyboard.type('글')
      }
      expect(await input.inputValue()).toBe('/옛새글')
      await tab('페이지 정보').click()
      await page.getByRole('textbox', { name: '페이지 이름', exact: true }).waitFor()

      const at = field === '값' ? 1 : 0
      const saved = async (): Promise<string> => {
        const action = (await call('GET', P)).schema.root.children[0].interactions[0].actions[at]
        return at === 1 ? action.value : action.target
      }
      expect(await poll('친 글이 저장된다', saved, (value) => value !== '/옛', 4_000).catch(saved)).toBe('/옛새글')
    } finally {
      await context.close()
    }
  })
})

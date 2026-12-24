/** editor 대조 — 훑기가 입구마다 쓰기에 닿는다. 도구는 `./viewer-readonly-harness` 가 갖는다(머리말 · 사각 · 대조의 뜻). 나머지 몫은 `viewer-readonly-reach-nodes.test.tsx`. */
import { describe, expect, it } from 'vitest'
import { REACH_SHARES, sweepEditor } from './viewer-readonly-harness'

describe('viewer 는 에디터에서 쓰기를 내지 않는다', () => {
  it('editor 로 훑으면 고른 상태마다 모든 입구에서 쓰기가 나온다 — 훑기가 닿는다는 대조(선택 없음 · 루트)', async () => {
    const selections = REACH_SHARES[0]
    const wire = await sweepEditor('editor', { selections })
    expect(wire.unrouted).toEqual([])
    expect(wire.missed).toEqual(Object.fromEntries(selections.map((one) => [one.name, []])))
  }, 300_000)
})

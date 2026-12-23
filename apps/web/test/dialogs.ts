/**
 * 되돌릴 수 없는 일을 묻는 확인 창을 이름으로 찾는다. 역할이 `alertdialog` 인 창과 `dialog` 인 창(고칠 칸이 함께 든 것)을 모두 받는다 —
 * 케이스가 재는 것은 «묻고 나서 보낸다» 이지 역할의 갈래가 아니다.
 */
import { screen, waitFor } from '@testing-library/react'

export function queryAsk(name?: string): HTMLElement | null {
  const by = name === undefined ? {} : { name }
  return screen.queryByRole('alertdialog', by) ?? screen.queryByRole('dialog', by)
}

export function findAsk(name: string): Promise<HTMLElement> {
  return waitFor(() => {
    const box = queryAsk(name)
    if (box === null) throw new Error(`확인 창 «${name}» 이 없다`)
    return box
  })
}

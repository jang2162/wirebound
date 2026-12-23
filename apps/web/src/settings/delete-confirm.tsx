/**
 * 프로젝트 삭제 확인. **프로젝트 이름을 정확히 입력해야 확정 버튼이 열린다**.
 *
 * **메뉴 삭제와 손해의 크기가 다르다.** 메뉴는 자식이 있으면 서버가 409로 막지만
 * (`하위 메뉴나 페이지가 있어 삭제할 수 없습니다`), **프로젝트는 아무것도 막지 않는다.**
 *
 * **딸린 행이 전부 함께 지워진다(`ON DELETE CASCADE`).** 메뉴(부모·자식)·페이지·멤버·
 * revision이 있는 프로젝트에 `DELETE`를 보내면 **204**이고, 그 뒤 네 표(`menu_nodes` ·
 * `pages` · `project_members` · `revisions`)에서 그 프로젝트의 행이 전부 **0**이 된다.
 * 다시 재는 자리: `apps/api/test/projects.test.ts`의 프로젝트 삭제 케이스들(메뉴·페이지·멤버 —
 * `revisions`는 그 케이스들이 재지 않는다).
 *
 * **문안에 수를 적지 않는다.** 무엇이 얼마나 딸려 있는지는 프로젝트마다 다르고, 화면은 그것을
 * 세지 않는다 — 부류로 적는다(*"수를 적으면 그 수가 틀린다"*).
 *
 * **확인은 창이다**(`shell/ask-dialog.tsx`) — 실패하면 `onConfirm` 이 던진 문장이 창 안에 서고 친 이름은 남는다.
 *
 * **입력을 `trim`하지 않는다 — 재서 정했다.** 서버는 이름을 정규화하지 않는다(실측:
 * `'  앞뒤 공백  '`으로 만들면 그대로 돌아온다). 즉 **공백만 다른 두 프로젝트가 함께 있을 수
 * 있고**, 입력을 다듬으면 `'가 '`와 `'가'` 중 어느 것을 확인한 것인지 갈리지 않는다. 확인의
 * 하중이 *"어느 것을 지우는지 안다"*이므로 정확히 일치로 둔다.
 *
 * **다만 두 쪽을 NFC 로 편 뒤 견준다.** 서버는 이름을 NFC 로도 펴지 않아 조합형(NFD)으로 붙여 만든 이름은 완성형 자판 입력과
 * 글자가 다르다 — 글자 그대로 견주면 보이는 이름을 그대로 쳐도 영영 안 열린다. NFC 로 펴도 보이는 글자가 같은 두 이름만 같아지고,
 * 지우는 대상은 이름이 아니라 이 프로젝트의 id 라 다른 프로젝트를 지우지 않는다. 대소문자 · 공백은 보이는 글자가 달라 그대로 가른다.
 */
import { useState, type ReactElement } from 'react'
import { Field, TextInput } from '@develma/ui'
import type { ProjectDetail } from '../api/types'
import { AskDialog } from '../shell/ask-dialog'

/** 무엇이 함께 사라지는지. **수를 적지 않고 부류로 적는다**(위 머리말). */
const CASCADE_NOTICE = '메뉴·페이지·편집 이력과 멤버가 함께 사라집니다. 되돌릴 수 없습니다.'

export function DeleteConfirm(props: {
  project: ProjectDetail
  open: boolean
  /** 지운다. 실패하면 서버 문장을 `Error` 로 던진다. */
  onConfirm: () => Promise<void>
  onClose: () => void
}): ReactElement {
  const [typed, setTyped] = useState('')
  const [seen, setSeen] = useState(props.open)
  if (seen !== props.open) {
    setSeen(props.open)
    setTyped('')
  }
  return (
    <AskDialog
      isOpen={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
      tone="danger"
      title="프로젝트를 삭제할까요?"
      description={CASCADE_NOTICE}
      confirmLabel="삭제 확정"
      cancelLabel="삭제 취소"
      // **정확히 일치할 때만 활성이다**(NFC 로 편 뒤). 여기서 `trim`하지 않는 근거 · NFC 로 펴는 근거는 머리말에 있다.
      isConfirmDisabled={typed.normalize('NFC') !== props.project.name.normalize('NFC')}
      onConfirm={props.onConfirm}
    >
      <Field label="삭제하려면 프로젝트 이름을 입력하세요">
        <TextInput
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          // 부품은 칸의 Enter 를 확정 단추로 보낸다. 이름을 다 치고 Enter 를 누르는 순간 지워지면 안 된다 — 단추를 따로 누르게 한다.
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault()
          }}
        />
      </Field>
    </AskDialog>
  )
}

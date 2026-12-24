/**
 * 비밀번호 칸(라벨 · 오류까지) + 칸 안 오른쪽의 «보기» 토글 — 로그인(`routes/login.tsx`)과 새 비밀번호 두 칸(`account/new-password-fields.tsx`)이 함께 쓴다.
 *
 * **토글의 이름은 «<칸 라벨> 보기» · «<칸 라벨> 숨기기» 로 바뀐다**(`aria-pressed` 를 함께 두지 않는다 — 이름과 누름 상태가 같은 사실을 두 번
 * 말한다). 칸 라벨을 이름에 넣는 것은 새 비밀번호 화면에 칸이 둘이라 «보기» 둘을 가를 수 없어서다. 그래서 Playwright `getByLabel('<칸 라벨>')`
 * (부분 일치)은 이 단추에도 맞는다 — 칸을 찾는 실브라우저 케이스는 `exact: true` 로 찾는다.
 *
 * **포인터로 누르면 포커스는 칸에 남는다** — 단추의 `mousedown` 기본 동작(포커스 옮김)을 막는다. 친 글을 확인하고 이어 치는 손이 칸을 다시
 * 누르지 않게 하려는 것이다. 키보드로 단추에 와서 누른 판은 포커스가 단추에 남는다(Tab 차례를 되돌리지 않는다).
 *
 * **폼을 제출하면 다시 가린다** — 실패해 화면에 머무는 동안 비밀번호가 글로 남지 않게 한다(성공한 판은 화면을 떠난다). 칸이 든 폼의 `submit` 을
 * 직접 듣는 것은 세 화면(로그인 · 가입 · 재설정)의 제출 함수를 고치지 않으려는 것이다. 폼의 리스너는 React 의 `onSubmit`(뿌리에서 받는다)보다
 * 먼저 돌고 `flushSync` 로 그 자리에서 그리므로, 제출을 받는 쪽은 `type` 이 password 인 칸을 본다.
 */
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { flushSync } from 'react-dom'
import { Button, Field, TextInput, useFieldControl } from '@develma/ui'

/**
 * `ui` 의 `PasswordInput` 을 안 쓰는 까닭: 보임을 부품이 혼자 갖고 있어 제출할 때 다시 가릴 수 없고, 누르면 포커스가 단추로 간다.
 * TODO(develma-ui): 보임을 밖에서 정할 수 있게 되면 그것으로 바꾼다. 0.10.1 에는 없다.
 */
export function PasswordField(props: {
  /** 칸의 라벨 글. */
  label: string
  /** 토글 이름에 쓸 짧은 이름 — 없으면 라벨이다. */
  toggleLabel?: string
  autoComplete: 'current-password' | 'new-password'
  value: string
  disabled?: boolean
  /** 이 칸이 틀린 까닭 — 칸 바로 밑에 선다. */
  error?: string | null
  onChange: (value: string) => void
}): ReactElement {
  const error = props.error ?? null
  return (
    <Field label={props.label} isInvalid={error !== null} errorMessage={error === null ? undefined : <span role="alert">{error}</span>}>
      <PasswordBox
        name={props.toggleLabel ?? props.label}
        autoComplete={props.autoComplete}
        value={props.value}
        disabled={props.disabled}
        onChange={props.onChange}
      />
    </Field>
  )
}

function PasswordBox(props: {
  name: string
  autoComplete: 'current-password' | 'new-password'
  value: string
  disabled: boolean | undefined
  onChange: (value: string) => void
}): ReactElement {
  const { id } = useFieldControl<{ id?: string }>({})
  const [shown, setShown] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const form = input.current?.form
    if (form === null || form === undefined) return
    const hide = (): void => flushSync(() => setShown(false))
    form.addEventListener('submit', hide)
    return () => form.removeEventListener('submit', hide)
  }, [])
  return (
    <TextInput
      ref={input}
      type={shown ? 'text' : 'password'}
      autoComplete={props.autoComplete}
      spellCheck={false}
      autoCapitalize="off"
      value={props.value}
      disabled={props.disabled}
      onChange={(event) => props.onChange(event.target.value)}
      suffix={
        <Button
          size="sm"
          color="neutral"
          buttonStyle="plain"
          sizing="compact"
          aria-label={`${props.name} ${shown ? '숨기기' : '보기'}`}
          aria-controls={id}
          disabled={props.disabled}
          preventFocusOnPress
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setShown((value) => !value)}
        >
          {shown ? '숨기기' : '보기'}
        </Button>
      }
    />
  )
}

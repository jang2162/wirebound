/** 역할이 화면에 보이는 이름. API · CLI 의 값은 `owner` · `editor` · `viewer` 그대로다. */
export const ROLE_NAMES = { owner: '소유자', editor: '편집자', viewer: '열람자' } as const satisfies Record<string, string>

export function roleName(role: string): string {
  return ROLE_NAMES[role as keyof typeof ROLE_NAMES] ?? role
}

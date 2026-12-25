declare const roomKey: unique symbol

/**
 * 룸과 잠금의 열쇠. 조직과 프로젝트를 함께 담아, 다른 조직이 같은 프로젝트 ID 를 대도 다른 룸이다.
 * 글자를 그대로 못 넘기게 타입을 따로 둔다 — 프로젝트 ID 를 넘기면 타입 검사에서 걸린다.
 */
export type RoomKey = string & { readonly [roomKey]: true }

export const roomOf = (tenant: { readonly orgId: string }, projectId: string): RoomKey =>
  `org:${tenant.orgId}:project:${projectId}` as RoomKey

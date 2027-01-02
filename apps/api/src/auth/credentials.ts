/**
 * 가입하는 사람의 이메일과 이름이 무엇을 통과하는가. 비밀번호의 규칙은 로그인 꾸러미가 갖는다 — 정하는 자리가 첫 설정 · 가입 · 복구 ·
 * 바꾸기로 여럿이라 한곳에 있어야 한다.
 */
import { z } from 'zod'
import { HIDDEN_CHAR_IN_NAME, hasHiddenChar } from './hidden-chars'

/**
 * `.email()`은 형식만 검증한다 — 정규화(소문자화)는 이 스키마의 `.transform()`이 한다.
 * 이후 `repos/users.ts`는 이미 정규화된 이메일만 받는다고 가정한다.
 *
 * zod 기본 정규식(`regexes.email`)을 그대로 쓴다 — 로컬 파트를 ASCII로 제한한다.
 * 국제화 로컬 파트 지원은 이 도구가 메일을 보내지도 않는 시점에 저장 데이터의
 * 게이트만 느슨하게 할 뿐 실질적인 이득이 없는 별도의 제품 결정이라, 여기서
 * 임의로 넓히지 않는다.
 */
export const NormalizedEmail = z.email().transform((value) => value.toLowerCase())

/**
 * 사용자 표시 이름. `users.name`이 `NOT NULL`이라 빈 문자열을 받지 않는다. **숨는 글자(제어 · 방향 제어 · 폭 없는 글자)를 거절한다** —
 * 표와 범위는 `./hidden-chars.ts`. 이 자를 지나는 입구는 초대 링크 가입이다.
 */
export const DisplayName = z
  .string()
  .min(1)
  .max(80)
  .refine((name) => !hasHiddenChar(name), { error: HIDDEN_CHAR_IN_NAME })

import type { RegisteredRoute } from '../src/app'
import { ORG_PREFIX } from '../src/http/org-scope'

/**
 * `buildApp` 의 `onRoute` 에 줄 것 — 조직 주소를 뺀 라우트를 모은다. 두 주소는 같은 라우트 함수를 나눠 쓰고, 짝과 가드가 같은지는
 * `orgs.test.ts` 가 전수로 잰다. 그래서 다른 전수조사는 한쪽만 본다.
 */
export function legacyRoutes(into: RegisteredRoute[]): (route: RegisteredRoute) => void {
  return (route) => {
    if (!route.url.startsWith(ORG_PREFIX)) into.push(route)
  }
}

import { defineConfig } from 'vitest/config'
import base from './vitest.browser.config'

/** Capturebound 에 올릴 화면을 찍는다. 시험이 아니다 — `pnpm captures`(docs/guides/captures.md). */
export default defineConfig({
  ...base,
  // 에이전트가 돌리면 vitest 가 통과한 시험의 출력을 숨긴다. 웹 캡처의 경고가 보이게 한다.
  test: { ...base.test, reporters: ['default'], include: ['apps/web/build-test/captures.ts'], env: { EDITOR_STACK_BUNDLE: 'build' } },
})

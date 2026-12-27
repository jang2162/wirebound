import { defineConfig } from 'vitest/config'
import base from './vitest.browser.config'

/** Capturebound 에 올릴 화면을 찍는다. 시험이 아니다 — `pnpm captures`(docs/guides/captures.md). */
export default defineConfig({
  ...base,
  test: { ...base.test, include: ['apps/web/build-test/captures.ts'], env: { EDITOR_STACK_BUNDLE: 'build' } },
})

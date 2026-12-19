import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/**
 * `wb-theme dev` 의 갤러리 클라이언트를 미리 빌드한다(`dist/client/`). 템플릿을 설치하는 기계에는 비공개 패키지(renderer ·
 * schema · themes · theme-gallery)가 없어 dev 서버가 그 소스를 풀 수 없다 — 그래서 여기서 묶는다.
 *
 * **react · react-dom · theme-sdk 는 밖에 둔다.** dev 서버가 작성자 프로젝트의 것 한 벌로 푼다(`dev.ts` 의 `resolve.dedupe`).
 * 여기서 SDK 를 묶으면 갤러리의 렌더러가 연 `NodeContext` 와 작성자의 뷰가 쓰는 `Root` 가 다른 사본이 되어 `Root` 가 던지고
 * 모든 칸이 폴백이 된다. `virtual:wb-theme-entry` 는 dev 서버가 작성자의 진입으로 잇는 이름이다.
 */
function emitStatic(): Plugin {
  return {
    name: 'wb-theme-client-static',
    generateBundle() {
      for (const name of ['index.html', 'frame.html', 'favicon.svg']) {
        this.emitFile({ type: 'asset', fileName: name, source: readFileSync(new URL(`./src/client/${name}`, import.meta.url), 'utf8') })
      }
    },
  }
}

/**
 * 클라이언트에 묶인 npm 패키지의 라이선스 글을 `dist/client/THIRD_PARTY_LICENSES.txt` 로 낸다 — 묶으면 그 패키지의 `LICENSE` 가 함께 안
 * 가는데 MIT 는 고지를 같이 배포하라고 한다. 목록은 실제로 묶인 모듈에서 뽑는다(손으로 적으면 의존이 바뀔 때 빠진다). 라이선스 파일이
 * 없는 패키지가 묶이면 던진다.
 */
function thirdPartyLicenses(): Plugin {
  return {
    name: 'wb-theme-client-licenses',
    generateBundle(_, bundle) {
      const notices = new Map<string, string>()
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue
        for (const [id, module] of Object.entries(output.modules)) {
          if (module.renderedLength === 0) continue
          const inside = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id.replace(/^\0/, ''))
          if (inside === null) continue
          const dir = inside[1]!
          const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
            name: string
            version: string
            license?: string
          }
          const file = readdirSync(dir).find((name) => /^licen[cs]e(\.(md|txt))?$/i.test(name))
          if (file === undefined) this.error(`${manifest.name}@${manifest.version} 을 묶는데 라이선스 파일이 없습니다 — ${dir}`)
          notices.set(
            `${manifest.name}@${manifest.version}`,
            `${manifest.name}@${manifest.version} (${manifest.license ?? 'see below'})\n\n${readFileSync(join(dir, file), 'utf8').trim()}\n`,
          )
        }
      }
      const body = [...notices.keys()].sort().map((key) => notices.get(key)!)
      this.emitFile({
        type: 'asset',
        fileName: 'THIRD_PARTY_LICENSES.txt',
        source: ['The files in this directory include code from the following npm packages.\n', ...body].join(`\n${'-'.repeat(80)}\n\n`),
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), emitStatic(), thirdPartyLicenses()],
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    minify: false,
    lib: {
      entry: { shell: 'src/client/shell.tsx', frame: 'src/client/frame.tsx' },
      formats: ['es'],
    },
    rollupOptions: {
      external: [/^react(\/|$)/, /^react-dom(\/|$)/, /^@wirebound\/theme-sdk(\/|$)/, 'virtual:wb-theme-entry'],
    },
  },
})

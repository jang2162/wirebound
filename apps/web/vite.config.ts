import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { resolveApiProxyTarget } from './config/api-proxy-target'

/** `apps/api/.env` — 포트가 사는 **한 자리**. */
const API_ENV_URL = new URL('../api/.env', import.meta.url)

/**
 * `apps/api/.env`를 읽는다. **새 의존을 들이지 않는다** — `node:util`의 `parseEnv`가
 * 그 일을 한다(Node 20.12+ — 하한은 루트 `package.json` 의 `engines`). `process.loadEnvFile()`도
 * 같은 순서를 내지만 그쪽은 `process.env`를 통째로 바꾸므로 쓰지 않는다 — 접속 문자열이
 * vite 프로세스의 환경에 얹힌다.
 *
 * **파일이 없으면 빈 객체다.** `.env`를 안 만든 사람은 기본값 3001로 뜬다.
 */
function readApiEnvFile(): Record<string, string | undefined> {
  try {
    return parseEnv(readFileSync(API_ENV_URL, 'utf8')) as Record<string, string | undefined>
  } catch {
    return {}
  }
}

const apiProxyTarget = resolveApiProxyTarget({ shellEnv: process.env, fileEnv: readApiEnvFile() })

/**
 * 받은 파비콘 묶음에서 뿌리에 낼 파일. 나머지는 앱 아이콘까지 작은 크기 전용 마크로 그린 것이라 내지 않는다(`docs/guides/icons.md`). 묶을 때만
 * 낸다 — 개발 서버에는 `public/favicon.svg` 가 있다.
 */
const FAVICONS = ['favicon.ico', 'favicon-96x96.png']

const favicons: Plugin = {
  name: 'wirebound:favicons',
  apply: 'build',
  async generateBundle() {
    for (const fileName of FAVICONS) {
      this.emitFile({ type: 'asset', fileName, source: await readFile(join(import.meta.dirname, 'brand/favicon', fileName)) })
    }
  },
}

export default defineConfig({
  plugins: [
    react(),
    favicons,
    {
      // **뜰 때 어디로 보내는지 말한다.** 터미널 둘을 나란히 놓은 사람이 눈으로
      // 가를 수 있어야 한다 — 프록시가 성공하면 vite는 그 뒤로 아무 말도 안 한다.
      name: 'wirebound:api-proxy-banner',
      configureServer(server) {
        const printUrls = server.printUrls.bind(server)
        server.printUrls = () => {
          printUrls()
          server.config.logger.info(`  ➜  API 프록시:  ${apiProxyTarget}`)
        }
      },
    },
  ],
  server: {
    // 개발 중 API를 같은 오리진으로 보이게 한다.
    // 그래야 세션 쿠키가 same-origin으로 실리고 서버에 CORS 설정이 필요 없다.
    proxy: {
      // **대상은 `apps/api/.env`의 `PORT`를 따라간다 — 손으로 맞추지 않는다.**
      // 셸 환경변수가 파일을 이기는 순서까지 api 쪽과 같다. 규칙은
      // `config/api-proxy-target.ts`가 소유하고 `test/api-proxy-target.test.ts`가 잰다.
      //
      // **`ws: true`가 없으면 실시간이 통째로 죽는다.** 실시간 라우트
      // (`/api/projects/:projectId/ws`)는 이 컨텍스트에 맞지만, vite는 업그레이드를
      // **따로** 다루면서 `opts.ws || 대상이 ws:/wss:`를 한 번 더 묻는다. 셋 다 거짓이면
      // 그 핸들러는 소켓을 닫지도 상태 코드를 쓰지도 않고 그냥 빠져나온다 — **응답
      // 바이트 0**이다. 브라우저는 `CONNECTING`에서 멈추고 `onclose`가 안 오니
      // `realtime/connection.ts`의 재연결도 안 탄다. 조용히 죽는 실패라 아무도 말하지
      // 않는다. 대상을 `ws:`로 바꾸는 것은 답이 아니다 — 같은 엔트리로 REST도 나간다.
      //
      // **`changeOrigin`은 WS에서도 `false`다.** http-proxy는 업그레이드 요청의 헤더를
      // 통째로 베끼고(`setupOutgoing`) `changeOrigin`이 손대는 것은 `Host` 하나뿐이라,
      // 세션 쿠키는 same-origin으로 그대로 실린다 — 위 같은 오리진의 근거가 그대로 선다. 그 쿠키가
      // 없으면 이 라우트의 `projectGuard('viewer')`가 막는다.
      '/api': {
        target: apiProxyTarget,
        changeOrigin: false,
        ws: true,
        // **브라우저가 끊으면 api 쪽 연결도 끊는다 — 운영의 같은 오리진 앞단이 하는 일이다.**
        // http-proxy 가 스스로 끊는 것은 둘뿐이다: 요청 본문을 다 받기 **전**의 끊김(`req`의
        // `aborted`)과, 응답이 흐르기 **시작한 뒤**의 끊김(vite 의 `proxyRes` 훅). 그 사이 —
        // **본문은 다 갔고 api 가 아직 답하지 않은 동안** — 끊으면 api 는 모른 채 끝까지 돈다.
        // 이 훅이 없으면 끊긴 내보내기 미리보기가 api 에서 워커를 끝까지 쥔다(api 는 연결이 닫히면
        // 일을 버리게 되어 있다 — `apps/api/src/services/export-worker.ts` 머리말의 표).
        //
        // **`req`가 아니라 `res`의 `close`를 듣는다.** `req`의 `close`는 본문을 다 읽으면 난다 —
        // GET 이면 곧바로다. 거기 걸면 **모든 요청이 api 의 답 전에 끊긴다.**
        // **다 보낸 뒤의 `close`는 가르지 않는다.** 그때 `destroy()`는 이미 끝난 요청에 닿아 아무
        // 일도 안 한다 — 상류가 받은 본문 · 응답 · 소켓이 `!res.writableEnded` 가드를 둔 판과
        // 같았다(쟀다: 느린 GET · 이른 응답 뒤에 본문이 이어지는 POST · 평범한 POST, 상류 연결을
        // 다시 쓰는 에이전트에서도. 가드를 더해도 아래 자는 전부 초록이다).
        // 이 훅의 자는 `test/api-proxy-abort.test.ts`다 — 무엇을 못 재는지도 거기 머리말에 있다.
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, _req, res) => {
            res.on('close', () => proxyReq.destroy())
          })
        },
      },
    },
  },
})

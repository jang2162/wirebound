/**
 * **브라우저가 보낸 요청이 이 서버의 화면에서 왔는가.** 쿠키는 브라우저가 스스로 싣는다 — 실린 쿠키는 «누구의 브라우저인가»를 말할 뿐
 * «어느 화면이 보냈는가»를 말하지 않는다. 화면은 브라우저가 싣는 두 머리로 가른다(페이지의 코드는 둘 다 못 바꾼다).
 *
 * | 머리 | 언제 오나 | 어떻게 읽나 |
 * |---|---|---|
 * | `Sec-Fetch-Site` | 요즘 브라우저가 HTTPS · localhost 로 보낼 때. **Chromium 은 WebSocket 에 안 싣는다**(쟀다) | **브라우저가 이미 견준 결과다** — `same-origin` · `none`(사람이 직접 냄)만 이 화면이다. 앞단이 `Host` 를 어떻게 바꿔도 안 흔들린다 |
 * | `Origin` | 변경 요청과 WebSocket | 위 머리가 없을 때 `Host` · `X-Forwarded-Host` 의 **호스트 이름**과 견준다 |
 *
 * 둘 다 없으면 브라우저의 화면이 낸 것이 아니다(CLI · MCP · curl) — 막지 않는다.
 *
 * **포트와 프로토콜은 안 견준다.** TLS 를 앞단이 끝내고 포트도 앞단이 바꾸므로(`https://…` 로 연 화면의 요청이 `Host: …:80` 이나 포트를
 * 뗀 `Host` 로 닿는다) 견주면 맞는 화면이 막힌다. 쿠키도 포트를 가르지 않아 같은 호스트의 다른 포트는 어차피 그 쿠키를 받는다. 그 차이는
 * `Sec-Fetch-Site` 가 오는 판에서 브라우저가 가른다.
 *
 * **`X-Forwarded-Host` 를 믿는 앞단인지 안 보고 읽는다** — 여기서 거르는 것은 남의 화면이 시킨 브라우저이고, 화면은 이 머리를 허락 없이
 * (CORS 사전 요청 없이) 못 싣는다. 직접 지어 보내는 쪽은 `Origin` 도 뺄 수 있다.
 */
export function fromAnotherOrigin(headers: Readonly<Record<string, string | string[] | undefined>>): boolean {
  const site = headers['sec-fetch-site']
  if (site !== undefined) return site !== 'same-origin' && site !== 'none'
  const origin = headers.origin
  if (origin === undefined) return false
  const from = hostnameOf(String(origin))
  if (from === null) return true
  const here = [headers.host, ...String(headers['x-forwarded-host'] ?? '').split(',')]
  return !here.some((host) => host !== undefined && hostnameOf(`http://${String(host).trim()}`) === from)
}

/** 소문자 · 퓨니코드로 맞춘 호스트 이름. 못 읽으면(`null` · 빈 값) `null`. */
function hostnameOf(url: string): string | null {
  return URL.canParse(url) ? new URL(url).hostname : null
}

export const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

/** 상태를 바꾸거나 연결을 여는 요청인가. WebSocket 의 업그레이드는 GET 으로 온다. */
export function changesState(method: string, headers: Readonly<Record<string, string | string[] | undefined>>): boolean {
  return !SAFE_METHODS.has(method) || String(headers.upgrade ?? '').toLowerCase() === 'websocket'
}

/**
 * 웹처럼 로그인해 쿠키를 낸다. 0.4 부터의 주소를 먼저 부르고, 없으면(404) 0.3 까지의 주소를 부른다 — 대본 하나를 앞 버전과 새 버전에 똑같이
 * 돌린다. 2단계 인증을 켠 계정으로는 되지 않는다.
 */
export async function signIn(server, email, password) {
  const post = (path, body) =>
    fetch(server + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: new URL(server).origin },
      body: JSON.stringify(body),
    })
  let res = await post('/api/auth/sign-in', { login: email, password })
  if (res.status === 404) res = await post('/api/auth/login', { email, password })
  const text = await res.text()
  if (!res.ok) throw new Error(`로그인하지 못했다: ${res.status} ${text}`)
  const { status = 'signed_in' } = JSON.parse(text)
  if (status !== 'signed_in') throw new Error(`2단계 인증을 켜지 않은 계정이 필요하다: ${status}`)
  return res.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
}

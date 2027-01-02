/**
 * **믿는 앞단의 목록**(`src/config.ts` 의 `TRUST_PROXY`). 모두를 믿게 되는 값은 기동에서 거절한다 — 방문자가 적어 보낸 주소를 그대로 믿으면
 * 시도 제한이 사라지고, http 로 온 CLI 의 비밀번호를 https 로 온 것으로 안다. 받아 준 값은 실물 Fastify 에 물려 잰다. 앞단이 비었거나 틀릴 때
 * CLI 가 받는 글은 `old-cli.test.ts` 가 본다.
 */
import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config'
import { TEST_DATABASE_URL, TEST_SECRETS } from './helpers'

describe('믿는 앞단(TRUST_PROXY)', () => {
  const base = { NODE_ENV: 'test', DATABASE_URL: TEST_DATABASE_URL, ...TEST_SECRETS }

  it('비면 아무도 안 믿는다 · 주소와 CIDR 을 받는다 · true 와 홉 수는 기동 거절이다', () => {
    expect(loadConfig(base).trustProxy).toEqual([])
    expect(loadConfig({ ...base, TRUST_PROXY: '' }).trustProxy).toEqual([])
    expect(loadConfig({ ...base, TRUST_PROXY: ' 10.0.0.2, 172.16.0.0/12,::1 ' }).trustProxy).toEqual(['10.0.0.2', '172.16.0.0/12', '::1'])
    for (const bad of ['true', '1', '10.0.0.0/33', 'proxy.example.com', '10.0.0.1/8/1']) {
      expect(() => loadConfig({ ...base, TRUST_PROXY: bad }), bad).toThrow(/TRUST_PROXY/)
    }
  })

  it('모든 IPv4 를 덮는 IPv6 대역 · 접두 0 은 기동 거절이다 — 까닭을 문장으로 말한다', () => {
    // IPv6 대역이 `::ffff:0:0/96`(IPv4 매핑 주소)을 통째로 덮으면 IPv4 로 붙는 클라이언트를 모두 믿는다.
    // 글자 `::a.b.c.d` 는 Fastify 가 매핑 꼴로 읽는다 — `::0.0.0.0/96` 은 `::ffff:0.0.0.0/96` 이다.
    for (const bad of [
      '::ffff:10.0.0.0/8',
      '0:0:0:0:0:ffff:10.0.0.0/8',
      '::ffff:a00:0/8',
      '::ffff:0:0/96',
      '::/64',
      '::/8',
      '::0.0.0.0/96',
      '::1.2.3.4/96',
      '::0.0.0.0/80',
    ]) {
      expect(() => loadConfig({ ...base, TRUST_PROXY: `10.0.0.2,${bad}` }), bad).toThrow(
        /모든 IPv4 주소를 신뢰하게 됩니다: .*IPv4 대역은 IPv4 형식/,
      )
    }
    // 접두 0 은 Fastify(proxy-addr)가 기동에서 제 문장으로 던진다 — 설정에서 먼저 거절한다.
    for (const bad of ['0.0.0.0/0', '::/0']) {
      expect(() => loadConfig({ ...base, TRUST_PROXY: bad }), bad).toThrow(/접두 길이가 0이라 모든 주소를 신뢰하게 됩니다/)
    }
  })

  /**
   * **항목 하나하나는 좁아도 합이 IPv4 전부면 기동 거절이다** — Fastify 는 목록 가운데 하나라도 덮으면 믿는다(`@fastify/proxy-addr`의
   * `compile`). 판 카나리아: 그 목록을 실물 Fastify 에 물리면 아무 IPv4 클라이언트가 적은 머리를 믿는다(그래서 막을 값이다).
   */
  it('항목의 합이 모든 IPv4 를 덮는 목록은 기동 거절이다 — 항목마다는 받는 값이어도', async () => {
    const bads = [
      '0.0.0.0/1,128.0.0.0/1',
      '128.0.0.0/1,10.0.0.2,0.0.0.0/1',
      '0.0.0.0/2,64.0.0.0/2,128.0.0.0/2,192.0.0.0/2',
      '0.0.0.0/1,128.0.0.0/2,160.0.0.0/3,192.0.0.0/2',
      // 겹치고 벌어진 순서 — 한 구간의 끝이 다음 구간 안에 든다.
      '100.0.0.0/8,64.0.0.0/2,0.0.0.0/1,128.0.0.0/1',
      // IPv4 매핑 IPv6 와 IPv4 를 섞어도 같은 IPv4 를 덮는다 — Fastify 는 IPv4 클라이언트를 매핑 꼴로 바꿔 IPv6 대역과 견준다.
      '::ffff:0.0.0.0/97,128.0.0.0/1',
      '::ffff:0.0.0.0/97,::ffff:128.0.0.0/97',
      // 글자 `::a.b.c.d` 는 Fastify 가 매핑 꼴로 읽는다.
      '::0.0.0.0/97,::128.0.0.0/97',
    ]
    for (const bad of bads) {
      // 판 카나리아 — 항목 하나씩은 받는다.
      for (const item of bad.split(',')) expect(() => loadConfig({ ...base, TRUST_PROXY: item }), item).not.toThrow()
      // 판 카나리아 — 실물 Fastify 는 그 목록으로 대역 밖이 없다.
      const app = Fastify({ trustProxy: bad.split(',') })
      app.get('/', async (request) => ({ ip: request.ip }))
      try {
        for (const client of ['203.0.113.9', '::ffff:203.0.113.9', '255.255.255.255', '0.0.0.1']) {
          const ip = (await app.inject({ url: '/', remoteAddress: client, headers: { 'x-forwarded-for': '6.6.6.6' } })).json().ip
          expect(ip, `${bad} · ${client}`).toBe('6.6.6.6')
        }
      } finally {
        await app.close()
      }

      expect(() => loadConfig({ ...base, TRUST_PROXY: bad }), bad).toThrow(/항목을 합치면 모든 IPv4 주소를 신뢰하게 됩니다/)
    }
  })

  /** 합이 IPv4 전부에 한 칸 모자란 목록은 받는다 — 그 칸의 클라이언트는 실물 Fastify 에서 제 주소다. */
  it('항목의 합에 빈 칸이 있으면 받고, 그 칸의 클라이언트는 Fastify 에서 제 주소다', async () => {
    const accepted: [value: string, hole: string][] = [
      // 빈 칸이 가운데 — 양 끝(0.0.0.0 · 255.255.255.255)은 둘 다 믿는다.
      ['0.0.0.0/1,128.0.0.0/2,224.0.0.0/3', '200.1.1.1'],
      ['0.0.0.0/1,128.0.0.0/2,192.0.0.0/3,224.0.0.0/4,240.0.0.0/5', '248.0.0.1'],
      ['128.0.0.0/1,1.0.0.0/8,2.0.0.0/7,4.0.0.0/6,8.0.0.0/5,16.0.0.0/4,32.0.0.0/3,64.0.0.0/2', '0.0.0.9'],
      ['0.0.0.0/1,128.0.0.1/32,128.0.0.2/31,128.0.0.4/30,128.0.0.8/29,128.0.0.16/28,128.0.0.32/27,128.0.0.64/26', '200.1.1.1'],
      ['::ffff:0.0.0.0/97,::ffff:128.0.0.0/98,224.0.0.0/3', '200.1.1.1'],
      // 빈 칸이 한 주소(255.255.255.255)뿐이다.
      [
        '0.0.0.0/1,128.0.0.0/2,192.0.0.0/3,224.0.0.0/4,240.0.0.0/5,248.0.0.0/6,252.0.0.0/7,254.0.0.0/8,255.0.0.0/9,255.128.0.0/10,255.192.0.0/11,255.224.0.0/12,255.240.0.0/13,255.248.0.0/14,255.252.0.0/15,255.254.0.0/16,255.255.0.0/17,255.255.128.0/18,255.255.192.0/19,255.255.224.0/20,255.255.240.0/21,255.255.248.0/22,255.255.252.0/23,255.255.254.0/24,255.255.255.0/25,255.255.255.128/26,255.255.255.192/27,255.255.255.224/28,255.255.255.240/29,255.255.255.248/30,255.255.255.252/31,255.255.255.254',
        '255.255.255.255',
      ],
    ]
    for (const [value, hole] of accepted) {
      const { trustProxy } = loadConfig({ ...base, TRUST_PROXY: value })
      const app = Fastify({ trustProxy })
      app.get('/', async (request) => ({ ip: request.ip }))
      try {
        const ipFrom = async (remoteAddress: string) =>
          (await app.inject({ url: '/', remoteAddress, headers: { 'x-forwarded-for': '6.6.6.6' } })).json().ip
        expect(await ipFrom(hole), `${value} 빈 칸`).toBe(hole)
        expect(await ipFrom(`::ffff:${hole}`), `${value} 빈 칸(매핑)`).toBe(`::ffff:${hole}`)
      } finally {
        await app.close()
      }
    }
  })

  // 설정이 받아 준 값을 실물(Fastify 의 `trustProxy`)에 물려, 대역 밖의 IPv4 클라이언트가 적은 머리를 안 믿는지 본다.
  it('받아 준 값은 Fastify 가 받고, 대역 안의 앞단만 믿는다 — 대역 밖의 IPv4 · IPv4 매핑 클라이언트는 제 주소다', async () => {
    const accepted: [value: string, inside: string][] = [
      ['10.0.0.0/8', '10.1.1.1'],
      ['10.0.0.2', '10.0.0.2'],
      ['::ffff:10.0.0.0/104', '10.1.1.1'],
      ['::ffff:10.0.0.2', '10.0.0.2'],
      ['::ffff:10.0.0.2/128', '::ffff:10.0.0.2'],
      ['2001:db8::/32', '2001:db8::5'],
      ['::/96', '::5'],
      ['::1', '::1'],
      ['fe80::1%eth0/64', 'fe80::5'],
      // 글자 `::a.b.c.d` 는 매핑 꼴 — 10/8 이다. 값이 같은 긴 꼴은 IPv6 대역이다.
      ['::10.0.0.0/104', '10.1.1.1'],
      ['0:0:0:0:0:0:10.0.0.0/104', '0:0:0:0:0:0:10.1.1.1'],
      // IPv4 변환 · NAT64 대역은 그 꼴로 오는 주소만 믿는다 — IPv4 로 붙는 클라이언트는 아니다.
      ['::ffff:0:0:0/96', '::ffff:0:1.2.3.4'],
      ['64:ff9b::/96', '64:ff9b::1.2.3.4'],
      // IPv4 의 절반(0.0.0.0/1)은 받는다 — 빈 칸이 있다(`src/config.ts` 의 `trustsAllIPv4`).
      ['::ffff:0.0.0.0/97', '10.1.1.1'],
    ]
    for (const [value, inside] of accepted) {
      const { trustProxy } = loadConfig({ ...base, TRUST_PROXY: value })
      const app = Fastify({ trustProxy })
      app.get('/', async (request) => ({ ip: request.ip }))
      try {
        const ipFrom = async (remoteAddress: string) =>
          (await app.inject({ url: '/', remoteAddress, headers: { 'x-forwarded-for': '6.6.6.6' } })).json().ip
        expect(await ipFrom(inside), `${value} 안`).toBe('6.6.6.6')
        expect(await ipFrom('203.0.113.9'), `${value} 밖`).toBe('203.0.113.9')
        expect(await ipFrom('::ffff:203.0.113.9'), `${value} 밖(매핑)`).toBe('::ffff:203.0.113.9')
      } finally {
        await app.close()
      }
    }
  })
})

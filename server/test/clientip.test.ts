// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Behind the gateway's splice a world sees every client as 127.0.0.1, so per-IP connection
// limits became a WHOLE-WORLD cap (three sockets from one attacker locking everyone out) and
// IP bans stopped matching real addresses. The gateway now stamps the real address; the world
// trusts that header only from loopback, because a client that could set it would be able to
// forge an address and walk past both the cap and a ban.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { clientIp, CLIENT_IP_HEADER } from '../src/net/ws';
import { corsOrigin, isSecureRequest, clientIpStamp } from '../src/net/http';
// The stamp is honoured in a WORLD process only (OT3-322 L1); these tests play one.
clientIpStamp.honour = true;

const req = (remoteAddress: string, headers: Record<string, string> = {}): IncomingMessage =>
  ({ headers, socket: { remoteAddress } } as unknown as IncomingMessage);

test('the spliced client address is trusted from loopback', () => {
  assert.equal(clientIp(req('127.0.0.1', { [CLIENT_IP_HEADER]: '203.0.113.9' })), '203.0.113.9');
  assert.equal(clientIp(req('::1', { [CLIENT_IP_HEADER]: '203.0.113.9' })), '203.0.113.9');
});

// LOOPBACK ONLY, and this is not pedantry: it was briefly widened to "any private peer" and
// that shipped a live bypass. The gateway splices to a world over 127.0.0.1 and stamps the
// header itself; a reverse proxy on a docker bridge is a private peer too, and it forwards
// whatever the client sent — so any client could name its own address, reset its login rate
// limit, walk past an IP ban and maxConnsPerIp, and pin its failures on someone else.
// Confirmed against the live dev deployment before it was narrowed back.
test('OT3-322 L1: the stamp is validated (a valid, non-loopback IP) and honoured only in a world process', () => {
  for (const bad of ['127.0.0.1', '::1', '127.8.8.8', 'not-an-ip', '203.0.113.9, 1.2.3.4', '']) {
    assert.equal(clientIp(req('127.0.0.1', { [CLIENT_IP_HEADER]: bad })), '127.0.0.1', JSON.stringify(bad));
  }
  assert.equal(clientIp(req('127.0.0.1', { [CLIENT_IP_HEADER]: '::ffff:203.0.113.9' })), '203.0.113.9');
  clientIpStamp.honour = false; // the gateway itself, or a standalone server
  try {
    assert.equal(clientIp(req('127.0.0.1', { [CLIENT_IP_HEADER]: '203.0.113.9' })), '127.0.0.1');
  } finally { clientIpStamp.honour = true; }
});

test('the spliced client address is NOT trusted from a private proxy', () => {
  for (const peer of ['172.18.0.2', '10.1.2.3', '192.168.1.9']) {
    assert.equal(clientIp(req(peer, { [CLIENT_IP_HEADER]: '203.0.113.9' })), peer, peer);
  }
  // ...and the proxy's own X-Forwarded-For is still honoured from those peers, so narrowing
  // this header did not take the real client address away with it.
  assert.equal(clientIp(req('172.18.0.2',
    { [CLIENT_IP_HEADER]: '203.0.113.9', 'x-forwarded-for': '198.51.100.7' })), '198.51.100.7');
});

test('a REMOTE client cannot forge its own address', () => {
  // The attack: set the header yourself to dodge maxConnsPerIp or an IP ban.
  assert.equal(clientIp(req('198.51.100.4', { [CLIENT_IP_HEADER]: '203.0.113.9' })), '198.51.100.4');
});

// NEVER READ. v2 is self-deployed with no CDN in front, so nothing legitimate sets
// CF-Connecting-IP; believing it from any peer would let a client pick its own address.
test('cf-connecting-ip is never believed, even from a private proxy', () => {
  assert.equal(clientIp(req('172.18.0.2', { 'cf-connecting-ip': '203.0.113.7' })), '172.18.0.2');
  assert.equal(clientIp(req('198.51.100.4', { 'cf-connecting-ip': '203.0.113.7' })), '198.51.100.4');
});

// THIS USED TO PASS THE FORGERY THROUGH. cf-connecting-ip was read from any peer whatsoever, so
// a client reaching the origin directly picked its own address: past maxConnsPerIp, past an IP
// ban, and able to spend a victim's login budget for them.
test('a REMOTE client cannot forge cf-connecting-ip or x-forwarded-for', () => {
  assert.equal(clientIp(req('198.51.100.4', { 'cf-connecting-ip': '203.0.113.7' })), '198.51.100.4');
  assert.equal(clientIp(req('198.51.100.4', { 'x-forwarded-for': '203.0.113.7' })), '198.51.100.4');
});

// THE LAUNCH-DAY BUG. Production is Caddy in a docker network with no published host ports, so
// the peer is the proxy for EVERY request. Reading it bare made loginPerMinPerIp (5) a single
// bucket for the whole server: the sixth person to click "sign in" in a minute was refused.
test('two players behind one proxy are two different addresses', () => {
  const a = clientIp(req('172.18.0.2', { 'x-forwarded-for': '203.0.113.10' }));
  const b = clientIp(req('172.18.0.2', { 'x-forwarded-for': '203.0.113.11' }));
  assert.equal(a, '203.0.113.10');
  assert.equal(b, '203.0.113.11');
  assert.notEqual(a, b, 'both players would share one rate-limit bucket');
});

// A proxy APPENDS the address it saw, so a client's own entry stays to the LEFT. Taking [0] —
// which the locker's deleted copy of this function did — reads the forgery by preference.
test('x-forwarded-for is read from the right, not the left', () => {
  assert.equal(clientIp(req('10.0.0.5', { 'x-forwarded-for': '1.2.3.4, 203.0.113.20' })), '203.0.113.20');
});

// The world processes sit behind the gateway on loopback; the locker and auth routes sit behind
// Caddy on a docker bridge. One function has to be right for both.
test('every private-range proxy is trusted, and nothing else is', () => {
  for (const peer of ['127.0.0.1', '::1', '10.1.2.3', '192.168.1.9', '172.18.0.2', '::ffff:10.0.0.1']) {
    assert.equal(clientIp(req(peer, { 'x-forwarded-for': '203.0.113.9' })), '203.0.113.9', peer);
  }
  for (const peer of ['198.51.100.4', '8.8.8.8', '172.15.0.1', '172.32.0.1', '2001:db8::1']) {
    assert.equal(clientIp(req(peer, { 'x-forwarded-for': '203.0.113.9' })), peer, peer);
  }
});

// A stray CDN header from a trusted proxy must not stop the X-Forwarded-For lookup.
test('an ignored cf-connecting-ip from a trusted proxy is still resolved by other means', () => {
  // Falls through to X-Forwarded-For rather than silently keying everyone on the proxy.
  assert.equal(
    clientIp(req('172.18.0.2', { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.9' })),
    '198.51.100.9');
  // With nothing else to go on, the proxy address IS the answer.
  assert.equal(clientIp(req('172.18.0.2', { 'cf-connecting-ip': '203.0.113.7' })), '172.18.0.2');
});

// OT3-39: X-Forwarded-Proto decides Secure cookies and the sign-in return origin, so it is read
// only from a trusted (private) proxy, like X-Forwarded-For.
test('X-Forwarded-Proto counts only from a trusted proxy', () => {
  assert.equal(isSecureRequest(req('172.18.0.2', { 'x-forwarded-proto': 'https' })), true);
  assert.equal(isSecureRequest(req('198.51.100.4', { 'x-forwarded-proto': 'https' })), false);
  assert.equal(isSecureRequest(req('198.51.100.4', { 'x-forwarded-proto': 'http' })), false);
});

// OT3-42: the authed APIs answer CORS only for their own origin (and a loopback dev page).
test('a foreign Origin gets no Access-Control-Allow-Origin', () => {
  const acao = (origin: string, peer = '198.51.100.4'): unknown => {
    const set: Record<string, unknown> = {};
    corsOrigin(req(peer, { origin, host: 'game.example' }), { setHeader: (k: string, v: unknown) => { set[k] = v; } } as never);
    return set['access-control-allow-origin'];
  };
  assert.equal(acao('https://evil.example'), undefined);
  assert.equal(acao('http://game.example'), 'http://game.example');
  assert.equal(acao('https://game.example'), undefined, 'scheme must match too');
  assert.equal(acao('https://game.example', '172.18.0.2'), undefined, 'no XFP: the proxy hop is http');
  // OT3-586: a loopback page is foreign to a public host; it is allowed only in local dev.
  assert.equal(acao('http://localhost:8910'), undefined);
  assert.equal(acao('null'), undefined);
});

// ---------------------------------------------------------------- OT3-278 proxy chains
import { configureProxyTrust, isLoopback } from '../src/net/http';

const DEFAULT_TRUST = { trustedProxies: [], cdnClientIpHeader: '', cdnRanges: [] };
const CHAIN = {
  trustedProxies: ['172.16.0.0/12', 'fd00:abcd::/32'],
  cdnClientIpHeader: 'cf-connecting-ip',
  cdnRanges: ['198.51.100.0/24', '2001:db8:cd::/48'],
};
const withTrust = (t: typeof CHAIN | typeof DEFAULT_TRUST, fn: () => void): void => {
  configureProxyTrust(t);
  try { fn(); } finally { configureProxyTrust(DEFAULT_TRUST); }
};

test('direct: a public peer is the client, whatever it sends', () => withTrust(CHAIN, () => {
  assert.equal(clientIp(req('203.0.113.5', { 'x-forwarded-for': '9.9.9.9', 'cf-connecting-ip': '9.9.9.9' })), '203.0.113.5');
}));

test('one proxy: the default trusts the direct private peer and its last entry, as before', () => {
  assert.equal(clientIp(req('172.18.0.3', { 'x-forwarded-for': '6.6.6.6, 203.0.113.5' })), '203.0.113.5');
});

test('two proxies, default config: the inner hop is the answer (the collapse this fixes)', () => {
  // engine Caddy (peer) appended the edge container; that is all the default can see.
  assert.equal(clientIp(req('172.18.0.3', { 'x-forwarded-for': '203.0.113.5, 172.18.0.2' })), '172.18.0.2');
});

test('two proxies + CDN: the walk reaches the client, the CDN header is honoured', () => withTrust(CHAIN, () => {
  // XFF via the CDN: client (CDN-added), CDN edge node (edge Caddy-added), edge container (engine Caddy-added)
  const h = { 'x-forwarded-for': '203.0.113.5, 198.51.100.20, 172.18.0.2', 'cf-connecting-ip': '203.0.113.5' };
  assert.equal(clientIp(req('172.18.0.3', h)), '203.0.113.5');
  // Without the CDN header the walk still stops at the first untrusted hop (the CDN node).
  assert.equal(clientIp(req('172.18.0.3', { 'x-forwarded-for': '203.0.113.5, 198.51.100.20, 172.18.0.2' })), '198.51.100.20');
  // Edge Caddy already resolved the client and wrote it as XFF: no CDN header needed.
  assert.equal(clientIp(req('172.18.0.3', { 'x-forwarded-for': '203.0.113.5, 172.18.0.2' })), '203.0.113.5');
  // Two players are two addresses.
  assert.notEqual(clientIp(req('172.18.0.3', { ...h, 'cf-connecting-ip': '203.0.113.6' })), clientIp(req('172.18.0.3', h)));
}));

test('spoofed: the CDN header from a client that bypassed the CDN is ignored', () => withTrust(CHAIN, () => {
  // reached the edge directly: the edge recorded the attacker's own address, not a CDN one
  assert.equal(clientIp(req('172.18.0.3',
    { 'x-forwarded-for': '198.51.100.20, 203.0.113.66, 172.18.0.2', 'cf-connecting-ip': '1.2.3.4' })), '203.0.113.66');
  // an untrusted direct peer gets nothing at all
  assert.equal(clientIp(req('203.0.113.66', { 'x-forwarded-for': '172.18.0.2', 'cf-connecting-ip': '1.2.3.4' })), '203.0.113.66');
  // left-side forgeries do not survive the walk
  assert.equal(clientIp(req('172.18.0.3', { 'x-forwarded-for': '172.20.0.1, 203.0.113.66, 172.18.0.2' })), '203.0.113.66');
}));

test('IPv6: mapped peers, v6 CIDRs and v6 CDN ranges', () => withTrust(CHAIN, () => {
  assert.equal(clientIp(req('::ffff:172.18.0.3',
    { 'x-forwarded-for': '2001:db8:1::5, 2001:db8:cd::9, fd00:abcd::2' })), '2001:db8:cd::9');
  assert.equal(clientIp(req('fd00:abcd::3', {
    'x-forwarded-for': '2001:db8:1::5, 2001:db8:cd::9, fd00:abcd::2', 'cf-connecting-ip': '2001:db8:1::5' })), '2001:db8:1::5');
  assert.equal(clientIp(req('2001:db8:9::1', { 'x-forwarded-for': 'fd00:abcd::2' })), '2001:db8:9::1');
}));

test('loopback invariant: no forwarded header can make a remote client look like loopback', () => {
  for (const trust of [DEFAULT_TRUST, CHAIN]) withTrust(trust, () => {
    for (const fake of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '127.8.9.10']) {
      const cases = [
        req('172.18.0.3', { 'x-forwarded-for': fake }),
        req('172.18.0.3', { 'x-forwarded-for': `${fake}, 172.18.0.2` }),
        req('172.18.0.3', { 'x-forwarded-for': `${fake}, 198.51.100.20, 172.18.0.2` }),
        req('172.18.0.3', { 'x-forwarded-for': '203.0.113.5, 198.51.100.20, 172.18.0.2', 'cf-connecting-ip': fake }),
        req('203.0.113.5', { 'x-forwarded-for': fake, [CLIENT_IP_HEADER]: fake, 'cf-connecting-ip': fake }),
        req('172.18.0.3', { [CLIENT_IP_HEADER]: fake }),
      ];
      for (const r of cases) assert.equal(isLoopback(clientIp(r)), false, `${fake} ${JSON.stringify(r.headers)}`);
    }
  });
});

test('a CDN header without CDN ranges is refused at boot; bad CIDRs too', () => {
  assert.throws(() => configureProxyTrust({ ...CHAIN, cdnRanges: [] }), /cdnRanges/);
  assert.throws(() => configureProxyTrust({ ...CHAIN, trustedProxies: ['not-an-ip/8'] }), /trustedProxies/);
  assert.throws(() => configureProxyTrust({ ...CHAIN, trustedProxies: ['10.0.0.0/33'] }), /prefix/);
  configureProxyTrust(DEFAULT_TRUST);
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// THE RUSH (Christmas night 2026): many people sign in within minutes. Which limit refuses somebody honest?
// The real server and its default limits, a stand-in Discord in this process, everybody at their own address
// (X-Forwarded-For, as the edge hands it on) or a party of them behind one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { startServer } from '../src/server';
import { loadConfig, type Config, type DeepPartial } from '../src/config';
import { resetSignupBudget } from '../src/auth/signup';
import { resetInviteBudgets } from '../src/auth/invite';
import { tmpDataDir } from './helpers';

const CODE = 'ABCD-EFGH-JKMN';

async function world(t: { after(fn: () => unknown): void }, login: DeepPartial<Config['login']>) {
  resetSignupBudget(); resetInviteBudgets();
  const people = new Map<string, string>(); // code or token -> person
  const idp = createServer((req, res) => {
    const u = new URL(req.url!, 'http://x'); const json = (b: unknown) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (u.pathname === '/api/users/@me') { const id = people.get((req.headers.authorization ?? '').slice(7))!; json({ id, username: id, email: `${id}@example.test`, verified: true }); return; }
    let raw = ''; req.on('data', (d: Buffer) => { raw += d.toString(); });
    req.on('end', () => { const token = randomBytes(8).toString('hex'); people.set(token, people.get(new URLSearchParams(raw).get('code')!)!); json({ access_token: token }); });
  });
  await new Promise<void>((r) => idp.listen(0, '127.0.0.1', r));
  const dataDir = tmpDataDir(); mkdirSync(join(dataDir, 'gamedata'), { recursive: true });
  for (const f of ['Morrowind.esm', 'Morrowind.bsa']) writeFileSync(join(dataDir, 'gamedata', f), '');
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: {
    time: { scale: 0 }, login: { inviteCode: CODE, ...login },
    auth: { discord: { enabled: true, clientId: 'c', clientSecret: 's', redirectUri: 'http://127.0.0.1/auth/discord/callback', issuer: `http://127.0.0.1:${(idp.address() as AddressInfo).port}` } },
  } });
  t.after(async () => { await server.close(); await new Promise((r) => idp.close(r)); });
  const base = `http://127.0.0.1:${server.port}`;
  /** One person's whole sign-in. 'in', or the refusal the page would show. */
  return async (person: string, address: string, invite = CODE): Promise<string> => {
    const headers = { 'x-forwarded-for': address };
    const start = await fetch(`${base}/auth/discord/start${invite ? `?invite=${invite}` : ''}`, { redirect: 'manual', headers });
    const away = start.headers.get('location') ?? '';
    const back = (l: string) => new URLSearchParams(l.slice(l.indexOf('#') + 1));
    if (away.includes('#mperror=')) return back(away).get('mperror')!;
    const code = randomBytes(8).toString('hex'); people.set(code, person);
    const res = await fetch(`${base}/auth/discord/callback?code=${code}&state=${new URL(away).searchParams.get('state')}`, { redirect: 'manual',
      headers: { ...headers, cookie: start.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') } });
    const f = back(res.headers.get('location') ?? '');
    return f.get('mpticket') ? 'in' : f.get('mperror') ?? `status ${res.status}`;
  };
}
const own = (i: number) => `198.51.${100 + (i >> 8)}.${i & 255}`;
const count = (r: string[]) => r.reduce<Record<string, number>>((c, k) => ({ ...c, [k]: (c[k] ?? 0) + 1 }), {});

test('the default limits are the ones measured here', () => {
  assert.equal(loadConfig(tmpDataDir()).limits.loginPerMinPerIp, 5);
});

test('200 new people at once, each at home: an open server takes every one', async (t) => {
  const signIn = await world(t, { requireInvite: false });
  const at = Date.now();
  const r = count(await Promise.all(Array.from({ length: 200 }, (_, i) => signIn(`new${i}`, own(i), ''))));
  t.diagnostic(`open sign-up: ${JSON.stringify(r)} in ${Date.now() - at} ms`);
  assert.deepEqual(r, { in: 200 });
  const again = count(await Promise.all(Array.from({ length: 200 }, (_, i) => signIn(`new${i}`, own(i), ''))));
  assert.deepEqual(again, { in: 200 }, 'and takes them all back');
});

// TODAY'S LIMIT, NOT A WISH (finding 1252): auth/invite.ts compares 20 codes an hour for the whole server, right
// ones included, so the 21st invited guest is asked to wait. The numbers are the maintainer's to change.
test('200 invited new people at once, all with the right code: 20 get in, the rest are told to wait', async (t) => {
  const signIn = await world(t, { requireInvite: true });
  const r = await Promise.all(Array.from({ length: 200 }, (_, i) => signIn(`guest${i}`, own(i))));
  t.diagnostic(`invite-only, right code: ${JSON.stringify(count(r))}`);
  assert.deepEqual(count(r), { in: 20, invite_locked: 180 });
  // Whoever has an account never meets that limit, with the invite link or without.
  const back = r.flatMap((v, i) => (v === 'in' ? [i] : []));
  assert.deepEqual(count(await Promise.all(back.map((i) => signIn(`guest${i}`, own(i))))), { in: 20 });
  assert.deepEqual(count(await Promise.all(back.map((i) => signIn(`guest${i}`, own(i), '')))), { in: 20 });
});

test('a party of 12 behind one address within a minute: five sign in, the others are asked to wait a minute', async (t) => {
  for (const requireInvite of [false, true]) {
    const signIn = await world(t, { requireInvite });
    const r: string[] = []; for (let i = 0; i < 12; i++) r.push(await signIn(`lan${i}`, '203.0.113.9', requireInvite ? CODE : ''));
    assert.deepEqual(count(r), { in: 5, rate: 7 }, `invite ${requireInvite}`);
    assert.equal(await signIn('elsewhere', '203.0.113.10', requireInvite ? CODE : ''), 'in', 'nobody else is held up');
  }
});

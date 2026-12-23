// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A FULL WORLD (findings 1257, 1258): who gets the next place. The check sat in the hello, before anybody had
// said who they are, so a player whose connection dropped for a moment stood behind every newcomer, their own
// dead connection could keep them out, and whoever happened to dial next got the place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { LoginTicketStore } from '../src/auth/identities';
import { TestClient, tmpDataDir } from './helpers';

let tickets: LoginTicketStore; // the front door's store: the world claims from the same folder
const boot = async (t: { after(f: () => unknown): void }, maxPlayers: number): Promise<RunningServer> => {
  const sharedDir = tmpDataDir(t as never); tickets = new LoginTicketStore(15 * 60_000, sharedDir);
  const s = await startServer({ requireGameData: false, dataDir: tmpDataDir(t as never), sharedDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { maxPlayers }, limits: { maxConnsPerIp: 64, loginPerMinPerIp: 1000 } } as never });
  t.after(() => s.close());
  return s;
};
const account = (s: RunningServer, name: string) => s.accounts.register(name, 'pw-long-' + name).then(() => name.toLowerCase());
/** One dial on a login ticket, as net.lua does it. Answers the welcome, or the refusal. */
async function dial(s: RunningServer, first: Record<string, unknown>) {
  const c = await TestClient.connect(s.port);
  c.hello();
  await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'SessionHelloOk' || m.t === 'SessionDisconnect'), 'an answer to the hello', 5_000);
  if (!c.inbox.json.some((m) => m.t === 'SessionDisconnect')) {
    c.sendJson(first as never);
    await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'SessionWelcome' || m.t === 'SessionDisconnect'), 'an answer to the login', 5_000);
  }
  const no = c.inbox.json.find((m) => m.t === 'SessionDisconnect'), yes = c.inbox.json.find((m) => m.t === 'SessionWelcome');
  if (yes) c.sendJson({ t: 'SessionReady' }); else await c.closed;
  return { c, in: !!yes, code: no?.['code'], detail: String(no?.['detail'] ?? ''), token: String(yes?.['sessionToken'] ?? '') };
}
const ticket = (_s: RunningServer, key: string) => ({ t: 'SessionLoginTicket', ticket: tickets.mint(key, key) });

test('1257: a player who dropped for a moment gets their place back before a newcomer', async (t) => {
  const s = await boot(t, 1);
  const [ann, bob] = [await account(s, 'Ann'), await account(s, 'Bob')];
  const a = await dial(s, ticket(s, ann)); assert.ok(a.in);
  await a.c.waitUntil(() => s.roster.humansInWorld().length === 1, 'in the world', 5_000);
  a.c.close(); await a.c.closed;
  await a.c.waitUntil(() => s.roster.humanCount === 0, 'the dropped session is gone', 5_000);
  const b = await dial(s, ticket(s, bob));
  assert.equal(b.in, false, 'the place is kept for a while'); assert.equal(b.code, 'SERVER_FULL');
  const back = await dial(s, { t: 'SessionResume', token: a.token });
  assert.ok(back.in, `the dropped player is let back in: ${back.detail}`);
});

test('1257: the own dead connection does not keep a player out of a full world', async (t) => {
  const s = await boot(t, 1);
  const a = await dial(s, ticket(s, await account(s, 'Ann'))); assert.ok(a.in);
  await a.c.waitUntil(() => s.roster.humansInWorld().length === 1, 'in the world', 5_000);
  const back = await dial(s, { t: 'SessionResume', token: a.token }); // the server still thinks the old one is alive
  assert.ok(back.in, back.detail); assert.equal(s.roster.humanCount, 1);
});

test('1258: places go in the order people came, a refused ticket is not spent, and more dials do not help', async (t) => {
  const s = await boot(t, 1);
  const keys = []; for (const n of ['Ann', 'Bob', 'Cyd', 'Dee']) keys.push(await account(s, n));
  const a = await dial(s, ticket(s, keys[0]!)); assert.ok(a.in);
  const [tb, tc, td] = keys.slice(1).map((k) => ticket(s, k));
  const b = await dial(s, tb!), c = await dial(s, tc!), d = await dial(s, td!);
  assert.deepEqual([b.code, c.code, d.code], ['SERVER_FULL', 'SERVER_FULL', 'SERVER_FULL']);
  assert.match(b.detail, /number 1 in line/); assert.match(c.detail, /number 2 in line/); assert.match(d.detail, /number 3 in line/);
  for (let i = 0; i < 5; i++) assert.match((await dial(s, td!)).detail, /number 3 in line/);
  a.c.sendEvent('PlayerLeaving', {}); a.c.close(); await a.c.closed;
  await a.c.waitUntil(() => s.roster.humanCount === 0, 'the place is free', 5_000);
  assert.equal((await dial(s, td!)).in, false, 'the last one does not jump the line');
  const b2 = await dial(s, tb!); assert.ok(b2.in, 'the first one gets it, on the same ticket: ' + b2.detail);
  assert.match((await dial(s, tc!)).detail, /number 1 in line/);
});

test('1258: many at once do not get past the limit', async (t) => {
  const s = await boot(t, 3);
  const keys = []; for (let i = 0; i < 12; i++) keys.push(await account(s, 'P' + i));
  const r = await Promise.all(keys.map((k) => dial(s, ticket(s, k))));
  assert.equal(r.filter((x) => x.in).length, 3);
});

test('1258: a world with a player inside, one in line and one who never logs in shuts down at once', { timeout: 20_000 }, async (t) => {
  const s = await boot(t, 1);
  const a = await dial(s, ticket(s, await account(s, 'Ann'))); assert.ok(a.in);
  assert.equal((await dial(s, ticket(s, await account(s, 'Bob')))).code, 'SERVER_FULL');
  const mute = await TestClient.connect(s.port); mute.hello(); await mute.waitJson('SessionHelloOk');
  const t0 = Date.now();
  await s.close(); await Promise.all([a.c.closed, mute.closed]);
  assert.ok(Date.now() - t0 < 5_000, `closed after ${Date.now() - t0} ms`);
});

test('1637: the simulator takes no place: after it dropped out a full world still has all of them', async (t) => {
  const s = await boot(t, 1);
  s.config.server.password = 'peer-secret-1';
  const peer = await TestClient.simPeer(s.port, 'peer-secret-1');
  await peer.waitUntil(() => s.roster.inWorld().length === 1, 'the simulator is in', 5_000);
  peer.close(); await peer.closed;
  await peer.waitUntil(() => s.roster.inWorld().length === 0, 'the simulator is gone', 5_000);
  const a = await dial(s, ticket(s, await account(s, 'Ann')));
  assert.ok(a.in, a.detail);
});

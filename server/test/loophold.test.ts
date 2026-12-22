// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1026: the server's own loop falls behind (core/loophold.ts). Off by default. While it holds, newcomers
// wait in the line of findings 1257/1258; who is in stays in, and comes back after a drop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LoopHold } from '../src/core/loophold';
import { loadConfig } from '../src/config';
import { startServer, type RunningServer } from '../src/server';
import { LoginTicketStore } from '../src/auth/identities';
import { TestClient, tmpDataDir } from './helpers';

test('off by default, and the mark is checked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'loophold-'));
  assert.equal(loadConfig(dir).server.holdJoinsLoopMs, 0);
  assert.equal(loadConfig(dir, { server: { holdJoinsLoopMs: 100 } } as never).server.holdJoinsLoopMs, 100);
  assert.throws(() => loadConfig(dir, { server: { holdJoinsLoopMs: 30 } } as never), /holdJoinsLoopMs/, 'an idle loop reads 20 ms: 60 % of 30 is never reached');
  const h = new LoopHold(0);
  for (let i = 0; i < 9; i++) h.feed(5000, 200, i);
  assert.equal(h.cap(200, 0), undefined);
});

test('three slow windows in a row hold, three quiet ones let go, and nothing between changes it', () => {
  const h = new LoopHold(100);
  h.feed(150, 200, 0); h.feed(150, 200, 0); h.feed(90, 200, 0); h.feed(150, 200, 0); h.feed(150, 200, 0);
  assert.equal(h.cap(200, 0), undefined, 'one window under the mark starts the count again');
  h.feed(101, 200, 0);
  assert.equal(h.cap(200, 0), 200, 'full at the heads it has');
  assert.equal(h.cap(190, 0), 190, 'who leaves is not replaced while it is behind');
  h.feed(50, 190, 0); h.feed(50, 190, 0); h.feed(80, 190, 0); h.feed(50, 190, 0); h.feed(50, 190, 0);
  assert.equal(h.cap(190, 0), 190, '80 ms is no longer slow and not yet quiet');
  h.feed(59, 190, 1_000_000);
  assert.equal(h.cap(190, 1_000_000), 190);
  assert.equal(h.cap(190, 1_030_000), 200, 'then one every 3 s, so the line does not bring it straight back');
});

test('a small world is never held: its size is not what makes the loop slow', () => {
  const h = new LoopHold(100);
  for (let i = 0; i < 3; i++) h.feed(900, 12, 0);
  assert.equal(h.cap(12, 0), 100);
});

let tickets: LoginTicketStore;
const boot = async (t: { after(f: () => unknown): void }, maxPlayers = 10): Promise<RunningServer> => {
  const sharedDir = tmpDataDir(t as never); tickets = new LoginTicketStore(15 * 60_000, sharedDir);
  const s = await startServer({ requireGameData: false, dataDir: tmpDataDir(t as never), sharedDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { maxPlayers, holdJoinsLoopMs: 100 }, limits: { maxConnsPerIp: 64, loginPerMinPerIp: 1000 } } as never });
  t.after(() => s.close());
  s.loopHold.minHeads = 0;
  return s;
};
const account = (s: RunningServer, name: string) => s.accounts.register(name, 'pw-long-' + name).then(() => name.toLowerCase());
const ticket = (key: string) => ({ t: 'SessionLoginTicket', ticket: tickets.mint(key, key) });
async function dial(s: RunningServer, first: Record<string, unknown>) {
  const c = await TestClient.connect(s.port);
  c.hello();
  await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'SessionHelloOk'), 'an answer to the hello', 5_000);
  c.sendJson(first as never);
  await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'SessionWelcome' || m.t === 'SessionDisconnect'), 'an answer to the login', 5_000);
  const no = c.inbox.json.find((m) => m.t === 'SessionDisconnect'), yes = c.inbox.json.find((m) => m.t === 'SessionWelcome');
  if (yes) c.sendJson({ t: 'SessionReady' }); else await c.closed;
  return { c, in: !!yes, code: no?.['code'], detail: String(no?.['detail'] ?? ''), token: String(yes?.['sessionToken'] ?? '') };
}
const hold = (s: RunningServer, p99: number) => { for (let i = 0; i < 3; i++) s.loopHold.feed(p99, s.roster.humanCount, Date.now() - 60_000); };

test('on the wire: a newcomer gets a number and true words, a dropped player their place, staff and party friends come in', async (t) => {
  const s = await boot(t);
  const [ann, bob, cyd, dee, sam] = await Promise.all(['Ann', 'Bob', 'Cyd', 'Dee', 'Sam'].map((n) => account(s, n)));
  const a = await dial(s, ticket(ann!)); assert.ok(a.in);
  await a.c.waitUntil(() => s.roster.humansInWorld().length === 1, 'in the world', 5_000);
  hold(s, 400);

  const bobTicket = ticket(bob!), b = await dial(s, bobTicket), c = await dial(s, ticket(cyd!));
  assert.deepEqual([b.code, c.code], ['SERVER_FULL', 'SERVER_FULL']);
  assert.match(b.detail, /busy/); assert.match(b.detail, /number 1 in line/); assert.match(c.detail, /number 2 in line/);
  assert.doesNotMatch(b.detail, /full|10 players/, 'nine places are free: it is not full');

  s.accounts.setRank(sam!, 1);
  const staff = await dial(s, ticket(sam!)); assert.ok(staff.in, 'staff: ' + staff.detail);

  s.social.partyMembers = ((was) => (k: string) => (k === dee || k === ann ? [ann!, dee!] : was.call(s.social, k)))(s.social.partyMembers);
  const friend = await dial(s, ticket(dee!)); assert.ok(friend.in, 'the party of somebody inside: ' + friend.detail);

  a.c.close(); await a.c.closed;
  await a.c.waitUntil(() => s.roster.activeForAccount(ann!) === undefined, 'the dropped session is gone', 5_000);
  const back = await dial(s, { t: 'SessionResume', token: a.token }); assert.ok(back.in, 'dropped: ' + back.detail);

  assert.equal((await dial(s, bobTicket)).in, false, 'still held');
  hold(s, 25);
  const b2 = await dial(s, bobTicket); assert.ok(b2.in, 'over, on the same ticket: ' + b2.detail);
});

test('a world that is really full says so, held or not, and lets no friend past the limit', async (t) => {
  const s = await boot(t, 1);
  const [ann, bob] = [await account(s, 'Ann'), await account(s, 'Bob')];
  const a = await dial(s, ticket(ann)); assert.ok(a.in);
  hold(s, 400);
  s.accounts.setRank(bob, 1);
  const b = await dial(s, ticket(bob));
  assert.equal(b.in, false); assert.match(b.detail, /full \(1 players\)/);
});

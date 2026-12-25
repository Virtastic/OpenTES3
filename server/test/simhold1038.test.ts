// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1038: newcomers wait at the login while the world runs slow (core/simhold.ts). Off by default. A reading that is
// missing never closes the door, it opens again by itself, and nobody inside is touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SimHold, PEER_GRACE_MS, MIN_HEADS, type RegionSpeed } from '../src/core/simhold';
import { loadConfig } from '../src/config';
import { onLog } from '../src/log';
import { startServer } from '../src/server';
import { LoginTicketStore } from '../src/auth/identities';
import { MSG_ACTOR_MOVE_BATCH, packEnvelope } from '../src/proto/envelope';
import { TestClient, tmpDataDir } from './helpers';

const W = 10_000;
/** What peerLoad.recent says of a simulator that ran a whole window at this speed. */
const at = (speed: number, peerId = 7, share = 1): RegionSpeed[] =>
  [{ region: 'world', peerId, recent: { simReal: speed, frames: Math.round(W * share * speed / 50) } }];
/** A hold whose simulator has been there long enough to be judged. */
const settled = (mark = 0.95) => {
  const h = new SimHold(mark, W);
  let now = 1_000_000;
  h.look(at(1), 0, 0, now); now += PEER_GRACE_MS;
  return { h, windows: (n: number, r: RegionSpeed[], heads: number) => { for (let i = 0; i < n; i++) h.look(r, heads, 0, now += W); }, cap: (heads: number) => h.door.cap(heads, now), skip: (ms: number) => { now += ms; } };
};

test('off by default, and the mark is checked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'simhold-'));
  try {
    assert.equal(loadConfig(dir).server.holdJoinsSimReal, 0);
    assert.equal(loadConfig(dir, { server: { holdJoinsSimReal: 0.95 } } as never).server.holdJoinsSimReal, 0.95);
    for (const bad of [0.2, 0.99, 95]) assert.throws(() => loadConfig(dir, { server: { holdJoinsSimReal: bad } } as never), /holdJoinsSimReal/, String(bad));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const s = settled(0);
  s.windows(9, at(0.1), 200);
  assert.equal(s.cap(200), undefined);
});

test('three slow windows hold at the heads it has, also at a crawl; three good ones let go, one place every 3 s', () => {
  const s = settled();
  s.windows(2, at(0.9), 100); s.windows(1, at(0.96), 100); s.windows(2, at(0.9), 100);
  assert.equal(s.cap(100), undefined, 'one good window starts the count again');
  s.windows(1, at(0.136), 100);
  assert.equal(s.cap(100), 100, '27 frames in ten seconds are few because the world crawls');
  assert.equal(s.cap(90), 90, 'who leaves is not replaced');
  s.windows(5, at(0.96), 90);
  assert.equal(s.cap(90), 90, '0.96 is not slow and not yet well');
  s.windows(3, at(1), 90);
  assert.equal(s.cap(90), 90);
  s.skip(30_000);
  assert.equal(s.cap(90), 100);
});

test('no reading never closes the door: nobody simulates, it has just started, it has nothing to stream, it was silent most of the time', () => {
  for (const [why, r] of [['no simulator', [{ region: 'world' }]], ['no region', []], ['nothing to stream', [{ region: 'world', peerId: 7 }]],
    ['mostly silent', at(0.5, 7, 0.3)]] as [string, RegionSpeed[]][]) {
    const s = settled();
    s.windows(9, r, 200);
    assert.equal(s.cap(200), undefined, why);
  }
  const s = settled();
  s.windows(2, at(0.5), 200);
  s.windows(5, at(0.5, 8), 200); // another simulator: it started again and is loading
  assert.equal(s.cap(200), undefined, 'a restart');
  s.windows(4, at(0.5, 8), 200);
  assert.equal(s.cap(200), 200, 'but one that is still slow after its minute counts');
});

test('it opens by itself: the last reading was low and then there is none, or everybody has left', () => {
  const s = settled();
  s.windows(3, at(0.5), 200);
  assert.equal(s.cap(200), 200);
  assert.equal(s.cap(0), MIN_HEADS, 'at once for the first ones into an empty world');
  s.windows(3, [{ region: 'world' }], 0);
  s.skip(3_600_000);
  assert.ok((s.cap(0) ?? Infinity) > 256, 'and then for everybody');
});

test('a small world is never held, and with several simulators the slowest speaks', () => {
  const s = settled();
  s.windows(3, at(0.5), 8);
  assert.equal(s.cap(8), MIN_HEADS);
  const h = new SimHold(0.95, W), two = [...at(1), { ...at(0.7, 9)[0]!, region: 'c1' }];
  h.speed(two, 0);
  assert.deepEqual(h.speed(two, PEER_GRACE_MS), { region: 'c1', speed: 0.7 });
});

test('staff can read why people wait: speed, players and line at the start, once a minute, and at the end', (t) => {
  const said: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (String(e['event']).startsWith('sim.joins_')) said.push(e as never); }));
  const h = new SimHold(0.95, W);
  h.look(at(1), 0, 0, 0);
  for (let i = 0; i < 10; i++) h.look(at(0.8), 140, 5, PEER_GRACE_MS + i * W);
  for (let i = 10; i < 13; i++) h.look(at(1), 130, 4, PEER_GRACE_MS + i * W);
  assert.deepEqual(said.map((e) => [e['event'], e['speed'], e['players'], e['waiting']]),
    [['sim.joins_held', 0.8, 140, 5], ['sim.joins_still_held', 0.8, 140, 5], ['sim.joins_free', 1, 130, 4]]);
});

test('on the wire: a slow simulator is read from its stream, a newcomer waits with a number, who is inside stays, who dropped comes back', async (t) => {
  const PASS = 'peer-secret-1038', sharedDir = tmpDataDir(t as never), tickets = new LoginTicketStore(15 * 60_000, sharedDir);
  const s = await startServer({ requireGameData: false, dataDir: tmpDataDir(t as never), sharedDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS, maxPlayers: 10, holdJoinsSimReal: 0.95 }, limits: { maxConnsPerIp: 64, loginPerMinPerIp: 1000 } } as never });
  t.after(() => s.close());
  s.config.simPeer.enabled = true;
  s.simHold.door.minHeads = 0;
  const key = async (n: string) => { await s.accounts.register(n, 'pw-long-' + n); return n.toLowerCase(); };
  const [ann, bob] = [await key('Ann'), await key('Bob')];
  const dial = async (first: Record<string, unknown>) => {
    const c = await TestClient.connect(s.port); t.after(() => c.close());
    c.hello();
    await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'SessionHelloOk'), 'an answer to the hello', 15_000);
    c.sendJson(first as never);
    await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'SessionWelcome' || m.t === 'SessionDisconnect'), 'an answer to the login', 15_000);
    const no = c.inbox.json.find((m) => m.t === 'SessionDisconnect'), yes = c.inbox.json.find((m) => m.t === 'SessionWelcome');
    if (yes) c.sendJson({ t: 'SessionReady' });
    return { c, in: !!yes, detail: String(no?.['detail'] ?? ''), token: String(yes?.['sessionToken'] ?? '') };
  };
  const login = (k: string) => ({ t: 'SessionLoginTicket', ticket: tickets.mint(k, k) });

  const peer = await TestClient.simPeer(s.port, PASS); t.after(() => peer.close());
  const a = await dial(login(ann)); assert.ok(a.in, a.detail);
  await a.c.waitUntil(() => s.roster.humansInWorld().length === 1, 'in the world', 15_000);
  a.c.sendCellChange('5,0', 5 * 8192 + 4096, 4096, 0);
  await a.c.waitUntil(() => s.world.peerHolds?.('5,0') === true, 'its cell is simulated', 30_000);
  // A frame every 200 ms or later: a quarter of real time at best, on any machine.
  const batch = Buffer.alloc(5);
  for (let i = 0; i < 34; i++) { peer.sendRawBinary(packEnvelope(MSG_ACTOR_MOVE_BATCH, i + 1, batch)); await new Promise((r) => setTimeout(r, 200)); }
  const read = s.simSpeeds();
  assert.equal(read.length, 1); assert.ok(read[0]!.peerId !== undefined, 'its simulator');
  assert.ok(read[0]!.recent && read[0]!.recent.simReal < 0.3, 'read as ' + JSON.stringify(read));

  const look = (r: RegionSpeed[], from: number) => { for (let i = 0; i < 3; i++) s.simHold.look(r, s.roster.humanCount, 0, from + i * W); };
  s.simHold.look(read, 1, 0, 0); // seen first
  look(read, Date.now() - 120_000);
  const bobTicket = login(bob), b = await dial(bobTicket);
  assert.equal(b.in, false); assert.match(b.detail, /busy/); assert.match(b.detail, /number 1 in line/);
  assert.equal(a.c.inbox.json.some((m) => m.t === 'SessionDisconnect'), false, 'who is inside stays');
  assert.equal(s.roster.humansInWorld().length, 1);

  a.c.close(); await a.c.closed;
  await peer.waitUntil(() => s.roster.activeForAccount(ann) === undefined, 'the dropped session is gone', 15_000);
  const back = await dial({ t: 'SessionResume', token: a.token }); assert.ok(back.in, 'dropped: ' + back.detail);

  look([], Date.now() - 90_000); // the simulator is gone
  const b2 = await dial(bobTicket); assert.ok(b2.in, 'open again, on the same ticket: ' + b2.detail);
});

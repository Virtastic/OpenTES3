// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2077: THE SERVER'S CLOCK IS SET BACK (a time service corrects it by some seconds). Every allowance
// that fills with time was filled with a NEGATIVE time: everybody who said anything was disconnected for flooding, and
// what a player had just gained was taken off what they already had.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SustainedBucket, TokenBucket } from '../src/net/ratelimit';
import { handleStateEvent } from '../src/core/playerstate';
import { jsToL } from '../src/proto/lser';
import { LoopWatch } from '../src/core/loopwatch';
import { onLog, type LogEntry } from '../src/log';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const real = Date.now;
/** The clock `ms` behind from here on; timers go on as before. */
function setBack(t: { after: (fn: () => void) => void }, ms: number): void {
  Date.now = () => real() - ms;
  t.after(() => { Date.now = real; });
}

test('the message allowance: a clock set back takes nothing from it', () => {
  for (const back of [1, 5, 9, 60, 3600]) {
    const b = new SustainedBucket(60, 300);
    let now = 10_000_000;
    for (let i = 0; i < 20; i++) assert.equal(b.take(1, now += 100), 'ok');
    now -= back * 1000;
    assert.equal(b.take(1, now), 'ok', `set back ${back} s`);
    for (let i = 0; i < 100; i++) assert.equal(b.take(1, now += 100), 'ok', `set back ${back} s, message ${i}`);
  }
});

test('an allowance of tries: the same, and it fills again from the new time', (t) => {
  const b = new TokenBucket(1, 3);
  assert.ok(b.take(1));
  setBack(t, 600_000);
  assert.equal(b.waitSec(1), 0);
  assert.ok(b.take(2), 'the two that were left');
  assert.equal(b.take(1), false, 'and no more: a clock set back gives nothing either');
  Date.now = () => real() - 600_000 + 1_100;
  assert.ok(b.take(1), 'a second later one is back');
});

test('a server full of people: nobody is disconnected', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const all: TestClient[] = [];
  for (const name of ['Ada', 'Bo', 'Cy']) {
    const c = await TestClient.connect(server.port);
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    all.push(c);
  }
  setBack(t, 10_000);
  for (const c of all) c.sendJson({ t: 'SessionPing', clientTime: 1 });
  await Promise.all(all.map((c) => Promise.race([c.waitJson('SessionPong'), c.closed])));
  assert.equal(all.filter((c) => c.isClosed).length, 0, 'thrown out for flooding');
  for (const c of all) { c.close(); await c.closed; }
});

type Inv = { id: string; n: number }[];
function rig(doc: { inventory?: Inv; stats?: { skills: Record<string, number> } }) {
  const player = { id: 1, charId: 'c1', name: 'P1', accountKey: 'a1', cellKey: '0,0', peer: { sendEvent: () => undefined } };
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, fn: (d: typeof doc) => void) => fn(doc) },
    roster: { inWorld: () => [] }, peerFor: () => undefined, isPeer: () => false, worldPeer: () => undefined,
  } as never;
  return (name: string, body: object): void => { handleStateEvent(ctx, player as never, name, jsToL(body as never)); };
}

test('a pack: what they had stays theirs', (t) => {
  const doc: { inventory: Inv } = { inventory: [{ id: 'iron arrow', n: 500 }] };
  const say = rig(doc);
  say('PlayerInventory', { items: [{ id: 'iron arrow', n: 1500 }] });
  assert.equal(doc.inventory[0]?.n, 1500);
  setBack(t, 120_000);
  say('PlayerInventory', { items: [{ id: 'iron arrow', n: 1520 }] });
  assert.equal(doc.inventory[0]?.n, 1520, 'twenty arrows picked up');
});

test('a skill: it never falls because it rose', (t) => {
  const doc = { stats: { skills: { alchemy: 20 } as Record<string, number> } };
  const say = rig(doc);
  say('PlayerSkills', { alchemy: 25 });
  assert.equal(doc.stats.skills['alchemy'], 25);
  setBack(t, 120_000);
  say('PlayerSkills', { alchemy: 26 });
  assert.equal(doc.stats.skills['alchemy'], 26);
});

test('the log says that the clock was set, and says nothing while it only drifts', (t) => {
  const said: LogEntry[] = [];
  t.after(onLog((e) => { if (e.event === 'server.clock_set') said.push(e); }));
  let mono = 0, wall = 5_000_000;
  const w = new LoopWatch(() => mono, 1_000, 2_000, () => wall);
  const tick = (by: number): void => { mono += 1_000; wall += 1_000 + by; w.tick(); };
  tick(0); tick(3); tick(-3);
  assert.equal(said.length, 0);
  tick(-10_000); tick(0); tick(4_000);
  assert.deepEqual(said.map((e) => e['byMs']), [-10_000, 4_000]);
});

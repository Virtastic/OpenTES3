// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2426: six friends in one tight fight, with one of them behind the loading screen. What the wire shows of it: who is told
// of the copy, who gets the kill. (Whom the enemy strikes is the peer's own choice: aggro.test.ts, s1933.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsOf, groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1';
const fact = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t;
const phase = (w: GroupWorld, f: Friend) => w.server.world.variantRouteFor(f.me, CELL, X);
const kills = (f: Friend) => eventsOf(f.c, 'WorldKillCount').filter((b) => b['refId'] === 'townsman').pop()?.['count'];
async function six(t: test.TestContext) {
  const w = await groupWorld(t);
  const all: Friend[] = [];
  for (const n of ['Avis', 'Bela', 'Cyra', 'Dorn', 'Edda', 'Falk']) all.push(await w.join(n));
  w.party(all[0]!, ...all.slice(1));
  await settle(300);
  return { w, all, late: all[5]! };
}
const loading = (f: Friend, busy: boolean): void => f.c.sendEvent('UiBusy', { busy, kind: 'loading' });

test('a friend whose page is still loading the room when the fight opens is in it on arrival, and has the kill', async (t) => {
  const { w, all, late } = await six(t);
  await w.walk(late, '9,9');
  loading(late, true);
  w.blow(all[1]!);
  await until(() => fact(w, all[0]!) === 'forked', 'the fight');
  const K = phase(w, all[0]!);
  await w.walk(late, CELL);
  loading(late, false);
  await until(() => phase(w, late) === K, 'the late friend stands in the same fight');
  assert.equal(w.server.world.variants.inCell(CELL).filter((v) => v.state === 'live').length, 1, 'one body for six');
  w.copyDies(K!, 50, all[1]!);
  await until(() => all.every((f) => fact(w, f) === 'dead'), 'dead for all six');
  await settle(200);
  assert.deepEqual(all.map(kills), [1, 1, 1, 1, 1, 1]);
});

test('a friend who goes behind a loading screen in the middle of it does not end it for the others, nor heal the enemy', async (t) => {
  const { w, all, late } = await six(t);
  w.blow(late); // the one who struck first is the one who goes
  await until(() => fact(w, all[0]!) === 'forked', 'the fight');
  const K = phase(w, all[0]!)!;
  await settle(300);
  w.peer.sendEvent('ActorStatsDynamic', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, vphase: K, hp: { c: 33, b: 100 }, mp: { c: 0, b: 0 }, ft: { c: 0, b: 0 } });
  await settle(200);
  loading(late, true);
  await w.walk(late, '9,9');
  await settle(500);
  const v = w.server.world.variants.get(CELL, X, K);
  assert.equal(v?.state, 'live');
  assert.equal(v?.stats?.hp?.c, 33);
  assert.deepEqual(all.slice(0, 5).map((f) => phase(w, f)), Array(5).fill(K));
  await w.walk(late, CELL);
  loading(late, false);
  await until(() => phase(w, late) === K, 'back in the same fight');
  assert.equal(w.server.world.variants.get(CELL, X, K)?.stats?.hp?.c, 33);
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 750: a slave led out and freed, alone and with a friend beside. No quest names 153 of the
// slaves, and the server took an NPC no quest names for everybody's who stood there when it began to follow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', OUT = '0,1', FAR = '6,6';
const REFS = { [CELL]: { 'c:50:0': { id: 'reesa', ops: ['aifollow', 'disable'], stages: [] } } };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const wait = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.escortWaits?.[X];

for (const beside of ['nobody', 'a member', 'the leader'] as const) {
  test(`finding 750: a slave led out and freed, ${beside} beside: gone for its liberator, still in its place for the other`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    if (beside === 'a member') w.party(a, b);
    if (beside === 'the leader') w.party(b, a);
    const group = beside === 'nobody' ? [a] : [a, b];
    await settle(300);
    assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
    await settle(300);
    const K = live(w, CELL)[0]!.phase;
    for (const f of group) await w.walk(f, OUT);
    w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: K, toCellKey: OUT, x: 4096, y: 12000, z: 0, rotZ: 0 });
    await until(() => live(w, OUT).length === 1, 'the slave came along');
    await settle(300);
    // "You are free": slaveScript hides the slave as its liberator changes cells.
    a.c.sendEvent('ObjectEnabled', { ref: contentRef(50), cellKey: OUT, enabled: false, script: 'slaveScript' });
    await until(() => own(w, a)?.t === 'disabled', 'free, on Avis\'s record');
    await until(() => live(w, OUT).length === 0, 'and gone from beside them');
    for (const f of group) await w.walk(f, FAR);
    await until(() => own(w, b) === undefined, 'Brannoc has a slave of their own to free, where it always was', 25_000);
    assert.equal(own(w, a)?.t, 'disabled');
    assert.equal(wait(w, a), undefined, 'it does not come back to its liberator');
    assert.equal(wait(w, b), undefined);
    await w.walk(b, CELL);
    // Their own world is back a moment after they part (partyphase.ts: 1.5 s, then the next 2 s pass).
    await until(() => w.server.world.onEscortOrder?.(b.me, CELL, CELL, X) === 'forked', 'and Brannoc can lead it out');
  });
}

test('finding 750: a slave led away while a friend stood by, and left on the way: the friend\'s is back in its place', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  const K = live(w, CELL)[0]!.phase;
  for (const f of [a, b]) await w.walk(f, OUT);
  w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: K, toCellKey: OUT, x: 4096, y: 12000, z: 0, rotZ: 0 });
  await until(() => live(w, OUT).length === 1, 'the slave came along');
  assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X, true), true, '"Wait here."');
  for (const f of [a, b]) await w.walk(f, FAR);
  await until(() => own(w, b) === undefined, 'Brannoc\'s is home', 25_000);
  assert.equal(own(w, a)?.t, 'moved', 'Avis\'s waits where it was told to');
});

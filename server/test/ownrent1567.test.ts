// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1567: A ROOM PAID FOR BESIDE THE LEADER. The publican's script unlocks the door for whoever paid. A friend who
// walks with a leader sees the leader's world, where nobody rented it: the door was locked again before them at once, the gold gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const D = 'c:51:1', FAR = '6,6';
const REFS = { [CELL]: { 'c:51:0': { id: 'rent_inn_door', ops: ['lock', 'unlock'] } } };
const TABLES = { 'phase-locks.json': { [CELL]: { 'c:51:0': { level: 20 } } } };
/** How `f`'s screen has the door, by what it was told: a level, or open. */
function door(f: Friend): number | 'open' {
  let at: number | 'open' = 20;
  for (const e of f.c.inbox.events) {
    const v = e.value as { cellKey?: string; locks?: Record<string, { lockLevel?: number }>; ref?: { __refnum?: { index: number } }; lockLevel?: number } | undefined;
    if (v?.cellKey !== CELL) continue;
    if ((e.name === 'WorldCellState' || e.name === 'CellSnapshotReplace') && v.locks?.[D]) at = v.locks[D].lockLevel ?? 'open';
    else if (e.name === 'ObjectLock' && v.ref?.__refnum?.index === 51) at = v.lockLevel ?? 'open';
  }
  return at;
}
/** What single words about the lock `f` was sent since they paid. */
let paidAt = 0;
const told = (f: Friend): (number | 'open')[] => f.c.inbox.events.slice(paidAt).flatMap((e) => (e.name === 'ObjectLock' ? [(e.value as { lockLevel?: number }).lockLevel ?? 'open'] : []));
/** The publican's script on the page of whoever paid (or whose day is over). */
const script = async (f: Friend, kind: 'unlock' | 'lock'): Promise<void> => {
  paidAt = f.c.inbox.events.length;
  f.c.sendEvent('ScriptEffect', { ref: contentRef(51), cellKey: CELL, kind, args: { level: kind === 'lock' ? 50 : 0 }, script: 'pub_inn' });
  await settle(300);
};
const again = async (w: GroupWorld, f: Friend): Promise<void> => { await w.walk(f, FAR); await settle(200); await w.walk(f, CELL); await settle(400); };
/** Does the server let `f` swing it? */
async function swings(w: GroupWorld, f: Friend): Promise<boolean> {
  const seen = w.peer.inbox.events.length;
  f.c.sendEvent('DoorState', { ref: contentRef(51), cellKey: CELL, open: true });
  await settle(300);
  return w.peer.inbox.events.slice(seen).some((e) => e.name === 'DoorState');
}
async function inn(t: Parameters<typeof groupWorld>[0], leaderHad: boolean) {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const leader = await w.join('Avis'), renter = await w.join('Brannoc');
  if (leaderHad) w.server.phaseFacts.set(leader.charId, CELL, D, { t: 'lock', level: 50 });
  await settle(200);
  return { w, leader, renter };
}

for (const leaderHad of [false, true]) {
  const what = leaderHad ? 'the leader rented it once, that day is over' : 'the leader never rented it';
  test(`finding 1567: the friend pays, ${what}: the door is open for the friend, and shut for the leader`, async (t) => {
    const { w, leader, renter } = await inn(t, leaderHad);
    w.party(leader, renter);
    await settle(300);
    const shut = door(leader);
    await script(renter, 'unlock');
    assert.ok(!told(renter).some((l) => l !== 'open'), 'it is not locked again before them');
    await again(w, renter);
    assert.equal(door(renter), 'open', 'open when they come back');
    assert.equal(await swings(w, renter), true, 'and the server lets them in');
    assert.equal(door(leader), shut, 'not for the leader, who has not paid');
    await script(renter, 'lock');
    await again(w, renter);
    assert.notEqual(door(renter), 'open', 'their day is over: shut again');
    assert.equal(await swings(w, renter), false);
  });
  test(`finding 1567: paid alone, then a friend's party, ${what}: the room stays theirs`, async (t) => {
    const { w, leader, renter } = await inn(t, leaderHad);
    await script(renter, 'unlock');
    w.party(leader, renter);
    await settle(400);
    await again(w, renter);
    assert.equal(door(renter), 'open');
    assert.equal(await swings(w, renter), true);
    assert.equal(w.server.social.partyLeave(renter.me.accountKey), 'ok');
    await settle(400);
    await again(w, renter);
    assert.equal(door(renter), 'open', 'and after the party');
  });
}

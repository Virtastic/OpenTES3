// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1142: THE BODY OF A COMPANION LIES WHERE IT FELL. What its player had given it was kept with the
// character (finding 743), but no engine was told of the body: after a reload it was nowhere, and on walking back into
// the room in the same session the client found a death the record did not list and stood the companion up again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const CELL = GROUP_CELL, NEXT = '0,1', AWAY = '9,9', X = 'c:50:1', ref = contentRef(50);
const REFS = { [CELL]: { 'c:50:0': { id: 'hired sword' } } };
const FELL = { x: 4200, y: 12100, z: 33, rotZ: 1 }, GEAR = [{ id: 'steel longsword', n: 1 }];
const has = (b: Body, list: string): boolean => ((b[list] ?? []) as string[]).includes(X);
const foreign = (b: Body): Body | undefined => (b['foreign'] as Record<string, Body> | undefined)?.[X];

/** `leader`'s companion (friends walk along) dies in `cell` at FELL with GEAR on it. */
async function companionDies(w: GroupWorld, leader: Friend, cell: string): Promise<void> {
  assert.equal(w.server.world.onEscortOrder?.(leader.me, CELL, CELL, X), 'forked');
  await settle(300);
  const copy = (c: string) => w.server.world.variants.inCell(c).find((v) => v.refKey === X);
  let epoch = w.epoch;
  if (cell !== CELL) {
    const K = copy(CELL)!.phase;
    await w.walk(leader, cell);
    w.peer.sendCellChange(cell, 4096, 12288, 0);
    epoch = ((await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === cell)).value as { epoch: number }).epoch;
    w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref, vphase: K, toCellKey: cell, x: 4096, y: 12000, z: 0, rotZ: 0 });
    await until(() => copy(cell) !== undefined, 'the companion came along');
  }
  w.peer.inbox.events.length = 0;
  w.peer.sendEvent('ActorDeath', { ref, cellKey: cell, epoch, vphase: copy(cell)!.phase, deathNo: 1, killedRecordId: 'hired sword', ...FELL });
  const ask = (await w.peer.waitEvent('ContainerSeedAsk', undefined, 4000)).value as Body;
  w.peer.sendEvent('ContainerOpen', { ref, cellKey: cell, vphase: ask['vphase'] as string, contents: GEAR });
  await until(() => w.server.playerStore.getCached(leader.charId)?.facts?.[CELL]?.[X]?.t === 'dead', 'the companion is dead for its leader');
  await settle(300);
}
async function enters(w: GroupWorld, f: Friend, cell: string): Promise<Body> {
  await w.walk(f, AWAY);
  f.c.inbox.events.length = 0;
  await w.walk(f, cell);
  const mine = () => eventsOf(f.c, 'WorldCellState').filter((b) => b['cellKey'] === cell);
  await until(() => mine().length > 0, `${f.name} is sent ${cell}`);
  return mine().pop()!;
}
async function open(f: Friend, cell: string): Promise<string[] | undefined> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { ref, cellKey: cell, contents: [] });
  await settle(300);
  return (eventsOf(f.c, 'ContainerState').pop()?.['items'] as { id: string }[] | undefined)?.map((i) => i.id);
}

test('finding 1142: a companion who fell in another cell lies there when its player comes back', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), s = await w.join('Stranger');
  await companionDies(w, a, NEXT);
  const back = await enters(w, a, NEXT);
  assert.deepEqual(foreign(back), { from: CELL, ...FELL }, 'the body is in the room, where it fell');
  assert.equal(has(back, 'deaths'), true, 'dead');
  assert.deepEqual(await open(a, NEXT), ['steel longsword']);
  const home = await enters(w, a, CELL);
  assert.equal(has(home, 'disabled'), true, 'and not a second time at the place it was hired');
  const theirs = await enters(w, s, NEXT);
  assert.equal(foreign(theirs) !== undefined || has(theirs, 'deaths'), false, 'a stranger sees no body');
});

test('finding 1142: one who fell where it was hired lies there', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  await companionDies(w, a, CELL);
  const back = await enters(w, a, CELL);
  assert.equal(has(back, 'disabled'), false);
  assert.equal(has(back, 'deaths'), true);
  assert.deepEqual((back['moved'] as Record<string, unknown>)[X], FELL);
});

test('finding 1142: an emptied body is not laid out again', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  await companionDies(w, a, NEXT);
  a.c.sendEvent('ContainerOpRequest', { ref, cellKey: NEXT, opId: 1, op: 'take', itemId: 'steel longsword', n: 1 });
  await until(() => eventsOf(a.c, 'ContainerOpResult').some((r) => r['ok'] === true), 'taken');
  assert.equal(foreign(await enters(w, a, NEXT)), undefined);
});

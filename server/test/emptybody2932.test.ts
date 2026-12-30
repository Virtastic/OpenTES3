// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2932: THE COMPANION WHOSE BODY YOU HAD EMPTIED STOOD UP AGAIN. Seen live: she died on the road, walking
// with her killer, who took everything she had, took ten steps over the border of the cell and came back. The cell's record
// named only bodies with something on them, so the page stood her up, alive, and every word to her was refused.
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

let ops = 0;
async function take(f: Friend, cell: string): Promise<unknown> {
  const opId = ++ops;
  f.c.sendEvent('ContainerOpRequest', { ref, cellKey: cell, opId, op: 'take', itemId: 'steel longsword', n: 1 });
  const answer = () => eventsOf(f.c, 'ContainerOpResult').find((r) => r['opId'] === opId);
  await until(() => answer() !== undefined, 'the take is answered');
  return answer()!['ok'] === true ? 'ok' : answer()!['reason'];
}
const pack = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.followerPacks?.[X];

for (const cell of [NEXT, CELL]) test(`finding 2932: an emptied body lies where it fell when its player comes back (${cell === CELL ? 'at home' : 'on the road'})`, async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  await companionDies(w, a, cell);
  assert.equal(await take(a, cell), 'ok');
  const back = await enters(w, a, cell);
  assert.equal(has(back, 'deaths'), true, 'the record names it as dead');
  if (cell === NEXT) assert.deepEqual(foreign(back), { from: CELL, ...FELL });
  assert.equal(has(back, 'disabled'), false);
  assert.deepEqual(await open(a, cell), [], 'with nothing on it');
  assert.notEqual(await take(a, cell), 'ok', 'and nothing to be had twice');
  pack(w, a)!.at! -= 7 * 3600_000;
  assert.equal(has(await enters(w, a, cell), 'deaths'), false, 'after some hours it is gone');
});

test('finding 2932: a click on the body is heard, of the one who walked with it only', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), s = await w.join('Stranger');
  await companionDies(w, a, NEXT);
  await w.walk(s, NEXT);
  const click = async (f: Friend): Promise<boolean> => {
    f.me.questTriggerAt = undefined;
    f.c.sendEvent('ObjectActivated', { ref, cellKey: NEXT, rid: 'hired sword' });
    await settle(200);
    return f.me.questTriggerAt !== undefined;
  };
  assert.equal(await click(a), true);
  assert.equal(w.server.world.ownBody(s.me, NEXT, X), false, 'a stranger has no body there');
  assert.equal(w.server.world.ownBody(a.me, AWAY, X), false, 'nor is it anywhere else');
});

test('finding 2932: disposed of by hand in the frame it is emptied, what was taken stays taken', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  await companionDies(w, a, NEXT);
  a.c.sendEvent('ObjectEnabled', { ref, cellKey: NEXT, enabled: false });
  assert.equal(await take(a, NEXT), 'ok');
  assert.equal(w.server.playerStore.getCached(a.charId)?.facts?.[CELL]?.[X]?.t, 'dead');
});

test('finding 2932: cleared away by a script an empty body does not lie there again', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  await companionDies(w, a, NEXT);
  assert.equal(await take(a, NEXT), 'ok');
  w.server.world.clearBody([a.charId], CELL, X);
  assert.equal(has(await enters(w, a, NEXT), 'deaths'), false);
});

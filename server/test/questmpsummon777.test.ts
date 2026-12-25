// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 777: WHAT AN OPPONENT CALLED UP STAYS IN THE FIGHT. A creature the NPC of a private fight (or of one
// quest's world) summons is in the worlds that NPC is in, by the key those worlds had at that moment (OT3-805). Any quest
// effect in the cell gives a world another key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, R, evs, questWorld, settle, type Body } from './questmpworld';

type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
const can = (w: World, p: Who, net: number): boolean => w.server.world.refPresentFor(w.server.roster.get(p.id)!, CELL, `n:${net}`);
const inCell = async (p: Who, net: number): Promise<boolean> => {
  const n = evs(p.c, 'WorldCellState').length;
  p.c.sendEvent('ResyncRequest', { cellKey: CELL });
  await p.c.waitUntil(() => evs(p.c, 'WorldCellState').length > n, 'the cell');
  return ((evs(p.c, 'WorldCellState').at(-1)!['placed'] ?? []) as Body[]).some((o) => o['netId'] === net);
};
async function summoned(t: test.TestContext) {
  const w = await questWorld(t, { 80: 'sorcerer', 81: 'somebody' });
  const a = await w.join('Ada'), b = await w.join('Bo'), c = await w.join('Cy');
  assert.equal(await w.blow(a, 80), 'forked');
  await settle(200);
  const key = w.server.world.avatarPhaseKey(w.server.roster.get(a.id)!, CELL)!;
  w.peer.sendEvent('ObjectSpawnRequest', { tempId: 5, actor: true, recordId: 'atronach_flame_summon', cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, phases: [key] });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 5)).value as { netId: number }).netId;
  await settle(200);
  assert.deepEqual([can(w, a, net), can(w, b, net), can(w, c, net)], [true, false, false]);
  return { w, a, b, c, net, key };
}

test('finding 777: the quest moves on in the fight: the summoned one is still there for the fighter, and for nobody else', async (t) => {
  const { w, a, c, net, key } = await summoned(t);
  a.c.sendEvent('ObjectEnabled', { ref: R(81), cellKey: CELL, enabled: false, script: '@dialogue:somebody' });
  await settle(400);
  assert.notEqual(w.server.world.avatarPhaseKey(w.server.roster.get(a.id)!, CELL), key, 'her world has another key now');
  assert.equal(can(w, a, net), true, 'she can strike it');
  assert.equal(await inCell(a, net), true);
  assert.deepEqual([can(w, c, net), await inCell(c, net)], [false, false]);
});

test('finding 777: who joins the fighter sees what they fight, and no longer once they leave', async (t) => {
  const { w, a, b, c, net } = await summoned(t);
  await w.party(a, b);
  await settle(300);
  assert.equal(can(w, b, net), true);
  assert.equal(evs(b.c, 'ObjectPlace').some((v) => v['netId'] === net), true, 'shown to the friend');
  assert.equal(evs(c.c, 'ObjectPlace').some((v) => v['netId'] === net), false, 'not to a stranger');
});

test('finding 777: who watched and leaves does not keep it', async (t) => {
  const w = await questWorld(t, { 80: 'sorcerer' });
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  a.c.sendEvent('ObjectEnabled', { ref: R(80), cellKey: CELL, enabled: false, script: '@dialogue:sorcerer' });
  await settle(300);
  const key = w.server.world.avatarPhaseKey(w.server.roster.get(a.id)!, CELL)!;
  w.peer.sendEvent('ObjectSpawnRequest', { tempId: 6, actor: true, recordId: 'atronach_flame_summon', cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, phases: [key] });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 6)).value as { netId: number }).netId;
  await b.c.waitUntil(() => evs(b.c, 'ObjectPlace').some((v) => v['netId'] === net), 'the friend sees it');
  w.server.social.partyLeave(w.server.roster.get(b.id)!.accountKey);
  await settle(400);
  assert.equal(can(w, b, net), false);
  assert.equal(evs(b.c, 'ObjectDelete').some((v) => v['net'] === net), true);
  assert.equal(evs(a.c, 'ObjectDelete').some((v) => v['net'] === net), false);
});

// Read while 2057 was reviewed: its row went with it over the border, the note of whose it is did not and was swept away.
test('finding 2057: a summoned one that crosses a border stays its fighter\'s, and is not lost with the next quest effect', async (t) => {
  const { w, a, c, net } = await summoned(t);
  const to = '1,0', at = (p: Who): boolean => w.server.world.refPresentFor(w.server.roster.get(p.id)!, to, `n:${net}`);
  w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, net, toCellKey: to, x: 8300, y: 4100, z: 0 });
  await settle(400);
  a.c.sendEvent('ObjectEnabled', { ref: R(81), cellKey: CELL, enabled: false, script: '@dialogue:somebody' });
  await settle(1500);
  assert.equal(at(a), true, 'she can still strike it');
  assert.equal(at(c), false, 'a stranger cannot');
  assert.equal(evs(a.c, 'ObjectDelete').some((v) => v['net'] === net), false, 'and it was not taken from her');
});

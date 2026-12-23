// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 779: WHOM YOU KILLED LONG AGO, AND YOUR FRIEND FIGHTS OR LEADS ABOUT NOW. In the friend's world he
// stands; leave it, and he is dead again, not left standing on your screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const NPC = 81;
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

/** Does he stand on their screen, by what it was told last? (The simulator here never names what he carried, so his body
 *  is not kept: as hours after the kill.) */
const stands = (p: Who): boolean | undefined => {
  let on: boolean | undefined;
  for (const e of p.c.inbox.events) {
    const v = e.value as Body;
    if (v['cellKey'] !== CELL) continue;
    if (e.name === 'WorldCellState' || e.name === 'CellSnapshotReplace') on = ![v['deaths'] ?? [], v['disabled'] ?? []].flat().includes(K(NPC));
    else if (JSON.stringify(v['ref']) !== JSON.stringify(R(NPC))) continue;
    else if (e.name === 'ObjectEnabled') on = v['enabled'] === true;
    else if (e.name === 'ActorDeath') on = false;
  }
  return on;
};
async function killedBefore(t: test.TestContext): Promise<{ w: World; ada: Who; bo: Who }> {
  const w = await questWorld(t, { [NPC]: 'guide' });
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  assert.equal(await w.blow(bo, NPC), 'forked');
  const vphase = w.server.world.avatarPhaseKey(w.server.roster.get(bo.id)!, CELL)!;
  w.peer.sendEvent('ActorHitBy', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase, by: bo.id });
  w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase, deathNo: 1, killedRecordId: 'guide', killerPlayerId: bo.id, hitters: [bo.id] });
  await bo.c.waitUntil(() => w.fact(bo, NPC)?.t === 'dead', 'he is dead for them');
  return { w, ada, bo };
}

test('finding 779: they leave the friend who fights him: he is dead on their screen again', async (t) => {
  const { w, ada, bo } = await killedBefore(t);
  await w.party(ada, bo);
  await settle(500);
  assert.equal(stands(bo), true, 'he stands in the friend\'s world');
  assert.equal(await w.blow(ada, NPC), 'forked');
  await settle(300);
  assert.equal(w.server.social.partyLeave(w.server.roster.get(bo.id)!.accountKey), 'ok');
  await settle(600);
  assert.equal(w.fact(bo, NPC)?.t, 'dead');
  assert.equal(stands(bo), false);
});

test('finding 779: they fight him and join a friend who killed him before: he is dead there', async (t) => {
  const { w, ada, bo } = await killedBefore(t);
  assert.equal(await w.blow(ada, NPC), 'forked');
  await w.party(bo, ada);
  await settle(600);
  assert.equal(stands(ada), false);
});

test('finding 779: the one they have just killed, while the other still fights: he lies dead when they are back from a friend\'s world', async (t) => {
  const OTHER = 80;
  const w = await questWorld(t, { [NPC]: 'guide', [OTHER]: 'thug' });
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  ada.c.sendEvent('ObjectEnabled', { ref: R(NPC), cellKey: CELL, enabled: false, script: '@dialogue:guide' });
  await ada.c.waitUntil(() => w.fact(ada, NPC)?.t === 'disabled', 'he is gone from her game');
  assert.equal(await w.blow(bo, NPC), 'forked');
  assert.equal(await w.blow(bo, OTHER), 'forked');
  const vphase = w.server.world.avatarPhaseKey(w.server.roster.get(bo.id)!, CELL)!;
  w.peer.sendEvent('ActorHitBy', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase, by: bo.id });
  w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase, deathNo: 1, killedRecordId: 'guide', killerPlayerId: bo.id, hitters: [bo.id] });
  await bo.c.waitUntil(() => evs(bo.c, 'ActorDeath').length > 0, 'they saw him fall');
  await w.party(ada, bo);
  await settle(500);
  assert.equal(w.server.social.partyLeave(w.server.roster.get(bo.id)!.accountKey), 'ok');
  await settle(600);
  assert.equal(w.fact(bo, OTHER)?.t, 'forked', 'the other still fights');
  assert.equal(stands(bo), false);
});

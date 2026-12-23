// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1776: YOU JOIN A FRIEND WHILE A FIGHT OF YOUR OWN WITH THE SAME OPPONENT IS STILL OPEN. You had struck him beside
// somebody else, who fights on. The friend kills him before your eyes a moment later: the kill was counted and its quest text ran for
// you, but he was not dead in your story and his body was not yours to search.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

test('finding 1776: the kill you see beside a friend is yours, also when you had begun on him with somebody else', async (t) => {
  const w = await questWorld(t, { 81: 'npc81' });
  const ada = await w.join('Ada'), bo = await w.join('Bo'), cy = await w.join('Cy');
  const of = (p: typeof ada) => w.server.roster.get(p.id)!;
  let asked = 0;
  const timer = setInterval(() => { // the simulator says what is on a body
    const a = evs(w.peer, 'ContainerSeedAsk');
    for (const v of a.slice(asked)) w.peer.sendEvent('ContainerOpen', { ...v, contents: [{ id: 'exquisite_ring_01', n: 1 }] } as never);
    asked = a.length;
  }, 40);
  t.after(() => clearInterval(timer));
  await w.party(ada, bo);
  await settle(400);
  assert.equal(await w.blow(ada, 81), 'forked');
  await settle(200);
  await settle(2_300); // the 2 s pass takes whoever stands beside into the fight
  assert.equal(w.fact(bo, 81)?.t, 'forked', 'the case is met: Bo is in Ada\'s fight');
  w.server.social.partyLeave(of(bo).accountKey);
  assert.equal(await w.blow(cy, 81), 'forked');
  await settle(200);
  await w.party(cy, bo);
  await settle(200);
  const at = { cellKey: CELL, epoch: w.epoch, vphase: w.server.world.avatarPhaseKey(of(cy), CELL)! };
  assert.equal(w.server.world.avatarPhaseKey(of(bo), CELL), at.vphase, 'the case is met: Bo stands beside Cy');
  w.peer.sendEvent('ActorDeath', { ...at, ref: R(81), deathNo: 1, killedRecordId: 'npc81', killerPlayerId: cy.id, hitters: [cy.id] });
  await settle(400);
  assert.equal(evs(bo.c, 'WorldKillCount').at(-1)?.['count'], 1, 'the kill is counted for Bo');
  assert.equal(w.fact(bo, 81)?.t, 'dead', 'and he is dead in Bo\'s story');
  const n = evs(bo.c, 'ContainerState').length;
  bo.c.sendEvent('ContainerOpen', { ref: R(81), cellKey: CELL, contents: [] });
  await bo.c.waitUntil(() => evs(bo.c, 'ContainerState').length > n, 'the body opens');
  assert.deepEqual((evs(bo.c, 'ContainerState').at(-1)!['items'] as Body[]).map((x) => x['id']), ['exquisite_ring_01'], 'with everything on it');
  await settle(4_500); // the passes that part Bo from the first fight
  assert.equal(w.fact(bo, 81)?.t, 'dead', 'he stays dead');
  assert.equal(w.fact(ada, 81)?.t, 'forked', 'and Ada fights on');
  const doc = (await w.reread())!, k = w.server.world.avatarPhaseKey(of(ada), CELL);
  assert.equal(((doc['variants'] as Body[] | undefined) ?? []).filter((v) => v['ref'] === K(81) && v['phase'] === k).length, 1, 'with him on the simulator');
});

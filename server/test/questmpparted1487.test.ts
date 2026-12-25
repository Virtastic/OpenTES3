// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1487: YOU LEAVE A FRIEND'S PARTY IN THE MIDDLE OF A FIGHT YOU CAME LATE TO. One of the two opponents had fallen
// before you came: he is dead in the friends' fight and alive in your own world. You stayed in the fight, whose copies count for your
// world too, so on the simulator he was nobody for you: he stood on your screen and no blow and no word reached him.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, questWorld, settle, type Body } from './questmpworld';

test('finding 1487: who fell in your friend\'s fight before you came stands in your world when you leave the party', async (t) => {
  const w = await questWorld(t, { 80: 'npc80', 81: 'npc81' });
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  const of = (p: typeof ada) => w.server.roster.get(p.id)!;
  for (const i of [80, 81]) assert.equal(await w.blow(ada, i), 'forked');
  await settle(100);
  const at = { cellKey: CELL, epoch: w.epoch, vphase: w.server.world.avatarPhaseKey(of(ada), CELL)! };
  for (const i of [80, 81]) w.peer.sendEvent('ActorAI', { ...at, ref: R(i), combat: ada.id });
  w.peer.sendEvent('ActorDeath', { ...at, ref: R(80), deathNo: 1, killedRecordId: 'npc80', killerPlayerId: ada.id, hitters: [ada.id] });
  await settle(300);
  await w.party(ada, bo);
  await settle(2_500); // the 2 s pass takes the friend into the fight
  assert.equal(w.fact(bo, 81)?.t, 'forked', 'the case is met: the friend fights too');
  w.server.social.partyLeave(of(bo).accountKey);
  /** The bodies the simulator has for somebody in this world. */
  const bodies = async (p: typeof ada, i: number): Promise<number> => {
    const s = (await w.reread())!, k = w.server.world.avatarPhaseKey(of(p), CELL) ?? 'base', tags = (s['phaseRefs'] as Record<string, string[]> | undefined)?.[K(i)];
    const shared = tags ? tags.includes(k) : !(s['deaths'] as string[]).includes(K(i));
    return (shared ? 1 : 0) + ((s['variants'] as Body[] | undefined) ?? []).filter((v) => v['ref'] === K(i) && v['phase'] === k).length;
  };
  await settle(4_500);
  assert.equal(w.fact(bo, 80), undefined, 'he is alive in the friend\'s own story');
  assert.equal(await bodies(bo, 80), 1, 'and stands in their world');
  assert.equal(await bodies(bo, 81), 1, 'as the other one does');
  assert.equal(await bodies(ada, 80), 0, 'he stays dead for whoever killed him');
  assert.equal(await bodies(ada, 81), 1, 'and Ada fights on');
  assert.equal(w.fact(ada, 81)?.t, 'forked');
});

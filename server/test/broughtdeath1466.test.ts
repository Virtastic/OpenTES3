// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1466 (and 1482): THE DEATH OF SOMEBODY YOUR QUEST BROUGHT IN, ALONE. Their script, or the quest's, reads it on
// the killer's page (OnDeath, GetDeadCount): so that page is told of the death and of the count, and of nothing that takes the
// body back before the fall has ended. Two real rows: Ano Vando, brought by a line of dialogue that writes the stage
// (VA_VampHunter 10), and Cimber Valerius, brought by a running script (ColonyAssassin, CO_12).
import test from 'node:test';
import assert from 'node:assert/strict';
import { K, R, evs, questWorld, settle, type Body } from './questmpworld';

const PEOPLE = [
  { id: 'ano vando', cell: '-2,6', n: 440215, ops: ['enable', 'startcombat'], quest: 'va_vamphunter', stage: 10, by: 'stage' },
  { id: 'cimber valerius', cell: '-25,19', n: 29543, ops: ['disable', 'enable', 'startcombat'], quest: 'co_12', stage: 10, by: 'ColonyAssassin' },
];

for (const who of PEOPLE) test(`${who.id}, killed by the only player there: the page hears of the death and the count, and he stays down`, async (t) => {
  const at = `${who.quest}:${who.stage}`, target = { op: 'enable', cmd: 'enable', args: [], source: 'info:x:1', site: 'info:x:1:2', target: who.id };
  const w = await questWorld(t, {}, { cell: who.cell, tables: {
    'phase-refs.json': { [who.cell]: { [`c:${who.n}:0`]: { id: who.id, ops: who.ops, stages: [at] } } },
    'phase-quests.json': { [who.quest]: { stages: [who.stage] } },
    'phase-ref-effects.json': { stages: { [at]: [target] }, unattributed: [] },
  } });
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(who.cell);
  (doc.enabled ??= {})[K(who.n)] = false; // the game hides him from the start
  const bo = await w.join('Bo');
  const ref = R(who.n), about = (name: string): Body[] => evs(bo.c, name).filter((v) => (v['ref'] as { __refnum?: { index: number } } | undefined)?.__refnum?.index === who.n);
  bo.c.sendEvent('JournalEntry', { questId: who.quest, index: who.stage });
  if (who.by !== 'stage') bo.c.sendEvent('ObjectEnabled', { ref, cellKey: who.cell, enabled: true, script: who.by });
  await settle(400);
  assert.equal(w.fact(bo, who.n, who.cell)?.t, 'enabled', 'the quest has brought him in');

  // The simulator, as in the log of 1152f3dc: asked to stand its one copy up, it does and says so 19 ms after the death.
  const asked = evs(w.peer, 'ActorRevive').length;
  w.peer.sendEvent('ActorHitBy', { ref, cellKey: who.cell, epoch: w.epoch, by: bo.id });
  w.peer.sendEvent('ActorDeath', { ref, cellKey: who.cell, epoch: w.epoch, deathNo: 1, killedRecordId: who.id, killerPlayerId: bo.id, hitters: [bo.id] });
  await w.peer.waitUntil(() => evs(w.peer, 'ActorRevive').length > asked, 'the simulator is asked');
  await settle(19);
  w.peer.sendEvent('ActorRevive', { ref, cellKey: who.cell, epoch: w.epoch });
  w.peer.sendEvent('ActorStatsDynamic', { ref, cellKey: who.cell, epoch: w.epoch, hp: { c: 154, b: 154 }, mp: { c: 1, b: 1 }, ft: { c: 1, b: 1 } });
  await settle(1500);

  assert.equal(about('ActorDeath').length, 1, 'the death');
  assert.deepEqual(evs(bo.c, 'WorldKillCount').map((v) => [v['refId'], v['count']]), [[who.id, 1]]);
  assert.equal(about('ActorRevive').length, 0, 'he is not stood up');
  assert.equal(about('ActorStatsDynamic').length, 0, 'nor by the health of the copy that stands again');
  assert.equal(about('ObjectEnabled').filter((v) => v['enabled'] === false).length, 0, 'nor hidden');
  const states = evs(bo.c, 'WorldCellState').filter((b) => b['cellKey'] === who.cell).slice(1);
  assert.equal(states.some((b) => (b['disabled'] as string[] | undefined)?.includes(K(who.n))), false, 'nor by a record of the cell');
  assert.equal(w.fact(bo, who.n, who.cell)?.t, 'dead');
});

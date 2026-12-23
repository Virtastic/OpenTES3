// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1466 (and 1482): THE DEATH OF SOMEBODY YOUR QUEST BROUGHT IN, ALONE. Their script, or the quest's, reads it on
// the killer's page (OnDeath, GetDeadCount): so that page is told of the death and of the count, and of nothing that takes the
// body back before the fall has ended. Two real rows: Ano Vando, brought by a line of dialogue that writes the stage
// (VA_VampHunter 10), and Cimber Valerius, brought by a running script (ColonyAssassin, CO_12).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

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

// THE WHOLE CLASS: the 102 bodies in retail (82 people) whom a script or a line brings in and whose death a stage hangs on, with the rows
// the scanner has for them (id, cell, operations, stages, the stages their death gives), all in one place to spare 52 servers.
test('everybody a quest brings in and wants dead: one death, the count, and they stay down', async (t) => {
  const rows = (JSON.parse(readFileSync(new URL('./fixtures/brought-dead.json', import.meta.url), 'utf8')) as string[][])
    .map(([id, cell, ops, stages, gives], i) => ({ id: id!, cell: cell!, ops: ops!.split(' '), stages: stages!.split(' ').filter(Boolean), gives: gives!.split(' ').filter(Boolean), n: 1000 + i }));
  assert.equal(rows.length, 102);
  const w = await questWorld(t, {}, { tables: {
    'phase-refs.json': { [CELL]: Object.fromEntries(rows.map((r) => [`c:${r.n}:0`, { id: r.id, ops: r.ops, stages: r.stages }])) },
    'story-kills.json': Object.fromEntries(rows.map((r) => [r.id, r.gives.map((g) => ({ quest: g.split(':')[0], index: Number(g.split(':')[1]) }))])),
  } });
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
  for (const r of rows) (doc.enabled ??= {})[K(r.n)] = false;
  const bo = await w.join('Bo');
  for (const r of rows) { bo.c.sendEvent('ObjectEnabled', { ref: R(r.n), cellKey: CELL, enabled: true, script: `@dialogue:${r.id}` }); await settle(15); }
  await bo.c.waitUntil(() => rows.every((r) => w.fact(bo, r.n)?.t === 'enabled'), 'all are brought in');
  const seen = evs(bo.c, 'WorldCellState').length, before = evs(w.peer, 'ActorRevive').length;
  let up = before;
  const stand = setInterval(() => { // the simulator stands each copy up as it is asked
    const all = evs(w.peer, 'ActorRevive');
    for (; up < all.length; up++) {
      const at = { ref: all[up]!['ref'], cellKey: CELL, epoch: w.epoch } as never;
      w.peer.sendEvent('ActorRevive', at);
      w.peer.sendEvent('ActorStatsDynamic', { ...(at as object), hp: { c: 50, b: 50 }, mp: { c: 1, b: 1 }, ft: { c: 1, b: 1 } });
    }
  }, 10);
  t.after(() => clearInterval(stand));
  for (const r of rows) {
    const at = { ref: R(r.n), cellKey: CELL, epoch: w.epoch };
    w.peer.sendEvent('ActorHitBy', { ...at, by: bo.id });
    w.peer.sendEvent('ActorDeath', { ...at, deathNo: 1, killedRecordId: r.id, killerPlayerId: bo.id, hitters: [bo.id] });
    await settle(15);
  }
  await w.peer.waitUntil(() => up - before >= rows.length, 'every copy is asked to stand up');
  await settle(800);
  const names = (name: string) => evs(bo.c, name).map((v) => (v['ref'] as { __refnum?: { index: number } } | undefined)?.__refnum?.index);
  const deaths = names('ActorDeath'), revived = names('ActorRevive'), bars = names('ActorStatsDynamic');
  const hidden = evs(bo.c, 'ObjectEnabled').filter((v) => v['enabled'] === false).map((v) => (v['ref'] as { __refnum?: { index: number } }).__refnum?.index);
  const off = new Set(evs(bo.c, 'WorldCellState').slice(seen).flatMap((b) => (b['cellKey'] === CELL ? b['disabled'] as string[] | undefined : undefined) ?? []));
  const told = new Map(evs(bo.c, 'WorldKillCount').map((v) => [v['refId'], v['count']]));
  const bad = rows.flatMap((r) => {
    const why = [deaths.filter((n) => n === r.n).length !== 1 && 'deaths', told.get(r.id) !== rows.filter((x) => x.id === r.id).length && `count ${String(told.get(r.id))}`, revived.includes(r.n) && 'stood up',
      bars.includes(r.n) && 'health', hidden.includes(r.n) && 'hidden', off.has(K(r.n)) && 'hidden by the record', w.fact(bo, r.n)?.t !== 'dead' && 'no fact'].filter(Boolean);
    return why.length ? [`${r.id} (${r.cell}): ${why.join(', ')}`] : [];
  });
  assert.deepEqual(bad.slice(0, 5), []);
});

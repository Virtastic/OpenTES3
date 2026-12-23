// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1500: WHATEVER THE LINE DOES, THERE IS AS MUCH OF EVERYTHING AS BEFORE (everyplace.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { contentRef, settle } from './partygroup';
import { GOLD, LOOSE, RING, SHIELD, everywhere, play, start, sum } from './everyplace';
import { GROUP_CELL } from './partygroup';

const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }, { id: SHIELD, n: 1 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
const RULES = { warmMoves: process.env.OMW_OLD?.includes('warm') !== true, opFirst: process.env.OMW_OLD?.includes('order') !== true };

/** [what happens, the thing counted, how many there are of it with all of it done, the acts]. */
const CASES: [string, string, number, string][] = [
  ['1501: taken on a dead line, and out of the door', SHIELD, 1, 'put ebony_shield 1; declare; left 0; take ebony_shield 1; go house; lose; back token; declare'],
  ['1501: the same, signed in anew', GOLD, 200, 'left 0; take gold_001 2; go house; lose; back login; declare'],
  ['1501: put away on a dead line, and out of the door', SHIELD, 1, 'left 0; put ebony_shield 1; go house; lose; back token; declare'],
  ['1501: taken, then put away on a dead line, and out of the door', RING, 8, 'take ring_test_a 1; left 0; put ring_test_a 1; go house; lose; back token; declare'],
  ['1501: taken, then put away on a dead line, and a new page', RING, 8, 'take ring_test_a 1; left 0; put ring_test_a 1; go house; lose; back new; declare'],
  ['1501: dropped on a dead line, and out of the door', SHIELD, 1, 'left 0; drop ebony_shield 1; go house; lose; back token; declare'],
  ['1501: in a house between two doors', GOLD, 200, 'left 0; go house; take gold_001 2 302; put gold_001 1 302; go out; lose; back token; declare'],
];
for (const [what, id, n, acts] of CASES) test(`1500: ${what}`, async (t) => {
  const m = await start(t, 'Mover', RULES, BEFORE);
  await play(t, m, acts);
  const at = (await everywhere(m, [id]))[id]!;
  if (id === RING) at['where the game put it'] = LOOSE.length - (await m.taken()).length;
  m.c.close();
  assert.equal(sum(at), n, `${JSON.stringify(at)}, the page has ${m.have(id)}; ${m.log.join('; ')}`);
  assert.equal(m.have(id), at['pack'], 'the page and the record');
});

test('1501: a purchase said again after a dead line is paid into the purse, with no mark against the player', async (t) => {
  const m = await start(t, 'Buyer', RULES, BEFORE), notes: string[] = [];
  m.w.server.world.setModerationNote((_a, kind) => { notes.push(kind); });
  const cells = (m.w.server.world as unknown as { cells: { get(k: string): Promise<{ containers: Record<string, { gold?: number }> }> } }).cells;
  (await cells.get(GROUP_CELL)).containers['c:301:1']!.gold = 100; // the chest is a merchant's stock
  await play(t, m, 'take gold_001 1; left 0');
  const ref = contentRef(301), cellKey = GROUP_CELL;
  m.add(GOLD, -30);
  m.one('BarterDone', { ref, cellKey, items: [{ id: RING, n: 1 }], gold: -30 });
  await m.take(301, RING, 1);
  await play(t, m, 'lose; back token');
  // The page keeps its takes: the answer settles the trade, and the purse is told.
  m.one('ContainerOpRequest', { ref, cellKey, opId: 99, op: 'gold', goldDelta: 30 });
  const r = (await m.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 99, 3000)).value as { ok: boolean };
  assert.equal(r.ok, true);
  assert.equal((await cells.get(GROUP_CELL)).containers['c:301:1']!.gold, 130);
  assert.deepEqual(notes, []);
  await play(t, m, 'declare');
  const at = await everywhere(m, [RING, GOLD]);
  assert.deepEqual([at[RING]!['pack'], at[GOLD]!['pack'], m.have(GOLD)], [3, 71, 71]);
  m.c.close();
});

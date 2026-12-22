// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WHERE MEHRA MILO STANDS IN A HEALTHY RECORD (OT3-2240). A2_4_MiloGone 1 puts them in the Ministry's cells (the line that sends the
// player there); 20 is their own line, which starts MoveMehra, and that puts them in Holamayan at the next cell change while the
// quest is at 20. A record with 20 or more and Mehra still in the cells (finding 1182 before its fix) is therefore damage,
// unless MoveMehra still runs. Ids and stages as the retail files have them; the places are ordinary cells here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', Q = 'a2_4_milogone', CELLS = 'ministry of truth, holding cells', AFTER = 'holamayan monastery';
const REFS = { [CELL]: { 'c:50:0': { id: 'mehra milo', ops: ['move'], stages: [`${Q}:1`, `${Q}:20`] } } };
const move = (source: string, args: string[], when?: unknown) => ({ op: 'move', cmd: 'positioncell', args, source, site: `${source}:5`, target: 'mehra milo', ...(when ? { when } : {}) });
const TABLES = {
  'phase-ref-effects.json': { stages: {
    [`${Q}:1`]: [move('info:orders:1', ['-680', '-363', '88', '270', CELLS])],
    [`${Q}:20`]: [move('script:movemehra', ['1207', '372', '-592', '0', AFTER], [{ quest: Q, cmp: 'eq', value: 20 }])],
  }, unattributed: [], writers: {} },
  'phase-quests.json': { [Q]: { name: 'm', kind: 'main', stages: [1, 10, 20, 22, 24, 25, 50], branches: [] } },
};
const at = (w: GroupWorld, f: Friend) => { const x = w.server.world.viewerFacts?.(f.charId, CELL)?.[X]; return x?.t === 'moved' ? x.cell : x?.t ?? 'home'; };
const journal = async (f: Friend, index: number) => { f.c.sendEvent('JournalEntry', { questId: Q, index }); await settle(150); };
const sends = async (f: Friend, script: string, to: string, x: number, y: number, z: number) => {
  f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: CELL, kind: 'move', args: { x, y, z, rotZ: 0, destCellKey: to }, script });
  await settle(250);
};

test('Mehra Milo is in the cells from stage 1 and in Holamayan from the first cell change after 20, for a friend beside too', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), late = await w.join('Cyra');
  await journal(late, 1); await sends(late, '@dialogue:caius cosades', CELLS, -680, -363, 88);
  await journal(late, 20); await sends(late, 'movemehra', AFTER, 1207, 372, -592);
  await journal(late, 25);
  assert.equal(at(w, late), AFTER);
  w.party(a, b, late);
  for (const f of [a, b]) { await journal(f, 1); await sends(f, '@dialogue:caius cosades', CELLS, -680, -363, 88); } // each one's own talk with Caius
  assert.deepEqual([a, b, late].map((f) => at(w, f)), [CELLS, CELLS, AFTER], 'who is past it keeps Holamayan');
  await journal(a, 20);
  assert.equal(at(w, a), CELLS, 'until MoveMehra sees a cell change');
  await sends(a, 'movemehra', AFTER, 1207, 372, -592);
  assert.deepEqual([a, b, late].map((f) => at(w, f)), [AFTER, AFTER, AFTER]);
  await journal(a, 25);
  assert.equal(at(w, a), AFTER, 'and nothing takes them back');
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2310: TWO QUESTS MOVE ONE PERSON, EACH SOMEWHERE ELSE. ColonyUpdate 70 puts the smith of Raven Rock and the hired guards at their
// places in the finished colony; CO_13 5 sends the smith into the mine and the guards before the fight there. Two friends both have the colony behind
// them: the move of the one's CO_13 passed for the ColonyUpdate they share, and was done in the other's world too, whatever their own CO_13 said.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const SHOP = ['-197491.906', '160314.453', '893.186', '180.000', 'raven rock'], MINE = ['8897.528', '3510.417', '11705.305', '0', 'raven rock, mine'];
const move = (args: string[]) => ({ op: 'move', cmd: 'positioncell', args, source: 'info:greeting 1:1', site: 'info:greeting 1:1:3', target: 'smith' });
const REFS = { [CELL]: { 'c:50:0': { id: 'smith', ops: ['move'], stages: ['colony:70', 'mine:5'] } } };
const TABLES = {
  'phase-ref-effects.json': { stages: { 'colony:70': [move(SHOP)], 'mine:5': [move(MINE)] }, unattributed: [], writers: {} },
  'phase-quests.json': { colony: { name: 'c', kind: 'faction', stages: [50, 70] }, mine: { name: 'm', kind: 'faction', stages: [1, 5, 10] } },
};
const fact = (w: GroupWorld, f: Friend) => w.server.world.viewerFacts?.(f.charId, CELL)?.['c:50:1'];
const journal = async (f: Friend, questId: string, index: number) => { f.c.sendEvent('JournalEntry', { questId, index }); await settle(150); };
const sends = async (f: Friend, a: string[], off = 0) => { f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: CELL, kind: 'move', args: { x: Number(a[0]) + off, y: Number(a[1]), z: Number(a[2]), rotZ: 0, destCellKey: 'the mine' }, script: '@dialogue:constans' }); await settle(300); };

test('finding 2310: a quest of mine that sends somebody away does not send them away for a friend with whom I share only an older quest about them', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra'), d = await w.join('Dralas');
  for (const f of [a, b, c, d]) await journal(f, 'colony', 70);
  await journal(a, 'mine', 1);
  await journal(c, 'mine', 1); // stands where Avis stands
  await journal(d, 'mine', 10); // has had it, and is further
  w.party(a, b, c, d);
  await sends(a, MINE);
  assert.equal(fact(w, a)?.t, 'moved');
  assert.equal(fact(w, c)?.t, 'moved', 'Cyra takes this step with Avis: shared as before');
  assert.equal(fact(w, b), undefined, 'Brannoc never came to that quest: his smith is in his shop');
  assert.equal(fact(w, d), undefined, 'Dralas has it behind them');
});

test('finding 2310: the move of the quest both have is shared, and so is one to a place the tables do not know', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  for (const f of [a, b]) await journal(f, 'colony', 70);
  w.party(a, b, c);
  await sends(a, SHOP);
  assert.equal(fact(w, b)?.t, 'moved');
  assert.equal(fact(w, c), undefined, 'Cyra has no colony');
  const u = await groupWorld(t, {}, REFS, TABLES), x = await u.join('Avis'), y = await u.join('Brannoc');
  for (const f of [x, y]) await journal(f, 'colony', 70);
  u.party(x, y);
  await sends(x, SHOP, 400);
  assert.equal(fact(u, y)?.t, 'moved', 'as before: nothing says which quest it was');
});

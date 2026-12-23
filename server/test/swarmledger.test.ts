// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2245: the ledger of bots/swarm.ts has to notice each kind of fault, or a clean run at 200 bots says nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger, type Held } from '../bots/swarm-ledger';

function pair(): { a: Ledger; b: Ledger; held: () => Held; deaths: Set<string> } {
  const a = new Ledger('A', 5000), b = new Ledger('B', 5000);
  a.mates = [b]; b.mates = [a];
  a.start({ MS_Old: 10 }, [{ q: 'MS_Old', i: 10 }, { q: 'MS_Old', i: 10 }]);
  a.write('MS_New', 20); a.write('MS_New', 30);
  b.write('MS_Friend', 5); a.heardStage('ms_friend', 5);
  a.global('swarm_1', 7);
  a.fight('swarm_foe_1'); a.heardKill('swarm_foe_1', 1);
  b.fight('swarm_foe_2');
  return { a, b, deaths: new Set(['swarm_foe_1', 'swarm_foe_2']), held: () => ({
    journal: { ms_old: 10, ms_new: 30, ms_friend: 5 }, globals: { swarm_1: 7, gamehour: 3 }, kills: { swarm_foe_1: 1, rat: 9 }, gold: 5000,
    log: [{ q: 'ms_old', i: 10 }, { q: 'ms_old', i: 10 }, { q: 'ms_new', i: 20 }, { q: 'ms_new', i: 30 }, { q: 'ms_friend', i: 5 }] }) };
}

test('what was done and what a friend shared is no fault', () => {
  const { a, held, deaths } = pair();
  assert.deepEqual(a.check(held(), deaths), []);
  const more = held(); more.kills['swarm_foe_2'] = 1; more.journal['ms_friend'] = 5;
  assert.deepEqual(a.check(more, deaths), [], 'the friend\'s kill, shared');
});

test('a stage the server refused and took back is no fault, one that goes below what was held is', () => {
  const { a, held, deaths } = pair();
  a.write('co_10', 90); a.takenBack('co_10', 0); // never begun
  a.write('ms_new', 60); a.takenBack('ms_new', 30);
  assert.deepEqual(a.check(held(), deaths), []);
  a.write('ms_new', 60); a.takenBack('ms_new', 20);
  assert.match(a.check(held(), deaths)[0]!, /^LOST A: ms_new was taken back to 20/);
});

const cases: [string, RegExp, (h: Held) => void][] = [
  ['a stage missing', /^LOST A: journal ms_new is missing/, (h) => { delete h.journal['ms_new']; }],
  ['a stage back', /^LOST A: journal ms_new is 20/, (h) => { h.journal['ms_new'] = 20; }],
  ['an old stage gone', /^LOST A: journal ms_old is missing/, (h) => { delete h.journal['ms_old']; }],
  ['a stranger\'s quest', /^STRANGER A: journal ms_other is 40/, (h) => { h.journal['ms_other'] = 40; }],
  ['a stage nobody wrote', /^STRANGER A: journal ms_new is 90/, (h) => { h.journal['ms_new'] = 90; }],
  ['an entry twice', /^DOUBLED A: 2 entries of ms_new:30/, (h) => { h.log.push({ q: 'ms_new', i: 30 }); }],
  ['an old entry once more', /^DOUBLED A: 3 entries of ms_old:10/, (h) => { h.log.push({ q: 'ms_old', i: 10 }); }],
  ['a global lost', /^LOST A: global swarm_1 is missing/, (h) => { delete h.globals['swarm_1']; }],
  ['a global old', /^LOST A: global swarm_1 is 6/, (h) => { h.globals['swarm_1'] = 6; }],
  ['a stranger\'s global', /^STRANGER A: holds the global swarm_9/, (h) => { h.globals['swarm_9'] = 1; }],
  ['a kill lost', /^LOST A: the kill of swarm_foe_1 \(it was counted/, (h) => { delete h.kills['swarm_foe_1']; }],
  ['a kill twice', /^DOUBLED A: swarm_foe_1 counts as 2 kills/, (h) => { h.kills['swarm_foe_1'] = 2; }],
  ['a stranger\'s kill', /^STRANGER A: holds the kill of swarm_foe_3/, (h) => { h.kills['swarm_foe_3'] = 1; }],
  ['gold', /^GOLD A: the record has 4990, the purse 5000/, (h) => { h.gold = 4990; }],
];
for (const [name, want, spoil] of cases) test(`noticed: ${name}`, () => {
  const { a, held, deaths } = pair();
  const h = held();
  spoil(h);
  const out = a.check(h, deaths);
  assert.equal(out.length, 1, JSON.stringify(out));
  assert.match(out[0]!, want);
});

test('noticed while it happens: a stranger\'s stage, global and kill', () => {
  const { a } = pair();
  a.heardStage('ms_new', 20); // its own, said back
  a.heardStage('ms_friend', 9);
  a.heardGlobal('swarm_1', 7);
  a.heardGlobal('swarm_9', 1);
  a.heardGlobal('GameHour', 1);
  a.heardKill('swarm_foe_8', 1);
  a.heardKill('rat', 4);
  assert.deepEqual(a.faults.map((f) => f.split(':')[0]), ['STRANGER A', 'STRANGER A', 'STRANGER A']);
});

test('a kill that never happened, or fell into the crash, is not missed', () => {
  const { a, held } = pair();
  const h = held();
  delete h.kills['swarm_foe_1'];
  assert.deepEqual(a.check(h, new Set()), []);
  assert.deepEqual(a.check(h, new Set(['swarm_foe_1']), new Set(['swarm_foe_1'])), []);
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2434 (OT3-3128, finding 1928; OT3-3238, finding 2125; OT3-2777, finding 1494) without a browser: what it takes off a record, its judges, that this server's repair starts Gaenor's script again (the other two mends are held by escortold1928 and oldhunts2125), and the game's scripts it waits for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, code, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts, stageIsWritten } from './partsplan';
import { RUNS_WHILE } from '../src/core/stuckrepair';

interface Doc { globals?: Record<string, number>; huntsSeen?: true; escortWaits?: object; escortGuests?: object; facts?: Record<string, Record<string, { t: string; cell?: string; id?: string }>> }
interface Scen {
  GAENOR: { quest: string; struck: number; back: number; script: string; days: number };
  oldWalk(d: Doc, cell: string): boolean; oldHunt(d: Doc): boolean; judgeBack(stage: number): string | null;
  judgeWalk(x: { there: boolean; follows: boolean; stage: number }): string | null; judgeCount(x: { counted: number; seen: number; deathCounts: boolean }): string | null;
}
const file = scenarioFile('s2434'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2434: the records are what the old game left', { skip: gone }, async () => {
  await checkParts('s2434');
  const { oldWalk, oldHunt } = await load();
  const d: Doc = { escortWaits: { x: {} }, escortGuests: {}, facts: { 'the club': { a: { t: 'dead' }, h: { t: 'moved', cell: 'The Hall', id: '123456789abc' } } } };
  assert.equal(oldWalk(d, 'the hall'), true);
  assert.deepEqual(d, { facts: { 'the club': { a: { t: 'dead' }, h: { t: 'moved', cell: 'The Hall', id: '123456789abc' } } } }, 'his place and the number of the walk, nothing more');
  const bare: Doc = { facts: { 'the club': { h: { t: 'moved', cell: 'the hall' } } } };
  oldWalk(bare, 'the hall');
  assert.match(bare.facts!['the club']!['h']!.id!, /^[0-9a-f]{12}$/, 'the old record had the number');
  assert.equal(oldWalk({ facts: { 'the club': { h: { t: 'moved', cell: 'elsewhere' } } } }, 'the hall'), false);
  const h: Doc = { huntsSeen: true, globals: { HunterCount: 1, huntersdead: 5 } };
  assert.equal(oldHunt(h), true);
  assert.deepEqual(h, { globals: { HunterCount: 2, huntersdead: 5 } });
  assert.equal(oldHunt({ globals: {} }), false);
});

test('s2434: what is right and what is not', { skip: gone }, async () => {
  const { judgeWalk: w, judgeCount: c, judgeBack: b } = await load();
  assert.equal(w({ there: true, follows: true, stage: 20 }), null);
  assert.match(w({ there: true, follows: false, stage: 18 })!, /follows nobody/, 'without the mend of 1928');
  assert.match(w({ there: false, follows: false, stage: 18 })!, /does not stand/);
  assert.match(w({ there: true, follows: true, stage: 18 })!, /18 instead of 20/);
  assert.equal(c({ counted: 2, seen: 2, deathCounts: true }), null);
  assert.match(c({ counted: 2, seen: 1, deathCounts: false })!, /cannot end/, 'without the mend of 2125');
  assert.match(c({ counted: 1, seen: 1, deathCounts: false })!, /did not count/);
  assert.equal(b(25), null);
  assert.match(b(15)!, /15 instead of 25/, 'without the mend of 1494');
});

test('s2434: this server starts the script of Gaenor again at 15, and it writes 25 after two changes of the day', { skip }, async () => {
  const { db } = await retail(), { GAENOR: g } = await load();
  const row = RUNS_WHILE.find((r) => r.script === g.script)!, ask = { global: () => 0, stage: () => 0, heard: () => true, takenTo: () => undefined };
  assert.ok(row.quest === g.quest && row.at(g.struck, ask) && !row.at(g.back, ask));
  const t = code([...db.scripts].find(([k]) => k.toLowerCase() === g.script)![1]).replace(/\s+/g, ' ');
  assert.match(t, /"MS_Natural" >= 10 \).*if \( daysgoneby > 2 \) Journal MS_Natural 25/i);
  for (const n of [g.struck, g.back]) stageIsWritten(db, g.quest, n);
  assert.ok(g.days >= 3);
});

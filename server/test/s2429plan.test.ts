// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2429 (OT3-3237, finding 2124; OT3-2687, finding 1490) without a browser: what a hand on a stone and a body in the manor are judged by, and that the stones, the script and the places are those of the retail files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, arrivalsInto, code, dist, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts, standsAt } from './partsplan';

interface P3 { x: number; y: number; z: number }
interface Stone { stone: string; cell: string; at: P3; quest: string; ready: number; gift: number }
interface Read { quest: number; stones: number; count: number }
interface Scen { SUN: Stone; TREES: Stone; MANOR: string; TOWN: string; DOOR: string; DEAD: string; WARLORDS: string; SCRIPT: string; OUTSIDE: P3; LIES: P3; BESIDE: P3;
  judgeStone(x: { before: Read; after: Read; gift: number }): string | null; judgeBody(row: object | null): string | null }
const file = scenarioFile('s2429'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2429: a stone that took the errand, and one that did not; a body where he stood', { skip: gone }, async () => {
  await checkParts('s2429');
  const { judgeStone: s, judgeBody: b, LIES } = await load(), before = { quest: 40, stones: 50, count: 0 }, done = { quest: 100, stones: 68, count: 1 };
  assert.equal(s({ before, after: done, gift: 68 }), null);
  assert.match(s({ before, after: before, gift: 68 })!, /did not take the errand/, 'without the mend');
  assert.match(s({ before, after: { ...done, count: 0 }, gift: 68 })!, /the count went from 0 to 0/);
  assert.match(s({ before, after: { ...done, count: 2 }, gift: 68 })!, /0 to 2/, 'counted twice');
  assert.match(s({ before, after: { ...done, stones: 50 }, gift: 68 })!, /BM_Stones reads 50/);
  assert.equal(b({ ...LIES, dead: true }), null);
  assert.match(b(null)!, /nobody lies/, 'without the mend');
  assert.match(b({ ...LIES })!, /lives/);
  assert.match(b({ x: LIES.x + 900, y: LIES.y, dead: true })!, /900 units/);
});

test('s2429: a stone takes the errand only from whoever has its local', { skip }, async () => {
  const { db } = await retail(), { SUN, TREES } = await load();
  for (const x of [SUN, TREES]) {
    standsAt(db, x.stone, x.cell, [x.at.x, x.at.y, x.at.z], 250);
    const t = code(scriptOn(db, x.stone).text).replace(/\s+/g, ' ');
    assert.match(t, new RegExp(`${x.quest} < 10 \\) if \\( doOnce == 0 \\).*?set doOnce to 1 Journal ${x.quest} 10`, 'i'));
    assert.match(t, new RegExp(`${x.quest} = ${x.ready} \\) if \\( doOnce == 1 \\) set doOnce to 2 Journal ${x.quest} 100 Journal BM_Stones ${x.gift} set stones to \\( stones \\+ 1 \\)`, 'i'));
  }
  assert.ok(TREES.gift < SUN.gift, 'the trees come second and do not lift BM_Stones');
});

test("s2429: Olvyne's line starts the script, the script kills him while nobody is in the manor, and his body writes 40", { skip }, async () => {
  const { db, doors } = await retail(), { MANOR, TOWN, DOOR, DEAD, WARLORDS, SCRIPT, OUTSIDE, LIES, BESIDE } = await load();
  standsAt(db, DEAD, MANOR, [LIES.x, LIES.y, LIES.z], 5);
  assert.ok(dist([BESIDE.x, BESIDE.y, BESIDE.z], LIES) < 150);
  const line = [...db.dials.values()].flatMap((d) => [...d.infos.values()]).filter((i) => i.actor?.toLowerCase() === 'olvyne dobar' && new RegExp(`Journal "?${WARLORDS}"? 30`, 'i').test(code(i.result)));
  assert.ok(line.length === 1 && new RegExp(`StartScript "?${SCRIPT}`, 'i').test(code(line[0]!.result)));
  const text = code([...db.scripts].find(([k]) => k.toLowerCase() === SCRIPT)![1]).replace(/\s+/g, ' ');
  assert.match(text, /GetPCCell "Mournhold, Vacant Manor" == 0 \) if \( daysgoneby == 2 \) "Dovor Oren"->Sethealth 0/i);
  assert.match(text, new RegExp(`Journal ${WARLORDS} 35`, 'i'));
  assert.match(code(scriptOn(db, DEAD).text).replace(/\s+/g, ' '), new RegExp(`GetJournalIndex "${WARLORDS}" == 35 \\) if \\( OnActivate == 1 \\) Journal ${WARLORDS} 40`, 'i'));
  assert.ok(arrivalsInto(doors, TOWN).some((p) => dist(p, OUTSIDE) < 5), 'out of the manor one stands there');
  assert.ok(placesOf(db, DOOR).some((p) => p.cell === TOWN.toLowerCase() && dist(p.pos!, OUTSIDE) < 200), 'the door is within reach');
});

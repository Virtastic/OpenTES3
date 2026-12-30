// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2471 (OT3-3539, OT3-3557) without a browser: its parts, and the people, places and lines of the game's files it rests on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrivalsInto, code, dist, infoOf, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts, lineWrites } from './partsplan';
import { srcMatch } from './srcassert';

interface P { x: number; y: number; z: number }
interface Scen {
  FG: { quest: string; shop: string; trader: string; counter: P; beast: string; upstairs: P; hall: string; smith: string; forge: P; topic: string; thanks: string; pays: number };
}
const file = scenarioFile('s2471'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2471: its parts', { skip: gone }, async () => { await checkParts('s2471'); });

test('s2471: Berwen\'s and Hrundi\'s lines ask for exactly one dead, and the places are beside the people', { skip: retailSkip(file) }, async () => {
  const { db, doors } = await retail(), { FG } = await load();
  lineWrites(db, FG.topic, FG.thanks, FG.trader, FG.quest, 90);
  const paying = [...db.dials.values()].flatMap((d) => [...d.infos.values()]).filter((i) => i.actor?.toLowerCase() === FG.smith && new RegExp(`Journal,?\\s*"?${FG.quest}"?,?\\s*100\\b`, 'i').test(code(i.result)));
  assert.equal(paying.length, 2);
  for (const i of [...paying, infoOf(db, FG.topic, FG.thanks)!]) {
    const c = i.conds.filter((x) => x.name.toLowerCase() === FG.beast);
    assert.deepEqual(c.map((x) => [x.cmp, x.value]), [['0', 1]], `${i.id} asks for one`);
  }
  for (const i of paying) srcMatch(i.result, new RegExp(`Gold_001"?,?\\s*${FG.pays}`, 'i'));
  assert.ok(arrivalsInto(doors, FG.shop).some((p) => dist(p, FG.counter) < 5), 'the shop door leads there');
  for (const [who, cell, at] of [[FG.beast, FG.shop, FG.upstairs], [FG.smith, FG.hall, FG.forge]] as const) {
    const [home, more] = placesOf(db, who);
    assert.ok(home && !more && home.cell === cell.toLowerCase(), who);
    const d = dist(home.pos!, at);
    assert.ok(d > 40 && d < 200, `${who} is ${Math.round(d)} away`);
  }
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2426 (OT3-3423, finding 2550, the rest) without a browser: whose blows are counted, what is judged, and that the one who comes for both fights nobody in the retail files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, code, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

type Said = { unjudged?: string; wrong?: string; held?: string };
interface Scen { SPOT: { cell: string; at: number[] }; FOE: string; BOTH: string; blowsIn(l: string[], foe: string): string[]; saidIn(text: string, from: number): string[];
  judgeFormer(x: { shown: boolean; blows: number; lost: string | null; others?: { who: string[]; took: number } }): Said; othersIn(l: string[], foe: string): { who: string[]; took: number }; judgeOwner(x: { shown: boolean; blows?: number }): Said }
const file = scenarioFile('s2426'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2426: a blow of the friend\'s enemy at the former friend is red; a quiet one is a pass only if it strikes its owner', { skip: gone }, async () => {
  await checkParts('s2426');
  const { judgeFormer: f, judgeOwner: o, blowsIn, saidIn, FOE } = await load();
  assert.match(f({ shown: false, blows: 3, lost: '300 -> 280' }).wrong!, /2550/, 'without the mend');
  assert.match(f({ shown: false, blows: 1, lost: null }).wrong!, /2550/, 'a miss is a blow');
  assert.match(f({ shown: true, blows: 0, lost: null }).wrong!, /still on the screen/);
  assert.ok(f({ shown: false, blows: 0, lost: '300 -> 280' }).unjudged, 'hurt by who knows what');
  assert.ok(f({ shown: false, blows: 0, lost: null }).held);
  assert.ok(o({ shown: true, blows: 1 }).held);
  assert.ok(o({ shown: true, blows: 0 }).unjudged, 'it strikes nobody: no pass by luck');
  assert.ok(o({ shown: false }).wrong);
  // companion.lua's line.
  const line = (who: string, by: string) => `[mp] hit on peer: ${who} by ${by} ok=true health=4.2 fatigue=0 type=melee`;
  assert.equal(blowsIn([line('Generated:0x1', FOE), line('guar_pack', FOE), line('Generated:0x1', 'rat'), line(FOE, 'Generated:0x1'), line('Generated:0x1', `${FOE}a`)], FOE).length, 1);
  // The server's log: the same words twice are two blows, also folded into one line; a folded one of the first moment may be older.
  const t = Date.UTC(2026, 0, 1), ev = (ms: number, times?: number, event = 'simpeer.output') => JSON.stringify({ ts: new Date(t + ms).toISOString(), event, text: line('Generated:0x1', FOE), ...(times ? { times } : {}) });
  assert.equal(saidIn([ev(100), `x ${ev(5_000)}`, ev(6_000, 3), ev(900, 2), ev(7_000, undefined, 'other'), '{"event":"simpeer.output"'].join('\n'), t).length, 5);
  // 28 December: a rat.
  const { othersIn } = await load(), bit = (who: string, n: string) => `x hit on peer: Generated:0x18 by ${who} ok=true health=${n} fatigue=nil type=melee"}`;
  const rat = othersIn([bit('rat', '1.69'), bit('rat', '1.18'), bit('rat', '1.42'), bit('rat', '0').replace('ok=true', 'ok=false'), bit(FOE, '20')], FOE);
  assert.deepEqual(rat.who, ['rat']); assert.ok(Math.abs(rat.took - 4.29) < 0.01);
  assert.ok(f({ shown: false, blows: 0, lost: '333 -> 329', others: rat }).held);
  assert.ok(f({ shown: false, blows: 0, lost: '333 -> 300', others: rat }).unjudged, 'more than the rat took');
  assert.ok(f({ shown: false, blows: 1, lost: '333 -> 329', others: rat }).wrong);
});

test('s2426: the assassin fights by itself, the pack guar nobody, and the place is in its cell', { skip }, async () => {
  const { files, db } = await retail(), { SPOT, FOE, BOTH } = await load();
  const { fightsOf } = await import('../tools/quest-foot.mjs' as string) as { fightsOf(f: string[]): Map<string, number> };
  const fights = fightsOf(files), script = code(scriptOn(db, FOE).text);
  assert.match(script, /SetFight 100/i);
  assert.match(script, /StartCombat Player/i);
  assert.ok((fights.get(BOTH) ?? 100) < 80, `${BOTH}: Fight ${fights.get(BOTH)}`);
  assert.doesNotMatch(code(scriptOn(db, BOTH).text), /StartCombat|SetFight/i);
  assert.equal(`${Math.floor(SPOT.at[0]! / 8192)},${Math.floor(SPOT.at[1]! / 8192)}`, SPOT.cell);
  for (const id of [FOE, BOTH]) assert.ok(!placesOf(db, id).some((p) => p.cell === SPOT.cell), `${id} is placed there by the game itself`);
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2384 (OT3-1060) without a browser: the travellers, their lines, what their scripts measure to and the spots beside it are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { DIR, MW, dist, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { asks, checkTraveller, records, says, scriptWrites, writes, type Traveller } from './errandplan';
import { srcMatch } from './srcassert';

type End = { mark: string; within: number; from?: { x: number; y: number }; arrived: number; thanks: string; gold: number; amulet: string; alive: string; dead: string; less: number };
type S2384 = { HOME: { cell: string; door: string }; WHO: Record<string, Traveller>; ENDS: Record<string, End>; BEAST: string; BEASTS: { cell: string; at: number[] }; GUAR: string;
  FREED: { topic: string; expectInfo: string; stage: number } };
type Spot = { cell: string; x: number; y: number; z: number };
type Errand = { placesIn: (r: Iterable<unknown>, ids: string[]) => { at: Record<string, Spot[]> }; spotBy: (f: unknown, id: string, from?: unknown) => { cell: string; at: number[] } };
const file = scenarioFile('s2384'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2384;

test('s2384: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2384'); });

test('s2384: the travellers stand where it looks for them and follow whoever says yes', { skip }, async () => {
  const { db } = await retail(), { HOME, WHO: W } = await load();
  assert.ok(placesOf(db, HOME.door).some((p) => p.cell === HOME.cell.toLowerCase()));
  for (const w of Object.values(W)) checkTraveller(db, w);
  for (const [door, cell] of [['ex_velothi_loaddoor_01', W.fonus!.cell], ['flora_comberry_01', '2,-4'], ['flora_comberry_01', '3,-4']]) assert.ok(placesOf(db, door!).some((p) => p.cell === cell), `${door} in ${cell}`);
});

test('s2384: the two pilgrims and what they pay', { skip }, async () => {
  const { db } = await retail(), { WHO: W, ENDS: E } = await load();
  for (const [w, e] of [[W.fonus!, E.koal!], [W.viatrix!, E.shrine!]] as const) {
    srcMatch(scriptWrites(db, w.who, w.quest, e.arrived), new RegExp(`GetDistance,? "?${e.mark}"? <=? ${e.within}`, 'i'), w.who);
    says(db, e.thanks, w.who, writes(w.quest, 100), new RegExp(`Player->AddItem "?Gold_001"? ${e.gold}`, 'i'));
  }
});

test('s2384: Edras Oril wants two kagouti dead, and Thoronor gives one amulet', { skip }, async () => {
  const { db } = await retail(), { WHO: W, ENDS: E, BEAST, BEASTS, FREED } = await load(), Q = W.edras!.quest;
  says(db, W.thoronor!.asks[1]!.expectInfo!, 'thoronor', writes(Q, 20));
  says(db, W.edras!.asks[0]!.greets!, 'edras oril', writes(Q, 30));
  says(db, W.edras!.asks[1]!.expectInfo!, 'edras oril', writes(Q, 40), /Choice[\s\S]* 3/i);
  assert.equal(asks(says(db, FREED.expectInfo, 'edras oril', writes(Q, FREED.stage), /AiFollow Player/i), BEAST)?.value, 2);
  const them = placesOf(db, BEAST);
  assert.equal(them.length, 2);
  for (const p of them) assert.ok(p.cell === BEASTS.cell && dist(p.pos!, { x: BEASTS.at[0]!, y: BEASTS.at[1]!, z: BEASTS.at[2]! }) < 600, `${p.cell} ${p.pos}`);
  scriptWrites(db, 'edras oril', Q, E.friend!.arrived);
  says(db, E.friend!.thanks, 'thoronor', writes(Q, 100), /Player->AddItem "Amulet of Slowfalling" 1/i);
});

test('s2384: Teris Raledran asks how the guar is', { skip }, async () => {
  const { db } = await retail(), { ENDS, GUAR } = await load(), E = ENDS.vivec!, he = 'teris raledran', Q = 'mv_richtrader';
  srcMatch(scriptWrites(db, he, Q, E.arrived), new RegExp(`GetDistance,? "?${E.mark}"? <=? ${E.within}`, 'i'), he);
  assert.equal(placesOf(db, GUAR)[0]!.cell, '3,-7');
  assert.equal(asks(says(db, E.alive, he, writes(Q, 100), new RegExp(`Player->AddItem "Gold_001" ${E.gold}`, 'i')), GUAR)?.value, 0);
  assert.ok(asks(says(db, E.dead, he, writes(Q, 105), new RegExp(`Player->AddItem "Gold_001" ${E.less}`, 'i')), GUAR));
  srcMatch(scriptWrites(db, GUAR, Q, 120), /GetJournalIndex "MV_RichTrader" < 10/i, 'a guar killed before the first word is no stage');
});

test('s2384: the spots it looks up while it runs are near enough for the scripts', { skip }, async () => {
  const { db } = await retail(), { ENDS } = await load(), marks = [ENDS.koal!, ENDS.shrine!, ENDS.vivec!];
  const E = await import(pathToFileURL(join(DIR, '_errand.mjs')).href) as Errand, { all, nameOf } = await records(), f = E.placesIn(all(), marks.map((e) => e.mark));
  for (const e of marks) {
    assert.equal(f.at[e.mark]!.length, 1, e.mark);
    const at = f.at[e.mark]![0]!, { cell, at: [x, y, z] } = E.spotBy(f, e.mark, e.from) as { cell: string; at: [number, number, number] };
    assert.ok(dist([x, y, z], at) < e.within - 100, `${e.mark}: ${Math.round(dist([x, y, z], at))} away`);
    assert.equal(placesOf(db, e.mark)[0]!.cell, at.cell);
    if (e === ENDS.vivec) assert.match(/^-?\d+,-?\d+$/.test(cell) ? nameOf(cell) : cell, /^vivec/);
  }
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2388 (OT3-1060) without a browser: the people, what they carry, their lines and the ways back are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, dist, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { asks, checkTraveller, line, says, scriptWrites, writes, type Traveller } from './errandplan';
import { srcMatch } from './srcassert';

type Rec = Record<string, string>;
type S2388 = { WHO: Record<string, Traveller>; GOODS: Rec & { items: string[] }; RING: Rec & { yes: string[] }; HIDES: Rec & { each: number; gold: number; known: { quest: string; stage: number } } };
const file = scenarioFile('s2388'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2388;
const gives = (item: string, n = 1) => new RegExp(`Player->AddItem,? "?${item}"? ${n}\\b`, 'i'), takes = (item: string, n = 1) => new RegExp(`Player->RemoveItem,? "?${item}"? ${n}\\b`, 'i');

test('s2388: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2388'); });

test('s2388: everybody stands where it looks for them, and there is a way back', { skip }, async () => {
  const { db } = await retail(), { WHO: W } = await load();
  for (const w of Object.values(W)) checkTraveller(db, w);
  for (const [door, w] of [['in_redoran_hut_door_01', W.yak!], ['ex_ashl_door_02', W.tinti!]] as const) assert.ok(placesOf(db, door).some((p) => p.cell === w.cell.toLowerCase()), `${door} in ${w.cell}`);
});

test('s2388: the goods of Lucan, and what he thinks of a dead Yak', { skip }, async () => {
  const { db } = await retail(), { WHO: W, GOODS: G } = await load(), Q = W.lucan!.quest, he = W.lucan!.who, yak = W.yak!.who;
  says(db, W.lucan!.asks[1]!.expectInfo!, he, writes(Q, 20), ...G.items.map((id) => gives(id)));
  says(db, W.yak!.asks[0]!.expectInfo!, yak, writes(Q, 100), ...G.items.map((id) => takes(id)));
  assert.ok(asks(says(db, G.angry!, he, /StartCombat Player/i), yak));
  assert.equal(asks(says(db, G.pleased!, he), Q)?.value, 100);
});

test('s2388: Synette Jeline waits for whoever carries the ring', { skip }, async () => {
  const { db } = await retail(), { WHO: W, RING: R } = await load(), Q = W.synette!.quest, she = W.synette!.who;
  for (const id of R.yes) says(db, id, she, writes(Q, 20));
  says(db, R.no!, she, writes(Q, 30));
  const text = scriptWrites(db, she, Q, 40);
  srcMatch(text, new RegExp(`player->GetItemCount "?${R.item}"? > 0`, 'i'), she);
  srcMatch(text, /"tavynu tedran"->StartCombat Player/i, she);
  const [him] = placesOf(db, R.man!), [her] = placesOf(db, she);
  assert.ok(dist(him!.pos!, { x: her!.pos![0]!, y: her!.pos![1]!, z: her!.pos![2]! }) < 4_000, 'he is near enough to be seen from beside her');
});

test('s2388: the hides, taken or left', { skip }, async () => {
  const { db, items } = await retail(), { WHO: W, HIDES: H } = await load(), Q = W.marsus!.quest, T = W.tinti!.who, M = W.marsus!.who;
  says(db, W.marsus!.asks[2]!.expectInfo!, M, writes(Q, 30));
  says(db, W.tinti!.asks[0]!.expectInfo!, T, writes(Q, 75));
  assert.equal(asks(says(db, H.friend!, T, writes(Q, 70), /Choice[\s\S]* 2/i), H.known.quest)?.value, H.known.stage);
  says(db, H.keep!, T, writes(Q, 80), gives(H.belt!));
  for (const who of [T, H.other!]) {
    assert.ok(items.get(who)!.items.includes(H.item!), who);
    assert.ok(placesOf(db, who).length === 1 && placesOf(db, who)[0]!.cell === W.tinti!.cell, who);
  }
  assert.equal(asks(says(db, H.brought!, M, writes(Q, 105), takes(H.item!, 2 * H.each)), Q)?.value, 75);
  says(db, H.told!, M, writes(Q, 110));
  says(db, W.stentus!.asks[0]!.expectInfo!, W.stentus!.who, gives('Gold_001', H.gold), writes(Q, 115));
  assert.ok(line(db, W.marsus!.asks[0]!.greets!));
});

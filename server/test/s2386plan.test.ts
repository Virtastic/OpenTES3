// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2386 (OT3-1060) without a browser: the people, what they carry, their lines and the ways out of the rooms are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { DIR, MW, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { asks, checkTraveller, records, says, scriptWrites, writes, type Traveller } from './errandplan';
import { srcMatch } from './srcassert';

type Rec = Record<string, string>;
type S2386 = { WHO: Record<string, Traveller>; BOOK: Rec; GLASS: { item: string; n: number; thieves: string[]; cave: string; both: string }; TAX: Rec & { gold: number };
  JEWELS: { items: string[]; topic: string; talked: string; killed: string; gold: number } };
type Errand = { placesIn: (r: Iterable<unknown>, ids: string[]) => { exits: Rec; at: Record<string, { cell: string }[]> } };
const file = scenarioFile('s2386'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2386;
const gives = (item: string, n = 1) => new RegExp(`Player->AddItem "?${item}"? ${n}\\b`, 'i');

test('s2386: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2386'); });

test('s2386: everybody stands where it looks for them, and there is a way out', { skip }, async () => {
  const { db } = await retail(), { WHO: W } = await load();
  for (const w of Object.values(W)) checkTraveller(db, w);
  for (const [door, w] of [['in_de_shack_door', W.foryn!], ['ex_cave_door_01', W.dro!]] as const) assert.ok(placesOf(db, door).some((p) => p.cell === w.cell.toLowerCase()), `${door} in ${w.cell}`);
});

test('s2386: Drerel Indaren thanks for a living wife', { skip }, async () => {
  const { db, items } = await retail(), { WHO: W, BOOK } = await load(), Q = W.drerel!.quest, he = W.drerel!.who;
  srcMatch(scriptWrites(db, he, Q, 50), /GetDistance "?Falanu Indaren"? <= 512/i, he);
  assert.equal(asks(says(db, BOOK.thanks!, he, writes(Q, 60), gives(BOOK.item!)), 'falanu indaren')?.value, 0);
  assert.ok(items.get(he)!.items.includes(BOOK.item!));
});

test('s2386: Tinos Drothan asks for ten of his glass and for both thieves', { skip }, async () => {
  const { db } = await retail(), { WHO: W, GLASS: G } = await load(), Q = W.tinos!.quest;
  says(db, W.tinos!.asks[1]!.expectInfo!, W.tinos!.who, writes(Q, 23));
  const i = says(db, G.both, W.tinos!.who, writes(Q, 110), new RegExp(`Player->RemoveItem "?${G.item}"? ${G.n}\\b`, 'i'));
  for (const id of [G.item, ...G.thieves]) assert.ok(asks(i, id), id);
  const E = await import(pathToFileURL(join(DIR, '_errand.mjs')).href) as Errand, f = E.placesIn((await records()).all(), G.thieves);
  for (const id of G.thieves) assert.ok(f.at[id]!.length === 1 && f.at[id]![0]!.cell === G.cave, id);
  assert.ok(f.exits[G.cave], 'a door to jump from');
});

test('s2386: Foryn Gilnith, believed or punished', { skip }, async () => {
  const { db, items } = await retail(), { WHO: W, TAX: T } = await load(), Q = 'mv_deadtaxman', S = W.socucius!.who, F = W.foryn!.who;
  for (const id of [T.poor!, T.rich!]) assert.ok(asks(says(db, id, S, writes(Q, 20), /Choice[\s\S]* 2/i), T.record!), id);
  says(db, T.no!, S, writes(Q, 40));
  says(db, W.foryn!.asks[0]!.expectInfo!, F, writes(Q, 70), /Choice[\s\S]* 5[\s\S]* 6/i);
  says(db, T.punish!, F, writes(Q, 85), /SetFight 100/i);
  says(db, T.believe!, F, writes(Q, 80), gives(T.ring!));
  assert.equal(items.get(F)!.items.filter((x) => x === T.ring).length, 1);
  assert.ok(asks(says(db, T.reward!, S, writes(Q, 100), gives('gold_001', T.gold)), F));
  says(db, T.give!, W.thavere!.who, writes(Q, 90), gives(T.potion!, 2), new RegExp(`Player->RemoveItem "?${T.ring}"? 1`, 'i'));
});

test("s2386: Dro'Zhirr has one amulet and one ring, in talk or on his body", { skip }, async () => {
  const { db, items } = await retail(), { WHO: W, JEWELS: J } = await load(), Q = W.aeta!.quest, he = W.dro!.who, she = W.aeta!.who;
  says(db, W.aeta!.asks.at(-1)!.expectInfo!, she, writes(Q, 30));
  says(db, W.dro!.asks[1]!.expectInfo!, he, writes(Q, 50), ...J.items.map((id) => gives(id)));
  for (const id of J.items) assert.equal(items.get(he)!.items.filter((x) => x === id).length, 1, id);
  for (const [id, stage] of [[J.talked, 110], [J.killed, 100]] as const) says(db, id, she, writes(Q, stage), gives('Gold_001', J.gold), ...J.items.map((x) => new RegExp(`Player->RemoveItem "?${x}"? 1`, 'i')));
});

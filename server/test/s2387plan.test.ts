// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2387 (OT3-1060) without a browser: the people, what they carry, their lines and the spots beside them are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { DIR, MW, code, dist, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { asks, checkTraveller, records, says, writes, type Traveller } from './errandplan';
import { srcMatch } from './srcassert';

type Rec = Record<string, string>;
type S2387 = { WHO: Record<string, Traveller>; LETTERS: Rec & { notes: string[] }; LOVE: Rec & { ends: Record<string, { says: string; friend: string; glad: string; stage: number }> };
  SLAVE: Rec & { gold: number }; PIPE: Rec & { gold: number } };
type Errand = { placesIn: (r: Iterable<unknown>, ids: string[]) => { at: Record<string, { cell: string }[]> }; spotBy: (f: unknown, id: string) => { cell: string; at: number[] } };
const file = scenarioFile('s2387'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2387;
const gives = (item: string, n = 1) => new RegExp(`Player->AddItem,? "?${item}"? ${n}\\b`, 'i'), takes = (item: string, n = 1) => new RegExp(`Player->RemoveItem,? "?${item}"? ${n}\\b`, 'i');

test('s2387: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2387'); });

test('s2387: everybody stands where it looks for them', { skip }, async () => {
  const { db } = await retail();
  for (const w of Object.values((await load()).WHO)) checkTraveller(db, w);
});

test('s2387: the letters of Bugrol and Bashuk', { skip }, async () => {
  const { db } = await retail(), { WHO: W, LETTERS: L } = await load(), Q = W.bugrol!.quest, he = W.bugrol!.who, she = W.bashuk!.who;
  says(db, W.bugrol!.asks[2]!.expectInfo!, he, writes(Q, 20), gives(L.notes[0]!));
  says(db, W.bashuk!.asks[0]!.greets!, she, writes(Q, 30), takes(L.notes[0]!));
  says(db, W.bashuk!.asks[1]!.expectInfo!, she, writes(Q, 35), gives(L.notes[1]!));
  says(db, L.back!, he, writes(Q, 40), takes(L.notes[1]!));
  says(db, L.present!, he, writes(Q, 100), gives(L.diamond!));
});

test('s2387: Maurrie and Nelos, and who is glad of it', { skip }, async () => {
  const { db, items } = await retail(), { WHO: W, LOVE: L } = await load(), Q = W.maurrie!.quest, she = W.maurrie!.who;
  says(db, W.maurrie!.asks[2]!.expectInfo!, she, writes(Q, 40), gives(L.glove!));
  assert.equal(items.get(she)!.items.filter((x) => x === L.glove).length, 1);
  says(db, L.takes!, L.nelos!, writes(Q, 60), takes(L.glove!), gives(L.note!));
  for (const [stage, e] of Object.entries(L.ends)) {
    says(db, e.says, she, writes(Q, Number(stage)), takes(L.note!));
    assert.equal(asks(says(db, e.glad, e.friend, writes(Q, e.stage), /StartScript maurrieScript/i), Q)?.value, Number(stage));
  }
  srcMatch(code(String(db.scripts.get('maurriescript'))), /"maurrie aurmine"->Disable[\s\S]*"Nelos Onmar"->Disable/i, 'maurriescript');
});

test('s2387: the slave and his master', { skip }, async () => {
  const { db } = await retail(), { WHO: W, SLAVE: S } = await load(), Q = W.daric!.quest, he = W.slave!.who;
  says(db, W.daric!.asks[2]!.expectInfo!, W.daric!.who, writes(Q, 30));
  says(db, W.dranas!.asks[0]!.expectInfo!, W.dranas!.who, writes(Q, 70));
  says(db, W.dranas!.asks[1]!.expectInfo!, W.dranas!.who, writes(Q, 80));
  says(db, S.told!, W.daric!.who, writes(Q, 140), gives('Gold_001', S.gold));
  assert.equal(asks(says(db, S.angry!, he, /StartCombat Player/i), Q)?.value, 140);
  says(db, S.asked!, he, writes(Q, 110), /Choice[\s\S]* 1/i);
  says(db, S.kept!, he, writes(Q, 120));
});

test('s2387: one pipe on one dead man', { skip }, async () => {
  const { db, items } = await retail(), { WHO: W, PIPE: P } = await load(), Q = W.tsiya!.quest, she = W.tsiya!.who;
  for (const id of [P.item!, P.note!]) assert.equal(items.get(P.body!)!.items.filter((x) => x === id).length, 1, id);
  says(db, W.tsiya!.asks[0]!.expectInfo!, she, writes(Q, 10), /Choice[\s\S]* 1[\s\S]* 2/i);
  says(db, P.sold!, she, writes(Q, 20), gives('Gold_001', P.gold), gives(P.sugar!, 10), takes(P.item!), takes(P.note!));
  says(db, P.none!, she, writes(Q, 30));
});

test('s2387: the spots it looks up while it runs', { skip }, async () => {
  const { db } = await retail(), { LOVE, PIPE } = await load(), who = [LOVE.nelos!, ...Object.values(LOVE.ends).map((e) => e.friend), PIPE.body!];
  const E = await import(pathToFileURL(join(DIR, '_errand.mjs')).href) as Errand, f = E.placesIn((await records()).all(), who);
  for (const id of who) {
    const home = placesOf(db, id), spot = E.spotBy(f, id);
    assert.equal(home.length, 1, id);
    assert.ok(f.at[id]!.length === 1 && spot.cell === home[0]!.cell && dist(home[0]!.pos!, { x: spot.at[0]!, y: spot.at[1]!, z: spot.at[2]! }) < 400, `${id}: ${spot.cell} ${spot.at}`);
  }
});

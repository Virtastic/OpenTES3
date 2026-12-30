// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2382 (OT3-1059) without a browser: the people, the rooms, the lines and what they write are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { asks, checkPlaces, line, says, writes, type Place } from './errandplan';

type Rec = Record<string, string>;
interface S2382 {
  PLACES: Record<string, Place>; FIVE: string[]; CLOTHES: string[]; IENAS: Rec; TRADE: Rec & { gold: number }; GHOST: Rec & { tells: string[] };
  LARRIUS: Rec & { told: string[]; gives: string[] }; SHOPS: { at: string; quest: string; first: string; debt: string; dead: string }[];
}
const file = scenarioFile('s2382'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2382;

test('s2382: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2382'); });

test('s2382: everybody stands where it looks for them, beside a door to jump from', { skip }, async () => {
  const { db } = await retail(), m = await load();
  checkPlaces(db, m.PLACES, ['wing']);
  for (const who of m.FIVE) {
    const at = placesOf(db, who);
    assert.ok(at.length === 1 && at[0]!.cell === 'balmora, council club', who);
  }
  assert.ok(placesOf(db, 'uleni heleran').every((p) => p.cell === m.PLACES.guild!.cell.toLowerCase()) && placesOf(db, 'dabienne mornardl').length === 1);
});

test('s2382: Larrius Varro wants each of the five dead exactly once', { skip }, async () => {
  const { db } = await retail(), { LARRIUS: L, FIVE } = await load(), he = 'larrius varro';
  says(db, L.present!, he, writes('town_balmora', 3));
  says(db, L.story!, he, /Choice/i);
  says(db, L.told.at(-1)!, he, writes('town_balmora', 15));
  says(db, L.bloodbath!, he, writes('town_balmora', 20));
  const thanks = says(db, L.thanks!, he, writes('town_balmora', 35), ...L.gives.map((g) => new RegExp(`additem "?${g}"? 1`, 'i')));
  for (const who of FIVE) assert.equal(asks(thanks, who)?.value, 1, who);
  assert.equal(line(db, L.again!).actor?.toLowerCase(), he);
});

test('s2382: Ienas Sarandas has one of each, hands them over in talk, and the shops ask how it was', { skip }, async () => {
  const { db, items } = await retail(), { CLOTHES, IENAS: I, SHOPS, PLACES } = await load(), he = 'ienas sarandas';
  for (const id of CLOTHES) assert.equal(items.get(he)!.items.filter((x) => x === id).length, 1, id);
  says(db, I.gives!, he, writes('town_aldruhn', 45), /startscript movesarandas/i, ...CLOTHES.map((id) => new RegExp(`player->additem "?${id}"? 1`, 'i')));
  for (const k of ['asked', 'friendly', 'on']) says(db, I[k]!, he, /Choice/i);
  assert.match(line(db, I.temple!).cell ?? '', /ald-ruhn, temple/i);
  assert.match(String(db.scripts.get('movesarandas')), /PositionCell 4612, ?3921, ?14746/i);
  for (const s of SHOPS) {
    const who = PLACES[s.at]!.who!;
    says(db, s.first, who, writes(s.quest, 1));
    says(db, s.debt, who, writes(s.quest, 3));
    assert.equal(asks(says(db, s.dead, who, writes(s.quest, 10)), he)?.value, 1, `${who}: he is dead, once`);
  }
});

test('s2382: Uleni sends the ghost away, or her death does', { skip }, async () => {
  const { db } = await retail(), { GHOST: G } = await load(), AN = 'angaredhel', U = 'uleni heleran', Q = 'town_sadrith';
  says(db, G.job!, AN, writes(Q, 5));
  says(db, G.haunting!, AN, writes(Q, 6));
  says(db, G.arara!, 'arara uvulas', writes(Q, 10));
  says(db, G.expert!, null, writes(Q, 15));
  says(db, G.uleni!, null, writes(Q, 20));
  says(db, G.rumour!, null, writes('town_sadrith_expert', 1));
  for (const id of G.tells) says(db, id, U, writes(Q, 35), /"Gateway_haunt"->disable/i, /additem "bk_Uleni's_Papers" 1/i);
  assert.equal(line(db, G.told!).actor?.toLowerCase(), U);
  says(db, G.papers!, AN, /Choice[\s\S]* 3/i);
  says(db, G.deliver!, AN, /"Mage Ring" 11/i);
  says(db, G.mage!, AN, writes(Q, 85), /additem "Mage_Ring" 1/i);
  assert.ok(asks(says(db, G.slain!, AN, /"Mage Ring" 14/i), U), 'she is dead');
  says(db, G.mageSlain!, AN, writes(Q, 105), /additem "Mage_Ring" 1/i);
  assert.match(String(db.scripts.get('ulenidead')), /OnDeath[\s\S]*disable "?Gateway_haunt/i);
});

test('s2382: the Zainab trade is paid once', { skip }, async () => {
  const { db } = await retail(), { TRADE: T, PLACES: P } = await load(), TU = 'turedus talanian', Q = 'town_tel_vos';
  says(db, T.job!, TU, /Choice/i);
  says(db, T.yes!, TU, writes(Q, 10));
  says(db, T.wiseOn!, P.wise!.who!, writes(`${Q}_wise`, 1));
  says(db, T.she!, null, writes(`${Q}_she`, 1));
  says(db, T.he!, null, writes(`${Q}_he`, 1));
  for (const id of [T.paidWise!, T.paidShe!]) says(db, id, TU, writes(Q, 35), new RegExp(`additem gold_001 ${T.gold}`, 'i'), /additem "amulet of levitating" 1/i);
  assert.equal(line(db, T.after!).actor?.toLowerCase(), TU);
});

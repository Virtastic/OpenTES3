// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2385 (OT3-1060) without a browser: the people, their lines, the fights those start and the places are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { DIR, MW, arrivalsInto, code, dist, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { asks, checkTraveller, records, says, scriptWrites, writes, type Traveller } from './errandplan';
import { srcMatch } from './srcassert';

type Rec = Record<string, string>;
type Spot = { cell: string; at: number[] };
type S2385 = { WHO: Record<string, Traveller>; OFFER: Rec; AXE: Rec; POTIONS: { expectInfo: string; items: string[] }; FARM: Rec;
  NELS: { pays: string; price: number; never: string; town: Spot; tavern: Spot; sits: number[] }; HEALER: { who: string; cell: string; arrived: number; thanks: string; gold: number } };
type Errand = { placesIn: (r: Iterable<unknown>, ids: string[]) => unknown; spotBy: (f: unknown, id: string, from: null, door: number) => { cell: string; at: number[] } };
const file = scenarioFile('s2385'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2385;
const xyz = ([x, y, z]: number[]) => ({ x: x!, y: y!, z: z! });

test('s2385: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2385'); });

test('s2385: everybody stands where it looks for them', { skip }, async () => {
  const { db } = await retail(), { WHO: W } = await load();
  for (const w of Object.values(W)) checkTraveller(db, w);
  assert.ok(placesOf(db, 'flora_bc_shelffungus_04').some((p) => p.cell === W.nels!.cell) && placesOf(db, 'ex_nord_door_01').some((p) => p.cell === '0,-7'));
});

test('s2385: Hlormar turns on her, or on the player who sides with her', { skip }, async () => {
  const { db, items } = await retail(), { WHO: W, OFFER: O, AXE, POTIONS } = await load(), he = W.hlormar!.who, she = W.sosia!.who, Q = W.hlormar!.quest;
  says(db, W.sosia!.asks[0]!.expectInfo!, she, writes(Q, 40));
  says(db, W.sosia!.asks[1]!.expectInfo!, she, writes(Q, 50), /AddTopic "Sosia's offer"/i);
  says(db, O.expectInfo!, he, /Choice[\s\S]* 4[\s\S]* 5/i);
  says(db, O.his!, he, writes(Q, 60), /StartCombat "Sosia Caristiana"/i);
  says(db, O.hers!, he, writes(Q, 70), /StartCombat Player/i);
  assert.ok(items.get(she)!.items.includes(AXE.item!));
  says(db, AXE.expectInfo!, he, /Choice/i);
  says(db, AXE.back!, he, writes(Q, 85));
  says(db, POTIONS.expectInfo, she, writes(Q, 75), ...POTIONS.items.map((id) => new RegExp(`player->additem "?${id}"? 1`, 'i')));
});

test('s2385: Tul before Sterdecan', { skip }, async () => {
  const { db } = await retail(), { WHO: W, FARM: F } = await load(), Q = W.tul!.quest;
  srcMatch(scriptWrites(db, 'tul', Q, 60, 80), /GetDistance "?Sterdecan"? <= 512/i, 'tulscript');
  says(db, F.expectInfo!, 'tul', /Choice[\s\S]* 1[\s\S]* 2/i);
  says(db, F.no!, 'tul', /StartCombat Player/i, /Sterdecan->StartCombat Tul/i);
  says(db, F.yes!, 'tul', writes(Q, 70));
  assert.equal(asks(says(db, F.thanks!, F.who!, writes(Q, 100), /Player->AddItem "first barrier ring" 1/i), Q)?.value, 80);
});

test('s2385: Nels Llendo moves into the tavern when whoever paid him comes to Pelagiad', { skip }, async () => {
  const { db, doors } = await retail(), { WHO: W, NELS: N } = await load(), he = W.nels!.who, Q = W.nels!.quest;
  says(db, W.nels!.asks[0]!.expectInfo!, he, /Choice/i);
  says(db, N.pays, he, writes(Q, 100), new RegExp(`player->removeitem "Gold_001" ${N.price}`, 'i'));
  says(db, N.never, he, writes(Q, 90), /StartCombat Player/i);
  const text = code(String(db.scripts.get('nels_llendoscript')));
  srcMatch(text, new RegExp(`PositionCell ${N.sits.join(',')},0 "Pelagiad, Halfway Tavern"`, 'i'), 'nels_llendoscript');
  srcMatch(text, /GetDeadCount "nels llendo" > 0/i, 'nels_llendoscript');
  srcMatch(text, writes(Q, 140), 'nels_llendoscript');
  const by = placesOf(db, 'active_nels_pelagiad');
  assert.ok(by.some((p) => p.cell === N.town.cell && dist(p.pos!, xyz(N.town.at)) < 200), 'the thing that carries the script');
  assert.equal((await records()).nameOf(N.town.cell), 'pelagiad');
  assert.ok(dist(N.sits, xyz(N.tavern.at)) < 150 && arrivalsInto(doors, N.tavern.cell).length > 0);
});

test('s2385: Din and the healer', { skip }, async () => {
  const { db } = await retail(), { WHO: W, HEALER: H } = await load(), he = W.din!.who, Q = W.din!.quest;
  srcMatch(scriptWrites(db, he, Q, 70, H.arrived), /GetDistance "?Mehra Drora"? <= 256/i, 'dinscript');
  assert.equal(asks(says(db, H.thanks, he, writes(Q, 60), new RegExp(`Player->AddItem "Gold_001" ${H.gold}`, 'i')), Q)?.value, H.arrived);
  assert.equal(placesOf(db, H.who)[0]!.cell, H.cell);
});

test('s2385: the spots it looks up while it runs', { skip }, async () => {
  const { db } = await retail(), { FARM, HEALER: H } = await load();
  const E = await import(pathToFileURL(join(DIR, '_errand.mjs')).href) as Errand, f = E.placesIn((await records()).all(), [FARM.who!, H.who]);
  for (const [id, door, near] of [[FARM.who!, 350, 400], [H.who, 0, 100]] as const) {
    const spot = E.spotBy(f, id, null, door), home = placesOf(db, id);
    assert.ok(home.length === 1 && dist(home[0]!.pos!, xyz(spot.at)) < near && spot.cell === home[0]!.cell, `${id}: ${spot.cell} ${spot.at}`);
  }
});

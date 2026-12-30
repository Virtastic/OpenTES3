// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2383 (OT3-1060) without a browser: the travellers, their lines, what their scripts wait for and where they are brought are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { DIR, MW, arrivalsInto, dist, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { asks, checkTraveller, records, says, scriptWrites, writes, type Traveller } from './errandplan';

type End = Record<string, string> & { at: number[]; arrived: number; gold: number };
type Way = { choice: number; expectInfo: string; stage: number };
type S2383 = { HOME: { cell: string; door: string }; WHO: Record<string, Traveller>; ENDS: Record<string, End>; FREE: Way; BACK: Way };
type Errand = { placesIn: (r: Iterable<unknown>, ids: string[]) => { at: Record<string, { cell: string; x: number; y: number; z: number }[]>; landings: unknown[] };
  spotBy: (f: unknown, id: string) => { cell: string; at: number[] } };
const file = scenarioFile('s2383'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2383;

test('s2383: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2383'); });

test('s2383: the travellers stand where it looks for them and follow whoever says yes', { skip }, async () => {
  const { db } = await retail(), { HOME, WHO: W } = await load();
  assert.ok(placesOf(db, HOME.door).some((p) => p.cell === HOME.cell.toLowerCase()));
  for (const w of Object.values(W)) checkTraveller(db, w);
  says(db, W.sason!.asks.at(-1)!.expectInfo!, 'sason', writes('mv_cultistvictim', 40));
  assert.equal(asks(says(db, W.malexa!.asks[0]!.greets!, 'malexa'), 'mv_cultistvictim')?.value, 40, 'she greets whoever he sent');
});

test('s2383: Paur Maston and his partner', { skip }, async () => {
  const { db } = await retail(), { ENDS } = await load(), V = ENDS.vanjirra!, he = 'paur maston', Q = 'mv_tradermissed';
  scriptWrites(db, he, Q, 90, V.arrived);
  assert.equal(asks(says(db, V.thanks!, V.who!, writes(Q, 100), /additem "?light amulet"? 1/i), he)?.value, 0, 'he lives');
  assert.ok(asks(says(db, V.sorry!, V.who!, writes(Q, 130), new RegExp(`additem "?gold_001"? ${V.gold}`, 'i')), he), 'he is dead');
});

test('s2383: Pemenie has one pair of boots, and Gnaar Mok is where it goes', { skip }, async () => {
  const { db, items } = await retail(), { ENDS } = await load(), E = ENDS.mok!, Q = 'mv_traderabandoned';
  scriptWrites(db, 'pemenie', Q, 90, 110);
  assert.equal(items.get('pemenie')!.items.filter((x) => x === E.boots).length, 1);
  says(db, E.thanks!, 'pemenie', writes(Q, 100), /Player->AddItem "boots of blinding speed\[unique\]" 1/i);
  assert.equal(`${Math.floor(E.at[0]! / 8192)},${Math.floor(E.at[1]! / 8192)}`, E.cell);
  assert.equal((await records()).nameOf(E.cell!), 'gnaar mok');
});

test('s2383: Sason pays for Malexa alive, and hears of her death', { skip }, async () => {
  const { db } = await retail(), { ENDS } = await load(), E = ENDS.sason!, Q = 'mv_cultistvictim';
  assert.equal(asks(says(db, E.thanks!, 'sason', writes(Q, 100), new RegExp(`Player->AddItem "Gold_001" ${E.gold}`, 'i')), 'malexa')?.value, 0);
  assert.ok(asks(says(db, E.sorry!, 'sason', writes(Q, 110)), 'malexa'));
  assert.ok(placesOf(db, 'ex_dae_door_load_oval').some((p) => p.cell === 'ashalmawia, shrine'));
});

test('s2383: Reeh-Jah has two ways to go', { skip }, async () => {
  const { db, doors } = await retail(), { ENDS, FREE, BACK } = await load(), M = ENDS.mission!, S = ENDS.market!, Q = 'mv_runawayslave', he = 'reeh_jah';
  for (const w of [FREE, BACK]) says(db, w.expectInfo, he, writes(Q, w.stage), /AiFollow(Cell)? Player/i);
  scriptWrites(db, he, Q, M.arrived, S.arrived);
  says(db, M.thanks!, M.who!, writes(Q, 100), /AddItem "Blood Belt" 1/i);
  says(db, S.thanks!, S.who!, writes(Q, 105), new RegExp(`AddItem "Gold_001" ${S.gold}`, 'i'));
  const at = { x: M.at[0]!, y: M.at[1]!, z: M.at[2]! };
  assert.ok(arrivalsInto(doors, M.cell!).some((p) => dist(p, at) < 90), 'a door puts one there');
  assert.ok(dist(placesOf(db, M.who!)[0]!.pos!, at) < 450, 'and Im-Kilaya is near enough for his script');
});

test('s2383: the places it looks up in the game file while it runs', { skip }, async () => {
  const { db } = await retail(), { ENDS } = await load(), who = [ENDS.vanjirra!.who!, ENDS.market!.who!];
  const E = await import(pathToFileURL(join(DIR, '_errand.mjs')).href) as Errand, { all, nameOf } = await records(), f = E.placesIn(all(), who);
  assert.ok(f.landings.length > 500);
  for (const id of who) {
    const [home, more] = placesOf(db, id), spot = E.spotBy(f, id), [x, y, z] = spot.at as [number, number, number];
    assert.ok(home && !more && f.at[id]!.length === 1, id);
    assert.ok(dist(home.pos!, f.at[id]![0]!) < 3 && spot.cell === home.cell, id);
    assert.ok(dist(home.pos!, { x, y, z }) < 400, `${id}: the spot is within the 512 the scripts ask for`);
  }
  assert.equal(nameOf(placesOf(db, who[0]!)[0]!.cell), 'molag mar');
});

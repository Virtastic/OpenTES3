// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2390 (OT3-1062) without a browser: the scripts, the lines and the places of the wrong word are the retail files'. The good ends, and the places it borrows, are s1261plan's to s1263plan's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { DIR, MW, code, dist, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { asks, checkWays, records, says, scriptWrites, writes } from './errandplan';
import { srcMatch } from './srcassert';

type Spot = { cell: string; at: number[] };
type S2390 = { PLACES: Record<string, Spot & { via: string; dx: number }>; RAYNA: Record<string, string>; FARVYN: { off: string; companions: string[] }; ORC: Record<string, string> };
type Errand = { placesIn: (r: Iterable<unknown>, ids: string[]) => { at: Record<string, unknown[]> }; spotBy: (f: unknown, id: string) => Spot };
const file = scenarioFile('s2390'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2390;

test('s2390: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2390'); });

test('s2390: there is a way on from every place, and into the shack of Rayna Drolan', { skip }, async () => {
  const { db } = await retail(), { PLACES, RAYNA: R } = await load();
  checkWays(db, PLACES);
  const E = await import(pathToFileURL(join(DIR, '_errand.mjs')).href) as Errand, f = E.placesIn((await records()).all(), [R.who!]);
  const s = E.spotBy(f, R.who!), [home, more] = placesOf(db, R.who!);
  assert.ok(home && !more && f.at[R.who!]!.length === 1, 'she is there once');
  assert.ok(s.cell === home.cell && dist(home.pos!, { x: s.at[0]!, y: s.at[1]!, z: s.at[2]! }) < 400, `${s.cell} ${s.at}`);
});

test('s2390: the wager, the question and the false hero', { skip }, async () => {
  const { db } = await retail(), { RAYNA: R, FARVYN: F, ORC } = await load();
  const conds = says(db, R.disturbed!, R.who!, writes('DA_Azura', 25)).conds.filter((c) => c.name === 'da_azura').map((c) => c.value);
  assert.deepEqual(conds.sort(), [10, 25], 'whoever has the charge and has not failed');
  srcMatch(scriptWrites(db, 'golden saint_staada', 'DA_Azura', 20), /GetJournalIndex "DA_Azura" == 10/i, 'only for who stands at 10');

  const dagon = scriptWrites(db, 'active_dae_mehrunes', 'DA_Mehrunes', 10, 20, 25);
  srcMatch(dagon, /GetJournalIndex "DA_Mehrunes" < 10 \)/i, 'he asks nobody who has a stage');
  srcMatch(dagon, /button == 0 \)[\s\S]*?Journal "DA_Mehrunes" 20[\s\S]*?button == 1 \)[\s\S]*?Journal "DA_Mehrunes" 25/i, 'yes is the first button, no the second');

  const malacath = scriptWrites(db, 'active_dae_malacath', 'DA_Malacath', 10, 70);
  srcMatch(malacath, new RegExp(`GetRace "${ORC.race}" == 1`, 'i'), 'he has a word for an Orc');
  srcMatch(malacath, /GetJournalIndex "DA_Malacath" == 60 \)[\s\S]*?State == 10/i, 'he pays whom he remembers');
  const off = says(db, F.off, 'farvyn oreyn', ...F.companions.map((c) => new RegExp(`"${c}"->StartCombat,? Player`, 'i')));
  assert.ok(off.conds.some((c) => c.fn === '50' && c.value === 2), 'the second answer');
  assert.equal(asks(off, 'da_malacath')?.value, 40);
  for (const c of F.companions) assert.equal(placesOf(db, c)[0]?.cell, '-8,2', c);
  srcMatch(code(scriptOn(db, 'farvyn oreyn').text), /GetJournalIndex "DA_Malacath" >= 10 \)\s+if \( OnDeath == 1 \)/i, 'his death counts at 50 too');
});

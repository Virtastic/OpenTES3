// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2389 (OT3-1062) without a browser: the scripts, the lines and the places by which a Daedric quest is lost are the retail files'. The good ends, and the places it borrows, are s1264plan's to s1266plan's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { DIR, MW, dist, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { asks, checkWays, records, says, scriptWrites, writes } from './errandplan';
import { srcMatch } from './srcassert';

type Spot = { cell: string; at: number[] };
type S2389 = { PLACES: Record<string, Spot & { via: string; dx: number }>; SAID: Record<string, string>; MAIQ: string; DOOR: string };
type Errand = { placesIn: (r: Iterable<unknown>, ids: string[]) => { at: Record<string, unknown[]> }; spotBy: (f: unknown, id: string) => Spot };
const file = scenarioFile('s2389'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2389;

test('s2389: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2389'); });

test('s2389: there is a way on from every place', { skip }, async () => { checkWays((await retail()).db, (await load()).PLACES); });

test('s2389: the netch, the caught one, the murderer and the sculptor', { skip }, async () => {
  const { db } = await retail(), { SAID: S, MAIQ, DOOR } = await load();
  srcMatch(scriptWrites(db, 'fork_horripilation_unique', 'DA_Sheogorath', 55, 60), /"netch_giant_unique"->OnDeath == 1 \)\s+If \( OnPCEquip == 1 \)/i, 'the Fork watches the netch');
  srcMatch(scriptWrites(db, 'balyn omavel', 'DA_Mephala', 55), new RegExp(`GetDistance Player <= 1024 \\)\\s+if \\( player->GetDistance "${DOOR}" <= ?256 \\)\\s+if \\( GetLOS Player == 1 \\)`, 'i'), 'Balyn');
  const murdered = says(db, S.murdered!, 'taros dral', writes('DA_Mephala', 57));
  assert.ok(asks(murdered, 'balyn omavel'), 'the murder is known by his death');
  assert.equal(asks(murdered, 'da_mephala')?.value !== undefined, true);
  assert.equal(asks(says(db, S.caught!, 'taros dral'), 'da_mephala')?.value, 55);
  assert.equal(asks(says(db, S.again!, 'taros dral'), 'da_mephala')?.value, 57);
  says(db, S.maiq!, MAIQ, writes('DA_Boethiah', 10));
  srcMatch(scriptWrites(db, 'active_dae_b_bo_head', 'DA_Boethiah', 20, 30), /GetDeadCount "duma gro-lag" > 0 \)\s+return/i, 'the ruin');
});

test("s2389: the spots it looks up while it runs: M'Aiq, and the step before Balyn's door", { skip }, async () => {
  const { db } = await retail(), { MAIQ, DOOR } = await load();
  const E = await import(pathToFileURL(join(DIR, '_errand.mjs')).href) as Errand, f = E.placesIn((await records()).all(), [MAIQ, DOOR]);
  const near = (id: string, max: number): Spot => {
    const s = E.spotBy(f, id), [home] = placesOf(db, id), far = dist(home!.pos!, { x: s.at[0]!, y: s.at[1]!, z: s.at[2]! });
    assert.equal(f.at[id]!.length, 1, id);
    assert.ok(s.cell === home!.cell && far < max, `${id}: ${s.cell} ${s.at}, ${Math.round(far)} away`);
    return s;
  };
  near(MAIQ, 400);
  const step = near(DOOR, 256), [he] = placesOf(db, 'balyn omavel');
  assert.ok(dist(he!.pos!, { x: step.at[0]!, y: step.at[1]!, z: step.at[2]! }) < 1024, 'he can see who stands there');
});

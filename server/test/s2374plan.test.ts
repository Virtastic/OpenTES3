// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2374 (findings 2430, 2501) without a browser: the switches, the smuggler by the door, and the scripts the wolf's night hangs on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { DIR, MW, arrivalsInto, code, dist, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

type Switch = [section: string, key: string, off: string, on: string];
interface Scen { SWITCHES: Switch[]; ENDS: Switch[]; TOWN: Switch; GRACE_S: number; FOE: string; LANDING: { x: number; y: number; z: number }; DEN: { cell: string }; serverRules: string }
const file = scenarioFile('s2374'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2374: its three parts, the switches off at the start, and time to look before the grace is over', { skip: gone }, async () => {
  const m = await checkParts('s2374') as unknown as Scen;
  const { known } = await scenarioExports(join(DIR, '_switch.mjs')) as unknown as { known(s: Switch): boolean };
  for (const s of [...m.SWITCHES, ...m.ENDS, m.TOWN]) if (known(s)) srcMatch(m.serverRules, new RegExp(`${s[1]} = ${s[2]}`), `${s[1]} is off at the start`);
  assert.ok(known(m.TOWN), 'the place to come back to is a setting of every server');
  // With it on, whoever killed A never comes at A again and the end of 243001's time could not be seen.
  if (known(m.ENDS[0]!)) assert.ok(m.serverRules.includes('deathEndsAggro = false'));
  assert.ok(m.GRACE_S >= 40 && m.GRACE_S <= 60, '25 s of watching and a blow fit in, and the server takes it');
});

test('s2374: she stands near the landing and attacks on sight', { skip }, async () => {
  const { FOE, LANDING, DEN } = await load(), { db, doors } = await retail(), [home, more] = placesOf(db, FOE);
  assert.ok(home && !more && home.cell === 'addamasartus', `${home?.cell}`);
  assert.ok(dist(home.pos!, LANDING) < 1_500, `${home.pos}`);
  assert.ok(arrivalsInto(doors, 'Addamasartus').some((p) => dist(p, LANDING) < 60), 'where the door of the cave lands');
  assert.ok(arrivalsInto(doors, DEN.cell).length > 0, `no door leads into "${DEN.cell}"`);
  const s = [...db.scripts].find(([id]) => id.toLowerCase() === 'werechangescript')?.[1];
  assert.ok(s, 'WereChangeScript');
  srcMatch(code(s), /PCWerewolf/i);
});

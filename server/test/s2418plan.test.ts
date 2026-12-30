// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2418 (OT3-1063, finding 2653) without a browser: who is taunted, the line that ends the talk, Foryn Gilnith's, and the box of the engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, code, infoOf, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { checkTraveller, says, writes, type Traveller } from './errandplan';
import { morrowind } from './esmfacts';

type S2418 = { RAFLOD: string; SHOP: string; FORYN: Traveller; ENOUGH: string; TAUNT_DOWN: number };
const file = scenarioFile('s2418'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2418;
const LAYOUT = join(ROOT, 'openmw', 'files', 'data', 'mygui', 'openmw_persuasion_dialog.layout');

test('s2418: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2418'); });

test('s2418: Taunt stands where the keys look for it', { skip: gone || (existsSync(LAYOUT) ? false : 'openmw/ is not here') }, async () => {
  const names = [...readFileSync(LAYOUT, 'utf8').matchAll(/name="(\w+)Button"/g)].map((m) => m[1]);
  assert.equal(names.indexOf('Taunt') - names.indexOf('Admire'), (await load()).TAUNT_DOWN);
});

test('s2418: the retail files: the two stand there, and no line starts the fight itself', { skip }, async () => {
  const { db } = await retail(), { npcs } = await morrowind(), s = await load();
  assert.deepEqual(placesOf(db, s.RAFLOD).map((p) => p.cell), [s.SHOP.toLowerCase()]);
  checkTraveller(db, s.FORYN);
  for (const who of [s.RAFLOD, s.FORYN.who]) assert.ok(npcs.get(who), who);
  const enough = infoOf(db, 'Taunt Success', s.ENOUGH);
  assert.ok(enough && !enough.actor);
  assert.match(code(enough.result), /Goodbye/i);
  assert.doesNotMatch(code(enough.result), /StartCombat/i);
  const punish = says(db, '11335257311729916544', s.FORYN.who, writes(s.FORYN.quest, 85), /SetFight 100/i);
  assert.doesNotMatch(code(punish.result), /StartCombat/i);
});

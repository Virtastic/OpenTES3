// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2476 (OT3-3715) without a browser: its judge, and the lines and scripts of Bloodmoon.esm it rests on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, code, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts, lineWrites } from './partsplan';
import { srcMatch } from './srcassert';

interface Scen { judge(s: { stands: boolean; stage: number | null; paid: number | null; relogged: boolean }): string | null; ASKS: string; PAYS: string; QUEST: string; LOST: number; AGAIN: number; PAID: number }
const file = scenarioFile('s2476'), gone = skipWithout(file), skip = retailSkip(file) || (existsSync(join(MW!, 'Bloodmoon.esm')) ? false : 'no Bloodmoon.esm');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2476: its part and its judge', { skip: gone }, async () => {
  await checkParts('s2476');
  const { judge } = await load(), right = { stands: true, stage: 100, paid: 110, relogged: false };
  assert.equal(judge(right), null);
  assert.match(judge({ ...right, stands: false, stage: 200, paid: null })!, /stays dead/);
  assert.match(judge({ ...right, stage: 200, paid: null })!, /reads 200, not 100/);
  assert.match(judge({ ...right, paid: 100 })!, /thanks did not come/);
  assert.match(judge({ ...right, relogged: true })!, /only after a new login/);
  assert.ok(!/runLine\([^\n]*SetHealth/.test(readFileSync(file!, 'utf8')), 'a line of no script does not reach the simulator');
  assert.ok(!/hitn:\$\{FALCO|hitUntil\([^)]*FALCO/.test(readFileSync(file!, 'utf8')), 'no blow of the player at Falco: his killer has lost him');
});

test('s2476: his script writes 200 below 100, the two are set on him at 20, and only his own line goes on from 100', { skip }, async () => {
  const { db } = await retail(), { ASKS, PAYS, QUEST, LOST, AGAIN, PAID } = await load();
  assert.equal(scriptOn(db, 'falco galenus').name.toLowerCase(), 'colonyfalco');
  srcMatch(code(scriptOn(db, 'falco galenus').text), new RegExp(`OnDeath == 1[\\s\\S]*GetJournalIndex "${QUEST}" >= 10[\\s\\S]*GetJournalIndex "${QUEST}" < ${AGAIN}[\\s\\S]*Journal ${QUEST} ${LOST}`, 'i'));
  const attack = code([...db.scripts].find(([k]) => k.toLowerCase() === 'colonyassassin')![1]);
  for (const who of ['Capiton Popillius', 'Cimber Valerius']) srcMatch(attack, new RegExp(`"${who}"->StartCombat "Falco Galenus"`, 'i'));
  lineWrites(db, 'assassinated', ASKS, 'falco galenus', QUEST, 10);
  lineWrites(db, 'assassinated', PAYS, 'falco galenus', QUEST, PAID);
  srcMatch(code([...db.scripts].find(([k]) => k.toLowerCase() === 'colonytimer')![1]), /"Falco Galenus"->Position -199788\.719 160287\.656 995\.345 90/i);
});

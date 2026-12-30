// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2395 (OT3-3515, 3516, 3517) without a browser: what is a fault, the hunt's own clock, the friends' quest and Botrir's line in the retail files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, code, infoOf, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts, stageIsWritten } from './partsplan';
import { srcMatch } from './srcassert';

interface Scen { ROOM: string; TASK: { quest: string; from: number; to: number }; AGREED: { quest: string; stage: number }; DUE_S: number; KILL_AT_S: number;
  judgeHunt(s: { counted: number; seen: number }): string | null; judgeFriend(s: { claimed: boolean; row: object | null; d: number }): string | null }
const file = scenarioFile('s2395'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const noBM = skip || (existsSync(join(MW!, 'Bloodmoon.esm')) ? false : 'no Bloodmoon');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2395: a hunter who is counted and not there is a fault, and so is a companion who stays behind', { skip: gone }, async () => {
  await checkParts('s2395');
  const { judgeHunt, judgeFriend } = await load(), him = { claimed: true, row: {}, d: 200 };
  assert.equal(judgeHunt({ counted: 2, seen: 2 }), null);
  assert.match(judgeHunt({ counted: 3, seen: 2 })!, /cannot end/, 'before OT3-3515');
  assert.match(judgeHunt({ counted: 2, seen: 3 })!, /one too many/);
  assert.equal(judgeFriend(him), null);
  assert.match(judgeFriend({ ...him, claimed: false })!, /never let him/, 'before OT3-3517');
  assert.match(judgeFriend({ ...him, row: null })!, /never came/);
  assert.match(judgeFriend({ ...him, d: 4000 })!, /4000 units/);
});

test("s2395: the hunt's script asks for the next hunter while the simulator is away", { skip: noBM }, async () => {
  const m = await load(), { db } = await retail(), src = code(scriptOn(db, 'active_bm_huntercentral').text);
  assert.ok(m.KILL_AT_S < m.DUE_S - 3, 'time for the kill before the next one');
  srcMatch(src, /set huntercount to \( ?huntercount \+ 1 ?\)/i);
  srcMatch(src, new RegExp(`\\b${m.DUE_S}\\b`), 'its own wait');
});

test("s2395: the friends' step follows the one before, and Botrir's yes writes the stage the part waits for", { skip }, async () => {
  const m = await load(), { db } = await retail();
  for (const n of [m.TASK.from, m.TASK.to]) stageIsWritten(db, m.TASK.quest, n);
  for (let n = m.TASK.from + 1; n < m.TASK.to; n++) assert.throws(() => stageIsWritten(db, m.TASK.quest, n), () => true, `${m.TASK.quest} ${n} lies between`);
  const yes = infoOf(db, 'witch nearby', '1982225914140222963');
  assert.equal(yes?.actor?.toLowerCase(), 'botrir');
  srcMatch(code(yes!.result), new RegExp(`Journal,?\\s*"?${m.AGREED.quest}"?,?\\s*${m.AGREED.stage}\\b`, 'i'));
  srcMatch(code(yes!.result), /AiFollow/i);
  assert.equal(placesOf(db, 'botrir').length, 1);
});

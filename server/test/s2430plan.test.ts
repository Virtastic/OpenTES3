// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2430 (OT3-1973, finding 741; OT3-3387, finding 2068) without a browser: what a walk is judged by, that his line gives the order before it writes the journal, and that the waits are longer than the server's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, code, infoOf, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts, stageIsWritten } from './partsplan';

interface Scen { PARTED_MS: number; BACK_MS: number; judgeWalk(x: { there: boolean; follows?: boolean | null; stage?: number | null }): string | null }
interface Walk { HULEEYA: { rec: string; quest: string; stage: number; start: string; hall: string; TALK: { choice?: number; expectInfo: string }[] } }
const file = scenarioFile('s2430'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2430: a walk is good when he was there, came along and arrived', { skip: gone }, async () => {
  await checkParts('s2430');
  const { judgeWalk: j, PARTED_MS } = await load();
  assert.equal(j({ there: true, stage: 20 }), null);
  assert.equal(j({ there: true, follows: true, stage: 20 }), null);
  assert.match(j({ there: false, stage: null })!, /nowhere/, '741 without the mend');
  assert.match(j({ there: true, follows: false, stage: null })!, /follows nobody/, '2068 without the mend');
  assert.match(j({ there: true, stage: 18 })!, /18 instead of 20/);
  assert.ok(PARTED_MS >= 12_000, 'the server lets go of somebody who has parted after ten seconds');
});

test('s2430: his line gives the order first and writes the journal after it', { skip }, async () => {
  const { db } = await retail(), { HULEEYA: H } = await scenarioExports(scenarioFile('s2238')!) as unknown as Walk;
  const line = infoOf(db, 'travel together', H.TALK.find((x) => x.choice === 1)!.expectInfo)!;
  assert.equal(line.actor?.toLowerCase(), H.rec);
  assert.match(code(line.result), /AiFollowCell[\s\S]*Journal,? "?A1_7HuleeyaInformant"?,? 18/i);
  assert.equal(placesOf(db, H.rec)[0]?.cell, H.start.toLowerCase());
  // Whoever stands at 15 counts as on the walk's quest (effectcheck.ts atWalk: the stage before its own), so the friend who is to be a guest is asked in at 2.
  for (const n of [2, 15, 18]) stageIsWritten(db, H.quest, n);
  for (const n of [16, 17]) assert.throws(() => stageIsWritten(db, H.quest, n), /./, `${n} lies between 15 and the walk`);
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2185 (finding 1465, BM_SkaalAttack 30) against the retail master, without a browser: the two werewolves and their script.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { code, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2185'), gone = skipWithout(file);

test('s2185: on the managed peer, by the switch of the run, one client, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  assert.equal(m['serverRules'], undefined, 'script classes as the run has them (off)');
  assert.ok(Number(m['timeoutMs']) <= 600_000);
  srcMatch(journeyText(), journeyRow('s2185'), 'JOURNEY.md has the s2185 row');
});

test('s2185: exactly two of them stand in the Greathall, and their script wants both dead', { skip: retailSkip(file) }, async () => {
  const { db } = await retail();
  const m = await scenarioExports(file!) as unknown as { HALL: string; WOLF: string; QUEST: string; BLOOD: string };
  assert.deepEqual(placesOf(db, m.WOLF).map((p) => p.cell), [m.HALL.toLowerCase(), m.HALL.toLowerCase()]);
  const s = code(scriptOn(db, m.WOLF).text);
  srcMatch(s, /GetJournalIndex BM_SkaalAttack >= 20 \)\s*Enable/i);
  srcMatch(s, /SkaalAttack == 3 \)\s*Becomewerewolf\s*StartCombat Player/i);
  srcMatch(s, /OnDeath == 1 \)\s*if \( GetDeadCount BM_werewolf_skaal2A >= 2 \)\s*if \( GetJournalIndex BM_SkaalAttack < 30 \)\s*Journal BM_SkaalAttack 30/i);
  srcMatch(s, new RegExp(`Player->AddSpell "${m.BLOOD}"`, 'i'));
});

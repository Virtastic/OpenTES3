// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2411 (thrown out of the party, the lead handed over) without a browser: its parts, its stages on the retail files, and the server's side of the two buttons as the scenario has it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts, stageIsWritten } from './partsplan';

interface Scen {
  HOME_MS: number; AGAIN_MS: number; HUNT: { quest: string; from: number; first: number; then: number }; LATER: { quest: string; from: number; step: number };
  OWN: { quest: string; at: number }; CRAB: string; TALKERS: string[]; NEEDS: object; EXTRA: number[];
}
const file = scenarioFile('s2411'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const src = (f: string) => readFileSync(join(process.cwd(), 'src', f), 'utf8');

test('s2411: its parts, both played in every sweep', { skip: gone }, async () => {
  const m = await checkParts('s2411') as unknown as Scen;
  assert.deepEqual([m.EXTRA, m.NEEDS], [[], {}]);
});

test('s2411: the stages are real, and the common quest goes on in one direction', { skip }, async () => {
  const { HUNT, LATER, OWN, CRAB, TALKERS } = await scenarioExports(file!) as unknown as Scen, { db } = await retail();
  for (const [q, s] of [[HUNT.quest, HUNT.from], [HUNT.quest, HUNT.first], [HUNT.quest, HUNT.then], [LATER.quest, LATER.from], [LATER.quest, LATER.step], [OWN.quest, OWN.at]] as const) stageIsWritten(db, q, s);
  assert.ok(HUNT.from < HUNT.first && HUNT.first < HUNT.then && LATER.from < LATER.step);
  assert.equal(new Set([HUNT.quest, LATER.quest, OWN.quest]).size, 3, "C's own quest is not one of the common ones");
  for (const who of TALKERS) assert.ok(placesOf(db, who).some((p) => p.cell === '-2,-9'), `${who} stands in the town`);
  assert.ok(placesOf(db, CRAB).some((p) => p.cell === '-2,-9'), 'a mudcrab on the shore of Seyda Neen');
});

test('s2411: the server answers the two buttons as the scenario expects, and lets the same person be asked again in time', { skip: gone }, async () => {
  const { AGAIN_MS } = await scenarioExports(file!) as unknown as Scen, social = src('core/social.ts'), text = readFileSync(file!, 'utf8');
  assert.ok(AGAIN_MS > Number(/pairCooldownMs \?\? ([\d_]+)\)/.exec(social)![1]!.replace(/_/g, '')), 'the second invitation is not refused as too many');
  srcMatch(social, /partyKick\([\s\S]{0,260}return 'not_leader'/);
  for (const op of ['PartyKick', 'PartyLead']) {
    srcMatch(social, new RegExp(`case '${op}': r = this\\.`));
    srcMatch(text, new RegExp(`press\\(\\w, '${op}'`));
  }
});

test('s2411: what C has is read before the button, and C is beside A when the next step must not count', { skip: gone }, () => {
  const s = readFileSync(file!, 'utf8'), order = ['const was = await has()', "press(a, 'PartyKick'", 'const now = await has()', 'near enough for a step to count', 'HUNT.quest, HUNT.then, \'taken after', 'AGAIN_MS - Date.now()', "'taken with C in the party again'"]
    .map((x) => s.indexOf(x));
  assert.ok(order.every((x) => x > 0), JSON.stringify(order));
  assert.deepEqual(order, [...order].sort((x, y) => x - y));
});

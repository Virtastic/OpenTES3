// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s472's step for the second to rent a room (finding 1568, OT3-3300), without a browser: when it is played, and in which order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { srcMatch } from './srcassert';
import { journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { markersAreCode } from './partsplan';

const file = scenarioFile('s472'), skip = skipWithout(file);

test('s472: the step beside the leader waits for its mend, and the party is over before anybody rests', { skip }, async () => {
  const m = await scenarioExports(file!) as unknown as { ORDER: number[]; EXTRA: number[]; NEEDS: Record<string, [string, string]> };
  assert.deepEqual([...m.ORDER, ...m.EXTRA], [1568]);
  markersAreCode(m);
  srcMatch(journeyText(), journeyRow('s472'));
  const run = readFileSync(file!, 'utf8').split('export default async function run')[1]!;
  const at = ['await rent(ctx, a, 0)', 'await partyUp(ctx, a', 'await rent(ctx, b, Math.PI)', 'paid,', 'social:PartyLeave:', "a.cmd('rest:24')", 'inTree([2788], LOGIN)', "relogFresh(ctx, a, 'rent-a'", 'changeCellAndBack(ctx, a)'].map((x) => run.indexOf(x));
  assert.ok(at.every((x, i) => x > (at[i - 1] ?? 0)), JSON.stringify(at));
});

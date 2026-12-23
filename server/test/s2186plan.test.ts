// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2186 (finding 1470) against the retail master, without a browser: he dies in the shared world, and the writ is what wants him dead.
// Where he stands and what his death writes: s2167plan.test.ts (the same writ).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { journeyRow, journeyText, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { MW } from './esmfacts';

const file = scenarioFile('s2186'), gone = skipWithout(file);
type Plan = { WRIT: { quest: string; npc: string; cell: string }; BOTS: number; managedPeer: boolean; timeoutMs: number };

test('s2186: on the managed peer, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!) as unknown as Plan;
  assert.equal(m.managedPeer, true);
  assert.ok(m.timeoutMs <= 15 * 60_000);
  srcMatch(journeyText(), journeyRow('s2186'), 'JOURNEY.md has the s2186 row');
});

test('s2186: the target attacks on sight, so he dies in the shared world', { skip: retailSkip(file) }, async () => {
  await retail();
  const m = await scenarioExports(file!) as unknown as Plan;
  const { fightsOf } = await import('../tools/quest-foot.mjs' as string) as { fightsOf: (f: string[]) => Map<string, number> };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  assert.ok((fightsOf(defaultContentList(MW!)).get(m.WRIT.npc) ?? 0) >= 80);
  assert.equal(m.WRIT.npc, 'odaishah yasalmibaal');
});

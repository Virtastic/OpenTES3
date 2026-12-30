// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2497 (finding 3849) without a browser: its parts and its judges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { MW, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

interface Seen { held: boolean; came: number | null; stayed: boolean; spent: number }
const file = scenarioFile('s2497'), gone = skipWithout(file);

test('s2497: its parts and its judges', { skip: gone }, async () => {
  await checkParts('s2497');
  const { judge, judgeEnd } = await scenarioExports(file!) as unknown as { judge(s: Seen): [boolean, string] | null; judgeEnd(s: { held: boolean; came: number | null; gone: number | null }): [boolean, string] | null };
  const right: Seen = { held: false, came: 4_000, stayed: true, spent: 20_000 };
  assert.equal(judge(right), null);
  assert.deepEqual(judge({ ...right, held: true })![0], false);
  assert.match(judge({ ...right, came: null, stayed: false, spent: 45_000 })![1], /not outside with its conjurer, 45 s/);
  assert.equal(judge({ ...right, came: null, stayed: false, spent: 58_000 })![0], false, 'the spell was over');
  assert.match(judge({ ...right, stayed: false })![1], /was gone 8 s later/);
  assert.equal(judge({ ...right, stayed: false, spent: 58_000 }), null, 'it came out, and its time was up');
  const end = { held: false, came: 4_000, gone: 61_000 };
  assert.equal(judgeEnd(end), null);
  assert.match(judgeEnd({ ...end, gone: null })![1], /still stands there 20 s after/);
  for (const s of [{ ...end, held: true }, { ...end, came: null }]) assert.equal(judgeEnd(s)![0], false);
});

test('s2497: each house has one way out, into its own town', { skip: retailSkip(file) }, async () => {
  const { buildDoorLinks } = await import('../tools/door-links.mjs' as string) as { buildDoorLinks(f: string[]): unknown }, { AT } = await scenarioExports(file!) as unknown as { AT: Record<string, [string, string]> };
  const { links } = buildDoorLinks([join(MW!, 'Morrowind.esm')]) as { links: Record<string, string[]> };
  for (const [house, town] of Object.values(AT)) assert.deepEqual(links[house.toLowerCase()], [town]);
  assert.equal(new Set(Object.values(AT).map(([, town]) => town)).size, 2);
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1556: s1549 crosses a cell line and a door back and forth for the OT3-1548 cache A/B. Pins,
// without a browser, the plan (4 walk + 4 door trips, the waits that straddle 5 s and 30 s), the
// summary the batch reader uses, and that the scenario takes the S1549_QUERY knob.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { shape, skipUnless } from './tmaplan';

const FILE = 's1549-cache-crossing.mjs';

test('s1549: the plan straddles the expiry delays and the page query is applied', { skip: skipUnless(FILE) }, async () => {
  const m = await import('../../wasm-build/mp-scenarios/s1549-cache-crossing.mjs' as string) as {
    crossingPlan: (t?: number, s?: number, l?: number) => { leg: string; trip: number; waitS: number }[];
    crossingSummary: (c: unknown[]) => { leg: string; waitS: number; n: number; crossed: number; worstFrameMsMax: number | null; sfsStallMs: number; sfsMiss: number }[];
  };
  const plan = m.crossingPlan(4, 10, 40);
  assert.equal(plan.length, 8);
  assert.deepEqual(plan.filter((p) => p.leg === 'walk').map((p) => p.waitS), [10, 10, 40, 40]);
  assert.deepEqual(plan.filter((p) => p.leg === 'door').map((p) => p.waitS), [10, 10, 40, 40]);
  for (const p of plan) assert.ok(p.waitS > 5, 'every wait is past the 5 s default expiry');
  const sum = m.crossingSummary([
    { leg: 'walk', waitS: 10, crossed: true, worstFrameMs: 120, sfsStallMs: 300, sfsMiss: 2 },
    { leg: 'walk', waitS: 10, crossed: true, worstFrameMs: 80, sfsStallMs: 0, sfsMiss: 0 },
    { leg: 'door', waitS: 40, crossed: false, worstFrameMs: null, sfsStallMs: 0, sfsMiss: 0 },
  ]);
  const w = sum.find((g) => g.leg === 'walk')!;
  assert.equal(w.n, 2); assert.equal(w.worstFrameMsMax, 120); assert.equal(w.sfsStallMs, 300); assert.equal(w.sfsMiss, 2);
  const d = sum.find((g) => g.leg === 'door')!;
  assert.equal(d.crossed, 0); assert.equal(d.worstFrameMsMax, null);
  const s = shape(FILE);
  srcMatch(s, /S1549_QUERY/);
  srcMatch(s, /launchClient\('crosser', `&tier=\$\{TIER\}\$\{QUERY\}`/);
  srcMatch(s, /writeResult\('measure-cache-crossing'/);
  srcMatch(s, /if \(!measuring\(\)\)/);
});

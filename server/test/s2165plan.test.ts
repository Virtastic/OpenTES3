// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2598: s2165's plan (the first ten minutes in pictures) without a browser: every view looks where it says, none stands
// where a chargen script opens a window, and the boots are s2145's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const FILE = scenarioFile('s2165');
type Pose = { x: number; y: number; z: number; yaw: number; pitch: number };
type Scen = { VIEWS: Record<string, { cell: string; what: string; window?: string; pose?: Pose }>; plan: (b?: string[], v?: string[]) => { boots: { name: string }[]; views: string[] }; minutes: (p: unknown) => number; timeoutMs: number };

test('s2165: the views in play order, level enough to be a view, clear of the scripts that open a window', { skip: skipWithout(FILE) }, async () => {
  const m = await scenarioExports(FILE!) as unknown as Scen;
  const p = m.plan();
  assert.deepEqual(p.boots.map((b) => b.name), ['retail', 'high', 'mid', 'low']);
  assert.equal(p.views[0], 'ship-wake');
  assert.ok(m.minutes(p) * 60_000 <= m.timeoutMs, `${m.minutes(p)} min fit the time limit`);
  for (const [name, v] of Object.entries(m.VIEWS)) {
    if (!v.pose) continue;
    assert.ok(Object.values(v.pose).every(Number.isFinite), name);
    assert.ok(Math.abs(v.pose.pitch) < 35, `${name}: pitch ${v.pose.pitch}`);
  }
  const far = (n: string, x: number, y: number): number => Math.hypot(m.VIEWS[n]!.pose!.x - x, m.VIEWS[n]!.pose!.y - y);
  for (const n of ['office', 'desk']) assert.ok(far(n, 242, -111) > 100, `${n} is ${Math.round(far(n, 242, -111))} from Socucius`);
  // CharGenRaceNPC sends the dock guard here as soon as the cell runs; he may stop short, on the player's side
  for (const n of ['hatch', 'dock']) assert.ok(far(n, -8914, -73093) > 108 + 200, `${n} is ${Math.round(far(n, -8914, -73093))} from where the dock guard stops`);
  for (const n of ['hatch', 'dock', 'yard', 'street']) for (const v of ['x', 'y'] as const) {
    const off = ((m.VIEWS[n]!.pose![v] % 8192) + 8192) % 8192;
    assert.ok(Math.min(off, 8192 - off) > 50, `${n} stands on the border of its cell`);
  }
  assert.throws(() => m.plan(['low'], ['dokc']), /unknown view dokc/);
  srcMatch(journeyText(), journeyRow('s2165'));
});

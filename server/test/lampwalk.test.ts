// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1071 / OT3-1048: s1284's plan and its verdicts on the engine counters (wasm-build/lampwalk.mjs)
// without a browser: which of s1280's routes it walks at which hour, and when a frame sequence's
// window.__omwLightStats / __omwShadowStats readings fail the run (a stale bake, a light cut that
// changes with nothing moving, a cascade split that moves).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const opts = existsSync(join(WB, 'lampwalk.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const lib = async (): Promise<Any> => import(join(WB, 'lampwalk.mjs'));

test('s1284 plan: night for the lamps (Balmora street first), a low afternoon sun for the shadows, interiors last in their block', opts, async () => {
  const m = await lib();
  const p = m.lampwalkPlan();
  assert.deepEqual(p.blocks, ['night', 'afternoon']);
  const night = p.segments.filter((s: Any) => s.hour === 'night').map((s: Any) => s.place);
  assert.deepEqual(night, ['balmora-street', 'seyda-street', 'seyda-docks', 'vivec-canton', 'vivec-waistworks', 'balmora-mages']);
  const aft = p.segments.filter((s: Any) => s.hour === 'afternoon').map((s: Any) => s.place);
  assert.deepEqual(aft, ['balmora-street', 'seyda-street', 'isles-fields', 'ghostgate']);
  for (const s of p.segments) assert.deepEqual(s.sequences, ['still', 'turn', 'walk', 'back']);
  assert.equal(m.LAMPWALK_HOURS.night, 23);
  assert.equal(m.LAMPWALK_HOURS.afternoon, 16);
  // every route is one of s1280's places (its poses and doors are reused)
  for (const r of m.ROUTES) assert.ok(m.PLACES.some((p2: Any) => p2.name === r.place), r.place);
  const one = m.lampwalkPlan({ places: ['Balmora-Street'], hours: ['night'] });
  assert.deepEqual(one.segments.map((s: Any) => s.key), ['balmora-street-night']);
  assert.throws(() => m.lampwalkPlan({ places: ['balmora'] }), /unknown place/);
  assert.throws(() => m.lampwalkPlan({ hours: ['dawn'] }), /unknown hour/);
  assert.throws(() => m.lampwalkPlan({ places: ['isles-fields'], hours: ['night'] }), /keeps nothing/);
  assert.ok(m.lampwalkMinutes(p) >= 50 && m.lampwalkMinutes(p) <= 90, `${m.lampwalkMinutes(p)} min`);
});

const L = (lists: number, overflow: number, changed: number, maxCand = 20) => ({ lights: { lists, overflow, changed, repicks: 0, maxCand, maxLights: 32 } });

test('s1284 lights: no counters is a stale bake; standing still, any cut change fails; moving, it is reported', opts, async () => {
  const m = await lib();
  assert.equal(m.lightDelta([{ lights: null }, {}]), null);
  assert.match(m.lightVerdict('walk', null).problems[0], /before OT3-1071/);
  const still = m.lightDelta([L(100, 10, 5), L(160, 16, 5), L(220, 22, 5)]);
  assert.deepEqual([still.lists, still.overflow, still.changed], [120, 12, 0]);
  assert.deepEqual(m.lightVerdict('still', still).problems, []);
  const popped = m.lightDelta([L(100, 10, 5), L(220, 22, 7, 40)]);
  assert.match(m.lightVerdict('still', popped).problems[0], /standing still, 2 object light lists changed/);
  const walk = m.lightVerdict('walk', popped);
  assert.deepEqual(walk.problems, []);
  assert.match(walk.notes.join(), /2 light-list cut changes of 12 overflowing picks/);
  assert.match(walk.notes.join(), /40 candidate lights for 32 slots/);
});

const S = (cascades: number, split: number, far = 4000) => ({ shadows: { cascades, split, near: 5, far, maxDistance: 4096 } });

test('s1284 shadows: the page\'s cascade count, a split that never moves, the expected quarter of the distance', opts, async () => {
  const m = await lib();
  assert.equal(m.expectedSplit(4096, 2), 1024);
  assert.equal(m.expectedSplit(3072, 2), 768);
  assert.equal(m.expectedSplit(512, 1), 0);
  const cfg = { maps: 2, split: 1024 };
  assert.deepEqual(m.shadowVerdict([S(2, 1024), S(2, 1024)], cfg).problems, []);
  assert.match(m.shadowVerdict([{}, {}], cfg).problems[0], /before OT3-1048/);
  assert.match(m.shadowVerdict([S(1, 0), S(1, 0)], cfg).problems[0], /cascades 1, the page asked for 2/);
  // upstream's split followed the scene's near/far: it moved as the camera turned
  assert.match(m.shadowVerdict([S(2, 1024), S(2, 1460), S(2, 900)], cfg).problems.join(), /the cascade split moved: 900\.\.1460/);
  assert.match(m.shadowVerdict([S(2, 1500), S(2, 1500)], cfg).problems.join(), /is 1500, not 1024/);
  // a short view clamps it (far below the split): not a problem; interiors are not judged
  assert.deepEqual(m.shadowVerdict([S(2, 600, 600), S(2, 600, 600)], cfg).problems, []);
  assert.deepEqual(m.shadowVerdict([], { ...cfg, interior: true }).problems, []);
  assert.deepEqual(m.shadowVerdict([S(1, 0)], { maps: 1, split: 0 }).problems, []);
});

test('s1284 exists, is a measurement on the drawup and lampwalk modules, and has its JOURNEY and MEASUREMENTS rows', opts, () => {
  const scen = readFileSync(join(WB, 'mp-scenarios', 's1284-lamp-shadow-walk.mjs'), 'utf8');
  assert.match(scen, /if \(!measuring\(\)\) \{ ctx\.log\('SKIP: a measurement scenario/);
  assert.match(scen, /from '\.\.\/drawup\.mjs'/);
  assert.match(scen, /from '\.\.\/lampwalk\.mjs'/);
  assert.match(scen, /for \(const p of \[\.\.\.q\.lightVerdict\.problems, \.\.\.q\.shadowVerdict\.problems\]\) fail\(/);
  assert.match(scen, /export const managedPeer = true/);
  assert.match(readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8'), /^\| s1284 \| s1284-lamp-shadow-walk\.mjs \|/m);
  const meas = join(ROOT, 'docs', 'MEASUREMENTS.md');
  if (existsSync(meas)) assert.match(readFileSync(meas, 'utf8'), /SCENARIOS="s1284"/);
});

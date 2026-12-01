// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1040: s871 failed its first try in the 88b3e8a1 sweep (2 lanes) at 1.488 ms a frame for 20
// plates (1.116 per 15, budget 1) with the client at 18.6 fps with plates off; idle-box runs were
// 0.80-0.93 ms at 23-26 fps. This pins, without a browser, how s871 judges the crowd measurement:
// the ms budget only when the client is not starved (S871_REALTIME_FPS with plates off), a gross
// cost at any frame rate, and the timing-free work check (plate boxes measured a frame) always;
// and that the engine side mirrors what that check reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, SCEN_DIR } from './esmfacts';

const FILE = join(SCEN_DIR, 's871-nameplates-title-toggle-cost.mjs');
const PLATES = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'nameplates.lua');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
interface Sample { cost: number; sel: number; shown: number; boxes: number; shows: number }
interface Judged { mean: number; per15: number; boxes: number; realtime: boolean; fails: string[]; note: string | null }
interface S871 { COST_MS: number; REALTIME_FPS: number; HARD_FACTOR: number; BOXES_PER_FRAME: number; judgePlates: (s: Sample[], fpsOff: number, floor?: number) => Judged }
const load = async () => await import(pathToFileURL(FILE).href) as S871;

// The ten seconds the 88b3e8a1 sweep logged (lane 2), with the work the new mirror reports.
const COSTS_88B = [1.536, 1.519, 2.121, 1.928, 1.444, 0.934, 1.192, 1.478, 1.579, 1.145];
const crowd = (costs: number[], boxes = 0): Sample[] => costs.map((cost) => ({ cost, sel: 20, shown: 11, boxes, shows: 9 }));

test('s871: the 88b3e8a1 measurement on a starved client is reported, not failed', { skip }, async () => {
  const { judgePlates, REALTIME_FPS } = await load();
  assert.equal(REALTIME_FPS, 20);
  const j = judgePlates(crowd(COSTS_88B), 18.6);
  assert.equal(j.mean.toFixed(3), '1.488');
  assert.equal(j.per15.toFixed(3), '1.116');
  assert.equal(j.realtime, false);
  assert.deepEqual(j.fails, []);
  assert.match(j.note ?? '', /^NOT JUDGED here: nameplates cost 1\.488 ms a frame with 20\.0 in range, 1\.116 ms per 15 plates \(budget 1\).*18\.6 fps with plates off \(< 20\)/);
});

test('s871: the same cost on a client at full rate fails with the old line', { skip }, async () => {
  const { judgePlates } = await load();
  const j = judgePlates(crowd(COSTS_88B), 24.5);
  assert.equal(j.realtime, true);
  assert.deepEqual(j.fails, ['nameplates cost 1.488 ms a frame with 20.0 in range, 1.116 ms per 15 plates (budget 1)']);
  assert.equal(j.note, null);
});

test('s871: an idle-box cost passes; a gross cost fails at any frame rate', { skip }, async () => {
  const { judgePlates, HARD_FACTOR, COST_MS } = await load();
  // c2ab0bde: mean 0.795 at 25.8 fps.
  assert.deepEqual(judgePlates(crowd([0.79, 0.8, 0.77, 0.81, 0.795, 0.8, 0.79, 0.8, 0.79, 0.805]), 25.5).fails, []);
  const gross = (COST_MS * HARD_FACTOR * 20) / 15 + 0.01; // per 15 just over HARD_FACTOR x the budget
  const j = judgePlates(crowd(Array(10).fill(gross)), 12);
  assert.equal(j.realtime, false);
  assert.equal(j.fails.length, 1);
  assert.match(j.fails[0] ?? '', /^nameplates cost /);
});

test('s871: the work check is timing-free and judged at any frame rate', { skip }, async () => {
  const { judgePlates, BOXES_PER_FRAME } = await load();
  assert.equal(BOXES_PER_FRAME, 1);
  // The old update measured every drawn plate's box every frame (~11 a frame in this crowd).
  const old = judgePlates(crowd([0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8], 11), 10);
  assert.equal(old.fails.length, 1);
  assert.match(old.fails[0] ?? '', /measure 11\.00 plate boxes a frame/);
  // An engine without the mirror cannot pass.
  const unbaked = judgePlates(crowd([0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8], Number.NaN), 25);
  assert.match(unbaked.fails.join('\n'), /does not mirror platesBoxesPerFrame/);
  // Fewer than 15 in range is still a failure.
  const thin = crowd([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]).map((x, i) => ({ ...x, sel: i === 3 ? 12 : 20 }));
  assert.match(judgePlates(thin, 25).fails.join('\n'), /fewer than 15 players/);
});

test('s871: the scenario judges with the plates-off frame rate and reads the work mirror', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  assert.match(src, /await a\.cmd\('plates:off'\);\s*await ctx\.sleep\(2_000\);\s*const fpsOff = await fpsOf\(a\);/);
  assert.match(src, /const j = judgePlates\(samples, fpsOff\);/);
  assert.match(src, /platesBoxesPerFrame/);
  const row = readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').split('\n').find((l) => l.startsWith('| s871 | '));
  assert.ok(row, 'JOURNEY.md has the s871 row');
  assert.match(row, /OT3-1040/);
});

test('s871: nameplates.lua mirrors platesBoxesPerFrame and platesShowsPerFrame', { skip: existsSync(PLATES) ? false : 'openmw/ is not in this build context' }, () => {
  const lua = readFileSync(PLATES, 'utf8');
  assert.match(lua, /set\('platesBoxesPerFrame', /);
  assert.match(lua, /set\('platesShowsPerFrame', /);
});

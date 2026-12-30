// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The half of s2097 (the low tier at 1080p on an integrated GPU) that needs no browser: its verdict on good and bad
// frames, and that what it reads is what the page and the engine write. Skips without wasm-build/ or play/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's2097-low-tier-integrated-gpu.mjs');
const opts = existsSync(join(ROOT, 'wasm-build', 'mp-scenarios', '_abrun.mjs')) && existsSync(join(ROOT, 'play', 'index.html')) ? {} : { skip: 'wasm-build/ or play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const load = async (): Promise<Any> => import(FILE);

test('s2097: 30 fps at the median and p95 under 50 ms, view by view', opts, async () => {
  const s = await load();
  const v = (p50: number | null, p95: number | null, more: Any = {}) => ({ name: 'Balmora/street', frame: { frames: 300, p50, p95 }, ...more });
  assert.deepEqual(s.lowTierVerdict([v(24, 41)], 'igpu').failures, []);
  assert.equal(s.lowTierVerdict([v(24, 41), v(34, 41)], 'igpu').failures.length, 1);
  assert.equal(s.lowTierVerdict([v(24, 50)], 'igpu').failures.length, 1);
  assert.equal(s.lowTierVerdict([v(34, 60)], 'igpu').failures.length, 2);
  // no frames, a dead engine or a pose never reached is no pass
  assert.equal(s.lowTierVerdict([v(null, null)], 'igpu').failures.length, 1);
  assert.equal(s.lowTierVerdict([v(1, 1, { dead: 'the engine is not drawing' })], 'igpu').failures.length, 1);
  assert.equal(s.lowTierVerdict([{ name: 'x', error: 'pose' }], 'igpu').failures.length, 1);
  assert.equal(s.lowTierVerdict([], 'igpu').failures.length, 1);
  // a pass settles the goal only on an integrated GPU
  assert.equal(s.lowTierVerdict([v(24, 41)], 'igpu').settles, true);
  for (const gpu of ['dgpu', 'sw', '', undefined]) assert.equal(s.lowTierVerdict([v(24, 41)], gpu).settles, false);
  assert.equal(s.lowTierVerdict([v(40, 41)], 'igpu').settles, true); // so does a failure there
  assert.match(s.lowTierVerdict([v(24, 41)], 'dgpu').line, /CPU half only/);
});

test('s2097: what bounds a frame', opts, async () => {
  const s = await load();
  assert.equal(s.boundBy(30, 12), 'gpu');
  assert.equal(s.boundBy(9, 28), 'cpu');
  assert.equal(s.boundBy(null, 28), 'unknown'); // no timestamp queries
  assert.equal(s.boundBy(9, 0), 'unknown');
  // the main thread's whole frame, not the renderer's part of it (__omwWgpuPerf.frameMs: 14.6 of 31.8 ms in Seyda Neen)
  const src = readFileSync(FILE, 'utf8');
  srcMatch(src, /c\.eval\('window\.__frameMs \|\| 0'\)/);
  assert.doesNotMatch(src, /perf\?*\.frameMs/);
  srcMatch(readFileSync(join(ROOT, 'play', 'index.html'), 'utf8'), /window\.__frameMs = \+\(__accum\/__frames\)\.toFixed\(2\)/);
});

test('s2097: the low tier at 1080p, the view distance as played, and the names it reads', opts, async () => {
  const s = await load();
  assert.equal(s.windowSize, '1920,1080');
  assert.deepEqual(s.PLACES.map((p: Any) => p.scene), ['Seyda Neen', 'Balmora', 'Vivec', "Seyda Neen, Arrille's Tradehouse"]);
  const src = readFileSync(FILE, 'utf8'), page = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  srcMatch(src, /&tier=low/);
  assert.doesNotMatch(src, /pinViewDistance\(|sameWorld\(/); // both hold it at the ceiling
  srcMatch(page, /window\.__omwTier = \{ tier: __tier, deviceMemory: __devMem \|\| null, gpu: __gpuClass, cores: __cores \}/);
  const scene = readFileSync(join(ROOT, 'wasm-build', 'webgpu', 'wgpu_scene.cpp'), 'utf8');
  for (const k of ['gpuMs', 'keptDraws', 'leaves', 'unkept', 'graphNodes', 'graphMade', 'keptHeld', 'keepScene']) srcMatch(scene, new RegExp(`[{ .]${k}(?:: | = )`), k);
});

test('s2097: one switch or rain for a pair of runs, and an unknown weather stops it', opts, async () => {
  const s = await load();
  assert.deepEqual(s.lowRun({}), { query: '&tier=low', weather: 'clear', pitch: null });
  assert.deepEqual(s.lowRun({ MEASURE_AB_QUERY: '?rainlite=1&shore=1', MEASURE_LOW_WEATHER: 'rain' }), { query: '&tier=low&rainlite=1&shore=1', weather: 'rain', pitch: null });
  assert.equal(s.lowRun({ MEASURE_LOW_PITCH: '60' }).pitch, 60);
  assert.throws(() => s.lowRun({ MEASURE_LOW_PITCH: 'down' }), /MEASURE_LOW_PITCH=down/);
  assert.throws(() => s.lowRun({ MEASURE_LOW_WEATHER: 'drizzle' }), /MEASURE_LOW_WEATHER=drizzle/);
});

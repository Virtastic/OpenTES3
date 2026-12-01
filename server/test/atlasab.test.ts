// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1069: the texture atlas is on by default and s1283 (wasm-build/atlas-ab.mjs) measures it
// against ?atlas=0 on both renderers. Without a browser: the default, the switch, what each boot
// asks, what a view's reading becomes and the verdict over the pairs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const opts = existsSync(join(WB, 'atlas-ab.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const cfgPath = join(ROOT, 'openmw', 'files', 'settings-default.cfg');
const cfgOpts = existsSync(cfgPath) && existsSync(join(ROOT, 'play', 'streamfs.js')) ? {} : { skip: 'openmw/ or play/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(join(WB, 'atlas-ab.mjs'));

test('the atlas is on by default in the engine settings; ?atlas=0 still turns it off', cfgOpts, () => {
  const cfg = readFileSync(cfgPath, 'utf8');
  const models = /\n\[Models\]\n([\s\S]*?)(\n\[|$)/.exec(cfg)?.[1] ?? '';
  assert.match(models, /^texture atlas = true$/m);
  assert.match(models, /^mesh cleanup = true$/m, 'the atlas runs only under mesh cleanup');
  const window: Any = {};
  vm.runInNewContext(readFileSync(join(ROOT, 'play', 'streamfs.js'), 'utf8'), { window, location: { search: '' }, navigator: {}, console });
  assert.deepEqual(JSON.parse(JSON.stringify(window.StreamFS.engineOpts('?atlas=0'))), [['Models', 'texture atlas', 'false']]);
  assert.deepEqual(JSON.parse(JSON.stringify(window.StreamFS.engineOpts(''))), [], 'no switch: the engine default (on)');
});

test('the pair: two boots that differ only in ?atlas=', opts, async () => {
  const L = await lib();
  assert.deepEqual(L.ATLAS_VARIANTS.map((v: Any) => [v.name, v.atlas]), [['atlas0', 0], ['atlas1', 1]]);
  assert.equal(L.variantQuery('high', 0), '&tier=high&atlas=0');
  assert.equal(L.variantQuery('low', 1, '?complevel=3'), '&tier=low&atlas=1&complevel=3');
  assert.throws(() => L.variantQuery('ultra', 1), /low, mid or high/);
  assert.throws(() => L.variantQuery('high', 2), /0 or 1/);
  assert.throws(() => L.variantQuery('high', 1, 'atlas=0'), /must not set atlas/);
});

test('a view\'s reading: the GL counter on WebGL2, the recorder on WebGPU, a stale window said', opts, async () => {
  const L = await lib();
  const gl = { frames: 300, draws: 1466.44, progs: 212.2, texb: 1803.9, gpuMs: 7.456, gpuMaxMs: 12.3, at: 50_000 };
  const wgpu = { frames: 290, draws: 1674.21, pipelines: 0 };
  const rd = { gl, wgpu, atlas: { on: 1, meshes: 312, merged: 941, liveMb: 87.2 }, now: 52_000 };
  assert.deepEqual(L.drawsOf('webgl2', rd, 45_000), { source: 'gl', draws: 1466.4, progs: 212.2, texb: 1803.9, gpuMs: 7.46, gpuMaxMs: 12.3, frames: 300, stale: false });
  assert.equal(L.drawsOf('webgl2', rd, 51_000).stale, true, 'the window ended before the sample began');
  assert.deepEqual(L.drawsOf('webgpu', rd, 45_000), { source: 'wgpu', draws: 1674.2, progs: null, texb: null, gpuMs: null, gpuMaxMs: null, frames: 290, stale: false });
  assert.equal(L.drawsOf('webgl2', { gl: null }, 0).draws, null);
  assert.equal(L.drawsOf('webgl2', { gl: { ...gl, gpuMs: null } }, 0).gpuMs, null, 'no timer query');
  const at = L.atlasOf(rd);
  assert.equal(at.on, 1);
  assert.equal(at.meshes, 312);
  assert.equal(at.refusedWaste, 0);
  assert.equal(L.atlasOf({ atlas: null }), null);
  assert.equal(L.pct(1500, 1200), -20);
  assert.equal(L.pct(0, 5), null);
});

const shot = (draws: number, p50: number) => ({ draws: { source: 'gl', draws, progs: 1, texb: 2, gpuMs: 5, stale: false }, frame: { p50, p95: p50 * 1.5 }, engine: { p50 } });
const pair = (over: Any = {}) => ({
  scene: 'Balmora', renderer: 'webgl2', tier: 'high',
  runs: { atlas0: { atlas: { on: 0, meshes: 0 } }, atlas1: { atlas: { on: 1, meshes: 200 } } },
  views: [
    { name: 'river', atlas0: shot(1500, 27), atlas1: shot(1100, 22), look: { ssim: 0.95, diffShare: 0.01, pass: true, reasons: [] } },
    { name: 'street', atlas0: shot(1400, 25), atlas1: shot(1200, 24), look: { ssim: 0.93, diffShare: 0.02, pass: true, reasons: [] } },
  ],
  ...over,
});

test('the verdict: pass with rows and a per renderer/tier summary', opts, async () => {
  const L = await lib();
  const v = L.atlasVerdict([pair()]);
  assert.equal(v.pass, true, v.failures.join('; '));
  assert.equal(v.rows.length, 2);
  assert.equal(v.rows[0].drawsPct, -26.7);
  assert.equal(v.rows[0].frameP50Pct, -18.5);
  assert.deepEqual(v.summary, [{ renderer: 'webgl2', tier: 'high', views: 2, drawsPct: -20.5, frameP50Pct: -11.2, draws0: 1450, draws1: 1150, frameP50_0: 26, frameP50_1: 23 }]);
  assert.match(L.rowLine(v.rows[0]), /^Balmora webgl2 high river: draws 1500 -> 1100 \(-26\.7%\)/);
});

test('the verdict fails on what makes the numbers meaningless', opts, async () => {
  const L = await lib();
  const fails = (p: Any, th: Any = {}) => L.atlasVerdict([p], th).failures.join('; ');
  assert.match(fails(pair({ runs: { atlas0: { atlas: { on: 1, meshes: 0 } }, atlas1: { atlas: { on: 1, meshes: 200 } } } })), /atlas0: the atlas is on/);
  assert.match(fails(pair({ runs: { atlas0: { atlas: { on: 0, meshes: 0 } }, atlas1: { atlas: { on: 1, meshes: 0 } } } })), /atlas1: the atlas packed no mesh/);
  assert.match(fails(pair({ runs: { atlas0: { atlas: null }, atlas1: { atlas: { on: 1, meshes: 3 } } } })), /no atlas counters/);
  assert.match(fails(pair({ runs: { atlas0: { error: 'boot timed out' }, atlas1: { atlas: { on: 1, meshes: 3 } } } })), /atlas0: boot timed out/);
  const p = pair();
  p.views[1].look = { ssim: 0.6, diffShare: 0.3, pass: false, reasons: ['ssim 0.6 < 0.85'] };
  assert.match(fails(p), /street: the atlas changes the picture: ssim 0.6/);
  const q = pair();
  q.views[0].atlas1 = { error: 'pose: no pose' } as Any;
  assert.match(fails(q), /river: not measured on both boots \(atlas1: pose: no pose\)/);
  const s = pair();
  s.views[0].atlas1.draws.stale = true;
  assert.match(fails(s), /river: the draw window ended before the view's sample/);
  // The gates only when asked: fewer draws, frame time within tolerance.
  const g = pair();
  g.views[1].atlas1 = shot(1450, 30);
  assert.equal(L.atlasVerdict([g]).pass, true);
  assert.match(fails(g, { drawGate: true, frameGate: true }), /street: draws 1400 -> 1450, not fewer.*street: frame p50 25 -> 30 ms/);
  assert.match(L.atlasVerdict([]).failures.join(), /no view was measured/);
});

test('s1283 is the atlas A/B, documented beside the other measurements', opts, () => {
  const src = readFileSync(join(WB, 'mp-scenarios', 's1283-atlas-ab.mjs'), 'utf8');
  assert.match(src, /from '\.\.\/atlas-ab\.mjs'/);
  assert.match(src, /if \(!measuring\(\)\)/, 'a measurement: skipped without MEASURE_ON=1');
  assert.match(readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8'), /\| s1283 \| s1283-atlas-ab\.mjs \|/);
  assert.match(readFileSync(join(ROOT, 'docs', 'MEASUREMENTS.md'), 'utf8'), /OT3-1069[^\n]*s1283/);
});

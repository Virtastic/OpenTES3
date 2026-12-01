// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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
  const { drawsEffect, frameEffect, ...means } = v.summary[0];
  assert.deepEqual(means, { renderer: 'webgl2', tier: 'high', views: 2, drawsPct: -20.5, frameP50Pct: -11.2, draws0: 1450, draws1: 1150, frameP50_0: 26, frameP50_1: 23 });
  assert.equal(drawsEffect.n, 2);
  assert.equal(frameEffect.n, 2);
  assert.equal(v.rows[0].frameCall, null, 'one boot a side: no spread, no call');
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

test('OT3-1069 A3: the boots alternate B A A B, an atlas=1 boot first', opts, async () => {
  const L = await lib();
  const order = (n: number) => L.bootOrder(n).map((b: Any) => `${b.variant.name}#${b.round}`).join(' ');
  assert.equal(order(2), 'atlas1#0 atlas0#0 atlas0#1 atlas1#1');
  assert.equal(order(1), 'atlas1#0 atlas0#0');
  assert.equal(order(3), 'atlas1#0 atlas0#0 atlas0#1 atlas1#1 atlas1#2 atlas0#2');
  assert.equal(order(0), 'atlas1#0 atlas0#0', 'at least one round');
});

test('OT3-1069 A2/A3: the atlas says why it packed nothing, and that stops the run first', opts, async () => {
  const L = await lib();
  const why = { units: 3, controllers: 40, texMat: 0, rigMorph: 12, uvRange: 2210, notDxt: 93, mipsShort: 5084, single: 40, stateDiffers: 7 };
  const at = L.atlasOf({ atlas: { on: 1, meshes: 0, scanned: 412, shapesScanned: 7480, budgetMb: 192, why } });
  assert.deepEqual(at.why, why);
  assert.equal(at.scanned, 412);
  assert.equal(at.budgetMb, 192);
  assert.equal(L.atlasOf({ atlas: { on: 1, meshes: 3 } }).why, null, 'an engine before the reasons');
  assert.equal(L.whyLine(why), 'mipsShort 5084, uvRange 2210, notDxt 93');
  assert.equal(L.whyLine({ single: 4, controllers: 4 }), 'controllers 4, single 4');
  assert.equal(L.whyLine(null), '');
  assert.equal(L.atlasGate(at), 'the atlas packed no mesh of 412 loaded (7480 textured shapes): mipsShort 5084, uvRange 2210, notDxt 93, controllers 40, single 40');
  assert.equal(L.atlasGate({ on: 1, meshes: 0 }), 'the atlas packed no mesh');
  assert.equal(L.atlasGate({ on: 0, meshes: 0 }), 'the atlas is off');
  assert.match(L.atlasGate(null), /no atlas counters/);
  assert.equal(L.atlasGate({ on: 1, meshes: 31 }), null);
  // The verdict says the same for every atlas=1 boot.
  const p = pair({ runs: { atlas0: [{ atlas: { on: 0, meshes: 0 } }], atlas1: [{ atlas: { on: 1, meshes: 9 } }, { atlas: at }] } });
  assert.match(L.atlasVerdict([p]).failures.join('; '), /atlas1#2: the atlas packed no mesh of 412 loaded/);
});

test('OT3-1069 A3: the statistics -- medians, same-side spread, a 95% interval that can see 5%', opts, async () => {
  const L = await lib();
  assert.equal(L.median([3, 1, 2]), 2);
  assert.equal(L.median([4, 1, NaN, 2, 3]), 2.5);
  assert.equal(L.median([]), null);
  assert.deepEqual(L.sideStats([20, 25]), { median: 22.5, n: 2, spreadPct: 22.2 });
  assert.deepEqual(L.sideStats([20]), { median: 20, n: 1, spreadPct: null });
  assert.equal(L.t95(1), 12.706);
  assert.equal(L.t95(29), 2.045);
  assert.equal(L.t95(200), 1.96);
  // 24 view-rounds, a true -8% with 2% noise: the interval excludes 0 and resolves 5%.
  const noisy = Array.from({ length: 24 }, (_, i) => [1000, 920 * (1 + ((i % 5) - 2) * 0.01)]);
  const e = L.pairedEffect(noisy);
  assert.equal(e.n, 24);
  assert.ok(e.pct > -8.5 && e.pct < -7.5, `${e.pct}`);
  assert.ok(e.highPct < 0 && e.halfPct < 5, JSON.stringify(e));
  assert.equal(e.call, 'fewer');
  assert.equal(e.resolves, true);
  // No change within +-1%: 'no change', resolved.
  const flat = Array.from({ length: 12 }, (_, i) => [30, 30 * (1 + ((i % 3) - 1) * 0.01)]);
  assert.equal(L.pairedEffect(flat).call, 'no change');
  // Release 2c's noise (up to 62% between identical boots) over 3 pairs: the run cannot tell.
  const wild = L.pairedEffect([[65, 24.5], [24, 30], [27, 22]]);
  assert.equal(wild.call, 'unresolved');
  assert.equal(wild.resolves, false);
  assert.equal(L.pairedEffect([[10, 9]]).halfPct, null, 'one pair: no interval');
  assert.equal(L.pairedEffect([]).n, 0);
  // A view's change no larger than its own boots' spread is no change.
  assert.equal(L.viewCall(-6, [8, 3]), 'no change');
  assert.equal(L.viewCall(-9, [8, 3]), 'lower');
  assert.equal(L.viewCall(4, [1, 2]), 'higher');
  assert.equal(L.viewCall(-9, [null, null]), null);
});

test('OT3-1069 A3: the look -- the closest atlas pair against two boots of one side', opts, async () => {
  const L = await lib();
  const c = (ssim: number, diffShare: number) => ({ ssim, diffShare });
  assert.equal(L.lookCall([c(0.8, 0.2), c(0.93, 0.03)], []).pass, true, 'the closest pair counts');
  assert.equal(L.lookCall([c(0.93, 0.03)], []).by, 'thresholds');
  // Vivec in release 2c: 0.80 between two boots with the same textures.
  const v = L.lookCall([c(0.79, 0.3)], [c(0.80, 0.29)]);
  assert.equal(v.pass, true);
  assert.equal(v.by, 'noise');
  assert.match(v.reasons[0], /two boots of one side differ as much \(ssim 0\.8, 29%\)/);
  const w = L.lookCall([c(0.7, 0.4)], [c(0.95, 0.02)]);
  assert.equal(w.pass, false, 'the atlas pair is further apart than the noise');
  assert.match(w.reasons.join(), /ssim 0\.7 < 0\.85.*same-side boots: ssim 0\.95/);
  assert.equal(L.lookCall([], []).pass, false);
});

test('OT3-1069 A3: the verdict over two boots a side -- medians, spreads, calls, the interval', opts, async () => {
  const L = await lib();
  const look = { ssim: 0.95, diffShare: 0.01, noiseSsim: 0.96, pass: true, reasons: [] };
  const p = {
    scene: 'Balmora', renderer: 'webgl2', tier: 'high',
    runs: { atlas0: [{ atlas: { on: 0, meshes: 0 } }, { atlas: { on: 0, meshes: 0 } }], atlas1: [{ atlas: { on: 1, meshes: 200 } }, { atlas: { on: 1, meshes: 200 } }] },
    views: [
      { name: 'river', atlas0: [shot(1500, 27), shot(1480, 29)], atlas1: [shot(1200, 26), shot(1190, 28)], look },
      { name: 'street', atlas0: [shot(1400, 25), shot(1420, 24)], atlas1: [shot(1390, 25), shot(1410, 24.5)], look },
    ],
  };
  const v = L.atlasVerdict([p]);
  assert.equal(v.pass, true, v.failures.join('; '));
  const [river, street] = v.rows;
  assert.equal(river.boots0, 2);
  assert.equal(river.draws0, 1490);
  assert.equal(river.draws1, 1195);
  assert.equal(river.drawsSpread0, 1.3);
  assert.equal(river.drawsCall, 'lower');
  assert.equal(river.frameCall, 'no change', 'frame -3.6% inside its 7.4% spread');
  assert.equal(street.drawsCall, 'no change');
  assert.deepEqual(river.pairsDraws, [[1500, 1200], [1480, 1190]]);
  assert.match(L.rowLine(river), /2\+2 boots, spread draws 1\.3%\/0\.8% \(lower\), frame 7\.1%\/7\.4% \(no change\), same-side ssim 0\.96/);
  assert.equal(v.summary[0].drawsEffect.n, 4);
  assert.match(L.summaryLine(v.summary[0]), /^summary webgl2 high: 2 views, draws 1450 -> 1297\.5: -10\.8% \[-26\.7, 8\.6\] 95% \(n=4, unresolved; \+-17\.7%: cannot see a 5% change\); frame p50 26\.3 -> 25\.9 ms: -1\.3% \[-5\.6, 3\.2\] 95% \(n=4, unresolved; \+-4\.4%: can see a 5% change\)$/);
  // A missing round, and the draw gate against the spread.
  const q = JSON.parse(JSON.stringify(p));
  q.views[0].atlas1[1] = { error: 'pose: no pose' };
  assert.match(L.atlasVerdict([q]).failures.join(), /river: not measured on every boot \(atlas1#2: pose: no pose\)/);
  assert.match(L.atlasVerdict([p], { drawGate: true }).failures.join(), /street: draws 1410 -> 1400, not fewer by more than the boots' spread/);
});

test('s1283 alternates the boots and checks the atlas before it measures', opts, () => {
  const src = readFileSync(join(WB, 'mp-scenarios', 's1283-atlas-ab.mjs'), 'utf8');
  assert.match(src, /const ORDER = bootOrder\(ROUNDS\)/);
  assert.match(src, /num\('MEASURE_ATLAS_ROUNDS', 2\)/);
  assert.match(src, /num\('MEASURE_SAMPLE_S', 20\)/);
  const gate = src.indexOf('const gate = atlasGate(early)'), firstView = src.indexOf('for (const v of sc.views)');
  assert.ok(gate > 0 && gate < firstView, 'the atlas gate runs before the first view is measured');
  assert.match(src, /if \(run\.fatal\)/);
  assert.match(src, /summaryLine\(s, DETECT\)/);
});

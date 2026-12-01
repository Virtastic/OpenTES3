// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-985: s993's plan and maths (wasm-build/shadow-swim.mjs) without a browser: the variants and
// their switches, the turn and walk legs, the ground mask (the HUD and the upper half left out),
// the leg diffs, the yaw-removing reprojection between two turn frames (on synthetic frames
// rendered with the same camera model: a pure rotation leaves nothing, a wrong field of view or a
// patch that really changed does), and the objshadow-against-base reading. wasm-build/ is not in
// the peer image's server/ copy: every test skips there.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const opts = existsSync(join(WB, 'shadow-swim.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(join(WB, 'shadow-swim.mjs'));
const look = async (): Promise<Any> => import(join(WB, 'look-ab.mjs'));
const idiff = async (): Promise<Any> => import(join(WB, 'image-diff.mjs'));

/** A synthetic frame: a fine smooth pattern (wavelength ~60 u, so a 5 deg miss shows) on the ground plane 100 u below the eye, sky above, drawn with the module's own camera model. */
function render(m: Any, w: number, h: number, yaw: number, pitch: number, fovY: number, patch?: (x: number, y: number) => boolean) {
  const basis = m.cameraBasis(yaw, pitch);
  const data = new Uint8Array(w * h * 4);
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const d = m.rayOf(px, py, w, h, basis, fovY);
      const o = (py * w + px) * 4;
      data[o + 3] = 255;
      if (d[2] >= -1e-6) { data[o] = 90; data[o + 1] = 140; data[o + 2] = 220; continue; }
      const t = -100 / d[2], gx = d[0] * t, gy = d[1] * t;
      if (patch?.(px, py)) { data[o] = 250; data[o + 1] = 20; data[o + 2] = 20; continue; }
      data[o] = 128 + 90 * Math.sin(gx / 10) * Math.cos(gy / 8);
      data[o + 1] = 120 + 80 * Math.cos(gx / 13 + gy / 17);
      data[o + 2] = 100 + 60 * Math.sin(gy / 9);
    }
  }
  return { width: w, height: h, data };
}

test('s993 plan: base and objshadow on high and mid, one boot each, street and ground, objshadow read against its tier base', opts, async () => {
  const m = await lib();
  const L = await look();
  const p = m.buildSwimPlan();
  assert.deepEqual(p.variants, ['high-base', 'high-objshadow', 'mid-base', 'mid-objshadow']);
  assert.deepEqual(p.views, ['street', 'ground']);
  assert.deepEqual(p.runs.map((r: Any) => r.query), ['&tier=high&objshadow=0', '&tier=high&objshadow=1', '&tier=mid&objshadow=0', '&tier=mid&objshadow=1']);
  assert.equal(new Set(p.runs.map((r: Any) => r.name)).size, 4, 'each boot its own account');
  assert.deepEqual(p.pairs, [{ tier: 'high', base: 'high-base', variant: 'high-objshadow' }, { tier: 'mid', base: 'mid-base', variant: 'mid-objshadow' }]);
  // The switch reaches the engine key s990 pins against play/index.html (lookab.test.ts).
  for (const r of p.runs) {
    // The base is explicitly off (OT3-985 made object shadows the mid/high default), the variant on.
    const on = r.variant.endsWith('objshadow');
    assert.deepEqual(L.expectedSettings(r.params), [{ section: 'Shadows', key: 'object shadows', value: on ? 'true' : 'false' }], r.variant);
    assert.deepEqual(L.settingsMismatch(r.params, { 'Shadows/object shadows': on ? 'true' : 'false' }), []);
  }
  // Six shots per view and variant, each named once.
  assert.equal(p.shots.length, 4 * 2 * 6);
  assert.equal(new Set(p.shots.map((s: Any) => s.file)).size, p.shots.length);
  // A selected objshadow variant pulls its base in; an unknown one or an unknown view is refused.
  assert.deepEqual(m.buildSwimPlan({ variants: ['mid-objshadow'] }).variants, ['mid-base', 'mid-objshadow']);
  assert.deepEqual(m.buildSwimPlan({ variants: ['high-base'] }).pairs, []);
  assert.throws(() => m.buildSwimPlan({ variants: ['low-objshadow'] }), /unknown variant/);
  assert.throws(() => m.buildSwimPlan({ views: ['moon'] }), /unknown view/);
  assert.deepEqual(m.buildSwimPlan({ views: ['ground'] }).runs[0].views, ['ground']);
  // The walk is along the street view's yaw; the minutes cover every leg.
  assert.equal(p.walk.outYaw, L.VIEWS.street.yaw);
  assert.ok(Math.abs(L.angleDiff(p.walk.backYaw, p.walk.outYaw + 180)) < 1e-6);
  assert.ok(m.swimMinutes(p) > 60 && m.swimMinutes(p) < 240, `${m.swimMinutes(p)} min`);
});

test('s993 turn: 10 deg/s for 6 s out and back in 5 deg steps, a frame every 0.5 s, the same yaws paired', opts, async () => {
  const m = await lib();
  const t = m.turnSchedule();
  assert.equal(t.frames.length, 25);
  assert.deepEqual(t.frames.map((f: Any) => f.offset), [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 55, 50, 45, 40, 35, 30, 25, 20, 15, 10, 5, 0]);
  assert.deepEqual(t.frames.slice(0, 3).map((f: Any) => f.tMs), [0, 500, 1000]);
  assert.equal(t.durationMs, 12_000);
  assert.equal(t.frames[12].leg, 'out');
  assert.equal(t.frames[13].leg, 'back');
  assert.equal(t.consecutive.length, 24);
  assert.deepEqual(t.consecutive[0], [0, 1]);
  // Every yaw but the apex is reached twice: out and back (the start against the last frame too).
  assert.equal(t.samePose.length, 12);
  for (const [o, b, off] of t.samePose) {
    assert.equal(t.frames[o].offset, off);
    assert.equal(t.frames[b].offset, off);
    assert.ok(o < b);
  }
  assert.deepEqual(t.samePose.at(-1), [0, 24, 0]);
  assert.deepEqual(m.turnSchedule({ awayDeg: -20, stepDeg: 10 }).frames.map((f: Any) => f.offset), [0, -10, -20, -10, 0]);
  assert.throws(() => m.turnSchedule({ awayDeg: 60, stepDeg: 7 }), /whole number/);
  assert.equal(m.foldDeg(78.7 + 180), -101.3);
});

test('s993 walk: 6 m out (420 u) or the chunk cap, back as far as it went', opts, async () => {
  const m = await lib();
  const w = m.walkPlan();
  assert.equal(w.targetU, 420);
  assert.equal(w.chunkMs, 500);
  assert.equal(m.walkDone({ leg: 'out', walkedU: 300, chunks: 6 }, w), false);
  assert.equal(m.walkDone({ leg: 'out', walkedU: 421, chunks: 8 }, w), true);
  assert.equal(m.walkDone({ leg: 'out', walkedU: 10, chunks: w.maxChunks }, w), true, 'a blocked walk still ends');
  assert.equal(m.walkDone({ leg: 'back', walkedU: 380, chunks: 7, outU: 430 }, w), false);
  assert.equal(m.walkDone({ leg: 'back', walkedU: 405, chunks: 8, outU: 430 }, w), true, 'the snap covers the last 30 u');
  // Each leg is diffed against the settled shot taken right before it.
  assert.deepEqual(m.legPairs('high-base', 'ground').map((p: Any) => `${p.leg}:${p.a}>${p.b}:${p.settled}`), [
    'still:high-base-ground-before.png>high-base-ground-still.png:true',
    'turn:high-base-ground-still.png>high-base-ground-turn-now.png:false',
    'turn:high-base-ground-still.png>high-base-ground-turn.png:true',
    'walk:high-base-ground-turn.png>high-base-ground-walk-now.png:false',
    'walk:high-base-ground-turn.png>high-base-ground-walk.png:true',
  ]);
  assert.equal(m.stripName('mid-objshadow', 'street', 'turn', 3), 'strips/mid-objshadow-street-turn-03.png');
});

test('s993 ground mask: the lower half below the crosshair; the HUD strip, the sky and the sides never count', opts, async () => {
  const m = await lib();
  const D = await idiff();
  const W = 256, H = 144;
  const base = () => {
    const data = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) { data[i * 4] = (i * 7) % 200; data[i * 4 + 1] = 90; data[i * 4 + 2] = (i * 3) % 160; data[i * 4 + 3] = 255; }
    return { width: W, height: H, data };
  };
  const paint = (img: Any, x0: number, y0: number, x1: number, y1: number) => {
    for (let y = Math.floor(y0 * H); y < Math.floor(y1 * H); y++) for (let x = Math.floor(x0 * W); x < Math.floor(x1 * W); x++) img.data.set([255, 255, 255, 255], (y * W + x) * 4);
    return img;
  };
  // The HUD (the bottom strip), the crosshair at the centre and the sky change: nothing in the mask does.
  const a = base(), b = paint(paint(paint(base(), 0, 0.82, 1, 1), 0.45, 0.45, 0.55, 0.53), 0, 0, 1, 0.4);
  let cmp = D.compareImages(a, b);
  assert.ok(cmp.diffShare > 0.3, 'the whole frame changed a lot');
  assert.equal(m.maskedShare(cmp).share, 0);
  // A change on the ground is counted, as its share of the mask.
  const c = paint(base(), 0.25, 0.6, 0.75, 0.7);
  cmp = D.compareImages(a, c);
  const s = m.maskedShare(cmp);
  const R = m.regionRect(cmp.width, cmp.height);
  const want = (Math.floor(0.75 * W / 2) - Math.floor(0.25 * W / 2)) * (Math.floor(0.7 * H / 2) - Math.floor(0.6 * H / 2)) / ((R.x1 - R.x0) * (R.y1 - R.y0));
  assert.ok(Math.abs(s.share - want) < 0.03, `${s.share} vs ${want}`);
  assert.ok(R.y0 >= cmp.height / 2 && R.y1 <= Math.ceil(0.8 * cmp.height) && R.x0 > 0 && R.x1 < cmp.width);
  // The heat map has the mask outlined in green.
  const img = m.maskedDiffImage(a, cmp);
  const o = (R.y0 * img.width + R.x0 + 5) * 4;
  assert.deepEqual([...img.data.slice(o, o + 4)], [0, 255, 0, 255]);
  assert.throws(() => m.regionRect(10, 10, { x0: 0.5, x1: 0.5, y0: 0, y1: 1 }), /empty/);
});

test('s993 rotationWarp: a pure yaw about the eye leaves nothing; a wrong fov or a real change on the ground does', opts, async () => {
  const m = await lib();
  const W = 320, H = 180, FOV = 60;
  // The camera model round-trips.
  const basis = m.cameraBasis(37, 20);
  for (const [px, py] of [[0, 0], [100, 150], [319, 179], [160.5, 90.25]] as [number, number][]) {
    const [x, y] = m.projectTo(m.rayOf(px, py, W, H, basis, FOV), W, H, basis, FOV);
    assert.ok(Math.abs(x - px) < 1e-6 && Math.abs(y - py) < 1e-6);
  }
  assert.equal(m.projectTo([-basis.f[0], -basis.f[1], -basis.f[2]], W, H, basis, FOV), null, 'behind the eye');
  // Yaw 0 looks north, pitch > 0 looks down (look-ab.mjs's convention).
  assert.deepEqual(m.cameraBasis(0, 0).f.map((v: number) => Math.round(v) + 0), [0, 1, 0]);
  assert.deepEqual(m.cameraBasis(90, 0).f.map((v: number) => Math.round(v) + 0), [1, 0, 0]);
  assert.ok(m.cameraBasis(0, 20).f[2] < 0);

  const a = render(m, W, H, 30, 20, FOV);
  const b = render(m, W, H, 35, 20, FOV);
  const same = m.rotationWarp(a, b, { yaw: 30, pitch: 20 }, { yaw: 35, pitch: 20 }, { fovY: FOV });
  assert.ok(same.n > 1000, `${same.n} pixels compared`);
  assert.ok(same.outside > 0, 'the strip the turn brought in is not compared');
  assert.ok(same.share < 0.01, `a pure yaw changes ${same.share} of the ground`);
  // Not compensating (the poses taken as equal) or the wrong fov leaves a lot.
  assert.ok(m.rotationWarp(a, b, { yaw: 30, pitch: 20 }, { yaw: 30, pitch: 20 }, { fovY: FOV }).share > 0.2);
  assert.ok(m.rotationWarp(a, b, { yaw: 30, pitch: 20 }, { yaw: 35, pitch: 20 }, { fovY: 40 }).share > 0.1);
  // A patch that really changed between the frames (a shadow that moved) is counted.
  const patch = (x: number, y: number) => x >= 120 && x < 200 && y >= 110 && y < 130;
  const bp = render(m, W, H, 35, 20, FOV, patch);
  const moved = m.rotationWarp(a, bp, { yaw: 30, pitch: 20 }, { yaw: 35, pitch: 20 }, { fovY: FOV });
  const area = (80 / 2) * (20 / 2) / moved.n;
  assert.ok(Math.abs(moved.share - same.share - area) < 0.01, `${moved.share} vs ${area}`);
  // Its picture: B's downscaled size, the changed pixels magenta.
  const pic = m.warpDiffImage(bp, moved);
  assert.equal(pic.width, moved.width);
  const i = (60 * pic.width + 80) * 4;
  assert.deepEqual([...pic.data.slice(i, i + 3)], [255, 0, 255]);
  assert.throws(() => m.rotationWarp(a, render(m, 160, 90, 0, 0, FOV), { yaw: 0, pitch: 0 }, { yaw: 0, pitch: 0 }), /size differs/);
});

test('s993 reading: objshadow is "not worse" only when every number is within 0.5 points of base; missing = no reading', opts, async () => {
  const m = await lib();
  const sum = (o: Any) => m.viewSummary({ legs: [
    { leg: 'still', settled: true, share: o.still }, { leg: 'turn', settled: false, share: o.turnNow }, { leg: 'turn', settled: true, share: o.turn },
    { leg: 'walk', settled: false, share: o.walkNow }, { leg: 'walk', settled: true, share: o.walk }], steps: o.steps, path: o.path });
  const base = sum({ still: 0.012, turnNow: 0.02, turn: 0.013, walkNow: 0.03, walk: 0.014, steps: [0.02, 0.03, 0.025, 0.04], path: [0.01, 0.012] });
  assert.equal(base.turnStepP50, 0.025);
  assert.equal(base.turnStepP95, 0.04);
  assert.equal(base.turnPathMax, 0.012);
  assert.equal(base.turnReturn, 0.013);
  assert.equal(base.walkNow, 0.03);
  const fine = sum({ still: 0.011, turnNow: 0.02, turn: 0.015, walkNow: 0.03, walk: 0.016, steps: [0.022, 0.03, 0.028, 0.043], path: [0.012, 0.014] });
  const swims = sum({ still: 0.011, turnNow: 0.02, turn: 0.015, walkNow: 0.03, walk: 0.016, steps: [0.05, 0.06, 0.07, 0.09], path: [0.012, 0.014] });
  const pairs = [{ tier: 'high', base: 'high-base', variant: 'high-objshadow' }];
  let r = m.compareSwim(pairs, { 'high-base': { ground: base }, 'high-objshadow': { ground: fine } });
  assert.equal(r.length, 1);
  assert.equal(r[0].notWorse, true);
  assert.equal(r[0].delta.turnStepP50, 0.003);
  assert.equal(r[0].stillDelta, -0.001);
  r = m.compareSwim(pairs, { 'high-base': { ground: base }, 'high-objshadow': { ground: swims } });
  assert.equal(r[0].notWorse, false);
  assert.match(r[0].worse.join(), /turnStepP50 0\.06 vs 0\.025/);
  r = m.compareSwim(pairs, { 'high-base': { ground: base }, 'high-objshadow': {} });
  assert.equal(r[0].notWorse, null);
  assert.deepEqual(r[0].missing, m.METRICS);
  assert.deepEqual(m.shareStats([]), { n: 0, mean: null, p50: null, p95: null, max: null });
  // The sheet names every shot, diff and strip frame, and the reading.
  const html = m.swimSheet({ views: ['ground'], variants: ['high-base', 'high-objshadow'],
    results: { 'high-base': { ground: { summary: base, diffs: { still: 'high-base-ground-still-diff.png' }, strips: { turn: [{ file: 'strips/high-base-ground-turn-01.png', title: 'out 5 deg' }] } } },
      'high-objshadow': { ground: { error: 'pose <failed>' } } },
    readings: r });
  assert.match(html, /high-base-ground-before\.png/);
  assert.match(html, /high-base-ground-still-diff\.png/);
  assert.match(html, /strips\/high-base-ground-turn-01\.png/);
  assert.match(html, /pose &lt;failed&gt;/);
  assert.match(html, /no reading/);
});

test('s993 fov: the boot\'s [Camera] field of view, 60 when the page wrote none', opts, async () => {
  const m = await lib();
  assert.equal(m.fovOf(''), 60);
  assert.equal(m.fovOf('[Camera]\nfield of view = 55\n[Shadows]\nfield of view = 10\n'), 55);
  assert.equal(m.fovOf('[Camera]\nfield of view = 55\n[Camera]\nfield of view = 70\n'), 70, 'a later line wins');
  assert.equal(m.fovOf('[Camera]\nfirst person field of view = 80\n'), 60);
});

test('s993 is wired: a MEASURE_ON scenario over the shadow-swim plan, its id unique, documented', opts, () => {
  const s = readFileSync(join(WB, 'mp-scenarios', 's993-shadow-swim.mjs'), 'utf8');
  assert.match(s, /if \(!measuring\(\)\) \{[^}]*SKIP/);
  assert.match(s, /from '\.\.\/shadow-swim\.mjs'/);
  assert.match(s, /export const serverRules = SERVER_RULES/);
  assert.match(s, /export const managedPeer = true/);
  const ids = readdirSync(join(WB, 'mp-scenarios')).filter((f) => /^s993[-.]/.test(f));
  assert.deepEqual(ids, ['s993-shadow-swim.mjs'], 'the id is unique');
  assert.match(readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8'), /\| s993 \| s993-shadow-swim\.mjs \| MEASUREMENT/);
  assert.match(readFileSync(join(ROOT, 'docs', 'MEASUREMENTS.md'), 'utf8'), /\| OT3-985[^\n]*SCENARIOS="s993"[^\n]*shadow-swim\/index\.json/);
});

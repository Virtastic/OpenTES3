// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1032: s1280's plan and detectors (wasm-build/drawup.mjs) without a browser. The detectors run
// on synthetic frame sequences: a camera turning over a textured panorama (each frame a crop of it,
// moving a few pixels a frame), with a static HUD box on top. A smooth turn -- even with a slow
// lighting drift -- must give no finding; a region of the world that brightens (a pop), brightens
// and goes back (a flip), a brightness step that stays on the same screen rows (a cascade seam),
// a whole frame swinging (pumping), a whole-frame step (a jump) and a patch losing its fine detail
// (a mip pop) must each be found, at the right frame and place. wasm-build/ is not in the peer
// image's server/ copy: every test skips there.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const opts = existsSync(join(WB, 'drawup.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(join(WB, 'drawup.mjs'));
const idiff = async (): Promise<Any> => import(join(WB, 'image-diff.mjs'));

const W = 256, H = 144, PANO = 1024;
const STEP = 6; // full-res px a frame (3 grid px at scale 2): a yaw turn sliding the world left
// Small grids for the tests: scale 2 (a 128x72 luminance grid), 8 px tiles (16x9 tiles).
const T_OPTS = { scale: 2, tile: 8, search: 3, maxShift: 16, maxShiftY: 4 };

/** A deterministic hash -> 0..1. */
function hash(x: number, y: number, s = 0): number {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** Value noise with `cell` px cells, bilinear: the world's texture at (u, v) (u wraps the panorama). */
function noise(u: number, v: number, cell: number, s: number): number {
  const gx = Math.floor(u / cell), gy = Math.floor(v / cell), fx = u / cell - gx, fy = v / cell - gy;
  const P = PANO / cell;
  const n = (x: number, y: number) => hash(((x % P) + P) % P, y, s);
  return n(gx, gy) * (1 - fx) * (1 - fy) + n(gx + 1, gy) * fx * (1 - fy) + n(gx, gy + 1) * (1 - fx) * fy + n(gx + 1, gy + 1) * fx * fy;
}
const BASE = new Float32Array(PANO * H);
for (let v = 0; v < H; v++) for (let u = 0; u < PANO; u++) {
  BASE[v * PANO + u] = 70 + 70 * noise(u, v, 12, 1) + 40 * noise(u, v, 5, 2) + 30 * (hash(u, v, 3) - 0.5);
}
/** A frame of the turn: the panorama from `offset`, plus `edit(u, v, lum, x, y)` and a static HUD box bottom-left. */
type Edit = (u: number, v: number, lum: number, x: number, y: number) => number;
function frame(offset: number, edit?: Edit, hud = true) {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (((x + offset) % PANO) + PANO) % PANO;
    let l = BASE[y * PANO + u]!;
    if (edit) l = edit(u, y, l, x, y);
    if (hud && x >= 16 && x < 80 && y >= 112 && y < 144) l = x < 18 || x >= 78 || y < 114 || y >= 142 ? 230 : 20; // a framed dark box (tiles 1-4 of the last two rows)
    const v = Math.max(0, Math.min(255, Math.round(l)));
    const o = (y * W + x) * 4;
    data[o] = v; data[o + 1] = v; data[o + 2] = v; data[o + 3] = 255;
  }
  return { width: W, height: H, data };
}
/** A sequence of n turn frames (frame k with edits(k)), through the analyzer. */
async function analyze(n: number, edits: (k: number) => Edit | undefined, { step = STEP, pitch = 0, extra = {}, hud = true } = {}) {
  const m = await lib();
  const an = m.createAnalyzer({ ...T_OPTS, ...extra }, { pitch, fovY: 60, name: 'test' });
  for (let k = 0; k < n; k++) an.add(m.frameGrids(frame(k * step, edits(k), hud), { scale: T_OPTS.scale }), { t: k * 200, state: { vd: 7168 + (k === 5 ? 1024 : 0), cell: '-2,-9' } });
  return an.finish();
}
const kinds = (r: Any) => r.findings.map((f: Any) => f.kind).sort();

// A world region: u in [400, 448), v in [24, 64) (inside the frame from offset 160 to 400).
const inRegion = (u: number, v: number) => u >= 400 && u < 448 && v >= 24 && v < 64;

test('a smooth turn with a slow lighting drift and a static HUD box: no finding', opts, async () => {
  const r = await analyze(16, (k) => (_u, _v, l) => l + 0.8 * k);
  assert.equal(r.moving, true);
  assert.ok(r.perPair.every((p: Any) => p.shift.dx === STEP / 2 && p.shift.dy === 0), `the global shift is the turn: ${JSON.stringify(r.perPair.map((p: Any) => p.shift))}`);
  assert.ok(r.staticTiles.length >= 4, `the HUD box is masked (${r.staticTiles.length} static tiles)`);
  assert.deepEqual(r.findings, [], JSON.stringify(r.findings.slice(0, 3)));
});

test('a region of the world that brightens as the camera turns is a pop, at its frame, and nothing else is found', opts, async () => {
  // u 100..147 stays on screen through 14 frames of 6 px (offsets 0..78).
  const near = (u: number, v: number) => u >= 100 && u < 148 && v >= 24 && v < 64;
  const r = await analyze(14, (k) => (k >= 6 ? (u, v, l) => (near(u, v) ? l + 40 : l) : undefined));
  const pops = r.findings.filter((f: Any) => f.kind === 'pop');
  assert.equal(pops.length, 1, JSON.stringify(r.findings));
  const p = pops[0];
  assert.equal(p.frame, 6);
  assert.deepEqual(p.frames, [5, 6]);
  assert.equal(p.sign, 'lighter');
  assert.ok(p.magnitude >= 30 && p.magnitude <= 45, `magnitude ${p.magnitude}`);
  assert.ok(p.region.x >= 64 - 16 && p.region.x + p.region.w <= 112 + 16, `x ${JSON.stringify(p.region)}`);
  assert.ok(p.region.y >= 24 - 16 && p.region.y + p.region.h <= 64 + 16, `y ${JSON.stringify(p.region)}`);
  assert.equal(r.findings.filter((f: Any) => f.kind !== 'pop').length, 0, JSON.stringify(r.findings));
});

test('the pop is found where the region is on screen, and the engine state between the frames goes with it', opts, async () => {
  // Offset 40 a frame: the region (u 400..447) is at x = 400 - 40k; at k = 6 it is at 160..207.
  const r = await analyze(12, (k) => (k >= 6 ? (u, v, l) => (inRegion(u, v) ? l + 40 : l) : undefined), { step: 40, extra: { maxShift: 48 } });
  const pops = r.findings.filter((f: Any) => f.kind === 'pop');
  assert.equal(pops.length, 1, JSON.stringify(r.findings));
  const p = pops[0];
  assert.equal(p.frame, 6);
  assert.ok(p.region.x >= 160 - 16 && p.region.x + p.region.w <= 208 + 16, `x ${JSON.stringify(p.region)}`);
  assert.ok(Math.abs(p.region.fx - p.region.x / W) < 0.01);
  // The test's state: the view distance stepped at frame 5 (and back at 6): attribution for 5 -> 6.
  assert.deepEqual(p.state, [{ what: 'view distance', from: 8192, to: 7168 }]);
});

test('a region that lights up and goes dark again two frames later is a flip (and the two pops)', opts, async () => {
  const r = await analyze(14, (k) => (k === 6 || k === 7 ? (u, v, l) => (inRegion(u, v) ? l + 40 : l) : undefined), { step: 40, extra: { maxShift: 48 } });
  const flips = r.findings.filter((f: Any) => f.kind === 'flip');
  assert.equal(flips.length, 1, JSON.stringify(r.findings));
  assert.deepEqual(flips[0].frames, [5, 6, 8]);
  assert.equal(flips[0].sign, 'lit then dark');
  const pops = r.findings.filter((f: Any) => f.kind === 'pop').map((f: Any) => [f.frame, f.sign]);
  assert.deepEqual(pops, [[6, 'lighter'], [8, 'darker']]);
});

test('a brightness step on the same screen rows through the turn is a seam; texture rows are not', opts, async () => {
  const m = await lib();
  // The horizon at pitch 0 is mid-frame (row 72); the step at row 100 (grid row 50), lighter below.
  const r = await analyze(14, () => (_u, _v, l, _x, y) => (y >= 100 ? l + 14 : l), { step: 40, extra: { maxShift: 48 } });
  assert.equal(r.seamJudged, true);
  assert.ok(r.sweep >= 2, `the scene slid ${r.sweep} widths`);
  const seams = r.findings.filter((f: Any) => f.kind === 'seam');
  assert.equal(seams.length, 1, JSON.stringify(r.findings));
  assert.ok(Math.abs(seams[0].row - 100) <= 4, `row ${seams[0].row}`);
  assert.equal(seams[0].sign, 'lighter below');
  assert.ok(seams[0].share >= 0.9);
  assert.equal(r.findings.filter((f: Any) => f.kind !== 'seam').length, 0, JSON.stringify(r.findings));
  // Above the horizon (the sky line, distant land) nothing is read.
  const above = await analyze(14, () => (_u, _v, l, _x, y) => (y >= 50 ? l + 14 : l), { step: 40, extra: { maxShift: 48 } });
  assert.equal(above.findings.filter((f: Any) => f.kind === 'seam').length, 0);
  assert.equal(m.horizonRowOf(0, 60, 72), 36);
  assert.ok(m.horizonRowOf(10, 60, 72) < 36, 'looking down puts the horizon higher');
});

test('the whole frame swinging lighter and darker is pumping; one whole-frame step is a jump', opts, async () => {
  const swing = await analyze(14, (k) => (k % 2 ? (_u, _v, l) => l + 8 : undefined));
  const p = swing.findings.filter((f: Any) => f.kind === 'pumping');
  assert.equal(p.length, 1, JSON.stringify(swing.findings));
  assert.ok(p[0].reversals >= 10 && Math.abs(p[0].magnitude) >= 7, JSON.stringify(p[0]));
  assert.equal(swing.findings.filter((f: Any) => f.kind === 'pop').length, 0, 'a whole-frame change is not a pop');
  const step = await analyze(12, (k) => (k >= 6 ? (_u, _v, l) => l + 20 : undefined));
  const jumps = step.findings.filter((f: Any) => f.kind === 'jump');
  assert.equal(jumps.length, 1, JSON.stringify(step.findings));
  assert.equal(jumps[0].frame, 6);
  assert.equal(step.findings.filter((f: Any) => f.kind === 'pumping').length, 0);
});

test('a patch that loses its fine detail at the same mean is a mip pop', opts, async () => {
  // The region's texture box-blurred (3x3) from frame 6 on: the mean stays, the detail drops.
  const blurred = new Float32Array(PANO * H);
  for (let v = 0; v < H; v++) for (let u = 0; u < PANO; u++) {
    let s = 0, n = 0;
    for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) { const vv = v + dv, uu = (u + du + PANO) % PANO; if (vv >= 0 && vv < H) { s += BASE[vv * PANO + uu]!; n++; } }
    blurred[v * PANO + u] = s / n;
  }
  const r = await analyze(12, (k) => (k >= 6 ? (u, v, l) => (inRegion(u, v) ? blurred[v * PANO + u]! : l) : undefined), { step: 40, extra: { maxShift: 48 } });
  const mips = r.findings.filter((f: Any) => f.kind === 'mip');
  assert.equal(mips.length, 1, JSON.stringify(r.findings));
  assert.equal(mips[0].frame, 6);
  assert.equal(mips[0].sign, 'blurrier');
  assert.ok(mips[0].magnitude < 1 / 1.6);
  assert.equal(r.findings.filter((f: Any) => f.kind === 'pop' || f.kind === 'flip').length, 0, JSON.stringify(r.findings));
});

test('a still control (no motion) masks nothing and reads a flicker as pops', opts, async () => {
  const r = await analyze(8, (k) => (k === 4 ? (u, v, l) => (inRegion(u, v) ? l + 30 : l) : undefined), { step: 0 });
  assert.equal(r.moving, false);
  assert.equal(r.staticTiles.length, 0);
  assert.equal(r.seamJudged, false, 'a texture row stays put when nothing moves: no seam is read');
  // Offset 0: the region u 400.. is off screen; nothing to find.
  assert.deepEqual(r.findings, []);
  const flick = await analyze(8, (k) => (k === 4 ? (u, v, l) => (u >= 100 && u < 148 && v >= 24 && v < 64 ? l + 30 : l) : undefined), { step: 0 });
  assert.deepEqual(flick.findings.filter((f: Any) => f.kind === 'pop').map((f: Any) => [f.frame, f.sign]), [[4, 'lighter'], [5, 'darker']]);
  assert.equal(flick.findings.filter((f: Any) => f.kind === 'flip').length, 1);
});

test('globalShift finds the turn and the walk-like zero shift', opts, async () => {
  const m = await lib();
  const a = m.lumaGrid(frame(0, undefined, false), 2), b = m.lumaGrid(frame(10, undefined, false), 2);
  assert.deepEqual({ dx: m.globalShift(a, b, { maxShift: 16, maxShiftY: 4 }).dx, dy: m.globalShift(a, b, { maxShift: 16, maxShiftY: 4 }).dy }, { dx: 5, dy: 0 });
  assert.equal(m.globalShift(a, a, { maxShift: 16, maxShiftY: 4 }).dx, 0);
  // A brightness change alone does not move it (zero-mean cost).
  const c = m.lumaGrid(frame(10, (_u: number, _v: number, l: number) => l + 30, false), 2);
  assert.equal(m.globalShift(a, c, { maxShift: 16, maxShiftY: 4 }).dx, 5);
  assert.throws(() => m.globalShift(a, m.lumaGrid({ width: 64, height: 64, data: new Uint8Array(64 * 64 * 4) }, 2)), /size differs/);
});

test('the plan: places, hours, interiors once at the end with the dungeon last, selections', opts, async () => {
  const m = await lib();
  const p = m.drawupPlan();
  assert.deepEqual(p.hours, ['noon', 'dusk', 'night']);
  assert.equal(p.segments.length, 7 * 3 + 3);
  assert.deepEqual(p.segments.slice(-3).map((s: Any) => s.place), ['vivec-waistworks', 'balmora-mages', 'arkngthand']);
  assert.ok(p.segments.slice(-3).every((s: Any) => s.interior && s.hour === 'night'));
  assert.deepEqual(p.segments.slice(0, 6).map((s: Any) => s.key), ['seyda-street-noon', 'seyda-docks-noon', 'isles-fields-noon', 'vivec-canton-noon', 'balmora-street-noon', 'ghostgate-noon']);
  assert.equal(new Set(p.segments.map((s: Any) => s.key)).size, p.segments.length);
  assert.ok(p.segments.every((s: Any) => s.sequences.join() === 'still,turn,walk'));
  const all = m.drawupPlan({ interiorHours: 'all' });
  assert.equal(all.segments.length, 10 * 3);
  // OT3-1106: the flat-light and the overhead night hours, asked for by name, in HOUR_ORDER; the
  // Bitter Coast rock pose of s992's night band.
  const flat = m.drawupPlan({ hours: ['late', 'nightfall'], places: ['bitter-rock'] });
  assert.deepEqual(flat.segments.map((s: Any) => `${s.key}@${s.hourValue}`), ['bitter-rock-nightfall@20', 'bitter-rock-late@1']);
  assert.deepEqual(m.drawupPlan({ hours: ['night', 'nightfall', 'late'], places: ['bitter-rock'] }).hours, ['night', 'nightfall', 'late']);
  const sel = m.drawupPlan({ places: ['Balmora-Mages', 'seyda-street'], hours: ['night'] });
  assert.deepEqual(sel.segments.map((s: Any) => s.key), ['seyda-street-night', 'balmora-mages-night']);
  assert.throws(() => m.drawupPlan({ places: ['balmora'] }), /unknown place/);
  assert.throws(() => m.drawupPlan({ hours: ['dawn'] }), /unknown hour/);
  const min = m.drawupMinutes(p);
  assert.ok(min >= 60 && min <= 180, `budget ${min} min`);
  assert.equal(m.sequenceMs('turn'), 12_600);
  assert.equal(m.sequenceMs('walk'), 5_400);
  assert.equal(m.sequenceMs('still'), 2_000);
  assert.deepEqual(m.turnTarget(170, 1000), { yaw: -160, turned: 30, done: false });
  assert.equal(m.turnTarget(10, 20_000).done, true);
  assert.equal(m.turnTarget(10, 20_000).yaw, 10);
});

test('the places: each exterior has a spot, a pose, a walk heading and a forced region; each interior a door outside in its cell', opts, async () => {
  const m = await lib();
  const names = m.PLACES.map((p: Any) => p.name);
  assert.equal(new Set(names).size, names.length);
  const gridKey = (x: number, y: number) => `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`;
  for (const p of m.PLACES) {
    assert.ok(Number.isFinite(p.yaw) && Number.isFinite(p.pitch) && p.pitch > -30 && p.pitch < 30, p.name);
    assert.ok(p.what, p.name);
    if (p.interior) {
      assert.equal(gridKey(p.interior.outside.x, p.interior.outside.y), p.interior.outsideCell, `${p.name}: the outside spot is in ${p.interior.outsideCell}`);
      assert.ok(p.interior.cell.length > 3);
    } else {
      assert.ok(Number.isFinite(p.spot.x) && Number.isFinite(p.spot.y) && Number.isFinite(p.spot.z), p.name);
      assert.ok(Number.isFinite(p.walkYaw), p.name);
      assert.ok(m.REGIONS.includes(p.region), `${p.name}: ${p.region} is forced Clear`);
    }
  }
  assert.ok(Math.abs(m.placeNamed('seyda-docks').yaw - 122.73) < 0.01, 'along the pier');
  assert.equal(m.PLACES.filter((p: Any) => p.dungeon).length, 1);
  // The coordinator's list: Seyda Neen street and docks, Balmora street and a many-light interior, a
  // Vivec canton outside and in, the Ascadian Isles, the Ashlands/Ghostgate, a dungeon.
  for (const n of ['seyda-street', 'seyda-docks', 'balmora-street', 'balmora-mages', 'vivec-canton', 'vivec-waistworks', 'isles-fields', 'ghostgate', 'arkngthand']) assert.ok(names.includes(n), n);
  // OT3-1106: s992's region-south stop (webgpu-walk.mjs SPOTS.regionWalker, yaw 180, pitch 2.7) in cell -2,-7.
  const rock = m.placeNamed('bitter-rock');
  assert.deepEqual([rock.yaw, rock.pitch, rock.walkYaw], [180, 2.7, 180]);
  assert.equal(gridKey(rock.spot.x, rock.spot.y), '-2,-7');
});

test('OT3-1651: the Solstheim poses -- opt-in, in their Bloodmoon cells, Moesring in a forced Blizzard, Clear elsewhere', opts, async () => {
  const m = await lib();
  const gridKey = (x: number, y: number) => `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`;
  assert.deepEqual(m.SOLSTHEIM_PLACES, ['solstheim-ravenrock-shore', 'solstheim-moesring-blizzard', 'solstheim-skaal']);
  const cells: Record<string, string> = { 'solstheim-ravenrock-shore': '-25,19', 'solstheim-moesring-blizzard': '-25,25', 'solstheim-skaal': '-20,25' };
  for (const n of m.SOLSTHEIM_PLACES) {
    const p = m.placeNamed(n);
    assert.ok(p && !p.interior && p.optIn, n);
    assert.equal(gridKey(p.spot.x, p.spot.y), cells[n], n);
  }
  assert.equal(m.placeNamed('solstheim-moesring-blizzard').region, 'Moesring Mountains Region');
  assert.equal(m.BLIZZARD, 9);
  assert.equal(m.placeWeather(m.placeNamed('solstheim-moesring-blizzard')), 9);
  assert.equal(m.placeNamed('solstheim-moesring-blizzard').yaw, 90, 'towards the slope: over the valley a blizzard is one grey, 6 colours (2026-12-23)');
  assert.equal(m.placeWeather(m.placeNamed('solstheim-skaal')), m.CLEAR);
  assert.equal(m.placeWeather(m.placeNamed('seyda-street')), m.CLEAR);
  const rw = new Map(m.regionWeathers());
  assert.equal(rw.get('Moesring Mountains Region'), 9);
  for (const r of m.REGIONS) if (r !== 'Moesring Mountains Region') assert.equal(rw.get(r), m.CLEAR, r);
  assert.throws(() => m.regionWeathers([{ name: 'a', region: 'Ashlands Region', weather: 9 }, { name: 'b', region: 'Ashlands Region', weather: 6 }]), /two weathers/);
  const snow = new Map(m.regionWeathers(['solstheim-moesring-blizzard', 'solstheim-skaal-snow'].map(m.placeNamed)));
  assert.deepEqual([snow.get('Moesring Mountains Region'), snow.get('Felsaad Coast Region')], [m.BLIZZARD, m.SNOW], 'both skies in one run');
  assert.throws(() => m.regionWeathers(['solstheim-skaal', 'solstheim-skaal-snow'].map(m.placeNamed)), /another weather/);
  // Opt-in: the default pass never visits Solstheim; naming them runs only them.
  assert.ok(!m.drawupPlan().places.some((n: string) => n.startsWith('solstheim-')));
  const sol = m.drawupPlan({ places: m.SOLSTHEIM_PLACES, hours: ['noon', 'night'] });
  assert.deepEqual(sol.places, m.SOLSTHEIM_PLACES);
  assert.equal(sol.segments.length, 6);
  assert.ok(sol.segments.some((s: Any) => s.key === 'solstheim-ravenrock-shore-night'));
  assert.ok(sol.segments.some((s: Any) => s.key === 'solstheim-skaal-night'));
});

test('three towns at night: opt-in, each outside its house door, and naming them runs only them', opts, async () => {
  const m = await lib();
  const cells: Record<string, string> = { 'aldruhn-street': '-2,6', 'sadrith-street': '18,4', 'vivec-walk': '4,-11' };
  assert.deepEqual(m.NIGHT_TOWN_PLACES, Object.keys(cells));
  for (const n of m.NIGHT_TOWN_PLACES) {
    const p = m.placeNamed(n);
    assert.ok(p.optIn && !p.interior, n);
    assert.equal(`${Math.floor(p.spot.x / 8192)},${Math.floor(p.spot.y / 8192)}`, cells[n], n);
    assert.ok(!m.drawupPlan().places.includes(n), `${n} is not in the default pass`);
  }
  assert.deepEqual(m.drawupPlan({ places: m.NIGHT_TOWN_PLACES, hours: ['night'] }).places, m.NIGHT_TOWN_PLACES);
});

test('OT3-1106: DRAWUP_QUERY -- page switches pass, anything that could break the URL or set the tier is refused', opts, async () => {
  const m = await lib();
  for (const q of ['', '&noshadow=1', '&maxlights=8', '&gamma=1', '&noshadow=1&maxlights=8', '&ppchain=bloomlinear,adjustments', '&gamma=1.2', '&terraindiag=1'])
    assert.deepEqual(m.drawupQuery(q), { query: q }, q);
  for (const q of ['&x=<', 'noshadow=1', '&noshadow=1&', '&a=b c', '&a=%3C', '&A=1', '&a=1#x', '&tier=low'])
    assert.ok(m.drawupQuery(q).error, `refused: ${q}`);
  // The sheet names the run.
  const sheet = m.drawupSheet({ renderer: 'webgl2', segments: [], query: '&noshadow=1' });
  srcMatch(sheet, /<title>s1280 draw-up webgl2 &amp;noshadow=1<\/title>/);
  srcMatch(sheet, /page switches &amp;noshadow=1/);
  srcNoMatch(m.drawupSheet({ renderer: 'webgl2', segments: [] }), /page switches/);
});

test('the frame state: parsed from the page read, and what changed between two frames', opts, async () => {
  const m = await lib();
  const raw = JSON.stringify({ t: 5, pose: JSON.stringify({ x: 1.4, y: 2.6, z: 3, yaw: Math.PI / 2, pitch: 0.1, cam: { mode: 'FirstPerson', yaw: Math.PI / 2, pitch: 0.1 } }),
    vd: '8192', vdWhy: 'pinned 22ms c8192', sky: JSON.stringify({ current: 0, next: 0, transition: 0 }), hour: 12.0001, cell: '-2,-9', region: 'Bitter Coast Region',
    frameMs: 16.66, paging: [10, 200], misses: 4, lights: null, shadows: null });
  const s = m.frameStateOf(raw);
  assert.equal(s.vd, 8192);
  assert.equal(s.vdPinned, true);
  assert.equal(s.pose.yaw, 90);
  assert.equal(s.pose.cam.mode, 'FirstPerson');
  assert.equal(s.sky.current, 0);
  assert.equal(s.hour, 12);
  assert.equal(m.frameStateOf('not json'), null);
  const t = { ...s, vd: 7168, paging: [11, 230], misses: 6, frameMs: 40, sky: { current: 0, next: 4 }, lights: { obj: 8 } };
  const d = m.stateDelta(s, t).map((x: Any) => x.what);
  assert.deepEqual(d, ['view distance', 'sky', 'paging chunks', 'streamed reads', 'frame ms', 'lights']);
  assert.deepEqual(m.stateDelta(s, s), []);
  srcMatch(m.stateSummary([s, t]), /view distance 8192\/7168 \(pinned\).*paging \+1 chunks.*light stats recorded.*shadow stats not exposed/);
  // FRAME_STATE is one expression the page can run.
  assert.doesNotThrow(() => new Function(`return ${m.FRAME_STATE}`));
});

test('OT3-1105: a raw read with the engine light and shadow counters; what changed is their growth, not the frame', opts, async () => {
  const m = await lib();
  const lights = { lists: 1000, lit: 900, overflow: 40, changed: 3, repicks: 10, maxCand: 12, maxLights: 16, stateSets: 120, frame: 400 };
  const shadows = { cascades: 3, split: 1600, near: 1, far: 7000, maxDistance: 7168, frame: 400, light: true, dx: -0.6, dy: 0.11, dz: -0.79,
    elev: 52.4, width: 8192, texel: 4, width0: 2048, texel0: 1, fadeStart: 6451, fadeEnd: 7168, night: false };
  const raw = JSON.stringify({ t: 5, pose: null, vd: '8192', vdWhy: '', sky: null, hour: 20, cell: '-2,-7', region: 'Bitter Coast Region',
    frameMs: 16, paging: [1, 2], misses: 0, lights, shadows });
  const s = m.frameStateOf(raw);
  assert.equal(s.lights.stateSets, 120);
  assert.equal(s.lights.lit, 900);
  assert.equal(s.shadows.texel0, 1);
  assert.equal(s.shadows.night, false);
  // Counters that only ran on (no cut change) and a sun a hair lower: nothing to attribute.
  const quiet = { ...s, lights: { ...lights, lists: 1400, lit: 1260, overflow: 52, frame: 404, stateSets: 118 }, shadows: { ...shadows, frame: 408, elev: 52.2 } };
  assert.deepEqual(m.stateDelta(s, quiet), [], 'running totals and the frame number are not a change');
  // A cut list changed its lamps, the StateSets halved, the night light took over and the map grew.
  const loud = { ...s, lights: { ...lights, lists: 1400, changed: 7, stateSets: 60, frame: 404 },
    shadows: { ...shadows, night: true, elev: 4.1, width: 16384, texel: 8, frame: 408 } };
  const d = m.stateDelta(s, loud);
  assert.deepEqual(d.map((x: Any) => x.what), ['light cut changes', 'light StateSets', 'shadow width', 'night light', 'shadow light elevation']);
  assert.deepEqual(d[0], { what: 'light cut changes', from: 0, to: 4 });
  // An engine without them (release, or a bake before the hooks) reads null and the summary says so.
  const none = { ...s, lights: null, shadows: null };
  assert.deepEqual(m.stateDelta(none, none), []);
  srcMatch(m.stateSummary([none]), /light stats not exposed by this engine; shadow stats not exposed/);
  srcMatch(m.stateSummary([{ ...s, shadows: { ...shadows, width0: 2048, split: 768 } }, loud]), /shadow stats recorded, first frame: near map 2048 units wide, ends at 768$/);
});

test('settings.cfg sections and the field of view', opts, async () => {
  const m = await lib();
  const s = m.settingsSections('[Shadows]\nenable shadows = true\nnumber of shadow maps = 3\n[Shaders]\nlighting method = shaders compatibility\nmax lights = 8\n[Camera]\nfield of view = 55\n[Other]\nx = 1\n[Shaders]\nmax lights = 16\n');
  assert.equal(s.Shadows['number of shadow maps'], '3');
  assert.equal(s.Shaders['max lights'], '16', 'a later line wins');
  assert.equal(s.Shaders['lighting method'], 'shaders compatibility');
  assert.equal(s.Other, undefined);
  assert.equal(m.fovOfSettings(s), 55);
  assert.equal(m.fovOfSettings({}), 60);
});

test('the pictures: thumbnails, boxes, the contact sheet and an APNG strip a PNG reader opens at frame 0', opts, async () => {
  const m = await lib();
  const d = await idiff();
  const frames = [0, 1, 2].map((k) => m.thumbOf(frame(k * 8), 4));
  assert.deepEqual([frames[0].width, frames[0].height], [64, 36]);
  const apng = m.encodeApng(frames, [200, 210, 220]);
  const chunks = m.pngChunks(apng).map((c: Any) => c.kind);
  assert.deepEqual(chunks, ['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'fcTL', 'fdAT', 'IEND']);
  const actl = m.pngChunks(apng).find((c: Any) => c.kind === 'acTL').body;
  assert.equal(actl.readUInt32BE(0), 3);
  const seqs = m.pngChunks(apng).filter((c: Any) => c.kind === 'fcTL' || c.kind === 'fdAT').map((c: Any) => c.body.readUInt32BE(0));
  assert.deepEqual(seqs, [0, 1, 2, 3, 4], 'one sequence over fcTL and fdAT');
  const back = d.decodePng(apng);
  assert.deepEqual(Buffer.from(back.data), Buffer.from(frames[0].data), 'frame 0 is the default image');
  const sheet = m.contactSheet(frames, { cols: 2, gap: 4 });
  assert.deepEqual([sheet.width, sheet.height, sheet.rows], [2 * 64 + 3 * 4, 2 * 36 + 3 * 4, 2]);
  const img = m.thumbOf(frame(0), 4);
  m.drawBox(img, { fx: 0.25, fy: 0.25, fw: 0.5, fh: 0.5 }, [255, 0, 0], 1);
  const o = (9 * 64 + 16) * 4;
  assert.deepEqual([...img.data.subarray(o, o + 3)], [255, 0, 0]);
  const a = frame(0), b = frame(0, (_u: number, _v: number, l: number, x: number, y: number) => (x < 50 && y > 125 ? l + 60 : l), false);
  assert.ok(m.meanAbsDiff(a, b, m.HUD_BOX) > 6);
  assert.equal(m.meanAbsDiff(a, b, m.SCENE_BOX), 0);
});

test('the findings: boxes per frame, the frames kept at full resolution, the gate, the sheets', opts, async () => {
  const m = await lib();
  const r = await analyze(12, (k) => (k === 6 || k === 7 ? (u, v, l) => (inRegion(u, v) ? l + 40 : l) : undefined), { step: 40, extra: { maxShift: 48 } });
  const f = r.findings.map((x: Any) => ({ ...x, sequence: 'turn' }));
  assert.ok(m.boxesOn(f, 6).length >= 1);
  assert.equal(m.boxesOn(f, 3).length, 0);
  assert.deepEqual(m.framesToKeep(f, 12), [0, 5, 6, 7, 8]);
  assert.deepEqual(m.framesToKeep(f, 12, 2), [0, 5]);
  const rows = f.map((x: Any) => ({ key: 'a-noon', ...x }));
  assert.equal(m.gateFindings(rows, 20).length, 3, 'the flip and its two pops');
  assert.equal(m.gateFindings(rows.map((x: Any) => ({ ...x, sequence: 'still' })), 20).length, 0, 'the still control never gates');
  assert.equal(m.rankFindings(f)[0].kind, 'flip');
  const seg = { key: 'a-noon', place: 'a', hour: 'noon', what: 'w', sequences: [{ kind: 'turn', frames: 12, durationMs: 2400, moving: true, sheet: 's.png', strip: 't.png', sheetW: 100, sheetH: 50,
    cols: 8, cell: { w: 10, h: 5, gap: 2 }, kept: [{ k: 6, file: 'f006.png', marked: 'f006-marked.png' }], findings: f, counts: r.counts, stateSummary: 'x' }] };
  const html = m.drawupSheet({ renderer: 'webgl2', engine: 'e', at: 'now', segments: [seg] });
  srcMatch(html, /<h1>s1280 visual draw-up: webgl2<\/h1>/);
  srcMatch(html, /class="k-flip">flip/);
  srcMatch(html, /f006-marked\.png/);
  const idx = m.drawupIndex({ webgl2: { engine: 'e', at: 'now', segments: [seg] }, webgpu: null });
  srcMatch(idx, /webgl2-drawup\.html/);
  srcNoMatch(idx, /webgpu-drawup\.html/);
});

test('s1280 exists, is a measurement on the drawup module, and has its JOURNEY row', opts, async () => {
  const scen = join(WB, 'mp-scenarios', 's1280-visual-drawup.mjs');
  assert.ok(existsSync(scen));
  const src = readFileSync(scen, 'utf8');
  srcMatch(src, /measuring\(\)/, 'skips unless MEASURE_ON=1');
  srcMatch(src, /from '\.\.\/drawup\.mjs'/);
  srcMatch(src, /openPass\(/, 'one pass per renderer (_webgpuab.mjs)');
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8'), /^\| s1280 \| s1280-visual-drawup\.mjs \|/m);
  srcMatch(src, /SERVER_RULES\.replace\('scale = 0', `scale = \$\{CLOCK\}`\)/, 'the clock stands, unless DRAWUP_CLOCK lets it run (OT3-3283)');
  // OT3-1106: the query reaches the client's URL, is refused as a failure, and is on the record.
  srcMatch(src, /const QUERY = drawupQuery\(process\.env\.DRAWUP_QUERY\);/);
  srcMatch(src, /assert\.ok\(!QUERY\.error, QUERY\.error\)/);
  srcMatch(src, /ctx\.launchClient\('drawup', `&tier=\$\{TIER\}\$\{QUERY\.query\}`/);
  srcMatch(src, /manifest\.checks\.query = QUERY\.query;/);
  srcMatch(src, /query: QUERY\.query,/);
});

// OT3-1106: night frames. The world's texture at a night level (4-20), a region of it darker still (3-5).
const night = (l: number) => 4 + ((l - 55) * 16) / 140;
const nearRegion = (u: number, v: number) => u >= 100 && u < 148 && v >= 24 && v < 64;
const nightEdit = (lift: number) => (u: number, v: number, l: number) => (nearRegion(u, v) ? 3 + ((l - 55) * 2) / 140 + lift : night(l));
const noisy = (k: number, e: Edit): Edit => (u, v, l, x, y) => e(u, v, l, x, y) + (hash(x, y, 100 + k) < 0.5 ? -1 : 1);

test('OT3-1106: at night a dark surface that goes from level 4 to 11 is a pop (under popMin, 3x brighter)', opts, async () => {
  const m = await lib();
  assert.equal(m.popHit(m.DETECT, 4, 7, 1), true, '4 -> 11 at night');
  assert.equal(m.popHit(m.DETECT, 100, 7, 1), false, 'a 7-level change in daylight is not');
  assert.equal(m.popHit(m.DETECT, 4, 1, 1), false, 'one level of noise is not');
  assert.equal(m.popHit(m.DETECT, 11, -7, -1), true, 'and back down');
  assert.equal(m.popHit(m.DETECT, 100, 14, 1), true, 'the day test still holds');
  // No HUD box: s1280 hides the HUD (ToggleMenus), and a 20/230 box outweighs a 4-20 scene in the shift search.
  const r = await analyze(14, (k) => nightEdit(k >= 6 ? 7 : 0), { hud: false });
  assert.equal(r.moving, true, JSON.stringify(r.perPair.slice(0, 4)));
  const pops = r.findings.filter((f: Any) => f.kind === 'pop');
  assert.equal(pops.length, 1, JSON.stringify(r.findings));
  assert.equal(pops[0].frame, 6);
  assert.equal(pops[0].sign, 'lighter');
  assert.ok(pops[0].magnitude < m.DETECT.popMin && pops[0].excessLog2 >= m.DETECT.popLog2, JSON.stringify(pops[0]));
  assert.ok(pops[0].before < 6, `the before level ${pops[0].before}`);
  assert.equal(r.findings.filter((f: Any) => f.kind !== 'pop').length, 0, JSON.stringify(r.findings));
});

test('OT3-1106: night noise of +-1 a pixel on every frame and a +1 whole-frame step find nothing', opts, async () => {
  const r = await analyze(14, (k) => noisy(k, (u, v, l) => nightEdit(0)(u, v, l) + (k >= 7 ? 1 : 0)), { hud: false });
  assert.equal(r.moving, true, JSON.stringify(r.perPair.slice(0, 4)));
  assert.deepEqual(r.findings, [], JSON.stringify(r.findings.slice(0, 3)));
});

test('OT3-1106: a dark frame swinging by a third is pumping (under pumpMin), a day frame swinging 3 levels is not', opts, async () => {
  const dark = await analyze(14, (k) => (u, v, l) => nightEdit(0)(u, v, l) * (k % 2 ? 1.25 : 1), { hud: false });
  const p = dark.findings.filter((f: Any) => f.kind === 'pumping');
  assert.equal(p.length, 1, JSON.stringify(dark.findings));
  assert.ok(Math.abs(p[0].magnitude) < 4, `under the day threshold: ${p[0].magnitude}`);
  assert.ok(dark.perPair.every((x: Any) => x.globalBase === null || x.globalBase < 48), 'each pair carries its level');
  const day = await analyze(14, (k) => (k % 2 ? (_u, _v, l) => l + 3 : undefined));
  assert.equal(day.findings.filter((f: Any) => f.kind === 'pumping').length, 0, JSON.stringify(day.findings));
});

// OT3-1120: the anchor stills prove the black land (OT3-811) and the missing-texture magenta absent.
function still(fill: number[], paint?: (x: number, y: number) => number[] | null) {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = paint?.(x, y) ?? fill;
    const o = (y * W + x) * 4;
    data[o] = c[0]!; data[o + 1] = c[1]!; data[o + 2] = c[2]!; data[o + 3] = 255;
  }
  return { width: W, height: H, data };
}

test('OT3-1120: an anchor with black land or warning magenta fails, a clean night anchor passes', opts, async () => {
  const m = await lib();
  // A clean night scene: dark but never exact black above the HUD; the HUD's black bar below 78% is not judged.
  const clean = still([10, 12, 18], (x, y) => (y >= H * 0.8 ? [0, 0, 0] : [6 + (x % 7), 8 + (y % 5), 14]));
  const ok = m.anchorCheck(clean, m.placeNamed('seyda-street'), 'seyda-street-night');
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.blackLand.pixels, 0);
  assert.equal(ok.magenta.pixels, 0);
  // A black mountain side: a block of exact black above the HUD (s989 on wg-1d7e11cf read 2.4-2.9% on Balmora).
  const hill = still([60, 70, 50], (x, y) => (x < 40 && y < 0.78 * H * 0.75 ? [0, 0, 0] : null));
  const bad = m.anchorCheck(hill, m.placeNamed('balmora-street'), 'balmora-street-noon');
  assert.equal(bad.blackLand.black, true);
  assert.equal(bad.problems.length, 1);
  srcMatch(bad.problems[0], /^balmora-street-noon: black land \(OT3-811\): \d+(\.\d)?% .*terraindiag=1/);
  // Just under and over the 0.5% line.
  const rows = Math.floor(H * 0.78), band = rows * W;
  // A solid square whose 3x3-black interior is about n pixels (blackLand counts solid patches only, OT3-811).
  const blackPx = (n: number) => { const k = Math.round(Math.sqrt(n)) + 2; return still([60, 70, 50], (x, y) => (x < k && y < k ? [0, 0, 0] : null)); };
  assert.equal(m.anchorCheck(blackPx(Math.floor(band * 0.004))).problems.length, 0);
  assert.equal(m.anchorCheck(blackPx(Math.ceil(band * 0.006))).problems.length, 1);
  // A place's own blackMax raises the line (a dim dungeon), never removes the check.
  assert.equal(m.anchorCheck(blackPx(Math.ceil(band * 0.006)), { blackMax: 0.01 }).problems.length, 0);
  assert.equal(m.anchorCheck(blackPx(Math.ceil(band * 0.02)), { blackMax: 0.01 }).problems.length, 1);
  // One missing texture's warning magenta, lit (moonlit magenta ~(38,0,64)), fails; Morrowind's purples carry green.
  const tex = still([60, 70, 50], (x, y) => (x >= 100 && x < 104 && y >= 20 && y < 24 ? [200, 0, 210] : null));
  const t = m.anchorCheck(tex, null, 'x');
  assert.equal(t.magenta.pixels, 16);
  srcMatch(t.problems.join(), /missing textures: 16 warning-magenta pixels/);
  assert.equal(m.anchorCheck(still([120, 60, 130])).problems.length, 0, 'a purple with green is not the warning colour');
  assert.equal(m.BLACK_MAX, 0.005);
});

test('OT3-1120: s1280 checks every anchor still, both shot paths, and fails on what it finds', opts, () => {
  const src = readFileSync(join(WB, 'mp-scenarios', 's1280-visual-drawup.mjs'), 'utf8');
  srcMatch(src, /const chk = anchorCheck\(img, place\);/);
  srcMatch(src, /for \(const m of chk\.problems\) fail\(/);
  srcMatch(src, /const \{ shot, img \} = await pass\.shot\([\s\S]{0,200}checkAnchor\(img\);/, 'the pinned anchor');
  srcMatch(src, /checkAnchor\(decodePng\(readFileSync\(join\(OUT, file\)\)\)\);/, 'the DRAWUP_VD=free anchor');
});

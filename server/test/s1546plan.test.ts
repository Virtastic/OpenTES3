// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1538: s1546 judges two copies of one cast effect fading side by side. Proof run f694ab05 failed
// it on its own guard ("the control strip moved 9.72 in soloA1"): every burst was compared with one
// plate taken before all four runs, and the sky in the control strip drifts with wall time. This pins,
// without a browser, that each run is judged against its own reference taken just before its press,
// and that stripDrift ignores a change outside the strip and reports one inside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's1546-two-fades-one-mesh.mjs');
const skip = existsSync(FILE) && existsSync(join(ROOT, 'wasm-build', 'image-diff.mjs')) ? false : 'wasm-build/ is not in this build context';
type Img = { width: number; height: number; data: Buffer };
const img = (w: number, h: number, v: number): Img => ({ width: w, height: h, data: Buffer.alloc(w * h * 4, v) });

test('s1546: each run has its own reference, taken before its first press', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  const once = src.slice(src.indexOf('const once = async'), src.indexOf("await once('soloA1'"));
  assert.ok(once.indexOf('b.screenshot(refFile)') >= 0 && once.indexOf('b.screenshot(refFile)') < once.indexOf('await press(first)'), 'the reference is taken before the press');
  srcMatch(once, /runs\[name\] = \{ ref: refFile, frames: await shots \}/);
  const judge = src.slice(src.indexOf('const W = plate.width'));
  srcNoMatch(judge, /d3\(img, plate/, 'no burst frame is compared with the plate');
  srcMatch(judge, /stripDrift\(img, refs\[k\]\)/);
  srcMatch(judge, /D\(img, refs\[run\], mask\[region\]\)/);
});

test('s1546 (proof 16cdd7c5): the control box is the wall, not the cloud-scrolled sky strip', { skip }, async () => {
  const { stripDrift, CONTROL_BOX } = await import(pathToFileURL(FILE).href) as { stripDrift: (a: Img, b: Img) => number; CONTROL_BOX: { x0: number; x1: number; y0: number; y1: number } };
  const W = 64, H = 32, ref = img(W, H, 100);
  assert.equal(stripDrift(img(W, H, 100), ref), 0);
  const sky = img(W, H, 100); // the top-middle strip (sky, clouds) changes: not the control
  for (let y = 0; y < H >> 3; y++) for (let x = (W * 3) >> 3; x < (W * 5) >> 3; x++) sky.data.fill(200, (y * W + x) * 4, (y * W + x) * 4 + 3);
  assert.equal(stripDrift(sky, ref), 0);
  const left = img(W, H, 100); // A's half and the casters change: not the control
  for (let y = 0; y < H; y++) for (let x = 0; x < Math.floor(CONTROL_BOX.x0 * W); x++) left.data.fill(200, (y * W + x) * 4, (y * W + x) * 4 + 3);
  assert.equal(stripDrift(left, ref), 0);
  assert.equal(stripDrift(img(W, H, 110), ref), 30, 'a scene shift of 10 per channel reads 30');
});

test('s1546 (proof 16cdd7c5): pixels that move in the calm burst leave the masks', { skip }, async () => {
  const { dropCalm } = await import(pathToFileURL(FILE).href) as { dropCalm: (m: Record<string, Uint8Array>, f: Img[], r: Img) => number };
  const W = 8, H = 2, ref = img(W, H, 100);
  const water = img(W, H, 100); water.data.fill(220, 0, 3); // pixel 0 shimmers at rest
  const mask = { A: Uint8Array.from([1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), C: new Uint8Array(W * H) };
  assert.equal(dropCalm(mask, [water], ref), 1);
  assert.deepEqual([...mask.A.slice(0, 2)], [0, 1]);
  const src = readFileSync(FILE, 'utf8');
  assert.ok(src.indexOf("burst(b, 'calm'") > 0 && src.indexOf("burst(b, 'calm'") < src.indexOf("await once('soloA1'"), 'the calm burst comes before the casts');
  srcMatch(src, /dropCalm\(mask, calm\.frames/);
});

// f694ab05: the first-join tour covered the middle of B's frame (s1545: mask 0 and 26 px). Closed before any frame.
test('s1546: every client closes the first-join tour before the first frame', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  const tour = src.indexOf('.dismissTour()');
  const shot1 = src.indexOf('b.screenshot(plateFile)');
  assert.ok(tour > 0 && shot1 > tour, `dismissTour (${tour}) before the first frame (${shot1})`);
});

// Hotfix 10 proof (4af9ae17): the strip moved 59.13 and 7.63 -- the weather was still in its transition
// (rain streaks in both masks) and A stood on B's RIGHT, not the left the masks assume.
test('s1546: the clear sky is filed and settled (>= 67 s transition) before the plate', { skip }, async () => {
  const src = readFileSync(FILE, 'utf8');
  const m = await import(pathToFileURL(FILE).href) as { WEATHER_SETTLE_MS?: number };
  assert.ok((m.WEATHER_SETTLE_MS ?? 0) >= 67_000, `settle ${m.WEATHER_SETTLE_MS}`);
  const cw = src.indexOf("ChangeWeather \"Bitter Coast Region\" 0"), filed = src.indexOf('w:bitter coast region=0');
  const wait = src.indexOf('WEATHER_SETTLE_MS - (Date.now() - weather0)'), plate = src.indexOf('b.screenshot(plateFile)');
  assert.ok(cw > 0 && filed > cw && wait > filed && plate > wait, `${cw} < ${filed} < ${wait} < ${plate}`);
});

test('s1546: rightOf puts a positive side on the viewer\'s right (A, side -SIDE, stands left)', { skip }, async () => {
  const { rightOf } = await import(pathToFileURL(FILE).href) as { rightOf?: (at: { x: number; y: number; z: number }, yaw: number, gap: number, side: number) => { x: number; y: number } };
  assert.equal(typeof rightOf, 'function');
  const o = { x: 0, y: 0, z: 0 };
  // Facing north (yaw 0): right is +x. Facing east (yaw 90): right is -y (south).
  const n = rightOf!(o, 0, 100, 10), e = rightOf!(o, 90, 100, 10);
  assert.ok(Math.abs(n.x - 10) < 1e-9 && Math.abs(n.y - 100) < 1e-9, JSON.stringify(n));
  assert.ok(Math.abs(e.x - 100) < 1e-9 && Math.abs(e.y + 10) < 1e-9, JSON.stringify(e));
  const src = readFileSync(FILE, 'utf8');
  srcMatch(src, /const A_AT = ahead\(-SIDE\), C_AT = ahead\(SIDE\)/);
  
});

// OT3-1538 (hotfix 13 run: C 0.398 off its curve, A on it): the casters stood 180 u apart and A's additive burst
// spilled into C's half-frame mask. Spread geometry, per-region masks from each player's own solo runs (asserted
// disjoint), and the discriminator leg pairX (A casts a DIFFERENT cast mesh while C casts hearth heal).
test('s1546 (OT3-1538): spread casters, per-solo masks asserted disjoint, the pairX discriminator', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as { GAP: number; SIDE: number; YAW: number; B_AT: { x: number; y: number; z: number }; CONTROL_BOX: { x0: number; x1: number }; SPELL_X?: string;
    dropShared: (a: Uint8Array, b: Uint8Array) => number; rightOf: (at: object, yaw: number, gap: number, side: number) => { x: number; y: number } };
  assert.ok((m.SIDE ?? 0) >= 220 && (m.GAP ?? 0) >= 450, `SIDE ${m.SIDE} GAP ${m.GAP}`);
  const [m1, m2] = [Uint8Array.from([1, 1, 0, 0]), Uint8Array.from([0, 1, 1, 0])];
  assert.equal(m.dropShared(m1, m2), 1);
  assert.deepEqual([[...m1], [...m2]], [[1, 0, 0, 0], [0, 0, 1, 0]], 'a shared pixel is in neither region');
  // Where they stand (Morrowind.esm, Seyda Neen): the street between the canal (dry from y -69560 south) and the
  // tradehouse's north wall (y -69726, x -12285 to -11790). At SIDE 220 off the old axis C stood inside the house.
  for (const side of [-m.SIDE, m.SIDE]) {
    const p = m.rightOf(m.B_AT, m.YAW, m.GAP, side);
    assert.ok(p.y < -69_560 && p.y > -69_700 && p.x > -12_285 && p.x < -11_790, `a caster at ${p.x},${p.y}`);
    // ...and out of the control box: 110 u of glow either side of them, 1280x720, 60 degrees of view.
    const at = (u: number) => 0.5 + 0.5 * (u / m.GAP) / (Math.tan(Math.PI / 6) * 1280 / 720);
    assert.ok(at(side + 110) < m.CONTROL_BOX.x0 || at(side - 110) > m.CONTROL_BOX.x1, `the caster at side ${side} is in the control box`);
  }
  assert.ok(m.SPELL_X && m.SPELL_X !== 'hearth heal', `SPELL_X ${m.SPELL_X}`);
  const src = readFileSync(FILE, 'utf8');
  srcNoMatch(src, /\(i % W\) < W \/ 2 \? 'A' : 'C'/, 'no half-frame masks');
  srcMatch(src, /MASK_RUNS = \{ A: \['soloA1', 'soloA2'\], C: \['soloC'\], X: \['soloX'\] \}/);
  srcMatch(src, /overlap\.AC <= OVERLAP_MAX \* size\.C && overlap\.XC <= OVERLAP_MAX \* size\.C/);
  const pair = src.indexOf("await once('pair', a, c)"), sx = src.indexOf("await once('soloX', a)"), px = src.indexOf("await once('pairX', a, c)");
  assert.ok(pair > 0 && sx > pair && px > sx, `pair ${pair} < soloX ${sx} < pairX ${px}`);
  srcMatch(src, /errX = \{ C: meanErr\(cur\.pairXC, cur\.soloC\) \}/);
  const dx = src.indexOf('errX.C !== null && errX.C <= PAIR_MAX'), ec = src.indexOf('err.C !== null && err.C <= PAIR_MAX');
  assert.ok(dx > 0 && ec > dx, 'the discriminator is judged before the shared-mesh verdict, which stays');
});

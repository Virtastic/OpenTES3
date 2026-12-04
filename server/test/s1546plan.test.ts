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

test('s1546: stripDrift sees the top-middle strip only', { skip }, async () => {
  const { stripDrift } = await import(pathToFileURL(FILE).href) as { stripDrift: (a: Img, b: Img) => number };
  const W = 64, H = 32, ref = img(W, H, 100);
  assert.equal(stripDrift(img(W, H, 100), ref), 0);
  const below = img(W, H, 100); // the casters' half changes: not the strip
  for (let y = H >> 3; y < H; y++) for (let x = 0; x < W; x++) below.data.fill(200, (y * W + x) * 4, (y * W + x) * 4 + 3);
  assert.equal(stripDrift(below, ref), 0);
  assert.equal(stripDrift(img(W, H, 110), ref), 30, 'a sky shift of 10 per channel reads 30');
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
  srcMatch(src, /mask\[\(i % W\) < W \/ 2 \? 'A' : 'C'\]/, 'the left half is A');
});

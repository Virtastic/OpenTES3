// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1538: s1546 judges two copies of one cast effect fading side by side. Proof run f694ab05 failed
// it on its own guard ("the control strip moved 9.72 in soloA1"): every burst was compared with one
// plate taken before all four runs, and the sky in the control strip drifts with wall time. This pins,
// without a browser, that each run is judged against its own reference taken just before its press,
// and that stripDrift ignores a change outside the strip and reports one inside it.
import test from 'node:test';
import assert from 'node:assert/strict';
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
  assert.match(once, /runs\[name\] = \{ ref: refFile, frames: await shots \}/);
  const judge = src.slice(src.indexOf('const W = plate.width'));
  assert.doesNotMatch(judge, /d3\(img, plate/, 'no burst frame is compared with the plate');
  assert.match(judge, /stripDrift\(img, refs\[k\]\)/);
  assert.match(judge, /D\(img, refs\[run\], mask\[region\]\)/);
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

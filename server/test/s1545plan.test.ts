// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1538: s1545 judges each frame (solid, cham, invis, after) against its OWN plate, taken right
// after it with A snapped away, not one plate from before all four (the flaw s1546's proof run f694ab05
// showed: the sky drifts with wall time). Its control box is the lower-left quarter, never the sky.
// Pinned without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's1545-friend-fade-ab.mjs');
const skip = existsSync(FILE) && existsSync(join(ROOT, 'wasm-build', 'image-diff.mjs')) ? false : 'wasm-build/ is not in this build context';
type Img = { width: number; height: number; data: Buffer };
type Mask = { m: Uint8Array; size: number };
type Box = { x0: number; x1: number; y0: number; y1: number };
const FULL: Box = { x0: 0, x1: 1, y0: 0, y1: 1 };
const img = (w: number, h: number, v: number): Img => ({ width: w, height: h, data: Buffer.alloc(w * h * 4, v) });
const paint = (im: Img, y0: number, y1: number, x0: number, x1: number, v: number) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) im.data.fill(v, (y * im.width + x) * 4, (y * im.width + x) * 4 + 3);
};

test('s1545: every frame has its own plate, taken right after it', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  const frame = src.slice(src.indexOf('const frame = async'), src.indexOf("const solid = await frame('solid')"));
  assert.ok(frame.indexOf('shot(ctx, b, name)') >= 0 && frame.indexOf('shot(ctx, b, name)') < frame.indexOf('place(ctx, a, A_AWAY)'), 'the frame comes first');
  assert.ok(frame.indexOf('place(ctx, a, A_AWAY)') < frame.indexOf('-plate`)'), 'then A away, then the plate');
  for (const k of ['solid', 'cham', 'invis', 'after']) srcMatch(src, new RegExp(`const ${k} = await frame\\('${k}'\\)`));
  const judge = src.slice(src.indexOf("const after = await frame('after')"));
  srcMatch(judge, /opacity\(solid\.plate, solid\.img, f\.plate, f\.img, mask\)/);
  srcMatch(judge, /controlDrift\(v\.plate, v\.img\)/);
  srcNoMatch(src, /shot\(ctx, b, 'plate'\)/, 'no single shared plate');
});

test('s1545: controlDrift reads the lower-left quarter only (not the sky)', { skip }, async () => {
  const { controlDrift } = await import(pathToFileURL(FILE).href) as { controlDrift: (a: Img, b: Img) => number };
  const W = 64, H = 32, ref = img(W, H, 100);
  const sky = img(W, H, 100); paint(sky, 0, H >> 1, 0, W, 180); // the whole upper half drifts
  assert.equal(controlDrift(sky, ref), 0);
  const right = img(W, H, 100); paint(right, H >> 1, H, W >> 2, W, 180); // A and the rest of the street
  assert.equal(controlDrift(right, ref), 0);
  assert.equal(controlDrift(img(W, H, 110), ref), 30, 'a ground shift of 10 per channel reads 30');
});

test('s1545: opacity cancels a background drift that the frame and its own plate share', { skip }, async () => {
  const { opacity, maskOf } = await import(pathToFileURL(FILE).href) as {
    opacity: (sp: Img, solid: Img, xp: Img, x: Img, mask: Mask) => number; maskOf: (p: Img, s: Img, box?: Box) => Mask;
  };
  const W = 16, H = 16;
  const sp = img(W, H, 100), solid = img(W, H, 100); paint(solid, 4, 12, 6, 10, 200); // A: +100 over the body
  const mask = maskOf(sp, solid, FULL);
  assert.equal(mask.size, 32);
  // Later, the background behind A brightened by 30; A is half drawn over it. Its own plate sees the same sky.
  const xp = img(W, H, 130), x = img(W, H, 130); paint(x, 4, 12, 6, 10, 180);
  assert.equal(opacity(sp, solid, xp, x, mask), 0.5);
  // Judged against the old shared plate it reads 0.8: the drift counted as A.
  assert.equal(opacity(sp, solid, sp, x, mask), 0.8);
  // An invisible A over the drifted sky reads 0 against its own plate.
  assert.equal(opacity(sp, solid, xp, img(W, H, 130), mask), 0);
});

// f694ab05: the first-join tour covered the middle of B's frame (s1545: mask 0 and 26 px). Closed before any frame.
test('s1545: every client closes the first-join tour before the first frame', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  const tour = src.indexOf('.dismissTour()');
  const shot1 = src.indexOf("frame('solid')");
  assert.ok(tour > 0 && shot1 > tour, `dismissTour (${tour}) before the first frame (${shot1})`);
});

// Proof run 4af9ae17: `Player->Cast "<spell>" Player` only selects the spell on the player (OpCast), so
// no frame ever had an effect on A. A now drinks for real (the made spells are refused since finding 1690) and B's puppet must carry it.
test('s1545: A takes each effect for real and B\'s puppet carries it before the frame', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  srcNoMatch(src, /runLine\([^)]*Player->Cast/, 'Player->Cast on the player selects, never casts');
  const body = src.slice(src.indexOf("const solid = await frame('solid')"));
  for (const [cast, fr] of <[string, string][]>[["takes(ctx, a, 'chameleon'", "frame('cham')"], ["takes(ctx, a, 'invisibility'", "frame('invis')"]]) {
    const at = body.indexOf(cast), carry = body.indexOf('puppetCarries(ctx, b, idA, DRINKS.', at), f = body.indexOf(fr);
    assert.ok(at > 0 && carry > at && f > carry, `${cast}: cast, then the puppet check, then ${fr}`);
  }
  const dispel = body.indexOf("dispels(a, 'invisibility')"), zero = body.indexOf('puppetCarries(ctx, b, idA, 0', dispel);
  assert.ok(dispel > 0 && zero > dispel && body.indexOf("frame('after')") > zero, 'after: dispelled and seen gone first');
});

test('s1545: the mask is A\'s box only (tree tops and sky at the frame edge sway)', { skip }, async () => {
  const { maskOf } = await import(pathToFileURL(FILE).href) as { maskOf: (p: Img, s: Img, box?: Box) => Mask };
  const W = 20, H = 20, plate = img(W, H, 100), solid = img(W, H, 100);
  paint(solid, 0, 2, 0, W, 200); // the sky row at the top edge moved
  paint(solid, 12, 18, 9, 11, 200); // A, mid-frame, low
  assert.equal(maskOf(plate, solid).size, 12, 'only A');
  assert.equal(maskOf(plate, solid, FULL).size, 52);
});

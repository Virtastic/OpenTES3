// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2226 reads a shiver as brightness that turns again and again: an edge that wanders over a pixel once, somebody who walks past and noise are none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCEN_DIR } from './esmfacts';

const NAME = 's2226-shadow-edges-while-the-sun-moves.mjs', FILE = join(SCEN_DIR, NAME);
interface Img { width: number; height: number; data: Buffer }
interface Scen { shiver(i: Img[]): { share: number; n: number; map: Img }; reading(run: number, frozen: number | null): string; SHOTS: number; edgeWalk(i: Img[], o: { rows: number[]; x0: number; x1: number }): { rows: number[][]; step: number; back: number }; edgeSaid(e: { step: number; back: number }): string; serverRules: string }
const skip = !existsSync(FILE) ? 'wasm-build/ is not part of the server image' : false;

test('s2226: what shivers and what does not', { skip }, async () => {
  const s = await import(FILE) as Scen;
  // four pixels: an edge that jumps to and fro, an edge that goes over once, somebody who walks past, noise
  const series = Array.from({ length: s.SHOTS }, (_, k) => [k % 2 ? 60 : 120, k < 8 ? 120 : 60, k > 4 && k < 8 ? 60 : 120, 100 + (k % 2) * 6]);
  const got = s.shiver(series.map((l) => ({ width: 4, height: 1, data: Buffer.from(l.flatMap((v) => [v, v, v, 255])) })));
  assert.equal(got.share, 0.25);
  assert.deepEqual([0, 1, 2, 3].map((p) => got.map.data[p * 4]), [255, 0, 0, 0]);
  assert.match(s.reading(0.01, 0.0001), /^SHIVERS/);
  assert.match(s.reading(0.01, 0.009), /^does not/);
  assert.match(s.reading(0.0002, 0), /^does not/);
  assert.match(s.reading(0.01, null), /^SHIVERS.*NO CONTROL/);
  assert.match(s.reading(0.00004, null), /^does not.*NO CONTROL/);
  assert.match(s.serverRules, /scale = 30/);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2226 | ${NAME} |`));
});

test('s2226: the edge of the shadow, followed picture by picture', { skip }, async () => {
  const s = await import(FILE) as Scen, at = { rows: [1], x0: 0, x1: 60 };
  const walk = (xs: number[], dark = 40) => s.edgeWalk(xs.map((e) => ({ width: 60, height: 3, data: Buffer.from(Array.from({ length: 180 }, (_, i) => { const v = i % 60 < e ? 50 : dark; return [v, v, v, 255]; }).flat()) })), at);
  assert.deepEqual(walk([20, 21, 21, 22, 23]), { rows: [[20, 21, 21, 22, 23]], step: 10, back: 0 });
  assert.equal(walk([20, 24, 20, 25, 23]).back, 4);
  assert.equal(walk([40, 36, 39, 35]).back, 3, 'it may go to the left as well');
  // two rows: what only one of them does is measuring, what both do in the same picture is the fault
  const two = (a: number[], b: number[]) => s.edgeWalk(a.map((e, k) => ({ width: 60, height: 6, data: Buffer.from(Array.from({ length: 360 }, (_, i) => { const v = i % 60 < (i < 180 ? e : b[k]!) ? 50 : 40; return [v, v, v, 255]; }).flat()) })), { ...at, rows: [1, 4] });
  assert.equal(two([20, 24, 20, 25], [20, 21, 22, 23]).back, 0);
  assert.equal(two([20, 24, 20, 25], [20, 23, 20, 24]).back, 3);
  assert.match(s.edgeSaid(walk([20, 24, 20, 25, 23])), /^EDGE SHIVERS/);
  assert.match(s.edgeSaid(walk([20, 21, 20, 22])), /^EDGE does not shiver/);
  assert.match(s.edgeSaid(walk([20, 24, 20], 48)), /^EDGE NOT JUDGED/);
});

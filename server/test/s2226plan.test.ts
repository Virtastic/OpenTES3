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
interface Scen { shiver(i: Img[]): { share: number; n: number; map: Img }; reading(run: number, frozen: number | null): string; SHOTS: number; serverRules: string }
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

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-867: where s651 (wasm-build/mp-scenarios/_journey.mjs flankInCell) stands its two players
// beside the shore mudcrab. On 80f43aa0 the crab stood 30 u inside -2,-9 and A was put 400 u west
// of it, in -3,-9: A's actor probe lists A's own cell only, so every sample read "no crab" and
// the verdict said it had died while the peer had it at hp 3.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const LIB = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios', '_journey.mjs');
const skip = existsSync(LIB) ? false : 'wasm-build/ is not in this build context';

type P = { x: number; y: number };
type Flank = (at: P, near: number, far: number, margin?: number) => { near: P; far: P } | null;
const load = async () => (await import(pathToFileURL(LIB).href)) as { flankInCell: Flank; CELL_SIZE: number };
const cellOf = (p: P, size: number) => `${Math.floor(p.x / size)},${Math.floor(p.y / size)}`;
const CRAB_80F = { x: -16354, y: -68547 }; // the failing run's crab, 30 u inside -2,-9

test('OT3-867: the 80f43aa0 crab, 30 u from the -2/-3 line, gets both players inside -2,-9 (along y: neither x side fits)', { skip }, async () => {
  const { flankInCell, CELL_SIZE } = await load();
  const side = flankInCell(CRAB_80F, 100, 400);
  assert.ok(side);
  assert.equal(cellOf(side.far, CELL_SIZE), '-2,-9', `A at ${JSON.stringify(side.far)} is not in the crab's cell`);
  assert.equal(cellOf(side.near, CELL_SIZE), '-2,-9', `B at ${JSON.stringify(side.near)} is not in the crab's cell`);
  assert.deepEqual(side, { near: { x: CRAB_80F.x, y: CRAB_80F.y + 100 }, far: { x: CRAB_80F.x, y: CRAB_80F.y - 400 } });
});

test('OT3-867: a crab mid-cell keeps the original layout (B east 100 u, A west 400 u)', { skip }, async () => {
  const { flankInCell } = await load();
  const at = { x: -15444, y: -67351 }; // the passing retry's crab
  assert.deepEqual(flankInCell(at, 100, 400), { near: { x: -15344, y: at.y }, far: { x: -15844, y: at.y } });
});

test('OT3-867: too close to an x line for either side, the pair stands along y, opposite sides, in the cell', { skip }, async () => {
  const { flankInCell, CELL_SIZE } = await load();
  const at = { x: -8192 - 50, y: -68547 }; // 50 u inside -2 from its east line: 100 u east crosses it
  const side = flankInCell(at, 100, 400);
  assert.ok(side);
  for (const p of [side.near, side.far]) assert.equal(cellOf(p, CELL_SIZE), cellOf(at, CELL_SIZE));
  assert.equal(side.near.x, at.x);
  assert.equal(side.far.x, at.x);
  assert.equal(Math.abs(side.near.y - at.y), 100);
  assert.equal(Math.abs(side.far.y - at.y), 400);
  assert.ok(Math.sign(side.near.y - at.y) === -Math.sign(side.far.y - at.y), 'B and A on opposite sides of the crab');
});

test('OT3-867: in a corner no layout fits, and the helper says so rather than crossing a line', { skip }, async () => {
  const { flankInCell } = await load();
  assert.equal(flankInCell({ x: -8192 - 50, y: -65536 - 50 }, 100, 400), null);
});

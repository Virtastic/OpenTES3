// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-897: the fight seam's leash (wasm-build/mp-scenarios/_realfight.mjs leashed). s401 on
// 358f964e walked both players after a shore spawn of -3,-9 standing on Seyda Neen's west edge,
// 1150 u from the placed mudcrab that was biting B, because the probe row was the spawn.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const LIB = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios', '_realfight.mjs');
const skip = existsSync(LIB) ? false : 'wasm-build/ is not in this build context';

type Row = { x: number; y: number; z: number; dead?: boolean };
interface Lib { leashed: (get: () => Promise<Row | null>, home: { x: number; y: number }, leash: number) => () => Promise<Row | null> }
const load = async () => await import(pathToFileURL(LIB).href) as Lib;
const CRAB_AT = { x: -15218, y: -67712, z: 200 };

test('OT3-897: the 358f964e stray (1150 u from home) is no target; the placed crab, chasing a player, is', { skip }, async () => {
  const { leashed } = await load();
  const stray = { x: -16371, y: -68150, z: 0 };
  const placed = { x: -15218 + 300, y: -67712 + 200, z: 0 };
  assert.equal(await leashed(async () => stray, CRAB_AT, 900)(), null);
  assert.deepEqual(await leashed(async () => placed, CRAB_AT, 900)(), placed);
});

test('OT3-897: no row stays no row, and the leash reads the row anew on every call', { skip }, async () => {
  const { leashed } = await load();
  assert.equal(await leashed(async () => null, CRAB_AT, 900)(), null);
  let row: Row = { x: -16371, y: -68150, z: 0 };
  const get = leashed(async () => row, CRAB_AT, 900);
  assert.equal(await get(), null);
  row = { x: -15218, y: -67712, z: 10, dead: true };
  assert.deepEqual(await get(), row);
});

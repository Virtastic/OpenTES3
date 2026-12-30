// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2752: what s2752 compares, without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const FILE = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', 's2752-see-through-bodies.mjs');
const opts = existsSync(FILE) ? {} : { skip: 'wasm-build/ is not part of the server image' };
type Img = { width: number; height: number; data: Buffer };
const grey = (v: number): Img => ({ width: 64, height: 32, data: Buffer.alloc(64 * 32 * 4, v) });
const piece = (im: Img, x0: number, v: number): Img => {
  for (let y = 0; y < 16; y++) for (let x = x0; x < x0 + 16; x++) im.data.fill(v, (y * 64 + x) * 4, (y * 64 + x) * 4 + 3);
  return im;
};

test('s2752: the largest change is found, with its sign, and only where the picture stands still', opts, async () => {
  const { strayOf } = await import(FILE);
  assert.deepEqual(strayOf(grey(100), grey(100), grey(100)), { worst: 0, at: null, still: 1 });
  assert.deepEqual(strayOf(piece(grey(100), 32, 70), grey(100), grey(100)), { worst: -30, at: [32, 0], still: 1 });
  assert.deepEqual(strayOf(piece(grey(100), 16, 180), grey(100), piece(grey(100), 16, 140)), { worst: 0, at: null, still: 7 / 8 }, 'a cloud moved there');
});

test('s2752: A is in the picture, only the faintest is judged, and the rule changes between 50 and 60', opts, async () => {
  const m = await import(FILE);
  const at = m.standAt({ x: 0, y: 0, z: 0 }, { yaw: 80, aside: 10, ahead: 300 });
  assert.ok(Math.abs(at.x - 300) < 1e-6 && Math.abs(at.y) < 1e-6);
  type State = { name: string; alpha: number; judged?: boolean };
  assert.deepEqual(m.STATES.filter((s: State) => s.judged).map((s: State) => s.name), ['faint']);
  assert.deepEqual(m.STATES.map((s: State) => s.alpha), [1, 0.6, 0.5, 0.4, 0.05]);
  const air = m.SCENES.find((s: { up: number }) => s.up), spot = { x: 0, y: 0 };
  assert.deepEqual([110, 160, 230, 300].map((z) => m.inPlace({ x: 10, y: 10, z: 1000 + z }, spot, air, 1000)), [false, true, true, false], 'too high is as bad as too low');
  assert.equal(m.inPlace({ x: 60, y: 0, z: 1160 }, spot, air, 1000), false);
  for (const s of m.SCENES) { // A's middle is 64 units over its feet, B's eye 120; B sees 30 degrees up and down
    const up = Math.atan2(s.up + 64 - 120, s.ahead) * 180 / Math.PI;
    assert.ok(Math.abs(up + s.pitch) < 15, `${s.name}: ${up}`);
  }
});

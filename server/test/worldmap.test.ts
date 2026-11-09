// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderWorldMap } from '../src/core/worldmap';

test('the admin live map background: one 9x9 block per cell, bounds from the land records', () => {
  const land = new Int8Array(81).fill(50), sea = new Int8Array(81).fill(-50);
  const m = renderWorldMap(new Map([['0,0', land], ['2,1', sea]]))!;
  assert.deepEqual([m.x0, m.y0, m.x1, m.y1, m.px], [0, 0, 2, 1, 9]);
  assert.equal(m.png.toString('latin1', 1, 4), 'PNG');
  assert.equal(m.png.readUInt32BE(16), 27); // width: 3 cells
  assert.equal(m.png.readUInt32BE(20), 18); // height: 2 cells
  assert.equal(renderWorldMap(new Map()), undefined);
});

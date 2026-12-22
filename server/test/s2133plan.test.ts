// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 1304 and 1305: s2133 puts a wanted player between two guards' posts. Holds its places to the retail data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2133-two-guards-one-thief.mjs');

test('s2133: two posts are near the spot, and Arrille stands in his shop', { skip: !MW || !existsSync(FILE) }, async () => {
  const s = await import(FILE) as { GUARD: string; SPOT: { x: number; y: number; z: number }; SHOP: string; KEEPER: string; INSIDE: string; refIndex(id: string): number };
  const refs = (await morrowind()).refs;
  const near = refs.filter((r) => r.cell === '-2,-9' && r.id.toLowerCase() === s.GUARD)
    .filter((r) => Math.hypot(r.pos![0]! - s.SPOT.x, r.pos![1]! - s.SPOT.y) < 700);
  assert.equal(near.length, 2);
  assert.equal(refs.filter((r) => r.cell === s.SHOP && r.id.toLowerCase() === s.KEEPER).length, 1);
  assert.ok(s.INSIDE.includes(`"${s.SHOP}"`));
  assert.equal(s.refIndex('@0x101f7c1'), 0x01f7c1);
  assert.equal(s.refIndex('0x101f7c1'), 0x01f7c1);
});

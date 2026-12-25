// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 1304 and 1305: s2133 puts a wanted player between two guards' posts. Holds its places to the retail data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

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

test('s2133: a guard who waits beside the thief has come, one on his way has not', { skip: !existsSync(FILE) || !existsSync(join(ROOT, 'openmw')) }, async () => {
  const s = await import(FILE) as { COMES: RegExp; BESIDE: number; refIndex(id: string): number };
  const line = (at: number) => `[06:18:53.665 I] L0x101f7c7[scripts/mp/companion.lua]:\t[mp] Pursue on peer: imperial guard leader=Generated:0x10 at ${at}; dest 71569 away; pos=(-11166,-70692,241)`;
  const m = s.COMES.exec(line(136))!;
  assert.equal(s.refIndex(m[1]!), 128967);
  assert.ok(Number(m[2]) <= s.BESIDE);
  assert.ok(Number(s.COMES.exec(line(833))![2]) > s.BESIDE);
  const code = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'companion.lua'), 'utf8');
  assert.ok(code.includes('[mp] %s on peer: %s leader=%s at %s; dest '), 'the line is still printed');
});

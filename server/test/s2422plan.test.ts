// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2422 (OT3-1063, findings 2655 and 2656) without a browser: the room, the wreck and the open place in the retail files, how long a star flies, and how the simulator's lines are read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, dist, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

type P3 = { x: number; y: number; z: number };
type S2422 = {
  MARK: string; ARCHER: string; SPOT: P3; WRECK: string; SUNK: P3; NEAR: string; FAR: string; OPEN: P3; TOO_FAR: number; OFF: number; IN_THE_AIR_MS: number;
  metBy: (l: string[]) => string[]; idleBody: (l: string[]) => { x: number; y: number } | null;
};
const file = scenarioFile('s2422'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2422;
const src = (...p: string[]) => join(ROOT, 'openmw', ...p);

test('s2422: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2422'); });

test('s2422: the retail files: she stands in reach, below the sea and not too near; a fish is in the hold; the open place lies in Ald-ruhn', { skip }, async () => {
  const { db } = await retail(), s = await load(), [she, more] = placesOf(db, s.MARK);
  assert.ok(she?.pos && !more && she.cell === 'balmora, council club', `${s.MARK} in ${she?.cell}`);
  const d = Math.hypot(she.pos[0]! - s.SPOT.x, she.pos[1]! - s.SPOT.y);
  assert.ok(d > s.OFF + 40 && d < 400, `${d} from the archer`);
  assert.ok(s.SPOT.z + 130 < 0 && she.pos[2]! + 130 < 0, 'a bow is held lower than the sea');
  const fish = placesOf(db, 'slaughterfish_small').filter((p) => p.cell === s.WRECK.toLowerCase());
  assert.ok(fish.some((p) => p.pos && dist(p.pos, s.SUNK) < 60), 'free water, where a fish is placed');
  const cell = (n: number) => Math.floor(n / 8192);
  assert.equal(`${cell(s.OPEN.x)},${cell(s.OPEN.y)}`, s.FAR);
  const [nx, ny] = s.NEAR.split(',').map(Number) as [number, number];
  for (const cx of [nx, nx + 1]) for (const cy of [ny, ny + 1]) assert.ok(Math.hypot(cx * 8192 - s.OPEN.x, cy * 8192 - s.OPEN.y) > s.TOO_FAR + 20_000, 'from anywhere in the first cell the stars are too far');
});

test('s2422: a star thrown up like that is in the air at several looks of two seconds, and lands within the loaded cells', { skip: gone }, async () => {
  const s = await load(), up = Math.atan2(1_000, 90), G = 8.96 * 69.99 * 0.1;
  for (const v of [300, 1_000]) { // fThrownWeaponMinSpeed, fThrownWeaponMaxSpeed
    const t = 2 * v * Math.sin(up) / G, far = v * Math.cos(up) * t;
    assert.ok(t * 1_000 > s.IN_THE_AIR_MS + 2_000 && t < 60 && far < 8_192, `${v}: ${t.toFixed(1)} s, ${far.toFixed(0)} units`);
  }
});

test('s2422: the simulator\'s lines are read as it writes them', { skip: gone }, async () => {
  const s = await load();
  assert.deepEqual(s.metBy(['[1 I] [mp] avatar arrow hit: victim="Marasa Aren" actor=1 strength=1', '[mp] avatar arrow hit: victim=none actor=0 strength=0.5', 'other']), ['marasa aren', 'none']);
  assert.deepEqual(s.idleBody(['[mp] sim peer moved to -2,-9 to simulate it, standing at (-11000,-70000,300)', 'x']), { x: -11000, y: -70000 });
  assert.equal(s.idleBody(['x']), null);
  if (!existsSync(src('apps', 'openmw', 'mwmechanics', 'combat.cpp'))) return;
  srcMatch(readFileSync(src('apps', 'openmw', 'mwmechanics', 'combat.cpp'), 'utf8'), /\[mp\] avatar arrow hit: victim="[\s\S]{0,200}" actor="/);
  srcMatch(readFileSync(src('files', 'data', 'scripts', 'mp', 'global.lua'), 'utf8'), /\[mp\] sim peer moved to %s to simulate it, standing at \(%d,%d,%d\)/);
});

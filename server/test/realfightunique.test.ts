// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-905: s171's way out when the player's own cell holds no unique creature
// (wasm-build/mp-scenarios/_realfight.mjs uniqueElsewhere / besideInCell). f8a771dc's first try:
// -2,-7 rolled three scribs (net 29-31) and the probe never showed an n === 1 row in 120 s,
// while the relay streamed -2,-6 (two rats), -3,-7 (one scrib) and -1,-6 (a rat, a forager).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const LIB = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios', '_realfight.mjs');
const skip = existsSync(LIB) ? false : 'wasm-build/ is not in this build context';

type Pose = { t: number; x: number; y: number; z: number };
type Cand = { id: string; rec: string; cell: string; x: number; y: number; z: number; d: number };
interface Lib {
  uniqueElsewhere: (nets: Record<string, string>, last: Record<string, Pose>, me: { x: number; y: number }, o?: { now?: number; freshMs?: number }) => Cand[];
  besideInCell: (c: Cand, off?: number) => { x: number; y: number; z: number };
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;
const NOW = 1_000_000;
const ME = { x: -12500, y: -53100 }; // s171's SPOT, in -2,-7
const NETS: Record<string, string> = { 27: 'rat', 28: 'rat', 29: 'scrib', 30: 'scrib', 31: 'scrib', 32: 'scrib', 33: 'rat', 34: 'kwama forager', 2: 'slaughterfish' };
const at = (x: number, y: number, t = NOW - 100): Pose => ({ t, x, y, z: 300 });
const LAST: Record<string, Pose> = {
  n27: at(-12000, -45000), n28: at(-11000, -44000), // -2,-6: two rats
  n29: at(-12400, -53000), n30: at(-12600, -53300), n31: at(-12200, -52800), // -2,-7: three scribs
  n32: at(-20000, -53000), // -3,-7: one scrib
  n33: at(-4000, -45000), n34: at(-7900, -48000), // -1,-6: a rat and a kwama forager
  n2: at(-13000, -60000), // -2,-8: a lone slaughterfish (water: no land fight)
};

test('OT3-905: the f8a771dc roll: the lone rat and forager of -1,-6 first, the lone scrib last; no twin, no fish, nothing in the own cell', { skip }, async () => {
  const { uniqueElsewhere } = await load();
  const c = uniqueElsewhere(NETS, LAST, ME, { now: NOW });
  assert.deepEqual(c.map((x) => `${x.rec}@${x.cell}`), ['kwama forager@-1,-6', 'rat@-1,-6', 'scrib@-3,-7']);
  assert.equal(c[0]?.id, '34');
});

test('OT3-905: a stale pose (an actor the relay stopped streaming) is no candidate', { skip }, async () => {
  const { uniqueElsewhere } = await load();
  const last = { ...LAST, n34: at(-7900, -48000, NOW - 60_000) };
  assert.deepEqual(uniqueElsewhere(NETS, last, ME, { now: NOW }).map((x) => x.id), ['33', '32']);
  assert.deepEqual(uniqueElsewhere({}, LAST, ME, { now: NOW }), []);
});

test('OT3-905: the stand-by spot stays in the creature\'s cell even at its edge', { skip }, async () => {
  const { uniqueElsewhere, besideInCell } = await load();
  const c = uniqueElsewhere(NETS, LAST, ME, { now: NOW })[0]!; // the forager, 292 u inside -1,-6's west edge
  const p = besideInCell(c);
  assert.equal(`${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`, '-1,-6');
  assert.ok(Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - 200) < 1.5);
  assert.equal(p.z, 316);
});

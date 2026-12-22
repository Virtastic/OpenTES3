// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1611 (finding 145): s1563 walks an escort across Balmora's Odai bridge and up the west bank's
// stairs to prove the cliff guard's cut-leg hold (mLegCut) never strands a walker on a real road.
// This pins, without a browser, its shape and its stall detector.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1563-escort-crosses-balmora-bridge-and-stairs.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';

type Pt = { t: number; x: number; y: number; z: number };
type Mod = { stall: (t: Pt[], d?: { x: number; y: number; z: number }) => Pt | null; DEST: { x: number; y: number; z: number }; CELL: string; WEST_X: number; EAST_X: number };

test('s1563: one scenario of that id, Balmora, a route over the Odai, in JOURNEY.md', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1563-/.test(f)), ['s1563-escort-crosses-balmora-bridge-and-stairs.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /escort:\$\{rec\}:\$\{DEST\.x\},\$\{DEST\.y\},\$\{DEST\.z\}/);
  srcMatch(s, /e\.follow === null/);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1563 \| s1563-escort-crosses-balmora-bridge-and-stairs\.mjs \|/m);
  const m = await import(FILE) as Mod;
  assert.equal(m.CELL, '-3,-2');
  // The Odai bridges (y -12960, x -19680..-18912) lie between the two bank thresholds.
  assert.ok(m.EAST_X > -18912 && m.WEST_X < -19680 + 64);
  assert.ok(m.DEST.x < m.WEST_X && m.DEST.z > 400);
});

test('s1563: the stall detector flags a walker held 30 s at an edge, not one walking or arrived', { skip }, async () => {
  const { stall, DEST } = await import(FILE) as Mod;
  const walk = Array.from({ length: 40 }, (_, i) => ({ t: i * 2000, x: -18000 - i * 100, y: -12960, z: 20 }));
  assert.equal(stall(walk), null);
  const held = [...walk.slice(0, 10), ...Array.from({ length: 20 }, (_, i) => ({ t: 20_000 + i * 2000, x: -18900 + (i % 2) * 10, y: -12960, z: 20 }))];
  const st = stall(held);
  assert.ok(st && st.t - 20_000 >= 30_000 - 2000, JSON.stringify(st));
  const arrived = Array.from({ length: 30 }, (_, i) => ({ t: i * 2000, x: DEST.x + 50, y: DEST.y, z: DEST.z }));
  assert.equal(stall(arrived), null);
});

type Stand = { x: number; y: number; z: number } | null;
type Mod2 = { nextStand: (t: Pt[], s: { x: number; y: number; z: number }) => Stand; pickGuide: (a: Record<string, any>, b: Record<string, any>, f: Set<string>) => string | undefined; REACH_U: number };

test('s1563 (proof 16cdd7c5): A rejoins a guide that holds out of its reach, and keeps the old step rule', { skip }, async () => {
  const { nextStand, REACH_U } = await import(FILE) as unknown as Mod2;
  // The proof's deadlock: A at the pre-dialogue spot, the guide 510 u on and still, AiEscort waiting.
  const held = Array.from({ length: 5 }, (_, i) => ({ t: i * 2000, x: -18686, y: -13476, z: 183 }));
  const n = nextStand(held, { x: -18583, y: -12965, z: 191 });
  assert.ok(n && Math.hypot(n.x - -18686, n.y - -13476) <= REACH_U, JSON.stringify(n));
  // In reach and the guide still: stay.
  assert.equal(nextStand(held, { x: -18686 + 100, y: -13476, z: 191 }), null);
  // Walking on: the guide's previous sample.
  const walk = [{ t: 0, x: -18900, y: -12960, z: 20 }, { t: 2000, x: -19100, y: -12960, z: 20 }];
  assert.deepEqual(nextStand(walk, { x: -18600, y: -12960, z: 28 }), { x: -18900, y: -12960, z: 28 });
});

test('s1563 (proof 16cdd7c5): the named east-bank guide is asked first, quest NPCs and the west bank never', { skip }, async () => {
  const { pickGuide } = await import(FILE) as unknown as Mod2;
  const at = (x: number) => ({ x, y: -13000, z: 183, dead: false });
  const pa = { 'a citizen': at(-18000), 'dralosa athren': at(-18600), player: at(-18000) };
  assert.equal(pickGuide(pa, pa, new Set()), 'dralosa athren');
  assert.equal(pickGuide(pa, pa, new Set(['dralosa athren'])), 'a citizen');
  assert.equal(pickGuide({ 'dralosa athren': at(-20000) }, { 'dralosa athren': at(-20000) }, new Set()), undefined);
});

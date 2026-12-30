// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1693: s1611's shape and its strike matcher. Two clients in one thunderstorm must say the same strikes
// (step, distance, moment); no strike line at all = no shared lightning in the build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1611-shared-lightning.mjs');
const skip = existsSync(DIR) ? false : 'wasm-build/ is not in this build context';
type S = { bucket: number; dist: number; wall: number; region: string };
type Mod = {
  THUNDERSTORM: number;
  strikesOf: (l: string[]) => S[];
  matchStrikes: (a: S[], b: S[]) => { overlap: [number, number] | null; missing: { side: string; strike: S }[]; regions: boolean };
  rateOk: (n: number, s: number) => boolean;
};

test('s1611: one scenario of that id; storm forced, guard, match, rate', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1611-/.test(f)), ['s1611-shared-lightning.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /no shared lightning in this build/);
  const run = s.slice(s.indexOf('export default async function run'));
  const at = (x: string) => run.indexOf(x);
  const order = [at('seydaPair('), at('forceWeather('), at('no shared lightning in this build'), at('matchStrikes('), at('rateOk(')];
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1]!)), `out of order: ${order}`);
});

test('s1611: the strike line the engine says, and the matcher', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as Mod;
  assert.equal(m.THUNDERSTORM, 5);
  const p = m.strikesOf(['x', '[sky] strike step=100 dist=2 wall=5000 region="Bitter Coast Region"', 'Info: [sky] strike step=140 dist=0 wall=15000 region="Bitter Coast Region"\n']);
  assert.deepEqual(p.map((s) => [s.bucket, s.dist, s.wall, s.region]), [[100, 2, 5000, '"Bitter Coast Region"'], [140, 0, 15000, '"Bitter Coast Region"']]);
  const at = (bucket: number, dist: number, late = 0) => ({ bucket, dist, wall: bucket * 250 + late, region: 'r' });
  const A = [at(100, 2), at(140, 0), at(200, 1)], B = [at(100, 2, 90), at(140, 0, 300), at(200, 1, 20)];
  assert.equal(m.matchStrikes(A, B).missing.length, 0);
  // Another step, another distance, a second too late, or a strike only one side saw: not the same lightning.
  assert.equal(m.matchStrikes(A, [B[0]!, at(141, 0), B[2]!]).missing.length, 2);
  assert.equal(m.matchStrikes(A, [B[0]!, at(140, 3), B[2]!]).missing.length, 2);
  assert.equal(m.matchStrikes(A, [B[0]!, at(140, 0, 2400), B[2]!]).missing.length, 2);
  assert.equal(m.matchStrikes(A, [B[0]!, B[2]!]).missing.length, 1);
  assert.equal(m.matchStrikes(A, B.map((s) => ({ ...s, region: '8' }))).regions, false);
  assert.ok(m.rateOk(4, 60) && !m.rateOk(0, 60) && !m.rateOk(30, 60));
});

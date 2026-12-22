// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1693 (OT3-1065 SW1): s1611's shape and its strike matcher. Two clients in one thunderstorm
// must log the same strikes (bucket +/-1, same distance); no strike line at all = SW1 not in the build.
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
type S = { bucket: number; dist: number; region: string };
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
  srcMatch(s, /SW1 not in this build/);
  const run = s.slice(s.indexOf('export default async function run'));
  const at = (x: string) => run.indexOf(x);
  const order = [at('seydaPair('), at('weather:${THUNDERSTORM}'), at('SW1 not in this build'), at('matchStrikes('), at('rateOk(')];
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1]!)), `out of order: ${order}`);
});

test('s1611: the strike line the SW1 diff logs, and the matcher', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as Mod;
  assert.equal(m.THUNDERSTORM, 5);
  const p = m.strikesOf(['x', '[sky] sw1 strike bucket=100 dist=2 region=7', 'Info: [sky] sw1 strike bucket=140 dist=0 region=7']);
  assert.deepEqual(p.map((s) => [s.bucket, s.dist]), [[100, 2], [140, 0]]);
  const A = [{ bucket: 100, dist: 2, region: '7' }, { bucket: 140, dist: 0, region: '7' }, { bucket: 200, dist: 1, region: '7' }];
  const B = [{ bucket: 101, dist: 2, region: '7' }, { bucket: 140, dist: 0, region: '7' }, { bucket: 200, dist: 1, region: '7' }];
  assert.equal(m.matchStrikes(A, B).missing.length, 0);
  // two bucket off, or another distance, or a strike only one side saw: unmatched
  assert.equal(m.matchStrikes(A, [B[0]!, { ...B[1]!, bucket: 142 }, B[2]!]).missing.length, 2);
  assert.equal(m.matchStrikes(A, [B[0]!, { ...B[1]!, dist: 3 }, B[2]!]).missing.length, 2);
  assert.equal(m.matchStrikes(A, [B[0]!, B[2]!]).missing.length, 1);
  // pre-SW1: each client its own prng, different strikes
  assert.ok(m.matchStrikes(A, [{ bucket: 110, dist: 3, region: '7' }, { bucket: 170, dist: 1, region: '7' }, { bucket: 205, dist: 0, region: '7' }]).missing.length > 0);
  assert.equal(m.matchStrikes(A, B.map((s) => ({ ...s, region: '8' }))).regions, false);
  assert.ok(m.rateOk(4, 60) && !m.rateOk(0, 60) && !m.rateOk(30, 60));
});

test('s1611: the strike line matches what sw1-lightning.diff logs (when the diff is on this box)', async (t) => {
  const diff = join(process.env.HOME ?? '', 'opentes3-work', 'gfx-diffs-combined', 'sw1-lightning.diff');
  if (skip || !existsSync(diff)) return t.skip('no sw1-lightning.diff here');
  srcMatch(readFileSync(diff, 'utf8'), /"\[sky\] sw1 strike bucket=" << thunderBucket << " dist=" << dist/);
});

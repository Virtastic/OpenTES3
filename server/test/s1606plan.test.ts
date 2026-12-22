// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1694 (finding 198): s1606's shape and its backward-step detector. A 40-day jail term goes
// out as two time requests; the calendar sampled every 200 ms must never go back between answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1606-jail-split-term-calendar.mjs');
const skip = existsSync(DIR) ? false : 'wasm-build/ is not in this build context';
type T = { abs: number; day: number; month: number; year: number; at: number };
type Mod = { BOUNTY: number; DAYS: number; SAMPLE_MS: number; backSteps: (s: T[]) => { from: T; to: T }[] };

test('s1606: one scenario of that id; jail path, sampler, checks in order', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1606-/.test(f)), ['s1606-jail-split-term-calendar.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /retail: true/);
  const run = s.slice(s.indexOf('export default async function run'));
  const at = (x: string) => run.indexOf(x);
  const order = [at('bounty:${BOUNTY}'), at('const sampler'), at('dlg:${GUARD}'), at("cmd('jail')"), at('sampling = false'), at('backSteps(samples)'), at('req1 - req0 < 2'), at('luaErrors()')];
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1]!)), `out of order: ${order}`);
});

test('s1606: the term is over the 720 h cap (two parts), sampled every 200 ms', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as Mod;
  assert.ok(m.DAYS * 24 > 720 && m.DAYS * 24 <= 1440, `${m.DAYS} days`);
  assert.equal(m.BOUNTY, m.DAYS * 100);
  assert.equal(m.SAMPLE_MS, 200);
  const world = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'world.lua'), 'utf8');
  srcMatch(world, /local MAX_REQUEST_HOURS = 30 \* 24/);
});

test('s1606: backSteps flags the finding-198 snap and passes a clean term', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as Mod;
  const s = (abs: number, month: number, day: number, at: number): T => ({ abs, month, day, year: 427, at });
  const clean = [s(100, 7, 16, 0), s(100.01, 7, 16, 200), s(1060, 8, 25, 400), s(1060, 8, 25, 600)];
  assert.equal(m.backSteps(clean).length, 0);
  // finding 198: day 25 -> 15 after the first answer, then forward again
  const snap = [s(100, 7, 16, 0), s(1060, 8, 25, 200), s(820, 8, 15, 400), s(1060, 8, 25, 600)];
  const b = m.backSteps(snap);
  assert.equal(b.length, 1);
  assert.equal(b[0]!.to.day, 15);
  // finding 199's slew: same day, hours walking back
  assert.equal(m.backSteps([s(1060, 8, 25, 0), s(1058, 8, 25, 200)]).length, 1);
  // the mirror's rounding is not a step back
  assert.equal(m.backSteps([s(1060.02, 8, 25, 0), s(1060, 8, 25, 200)]).length, 0);
});

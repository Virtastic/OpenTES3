// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1923, OT3-1968 (findings 680, 682): s1931's shape, and that the server says the lines it waits for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const NAME = 's1931-three-friends-leader-leaves-the-fight.mjs';
const skip = existsSync(join(DIR, NAME)) ? false : 'wasm-build/ is not in this build context';

test('s1931: own kill, party, the friend strikes, the leader leaves, the kill; JOURNEY.md row', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1931-/.test(f)), [NAME]);
  const s = readFileSync(join(DIR, NAME), 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  const run = s.slice(s.indexOf('export default async function run'));
  const at = ['killUntil(ctx, a, past', 'partyUp(', 'hitUntil(ctx, b, X', 'scriptMove(ctx, a', 'killUntil(ctx, b, X'].map((k) => run.indexOf(k));
  assert.ok(at.every((n, i) => n > (at[i - 1] ?? 0)), `in order: ${at.join(',')}`);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /\| s1931 \|/);
});

test('s1931: every phase line it reads is one the server logs', { skip }, () => {
  const s = readFileSync(join(DIR, NAME), 'utf8');
  const fork = readFileSync(join(process.cwd(), 'src', 'phase', 'fork.ts'), 'utf8');
  const names = new Set([...s.matchAll(/'(phase\.\w+)'/g)].map((m) => m[1]!));
  assert.ok(names.size >= 4, [...names].join(','));
  for (const n of names) assert.ok(fork.includes(`'${n}'`), n);
});

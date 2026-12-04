// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// srcMatch/srcNoMatch fail small: a miss against a huge source names the first mismatch, never the whole input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';

const big = 'x\n'.repeat(200_000) + 'void f()\n{\n    mLegCut = true;\n}\n' + 'y\n'.repeat(200_000);

test('srcMatch passes on a match and fails small on a miss, at the first mismatch', () => {
  srcMatch(big, /mLegCut = true;/);
  let msg = '';
  try { srcMatch(big, /void f\(\)\s*\{\s*mLegCut = false;/, 'reset forgets'); } catch (e) { msg = (e as Error).message; }
  assert.ok(msg.startsWith('reset forgets'), msg.slice(0, 300));
  assert.ok(msg.length < 1000, `message is ${msg.length} chars`);
  assert.ok(msg.includes('line 200003'), msg);
  assert.ok(msg.includes('false'), msg);
});

test('srcNoMatch fails small and names the line of the forbidden match', () => {
  srcNoMatch(big, /mLegCut = false/);
  let msg = '';
  try { srcNoMatch(big, /mLegCut = true/); } catch (e) { msg = (e as Error).message; }
  assert.ok(msg.length < 1000 && msg.includes('line 200003'), msg.slice(0, 300));
});

test('a non-string input fails instead of matching its String()', () => {
  assert.throws(() => srcMatch(undefined, /undefined/));
});

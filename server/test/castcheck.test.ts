// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Casting plausibility, observe only (core/castcheck.ts): a cast with no magicka spent near it,
// and a cast rate no animation allows, are counted; nothing is ever refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { castCheck, UNPAID_WINDOW_MS, RATE_MAX } from '../src/core/castcheck';
import { metrics } from '../src/metrics';
import type { Player } from '../src/core/players';

const count = (kind: string): number => metrics.castCheck.get({ kind }) ?? 0;
const mk = (): Player => ({ id: 1, name: 'Mage' }) as unknown as Player;

test('a cast with a spend beside it is paid; one without is counted unpaid; a power is never judged', () => {
  castCheck.mode = 'observe';
  castCheck.isPower = (id) => id === 'ancestor guardian';
  const p = mk();
  const [paid0, unpaid0] = [count('paid'), count('unpaid')];
  castCheck.noteCast(p, 'Fireball', 1_000);
  castCheck.noteSpend(p, 1_400); // the claim arrives after the cast
  castCheck.noteSpend(p, 4_000); // spend before the second cast
  castCheck.noteCast(p, 'Fireball', 5_000);
  castCheck.noteCast(p, 'Ancestor Guardian', 20_000);
  castCheck.noteCast(p, 'Fireball', 30_000); // free
  castCheck.sweep(p, 30_000 + UNPAID_WINDOW_MS + 1);
  assert.equal(count('paid') - paid0, 2);
  assert.equal(count('unpaid') - unpaid0, 1);
});

test('more casts than any animation allows inside the window are counted once per window', () => {
  castCheck.mode = 'observe';
  const p = mk();
  const rate0 = count('rate');
  for (let i = 0; i <= RATE_MAX + 5; i++) { castCheck.noteCast(p, 'Spark', 100_000 + i * 100); castCheck.noteSpend(p, 100_000 + i * 100); }
  assert.equal(count('rate') - rate0, 1);
});

test('off tracks nothing', () => {
  castCheck.mode = 'off';
  const p = mk();
  const u0 = count('unpaid');
  castCheck.noteCast(p, 'Fireball', 1);
  castCheck.sweep(p, 1e9);
  assert.equal(count('unpaid'), u0);
  castCheck.mode = 'observe';
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 270: a bought pet (Rerlas Mon's pack rat, MS_BadPets) is a private script
// spawn; it must not be swept 15 minutes later or at its owner's logout while it follows them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { privateSpawnSweep } from '../src/core/worldstate.js';
import { srcMatch } from './srcassert.js';

const TTL = 15 * 60_000;
const spawn = { charId: 'a', at: 0 };

test('finding 270: a private spawn following its owner outlives the TTL and the logout', () => {
  assert.equal(privateSpawnSweep(spawn, undefined, new Set(['a']), TTL + 1, TTL, 'a'), undefined);
  assert.equal(privateSpawnSweep(spawn, 'a', new Set(), TTL + 1, TTL, 'a'), undefined);
});

test('finding 270: any other private spawn is swept as before', () => {
  assert.equal(privateSpawnSweep(spawn, undefined, new Set(['a']), TTL + 1, TTL, undefined), 'timeout');
  assert.equal(privateSpawnSweep(spawn, undefined, new Set(['a']), TTL - 1, TTL, undefined), undefined);
  assert.equal(privateSpawnSweep(spawn, 'a', new Set(['a']), 1, TTL, undefined), 'owner_left');
  assert.equal(privateSpawnSweep(spawn, undefined, new Set(), 1, TTL, undefined), 'owner_left');
  // following SOMEONE ELSE (a friend's claim) keeps no exemption
  assert.equal(privateSpawnSweep(spawn, undefined, new Set(['a']), TTL + 1, TTL, 'b'), 'timeout');
});

test('finding 270 wired: the sweep reads the follow claim, and expireFollows keeps an own pet', () => {
  const src = readFileSync(new URL('../src/core/worldstate.ts', import.meta.url), 'utf8');
  srcMatch(src, /privateSpawnSweep\(s, gone, online, now, WorldState\.PRIVATE_SPAWN_TTL_MS, this\.followedBy\.get\(key\)\?\.charId\)/);
  srcMatch(src, /if \(this\.privateSpawns\.get\(key\)\?\.charId === f\.charId\) continue;/);
});

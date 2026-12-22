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
  // Finding 704: a party follower's spawn goes when both the leader and the follower have
  const theirs = { charId: 'a', at: 0, by: 'b' };
  assert.equal(privateSpawnSweep(theirs, 'a', new Set(['b']), 1, TTL, undefined), undefined);
  assert.equal(privateSpawnSweep(theirs, 'b', new Set(['a']), 1, TTL, undefined), undefined);
  assert.equal(privateSpawnSweep(theirs, 'b', new Set(['b']), 1, TTL, undefined), 'owner_left');
  assert.equal(privateSpawnSweep(theirs, 'b', new Set(), TTL + 1, TTL, 'b'), undefined, 'their pet waits for them');
  // following SOMEONE ELSE (a friend's claim) keeps no exemption
  assert.equal(privateSpawnSweep(spawn, undefined, new Set(['a']), TTL + 1, TTL, 'b'), 'timeout');
});

test('finding 270 wired: the sweep reads the follow claim, and expireFollows keeps an own pet', () => {
  const src = readFileSync(new URL('../src/core/worldstate.ts', import.meta.url), 'utf8');
  srcMatch(src, /privateSpawnSweep\(s, gone, online, now, WorldState\.PRIVATE_SPAWN_TTL_MS, this\.followedBy\.get\(key\)\?\.charId, /);
  srcMatch(src, /if \(this\.privateSpawnAsker\(key\) === f\.charId\) continue;/);
});

// Finding 271: the follow claim finding 270 reads was never filed. The buyer's client reports its
// puppet's record follow (AIFollow player), but the conversation was with Rerlas Mon, not the pet,
// so followClaim refused it as "follow claim without the conversation".
test('finding 271: only the owner may claim its own private spawn without a conversation', async () => {
  const { ownPrivateSpawnClaim } = await import('../src/core/worldstate.js');
  assert.equal(ownPrivateSpawnClaim({ charId: 'a' }, 'a'), true);
  assert.equal(ownPrivateSpawnClaim({ charId: 'a' }, 'b'), false);
  assert.equal(ownPrivateSpawnClaim(undefined, 'a'), false);
  // Finding 704: bought by a party follower, it stands in the leader's world and is the buyer's.
  assert.equal(ownPrivateSpawnClaim({ charId: 'a', by: 'b' }, 'b'), true);
  assert.equal(ownPrivateSpawnClaim({ charId: 'a', by: 'b' }, 'a'), false);
});

test('finding 271 wired: followClaim admits the owner\'s claim and never forks its pet', () => {
  const src = readFileSync(new URL('../src/core/worldstate.ts', import.meta.url), 'utf8');
  srcMatch(src, /const ownPet = ownPrivateSpawnClaim\(this\.privateSpawns\.get\(ref\.key\), player\.charId\);/);
  srcMatch(src, /if \(follow !== undefined && !ownPet && !this\.talkingTo\?\.\(ref\.key, player\.id\)/);
  srcMatch(src, /if \(!owner && !ownPet && this\.onEscortOrder\) \{/);
});

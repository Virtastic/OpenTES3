// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 292: a walker on the sim peer wedged on an actor standing in its road.
// Proof 13b (s1570 try 1): vilamon, on AiTravel along Ebonheart's causeway, stood 50 s at
// 11723,-100713, 63 u from the Imperial Templar who stands on that causeway (Morrowind.esm 1,-13,
// "imperial templar_ebon" at 11662,-100693), with no cliff line: pressed between the guard and the
// parapet. The peer ran with the engine default `NPCs avoid collisions = false`, so a walker only had
// ObstacleCheck's blind side-steps, and an actor standing still (a guard, a friend's avatar parked
// on a bridge) was an obstacle for as long as it stood there. The peer now steers walkers round the
// actors ahead (Actors::predictAndAvoidCollisions), and never steers an avatar or a puppet: their
// motion is a player's input or another holder's, never the peer's AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildPeerSettings } from '../src/core/gamedata';
import { srcMatch } from './srcassert';

const ACTORS = fileURLToPath(new URL('../../openmw/apps/openmw/mwmechanics/actors.cpp', import.meta.url));

test('finding 292: the peer turns on NPC collision avoidance and give-way', () => {
  const s = buildPeerSettings();
  const game = s.slice(s.indexOf('[Game]'));
  assert.ok(s.includes('[Game]'), 'peer settings carry a [Game] section');
  srcMatch(game, /^NPCs avoid collisions = true$/m);
  srcMatch(game, /^NPCs give way = true$/m);
});

test('finding 292: collision avoidance never steers an avatar or a puppet', { skip: !existsSync(ACTORS) }, () => {
  const src = readFileSync(ACTORS, 'utf8');
  const at = src.indexOf('void Actors::predictAndAvoidCollisions');
  assert.ok(at > 0, 'predictAndAvoidCollisions present');
  const body = src.slice(at, at + 6000);
  srcMatch(body, /if \(ptr == player\)\s*continue;[\s\S]{0,900}MWMP::isAvatar\(ptr\.getCellRef\(\)\.getRefNum\(\)\)\s*\|\|\s*MWMP::isPuppet\(ptr\.getCellRef\(\)\.getRefNum\(\)\)\)\s*continue;/);
});

const HARNESS = fileURLToPath(new URL('../../wasm-build/mp-harness.mjs', import.meta.url));
test('finding 292: the harness peer mirrors it', { skip: !existsSync(HARNESS) }, () => {
  const src = readFileSync(HARNESS, 'utf8');
  srcMatch(src, /'\[Game\]' \+ NL \+ 'NPCs avoid collisions = true' \+ NL \+ 'NPCs give way = true'/);
});

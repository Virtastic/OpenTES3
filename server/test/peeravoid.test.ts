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

test('OT3-2570: the peer never eases between movements: the arrow that hits leaves from its drawn hand', () => {
  const s = buildPeerSettings();
  srcMatch(s.slice(s.indexOf('[Game]')), /^smooth animation transitions = false$/m);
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

// OT3-1063 finding 293: the peer holds every active phase side by side (OT3-207), and a variant copy
// of a forked NPC (OT3-562) stands where its original stands. With avoidance on, a walker steered
// round actors its phase cannot see: a phase twin walking beside it, another phase's avatar, another
// phase's guard -- swerving round nothing on its own players' screens (and two twins on one road
// pushed each other off it). Physics already lets them pass (phasefilter.hpp); the steering must too.
test('finding 293: a walker steers only round actors of its own phase and room', { skip: !existsSync(ACTORS) }, () => {
  const src = readFileSync(ACTORS, 'utf8');
  const at = src.indexOf('const auto considerOther = [&](const CacheEntry& otherCached)');
  assert.ok(at > 0, 'considerOther present');
  const body = src.slice(at, at + 2500);
  const lim = body.indexOf('const float dh');
  srcMatch(body.slice(0, lim), /if \(!MWMP::phasesMeet\(ptr\.getCellRef\(\)\.getRefNum\(\), otherPtr\.getCellRef\(\)\.getRefNum\(\)\)\s*\|\|\s*!MWMP::roomsMeet\(ptr, otherPtr\)\)\s*return;/);
});

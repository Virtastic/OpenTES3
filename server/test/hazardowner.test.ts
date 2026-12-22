// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 701: A HAZARD HURTS A PLAYER WHERE THEIR OWN SCREEN SHOWS THEM IN IT. The sim peer ran
// HurtStandingActor / HurtCollidingActor for everybody by its own copy of the room: the Clockwork City's
// crushers swing on each engine's own clock there (4 s, out of step with the player's screen), and the
// bridge a lever lowers over the Dome of Udok's oil is only on the puller's client. Now each client
// judges its own player and claims the loss as it does a fall; the peer judges everybody else.
// The rule is openmw/mwmp/hazard.hpp; the scripts run on both sides (scan-quests.mjs, why `hazard`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';

const APPS = fileURLToPath(new URL('../../openmw/apps', import.meta.url));
const HPP = join(APPS, 'openmw/mwmp/hazard.hpp');
const WORLD = join(APPS, 'openmw/mwworld/worldimp.cpp');
const skipEngine = existsSync(WORLD) ? false : 'engine sources absent (server-only copy)';
const MW = process.env.OMW_MWDATA ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url));
const skipRetail = existsSync(join(MW, 'Tribunal.esm')) ? false : 'retail data absent';
const TOOL = fileURLToPath(new URL('../tools/scan-quests.mjs', import.meta.url));

test('finding 701: the rule, compiled', { skip: skipEngine || (spawnSync('g++', ['--version']).status === 0 ? false : 'no g++') }, () => {
  const dir = tmpDir('hazard-');
  writeFileSync(join(dir, 't.cpp'), `#include "${HPP}"
#include <cstdio>
using namespace MWMP;
const char* n(HazardPays p) { return p == HazardPays::Here ? "here" : p == HazardPays::Claim ? "claim" : "no"; }
int main() {
  // placedAvatar, client, self, peerRules, puppet
  std::printf("single player: %s\\n", n(hazardPays(false, false, true, false, false)));
  std::printf("peer, a placed avatar: %s\\n", n(hazardPays(true, false, false, false, false)));
  std::printf("peer, a creature: %s\\n", n(hazardPays(false, false, false, false, false)));
  std::printf("client, its player: %s\\n", n(hazardPays(false, true, true, true, false)));
  std::printf("client, a friend or a creature: %s\\n", n(hazardPays(false, true, false, true, true)));
  std::printf("client, an actor not marked yet: %s\\n", n(hazardPays(false, true, false, true, false)));
  std::printf("client alone, its player: %s\\n", n(hazardPays(false, true, true, false, false)));
}`);
  execFileSync('g++', ['-std=c++20', '-o', join(dir, 't'), join(dir, 't.cpp')]);
  assert.deepEqual(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split('\n'), [
    'single player: here',
    'peer, a placed avatar: no',
    'peer, a creature: here',
    'client, its player: claim',
    'client, a friend or a creature: no',
    'client, an actor not marked yet: no',
    'client alone, its player: here',
  ]);
});

test('finding 701: both hurting commands go by the rule, and our own loss is claimed as a fall is', { skip: skipEngine }, () => {
  const w = readFileSync(WORLD, 'utf8');
  // A script only the peer runs (an old table, a mod's) keeps hurting the players there.
  srcMatch(w, /placedAvatar = MWMP::isSimPeer\(\) && MWMP::avatarsPlaced\(\) && MWMP::isAvatar\(ref\)\s*&& !MWMP::worldScriptRunning\(\);/);
  srcMatch(w, /HazardPays::Claim && loss > 0\.f\)[^;]*?MWMP::recordFall\(/s);
  srcMatch(w, /void World::hurtStandingActors\([^)]*\)\s*\{[^}]*getActorsStandingOn\(object, actors\);\s*hurtActors\(/);
  srcMatch(w, /void World::hurtCollidingActors\([^)]*\)\s*\{[^}]*getActorsCollidingWith\(object, actors\);\s*hurtActors\(/);
});

test('finding 701 on retail: lava, the hot oil and the crushers run on both sides', { skip: skipRetail }, () => {
  const out = tmpDir('hazard-tables-');
  execFileSync('node', [TOOL, '--out-dir', out, ...['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW, f))], { stdio: 'ignore', maxBuffer: 1 << 26 });
  const classes = JSON.parse(readFileSync(join(out, 'script-classes.json'), 'utf8')) as Record<string, { run: string; why: string[] }>;
  for (const id of ['lava', 'sothahotoil', 'collide_damage_kill', 'collide_damage_100']) {
    assert.deepEqual([classes[id]?.run, classes[id]?.why], ['both', ['hazard']], id);
  }
});

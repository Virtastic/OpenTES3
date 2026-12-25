// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 613: a script's "distance to the player" on the sim peer looks at the players' bodies,
// not at every actor of every held cell. mwmechanics/avatarindex.hpp is compiled with the host c++
// and its driver (mwmp/test/avatarindex_test.cpp: 200,000 random changes, the index against the
// walk it replaces), and the engine is pinned to tell it about every change.
// Skips when openmw/ is absent (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const ACTORS = join(APP, 'mwmechanics', 'actors.cpp');
const DRIVER = join(APP, 'mwmp', 'test', 'avatarindex_test.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const src = existsSync(ACTORS) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(ACTORS) ? src : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};
const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length;

test('finding 613: the index gives the walk\'s bodies in the walk\'s order, whatever changed (host c++)', opts, () => {
  const out = tmpDir('omw-avatarindex-');
  try {
    const exe = join(out, 'avatarindex_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-o', exe, DRIVER], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /200000 checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('finding 613: every node added to or erased from the actor list is told to the index', src, () => {
  const s = readFileSync(ACTORS, 'utf8');
  const changes = count(s, /\bmActors\.(emplace|emplace_back|push_back|push_front|insert|erase|clear|remove|remove_if|splice|pop_back|pop_front)\(/g);
  assert.equal(changes, 3, 'a new place changes mActors: call mAvatarIndex.listChanged() there and count it here');
  assert.equal(count(s, /mActors\.(emplace|erase|clear)\([^;]*;\s*mAvatarIndex\.listChanged\(\);/g), changes);
});

test('finding 613: every change of the avatar registry moves its generation', src, () => {
  const s = readFileSync(join(APP, 'mwmp', 'puppets.cpp'), 'utf8');
  assert.equal(count(s, /avatars\(\)\.(emplace|erase|clear|insert)\(|avatars\(\)\[/g), 3,
    'a new place changes who is an avatar: move sAvatarGeneration there and count it here');
  srcMatch(s, /void setAvatar\(ESM::RefNum ref, bool on\)\s*\{\s*\+\+sAvatarGeneration;/);
  srcMatch(s, /void clearAvatars\(\)\s*\{\s*\+\+sAvatarGeneration;/);
});

test('finding 613: the script lookups use the players\' bodies, and the aggression check asks distance first', src, () => {
  const util = readFileSync(join(APP, 'mwmechanics', 'actorutil.cpp'), 'utf8');
  assert.equal(count(util, /getAvatarBodies\(actors\)/g), 2);
  assert.equal(count(util, /getActorsInRange\(/g), 0, 'a full copy of the actor list per script call');
  const s = readFileSync(ACTORS, 'utf8');
  const loop = s.slice(s.indexOf('for (const Actor& otherActor : mActors)\n                            {'));
  const at = (t: string): number => { const i = loop.indexOf(t); assert.ok(i > 0, t); return i; };
  assert.ok(at('beyondEngageRange(actor.getPtr(), other)') < at('MWMP::isAvatarBusy('));
  // engageCombat keeps its own test: the same function, so the two cannot drift apart.
  srcMatch(s, /void Actors::engageCombat\([\s\S]{0,900}if \(beyondEngageRange\(actor1, actor2\)\)\s*return;/);
});

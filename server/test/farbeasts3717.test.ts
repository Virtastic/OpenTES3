// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3717: on low creatures are shown and moved out to 7,168 units, as on medium ([Game] web far creatures, ?farbeasts=1, off). Nobody else
// is: a person costs 20 to 25 draws. Never on the simulator, never offline, where a creature out there would think too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { bootPage } from './outdoorpage';
import { tmpDir } from './tmpdirs';

const REPO = join(import.meta.dirname, '..', '..'), APP = join(REPO, 'openmw', 'apps', 'openmw');
const opts = existsSync(APP) && existsSync(join(REPO, 'play', 'index.html')) ? {} : { skip: 'the engine and the page are not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(APP, ...p), 'utf8');

test('the rule: only a creature the simulator moves, only with the switch, and never nearer than before (host c++)', opts, (t) => {
  const dir = tmpDir('omw-farbeasts-'), src = join(dir, 'f.cpp'), exe = join(dir, 'f');
  writeFileSync(src, `#include "${join(APP, 'mwmp', 'farbeasts.hpp')}"
#include <cstdio>
int main(){ using MWMP::processingRange; for(float r : {3584.f, 4096.f, 7168.f}) for(int i=0;i<8;++i) std::printf("%.0f ", processingRange(r, i&1, i&2, i&4)); }\n`);
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) return t.skip('no host C++ compiler');
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const got = spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split(' ').map(Number);
  assert.deepEqual(got, [3584, 4096, 7168].flatMap((r) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i === 3 ? 7168 : r))));
});

test('the engine: one range for what moves, what is hidden and where the fade begins', opts, () => {
  const util = read('mwmechanics', 'actorutil.cpp'), actors = read('mwmechanics', 'actors.cpp');
  srcMatch(util, /bool inSimProcessingRange\([^)]*\)\s*\{[\s\S]{0,200}?const float range = actorProcessingRange\(actor\);\s*return nearestSimDistanceSqr\(/);
  srcMatch(util, /if \(!Settings::game\(\)\.mWebFarCreatures\)\s*return range;\s*return MWMP::processingRange\(range, true, MWMP::isClient\(\) && MWMP::isPuppet\(actor\.getCellRef\(\)\.getRefNum\(\)\),\s*actor\.getClass\(\)\.isNpc\(\)\);/);
  const fn = actors.slice(actors.indexOf('void Actors::updateVisibility('), actors.indexOf('void Actors::removeActor('));
  srcMatch(fn, /float actorsProcessingRange = actorProcessingRange\(ptr\);/);
});

test('the page: on for low (the maintainer, 2026-12-27), off by request, and low still asks for the short range', opts, () => {
  assert.match(readFileSync(join(REPO, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /^web far creatures = false$/m);
  const off = bootPage('?stream&tier=low&farbeasts=0').cfg, on = bootPage('?stream&tier=low').cfg;
  assert.equal(off.get('Game/web far creatures'), undefined);
  assert.equal(on.get('Game/web far creatures'), 'true');
  assert.equal(on.get('Game/actors processing range'), off.get('Game/actors processing range'));
});

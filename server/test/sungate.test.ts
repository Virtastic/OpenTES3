// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1187 (O2): the shadow pass is skipped in weathers with no direct sun (Glare_View 0: Overcast,
// Rain, Thunderstorm, Ashstorm, Blight, Snow, Blizzard; about 35% of weather time), with hysteresis
// on the interpolated Glare_View (off below 0.02, on from 0.05) so a transition does not flap. The
// decision lives in sungate.hpp / ShadowManager, not in mwshadowtechnique.cpp's light-space fit.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const gate = join(root, 'openmw', 'components', 'sceneutil', 'sungate.hpp');
const hostTest = join(root, 'wasm-build', 'sungate-hosttest', 'test.cpp');
const sh = join(root, 'openmw', 'components', 'sceneutil', 'shadow.cpp');
const rm = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
const wx = join(root, 'openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp');
const mwst = join(root, 'openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp');
const there = existsSync(sh) && existsSync(hostTest);
const skip = there ? {} : { skip: 'openmw/ is not part of the server image' };
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const read = (p: string): string => readFileSync(p, 'utf8');

test('OT3-1187: the host test of the sun gate passes (off at 0.01, back on at 0.06, no flapping in the band)', there && hasGxx ? {} : { skip: 'no openmw/ or no host g++' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sungate-'));
  try {
    const exe = join(dir, 'sungate');
    execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(root, 'openmw'), hostTest, '-o', exe],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 20 });
    const out = String(run.stdout ?? '');
    assert.equal(run.status, 0, out.split('\n').filter((l) => l.startsWith('FAIL')).slice(0, 5).join('\n'));
    srcMatch(out, /0 failure\(s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-1187: the weather feeds the interpolated Glare_View to the shadow manager, which suppresses outdoors only', skip, () => {
  assert.ok(existsSync(gate));
  srcMatch(read(wx), /float directness = mResult\.mGlareView;[^]*?setSunDirectness\(directness\)/);
  srcMatch(read(rm), /mShadowManager->setSunDirectness\(directness\)/);
  const s = read(sh);
  srcMatch(s, /void ShadowManager::setSunDirectness/);
  srcMatch(s, /if \(!mOutdoors \|\| now == was\)/, 'indoors the interior mode owns the state');
  srcMatch(s, /mSunGate\.mSuppressed\)\s*\n\s*mShadowTechnique->disableShadows\(true\)/, 'enableOutdoorMode respects the flag');
  srcMatch(s, /wxlight=0/, 'the A/B page switch');
});

test('OT3-2469: a room entered from rain or a moonless night has its shadows: the interior mode opens the gate', skip, () => {
  const s = read(sh), at = s.indexOf('void ShadowManager::enableIndoorMode'), body = s.slice(at, s.indexOf('\n    }', at));
  srcMatch(body, /if \(settings\.mEnableIndoorShadows\)\s*\{[^}]*if \(mEnableShadows\)\s*mShadowTechnique->enableShadows\(\);\s*\}\s*else\s*mShadowTechnique->disableShadows\(true\);/);
});

test('OT3-1187: the light-space fit (mwshadowtechnique.cpp) is untouched by the skip', skip, () => {
  assert.ok(!/SunShadowGate|setSunDirectness|wxlight/.test(read(mwst)));
});

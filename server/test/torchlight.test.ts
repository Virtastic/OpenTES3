// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2669: people light the torch they carry by the place THEY are in. On the sim peer the engine asked
// once, about the place its own idle player stands in (outdoors, at one spot of the world): torches in bright
// houses at night, none by day in the dark, and rain there put out every torch on the island. The rule is compiled
// with the host c++; the wiring checks pin that the peer asks for each person and single player as before.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OMW = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const ACTORS = join(OMW, 'mwmechanics', 'actors.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = existsSync(ACTORS) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(ACTORS) ? srcOpts : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

test('the rule: outdoors at night without rain, indoors where it is dark and one may rest', opts, () => {
  const dir = tmpDir('torchlight-');
  try {
    writeFileSync(join(dir, 'd.cpp'), `#include "torchlight.hpp"
using namespace MWMP;
int main()
{
    const bool outdoors = torchesOutdoors(true, false) && !torchesOutdoors(true, true) && !torchesOutdoors(false, false);
    const bool indoors = torchesIndoors(true, 67, 67, 67) && !torchesIndoors(true, 67, 67, 68) && !torchesIndoors(false, 0, 0, 0);
    return outdoors && indoors ? 0 : 1;
}
`);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', `-I${join(OMW, 'mwmp')}`, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    assert.equal(spawnSync(join(dir, 'd')).status, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the peer asks for each person, single player and a client as before', srcOpts, () => {
  const src = readFileSync(ACTORS, 'utf8');
  srcMatch(src, /simPeer = MWMP::isSimPeer\(\)[\s\S]{0,120}?simPeer && ptr\.isInCell\(\) \? world->useTorchesIn\(\*ptr\.getCell\(\)\) : showTorches/);
  assert.equal(src.match(/updateEquippedLightInterval, showsTorch\(actor\.getPtr\(\)\)\)/g)?.length, 2, 'both callers, the sleeping people too');
  assert.doesNotMatch(src, /updateEquippedLightInterval, showTorches\)/);
  srcMatch(readFileSync(join(OMW, 'mwworld', 'worldimp.cpp'), 'utf8'), /useTorchesIn\(const MWWorld::CellStore& cell\) const[\s\S]{0,200}?cell\.getCell\(\)->getRegion\(\)/);
  srcMatch(readFileSync(join(OMW, 'mwworld', 'weather.cpp'), 'utf8'), /useTorchesIn\([\s\S]{0,300}?mToldWeather\.find\(region\)/); // the sky of the region the person is in
});

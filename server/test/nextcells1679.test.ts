// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1679: the next cells before the border. X5: their files are named earlier for who is faster than a runner
// (mwmp/walkahead.hpp, compiled with the host c++). X4, off, ?preparse=1: their models are read a few a frame, by the loop
// terrainsteps.test.ts runs; who calls it, and that nobody waits for it, is read from the source.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const here = existsSync(join(APP, 'mwmp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = here.skip || spawnSync(CXX, ['--version']).status === 0 ? here : { skip: `no host C++ compiler (${CXX})` };

const DRIVER = `
#include "walkahead.hpp"
#include <cstdio>
int main()
{
    // Units a second; how far ahead (it was one second for everybody); seconds from the naming to the load.
    for (const float v : { 1.f, 200.f, 450.f, 600.f, 900.f, 1200.f, 1500.f, 3000.f, 9000.f })
    {
        const float ahead = MWMP::WalkAhead::nextGrid(v, v, 3000.f);
        std::printf("%g %g %.1f\\n", v, ahead, (3000.f + ahead) / v);
    }
}
`;

test('OT3-1679: on foot as before; from 600 units a second on the next grid is named six seconds ahead, 6,000 units further at most', opts, () => {
  const out = tmpDir('omw-nextcells-'), src = join(out, 't.cpp'), exe = join(out, 't');
  writeFileSync(src, DRIVER);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(APP, 'mwmp'), '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const rows = (spawnSync(exe, [], { encoding: 'utf8', timeout: 30_000 }).stdout || '').trim().split('\n').map((l) => l.split(' ').map(Number));
  assert.deepEqual(rows.map((r) => r[1]), [1, 200, 450, 600, 2400, 4200, 6000, 6000, 9000]);
  assert.deepEqual(rows.slice(3, 8).map((r) => r[2]), [6, 6, 6, 6, 3]);
  const scene = readFileSync(join(APP, 'mwworld', 'scene.cpp'), 'utf8');
  srcMatch(scene, /if \(const float usual = ahead\.length\(\); sWalk && usual > 0\.f && mPredictionTime > 0\.f\)\s*ahead \*= MWMP::WalkAhead::nextGrid\(usual \/ mPredictionTime, usual, reach\) \/ usual;/);
  srcMatch(scene, /std::abs\(center\.x\(\) - ahead\.x\(\)\), std::abs\(center\.y\(\) - ahead\.y\(\)\)[\s\S]{0,300}prefetchCellFiles\(/);
});

test('OT3-1679: ?preparse=1: the models of the next cells a few a frame, only with their files here, and nobody waits for them', here, () => {
  const s = readFileSync(join(APP, 'mwworld', 'cellpreloader.cpp'), 'utf8'), scene = readFileSync(join(APP, 'mwworld', 'scene.cpp'), 'utf8');
  const fn = (name: string) => { const i = s.indexOf(`CellPreloader::${name}(`); assert.ok(i >= 0, name); return s.slice(i, s.indexOf('\n    }\n', i)); };
  srcMatch(fn('modelsInSteps'), /\[\?&\]preparse=1\([^']*'\)\.test\(location\.search\) \? 1 : 0;/, 'off without the switch');
  // One list of pieces, whole on a worker or in steps.
  srcMatch(s, /for \(std::size_t i = 0; i <= mMeshes\.size\(\) && !mAbort; \+\+i\)\s*loadPiece\(i\);/);
  srcMatch(s, /mSteps\.run\(mMeshes\.size\(\) \+ 1, ms, \[this\]\(std::size_t i\) \{ loadPiece\(i\); \}\)\)\s*signalDone\(\);/);
  // Not given to the work queue, which would run it to its end at once.
  srcMatch(fn('preload'), /if \(!modelsInSteps\(\)\)[^\n]*\n#endif\s*mWorkQueue->addWorkItem\(item\);/);
  srcMatch(fn('clearAllTasks'), /if \(!modelsInSteps\(\)\)[^\n]*\n#endif\s*for \([^\n]*\n\s*it->second\.mWorkItem->waitTillDone\(\);/);
  const step = fn('stepModels');
  srcMatch(step, /mTerrainPreloadItem && !mTerrainPreloadItem->isDone\(\)\)\)[^\n]*\n\s*return;/, 'never both in one frame');
  srcMatch(step, /entry\.mTimeStamp < timestamp[^;]*continue;/, 'nothing more for a cell the player turned away from');
  srcMatch(step, /if \(!item\.filesHere\(\)\)\s*continue;\s*item\.step\(sModelStepMs\);\s*return;/, 'only a cell whose own files are here');
  srcMatch(s, /names\.insert\(mesh\.value\(\)\);\s*if \(animationOf\(mesh, kfname\)\)\s*names\.insert\(kfname\.value\(\)\);/, 'the files that are read, no others');
  srcMatch(s, /const VFS::Path::Normalized mesh = meshOf\(piece - 1\);/);
  srcMatch(scene, /if \(CellPreloader::modelsInSteps\(\)\)[^\n]*\n\s*mPreloader->setMinCacheSize\(0\);/, 'such a cell is let go of');
  srcMatch(scene, /if \(dt < 0\.1f\)[^\n]*\n\s*mPreloader->stepModels\(mRendering\.getReferenceTime\(\)\);/);
});

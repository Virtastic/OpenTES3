// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1511 (the source of finding 1398): blood for a friend whose body is hidden was placed by an empty bounding
// box, 1.4e38 units down, and froze the page for good. What puppet.lua does is run by wasm-build/lua-tests/run.lua.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const OMW = join(ROOT, 'openmw');
// deps/ is not in git: it lies in the main checkout, which a worktree may be inside of.
const deps = [ROOT, join(ROOT, '..', '..', '..')].map((r) => join(r, 'deps')).find((d) => existsSync(join(d, 'wasm64/include/osg/Config')) && existsSync(join(d, 'src/osg/src/osg/Matrixd.cpp')));
const gles = deps && join(deps, '..', 'wasm-build/webgpu/.tools/gles/include');
const CXX = process.env.CXX || 'g++';
const engine = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = !existsSync(OMW) ? engine : !deps || !gles || !existsSync(gles) ? { skip: 'no OSG sources here' }
  : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

test('1511: blood placed by an empty box makes the shadow view not a number, and `usable` refuses that place (OSG, host c++)', host, () => {
  const exe = join(tmpDir('omw-farthing-'), 'farthing');
  const cc = spawnSync(CXX, ['-std=c++20', '-w', '-ffunction-sections', '-Wl,--gc-sections', '-I', join(deps!, 'wasm64/include'), '-I', join(deps!, 'src/osg/include'),
    '-I', gles!, '-I', OMW, '-o', exe, join(ROOT, 'wasm-build/nanview-hosttest/farthing.cpp'), join(deps!, 'src/osg/src/osg/Matrixd.cpp'), join(deps!, 'src/osg/src/osg/Quat.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 2000)}`);
  assert.deepEqual(spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split('\n'), [
    'blood -136112938655411543924681673393806770176 usable=0', // the number in s131's log, digit for digit
    'near: radius finite, nothing to shadow=0, view good',
    'far: radius infinite, nothing to shadow=0, view not a number',
  ]);
});

test('1511: a script never gets an empty box, and no effect is put where nothing can be', engine, () => {
  const read = (...p: string[]) => readFileSync(join(OMW, 'apps', 'openmw', ...p), 'utf8');
  srcMatch(read('mwlua', 'objectbindings.cpp'), /getCullSafeBoundingBox\(o\.ptr\(\)\);[^;]*?if \(!bb\.valid\(\)\)\s*return LuaUtil::Box\{ o\.ptr\(\)\.getRefData\(\)\.getPosition\(\)\.asVec3\(\), osg::Vec3f\(\) \};/);
  srcMatch(read('mwrender', 'effectmanager.cpp'), /void EffectManager::addEffect\([^{]*\{[^{]*if \(!Misc::usable3\(worldPosition\) \|\| !Misc::usable\(scale\)\)\s*\{[\s\S]*?return;\s*\}\s*osg::ref_ptr<osg::Node> node/);
});

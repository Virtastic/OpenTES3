// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1518 (OT3-1063): the poses that came in while the page stood still. mwmp/inbounddecode.cpp is compiled with the
// host c++ and its driver (mwmp/test/posebacklog_test.cpp) and run. Skips without openmw/ or a compiler.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const SRC = join(MWMP, 'inbounddecode.cpp');
const CXX = process.env.CXX || 'c++';
const absent = existsSync(SRC) ? undefined : 'openmw/ is not part of the server image';
const noCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0 ? undefined : `no host C++ compiler (${CXX})`;

test('finding 1518: of 72,000 poses the 2,560 a copy can still use are left, everybody keeps their last, all else is untouched', { skip: absent ?? noCxx }, () => {
  const out = tmpDir('omw-poses-');
  try {
    const exe = join(out, 'posebacklog_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe,
      join(MWMP, 'test', 'posebacklog_test.cpp'), SRC], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('finding 1518: the page looks before it decodes, newest first, and keeps as many as a copy does', { skip: absent }, () => {
  const net = readFileSync(join(MWMP, 'netmanager.cpp'), 'utf8');
  const pump = net.slice(net.indexOf('void NetManager::pumpInboundToLua('));
  srcMatch(pump, /#ifdef __EMSCRIPTEN__[\s\S]*mInbound\.size\(\) > sBacklog[\s\S]*mInbound\.rbegin\(\)[\s\S]*backlog\.trim\([\s\S]*#endif[\s\S]*while \(!mInbound\.empty\(\)\)[\s\S]*decodeInbound\(/);
  // global.lua answers every change of droppedInbound with a ResyncRequest: a whole cell state, after every stop.
  srcMatch(pump, /mStats\.mOldPoses \+= backlog\.trim\(/);
  assert.ok(!pump.slice(0, pump.indexOf('while (!mInbound.empty())')).includes('mDroppedInbound'), 'the trim asks for no resync');
  srcMatch(readFileSync(join(MWMP, 'luabindings.cpp'), 'utf8'), /res\["oldPoses"\] = stats\.mOldPoses;/);
  const kept = /sPosesKept = (\d+);/.exec(readFileSync(join(MWMP, 'inbounddecode.hpp'), 'utf8'));
  const interp = /MAX_SNAPSHOTS = (\d+)/.exec(readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'interp.lua'), 'utf8'));
  assert.ok(kept && interp && Number(kept[1]) >= Number(interp[1]), 'a pose a copy would have kept is never dropped');
});

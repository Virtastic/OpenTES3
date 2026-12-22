// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1405: on a slow computer every NPC walked past its place and back. puppet.lua steers by what it
// sees, and with physics on a thread of its own a body shows an order one frame after it was carried out. The
// engine tells the script how many frames (mwmp/puppetmotion.hpp); interp.lua counts what is under way. How the
// copy then walks is measured by wasm-build/lua-tests/slowview.lua; here: the number, and that it gets there.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APPS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APPS, 'mwmp');
const CXX = process.env.CXX || 'c++';
const here = existsSync(join(MWMP, 'luabindings.cpp'));
const srcOpts = here ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !here ? srcOpts
  : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

test('1405: an order is seen a frame later only when physics has a thread of its own', opts, () => {
  const dir = tmpDir('puppetmotion-');
  try {
    writeFileSync(join(dir, 't.cpp'), `
#include "puppetmotion.hpp"
#include <cstdio>
int main()
{
    std::printf("%d %d %d %d", MWMP::puppetClock().mLagFrames, MWMP::puppetLagFrames(0), MWMP::puppetLagFrames(1),
        MWMP::puppetLagFrames(3));
}
`);
    const exe = join(dir, 't');
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, join(dir, 't.cpp')],
      { encoding: 'utf8' });
    assert.equal(cc.status, 0, String(cc.stderr).slice(0, 2000));
    assert.equal(spawnSync(exe, { encoding: 'utf8' }).stdout, '0 0 1 1');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('1405: the physics scheduler sets it and mp.puppetState hands it to the script', srcOpts, () => {
  const phys = readFileSync(join(APPS, 'mwphysics', 'mtphysics.cpp'), 'utf8');
  srcMatch(phys, /puppetClock\(\)\.mLagFrames = MWMP::puppetLagFrames\(mNumThreads\);/, 'the scheduler sets the lag');
  const bind = readFileSync(join(MWMP, 'luabindings.cpp'), 'utf8');
  srcMatch(bind, /hasMagicHitsFor\(self\.id\(\)\), puppetClock\(\)\.mLagFrames\);/, 'puppetState returns it last');
  const puppet = readFileSync(join(APPS, '..', '..', 'files', 'data', 'scripts', 'mp', 'puppet.lua'), 'utf8');
  srcMatch(puppet, /flying, stance, magicHits, lag = mp\.puppetState\(self\)/, 'puppet.lua reads it');
});

// Finding 1406: a pose a global script passes on is there in this frame, and never before an event for the same
// body that was sent earlier. The real LuaEvents::addLocalEventThisFrame, on a stand-in for its class.
test('1406: a pose reaches its body in the frame it came in, and overtakes nothing meant for that body', opts, () => {
  const src = readFileSync(join(APPS, 'mwlua', 'luaevents.cpp'), 'utf8');
  const from = src.indexOf('    void LuaEvents::addLocalEventThisFrame(Local event)');
  assert.ok(from > 0, 'luaevents.cpp has addLocalEventThisFrame');
  const fn = src.slice(from, src.indexOf('\n    }\n', from) + 7);
  srcMatch(src, /mHandlingGlobalEvents = true;\s+for \(const Global& e : mGlobalEventBatch\)[^;]+;[^\n]*\s+mHandlingGlobalEvents = false;/,
    'only while the global events are handled');
  const dir = tmpDir('luaevents-');
  try {
    writeFileSync(join(dir, 't.cpp'), `
#include <algorithm>
#include <cstdio>
#include <utility>
#include <vector>
struct LuaEvents
{
    struct Local { int mDest; const char* mEventName; };
    std::vector<Local> mNewLocalEventBatch, mLocalEventBatch;
    bool mHandlingGlobalEvents = false;
    void addLocalEventThisFrame(Local event);
};
${fn}
int main()
{
    LuaEvents e;
    e.addLocalEventThisFrame({ 1, "outside" }); // not while global events are handled
    e.mNewLocalEventBatch.clear();
    e.mHandlingGlobalEvents = true;
    e.mLocalEventBatch.push_back({ 1, "earlier" });
    e.addLocalEventThisFrame({ 1, "pose" });
    e.mNewLocalEventBatch.push_back({ 2, "detach" });
    e.addLocalEventThisFrame({ 2, "pose2" });
    e.addLocalEventThisFrame({ 3, "pose3" });
    for (auto& x : e.mLocalEventBatch) std::printf("%s ", x.mEventName);
    std::printf("| ");
    for (auto& x : e.mNewLocalEventBatch) std::printf("%s ", x.mEventName);
}
`);
    const exe = join(dir, 't');
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-o', exe, join(dir, 't.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, String(cc.stderr).slice(0, 2000));
    assert.equal(spawnSync(exe, { encoding: 'utf8' }).stdout, 'earlier pose pose3 | detach pose2 ');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const bind = readFileSync(join(MWMP, 'luabindings.cpp'), 'utf8');
  srcMatch(bind, /api\["sendPose"\][\s\S]{0,300}addLocalEventThisFrame\(\{ dest\.id\(\), "MP_Pose"/, 'mp.sendPose uses it');
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2651: in the browser every pass of the Lua collector is a stop of the picture. update() told the generational
// collector each frame that 100 KB more had been used than was (LUA_GCSTEP with a number), so passes came without any
// garbage. The rule (components/lua/webgc.hpp) is compiled and run here, and what it answers is given to a real Lua 5.4.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const OMW = join(import.meta.dirname, '..', '..', 'openmw');
const runs = (cmd: string, arg: string) => { try { execFileSync(cmd, [arg], { stdio: 'ignore' }); return true; } catch { return false; } };
const eng = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const lua = [process.env.LUA54, 'lua5.4', join(homedir(), 'opentes3-work', 'bin', 'lua5.4')].find((l) => l && runs(l, '-v'));

function rule(): number[] {
  const dir = tmpDir('webgc-');
  writeFileSync(join(dir, 't.cpp'), `
#include "components/lua/webgc.hpp"
#include <cstdio>
using namespace LuaUtil::WebGc;
int main() {
  std::printf("%d %d %d %d %d %d %d %d", frameStep(100, true, false), frameStep(100, true, true), frameStep(100, false, false),
    frameStep(100), youngPercent(0), youngPercent(7), youngPercent(-3), youngPercent(999));
}`);
  execFileSync('g++', ['-std=c++20', '-Wall', '-Werror', '-I', OMW, join(dir, 't.cpp'), '-o', join(dir, 't')]);
  return execFileSync(join(dir, 't')).toString().split(' ').map(Number);
}

test('OT3-2651: no invented garbage for the browser\'s collector; the simulator and the desktop keep the setting',
  existsSync(OMW) && runs('g++', '--version') ? {} : { skip: 'needs openmw/ and g++' }, () => {
    const [web, asBefore, other, thisHost, ...young] = rule();
    assert.equal(web, 0, 'the browser');
    assert.equal(asBefore, 100, '?luagcstep=1');
    assert.deepEqual([other, thisHost], [100, 100], 'LuaJIT and the desktop');
    assert.deepEqual(young, [0, 7, 0, 100], '?luagc=');
  });

test('OT3-2651: a Lua 5.4 with nothing to collect is not stopped, and with garbage it still collects',
  existsSync(OMW) && runs('g++', '--version') && lua ? {} : { skip: 'needs openmw/, g++ and lua5.4' }, () => {
    const file = join(tmpDir('webgcrun-'), 'run.lua');
    writeFileSync(file, `
local step, garbage = tonumber(arg[1]), tonumber(arg[2])
local keep = {}
while collectgarbage('count') < 10 * 1024 do keep[#keep + 1] = { #keep } end
collectgarbage(); collectgarbage('generational')
local passes = 0
local function watch() setmetatable({}, { __gc = function() passes = passes + 1; watch() end }) end
watch()
local top = 0
for f = 1, 600 do
  if step > 0 then collectgarbage('step', step) end
  for i = 1, garbage do local t = { i, i } end
  top = math.max(top, collectgarbage('count') / 1024)
end
print(passes, top)`);
    const run = (step: number, garbage: number) => execFileSync(lua!, [file, String(step), String(garbage)]).toString().trim().split('\t').map(Number);
    const [web, asBefore] = rule();
    const [idle] = run(web!, 0), [idleBefore] = run(asBefore!, 0);
    assert.ok(idle! <= 1, `${idle} passes in 600 frames without garbage`);
    assert.ok(idleBefore! >= 10, `as before: ${idleBefore}`);
    const [busy, top] = run(web!, 1000), [busyBefore] = run(asBefore!, 1000);
    assert.ok(busy! >= 5 && busy! < busyBefore!, `with garbage ${busy} passes, before ${busyBefore}`);
    assert.ok(top! < 25, `the heap stays bounded: ${top} MB of 10`);
  });

test('OT3-2651: the engine asks that rule', eng, () => {
  srcMatch(readFileSync(join(OMW, 'apps/openmw/mwlua/luamanagerimp.cpp'), 'utf8'),
    /const int steps = LuaUtil::WebGc::frameStep\(Settings::lua\(\)\.mGcStepsPerFrame\); steps > 0/);
  srcMatch(readFileSync(join(OMW, 'components/lua/luastate.cpp'), 'utf8'),
    /if \(WebGc::generational\(\)\)\s*lua_gc\(mLuaState\.get\(\), LUA_GCGEN, WebGc::askedYoungPercent\(\), 0\);/);
});

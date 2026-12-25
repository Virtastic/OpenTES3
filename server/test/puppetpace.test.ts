// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1971 and 1972: the pace a copy is steered by is the pace it goes. mwmp/puppetpace.hpp, compiled with
// the host c++, and that npc.cpp, the stream (luabindings.cpp streamBody) and puppet.lua use it. What it looks like on
// the page: wasm-build/lua-tests/slowview.lua, the checks 1971 and 1972.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const CXX = process.env.CXX || 'c++';
const srcOpts = existsSync(MWMP) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(MWMP) ? srcOpts
  : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

const DRIVER = `
#include "puppetpace.hpp"
#include <cstdio>
#include <initializer_list>
int main()
{
    int bad = 0;
    const float mult = 1.3f; // Bloodmoon.esm fWereWolfRunMult
    for (bool copy : { false, true })
        for (bool wolf : { false, true })
            for (bool empty : { false, true })
            {
                const float told = 300.f * MWMP::werewolfRun(copy, true, wolf, empty, mult);
                const float goes = told * MWMP::werewolfRun(copy, false, wolf, empty, mult);
                if (goes != 300.f * (wolf && empty ? mult : 1.f)) ++bad, std::puts("a body's pace changed");
                if (copy && told != goes) ++bad, std::puts("1971: a copy goes at another pace than it is told");
                if (!copy && told != 300.f) ++bad, std::puts("a body that is no copy: its run speed changed");
            }
    // Running through water is a run at every Athletics (retail: run 1.75 + skill / 100, swim 0.5 + skill / 1000), walking is not.
    for (float skill = 0.f; skill <= 100.f; skill += 5.f)
    {
        const float walk = 140.f, run = walk * (1.75f + 0.01f * skill), wet = 0.5f + 0.001f * skill;
        if (!(run * wet / MWMP::walkInWater(run * wet, walk, run, true) > 1.05f))
            ++bad, std::printf("1972: Athletics %.0f runs through the water and is called walking\\n", skill);
        if (walk * wet / MWMP::walkInWater(walk * wet, walk, run, false) > 1.05f) ++bad, std::puts("a wader is called running");
        if (skill == 10.f && run * wet / walk > 1.05f) ++bad, std::puts("the land walk would have done: nothing is tested here");
    }
    if (MWMP::walkInWater(0.f, 0.f, 0.f, true) != 0.f) ++bad, std::puts("held fast");
    return bad;
}
`;

test('1971, 1972: a copy goes as fast as it is told, and a run through water is sent as a run', opts, () => {
  const dir = tmpDir('puppetpace-');
  writeFileSync(join(dir, 'd.cpp'), DRIVER);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Werror', '-I', MWMP, '-o', join(dir, 'd'), join(dir, 'd.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr?.slice(0, 2000));
  const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout?.slice(0, 1500));
});

test('1971, 1972: the engine and the steering use those rules', srcOpts, () => {
  const npc = readFileSync(join(APP, 'mwclass', 'npc.cpp'), 'utf8');
  srcMatch(npc, /if \(running\)\s*moveSpeed \*= werewolfRunFactor\(ptr, stats, \*gmst\.fWereWolfRunMult, false\);/, 'the top speed');
  srcMatch(npc, /\* werewolfRunFactor\(ptr, getNpcStats\(ptr\), \*gmst\.fWereWolfRunMult, true\);/, 'the run speed');
  srcMatch(readFileSync(join(MWMP, 'luabindings.cpp'), 'utf8'),
    /isSwimming\(ptr\)\)[^\n]*\n\s*walk = walkInWater\(cls\.getMaxSpeed\(ptr\), walk, cls\.getRunSpeed\(ptr\),/, 'the stream');
  srcMatch(readFileSync(join(APP, '..', '..', 'files', 'data', 'scripts', 'mp', 'puppet.lua'), 'utf8'),
    /if types\.Actor\.getMaxSpeed and flying then speedOf = types\.Actor\.getMaxSpeed end/, 'the steering');
});

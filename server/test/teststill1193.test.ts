// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1193: rain, lightning, waves and rings held still for the pairs of s1000 and s1001 (sceneutil/teststill.hpp).
// The clock is compiled and run here: two runs that begin at other times, at other frame rates, take the same steps to
// the last bit. And the engine holds with it only in a test build: without OMW_TEST_HOOKS not one of its names is left.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ENGINE = join(import.meta.dirname, '..', '..', 'openmw');
const HPP = join(ENGINE, 'components', 'sceneutil', 'teststill.hpp');
const opts = existsSync(join(ENGINE, 'apps')) ? {} : { skip: 'openmw/ is not part of the server image' };
const USERS = ['apps/openmw/engine.cpp', 'apps/openmw/mwrender/ripples.cpp', 'apps/openmw/mwrender/sky.cpp', 'apps/openmw/mwrender/skyutil.cpp',
  'apps/openmw/mwworld/weather.cpp', 'components/sceneutil/stateupdater.cpp'];

const BODY = `
#include <cstdio>
#include <string>
using namespace SceneUtil::TestStill;
struct Run { std::string mSteps, mDrops, mWake; };
Run run(Clock& c, double now, double fps)
{
    Run r;
    double last = 0;
    for (int i = 0; i < 40; ++i) last = c.frame(now += 1 / fps);
    if (c.state() != 0 || c.held()) std::puts("held before anybody asked");
    c.ask(true);
    if (c.state() != 1 || c.held()) std::puts("the hold begins with a frame, not with the asking");
    for (int i = 0; i < kFrames + 50; ++i)
    {
        const double t = c.frame(now += 1 / fps);
        if (t < last) std::puts("back in time");
        if (i > 0) r.mSteps += t - last == kStep ? "1" : t == last ? "0" : "?";
        last = t;
        if ((c.state() == 2) != (i + 1 >= kFrames)) std::puts("still too soon or too late");
        c.seedDrops();
        for (int k = 0; k < 3; ++k) r.mDrops += std::to_string(std::rand()) + " ";
        Spot s;
        if (c.wake(s)) r.mWake += std::to_string(s.mX) + "," + std::to_string(s.mY) + " ";
        r.mWake += std::to_string(c.shaderTime()) + " ";
    }
    c.ask(false);
    const double t = c.frame(now += 1 / fps), u = c.frame(now += 1 / fps);
    if (t < last || t > last + 1 / fps + 1e-9) std::puts("a jump at the end");
    if (std::fabs(u - t - 1 / fps) > 1e-9) std::puts("time does not go on");
    if (c.state() != 0 || c.held()) std::puts("not let go");
    return r;
}
int main()
{
    Clock a, b;
    const Run one = run(a, 311.177, 60), two = run(b, 90210.4142, 23.7), again = run(b, 90300.1, 144);
    std::printf("%s\\n%d %d %d\\n%d %d %d\\n%d %d\\n", one.mSteps.c_str(), one.mSteps == two.mSteps, one.mDrops == two.mDrops, one.mWake == two.mWake,
        one.mSteps == again.mSteps, one.mDrops == again.mDrops, one.mWake == again.mWake, a.run(), b.run());
    // Held anew before a frame ran in between: the held clock is ahead of the game's, by the frames that were quicker than its steps.
    Clock c;
    double now = 500, last = 0;
    c.ask(true);
    for (int i = 0; i < kFrames; ++i) last = c.frame(now += 1. / 144);
    c.ask(false);
    c.ask(true);
    if (c.frame(now += 1. / 144) - last != kStep) std::puts("held anew: back in time");
}`;

test('OT3-1193: two holds take the same steps, drops and rings whenever they begin, then nothing moves, then time goes on', opts, (t) => {
  const cxx = process.env['CXX'] || 'c++';
  if (spawnSync(cxx, ['--version']).status !== 0) { t.skip('no host C++ compiler'); return; }
  const dir = tmpDir('teststill-');
  writeFileSync(join(dir, 't.cpp'), `#define OMW_TEST_HOOKS\n#include "${HPP}"\n${BODY}\n`);
  const cc = spawnSync(cxx, ['-std=c++20', '-O0', '-Wall', '-Wextra', '-Werror', '-o', join(dir, 't'), join(dir, 't.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
  const r = spawnSync(join(dir, 't'), [], { encoding: 'utf8' });
  assert.equal(r.stdout, `${'1'.repeat(95)}${'0'.repeat(50)}\n1 1 1\n1 1 1\n1 2\n`);
});

/** `src` as a build without OMW_TEST_HOOKS sees it. */
function release(src: string): string {
  const out: string[] = [];
  const open: { hook: boolean; on: boolean }[] = [];
  for (const line of src.split('\n')) {
    const d = /^\s*#\s*(if|ifdef|ifndef|else|elif|endif)\b\s*(.*)$/.exec(line);
    if (d && d[1]!.startsWith('if')) open.push({ hook: d[1] === 'ifdef' && d[2]!.startsWith('OMW_TEST_HOOKS'), on: !(d[1] === 'ifdef' && d[2]!.startsWith('OMW_TEST_HOOKS')) });
    else if (d && d[1] === 'else' && open.at(-1)?.hook) open.at(-1)!.on = true;
    else if (d && d[1] === 'endif') open.pop();
    else if (open.every((o) => o.on)) out.push(line);
  }
  return out.join('\n');
}

test('OT3-1193: the engine is held in a test build only', opts, () => {
  for (const f of USERS) {
    const src = readFileSync(join(ENGINE, f), 'utf8');
    assert.ok(src.includes('TestStill::clock()'), `${f} does not hold`);
    const left = release(src).split('\n').filter((l) => /TestStill|sStillRun|omw_debug_still/.test(l));
    assert.deepEqual(left, [], `${f}: in a release build`);
  }
  assert.ok(!release(readFileSync(HPP, 'utf8')).includes('TestStill::') && !release(readFileSync(HPP, 'utf8')).includes('namespace'), 'the header is empty there');
  assert.ok(release(readFileSync(join(ENGINE, USERS[0]!), 'utf8')).includes('self->mViewer->advance(timeManager.getRenderingSimulationTime());'), 'a release keeps the game\'s clock');
});

test('OT3-1193: a hold begins with a new rain and a flat ring map, no lightning, one wind, and a time of its own for the shaders', opts, () => {
  const read = (f: string) => readFileSync(join(ENGINE, f), 'utf8');
  srcMatch(read(USERS[2]!), /still\.held\(\) && sStillRun != still\.run\(\)\)[\s\S]{0,120}if \(mRainNode\)\s*\{\s*destroyRain\(\);\s*createRain\(\);/);
  srcMatch(read(USERS[3]!), /seedDrops\(\);[^\n]*\n#endif\n\s*return ConstantRateCounter::numParticlesToCreate\(dt\);/);
  srcMatch(read(USERS[1]!), /mAsleep = true;\s*mRemainingWaveTime = 0;\s*frameDuration = 1\.5 \/ updateFrequency;/);
  const w = read(USERS[4]!);
  srcMatch(w, /held\(\)\)[^\n]*\n\s*return mFlashBrightness = 0\.f;/);
  srcMatch(w, /held\(\)\)[^\n]*\n\s*return targetSpeed;/);
  srcMatch(read(USERS[5]!), /getOrCreateUniform\("osg_SimulationTime", osg::Uniform::FLOAT\)[\s\S]*removeUniform\("osg_SimulationTime"\)/);
});

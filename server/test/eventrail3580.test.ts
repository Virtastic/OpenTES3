// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3580 (?eventrail=1, after OpenMW !5250): what a moving thing makes in one frame started in one place, so with few frames a
// second the trail of a spell was a row of clumps. nifosg/eventrail.hpp runs here on the host with a bolt that flies, stops,
// is turned off, goes out of the picture and is put elsewhere. How it looks is for the eye. Skips without openmw/ or a host compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const NIF = join(import.meta.dirname, '..', '..', 'openmw', 'components', 'nifosg');
const CXX = process.env.CXX || 'g++';
const engine = existsSync(NIF) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = !existsSync(NIF) ? engine : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

const DRIVER = `
#include "eventrail.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>
struct V { double x = 0; V operator-(const V& o) const { return { x - o.x }; } double length() const { return std::abs(x); } };
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #c); } } while (0)

struct Bolt // osgParticle's rules: the counter carries what is left over, the clock runs on while the emitter is off
{
    double mRate, mX = 0, mClock = 0, mCarry = 0;
    bool mEven = true;
    NifOsg::EvenTrail<V> mTrail;
    std::vector<double> mBorn;
    void frame(double dt, double speed, bool on = true)
    {
        mX += speed * dt;
        mClock += dt;
        if (!on)
            return;
        mCarry += mRate * dt;
        const int n = static_cast<int>(mCarry + 1e-9);
        mCarry -= n;
        mTrail.step(mClock, dt);
        if (n == 0)
            return;
        const V back = mTrail.move({ mX });
        for (int i = 0; i < n; ++i)
            mBorn.push_back(mX + (mEven ? back.x * mTrail.share(i, n) : 0));
    }
    double widest(std::size_t from) // the widest gap in the trail, against the even one
    {
        std::vector<double> b(mBorn.begin() + from, mBorn.end());
        std::sort(b.begin(), b.end());
        double w = 0;
        for (std::size_t i = 1; i < b.size(); ++i)
            w = std::max(w, b[i] - b[i - 1]);
        return w;
    }
};

int main()
{
    for (const double fps : { 60., 30., 20., 10. })
        for (const double rate : { 7., 40., 60., 200. })
        {
            Bolt even{ rate }, old{ rate };
            old.mEven = false;
            for (int i = 0; i < 5 * fps; ++i)
            {
                even.frame(1 / fps, 1000);
                old.frame(1 / fps, 1000);
            }
            const std::size_t first = static_cast<std::size_t>(std::ceil(rate / fps)); // the first frame has no way yet
            const double spacing = 1000 / rate, frame = 1000 / fps;
            CHECK(even.mBorn.size() == old.mBorn.size());
            CHECK(even.widest(first) <= spacing + frame + 1e-6); // to a frame where not every frame makes the same number
            if (rate / fps == std::floor(rate / fps))
                CHECK(std::abs(even.widest(first) - spacing) < 1e-6);
            CHECK(old.widest(first) >= frame - 1e-6);
            if (rate >= 3 * fps)
                CHECK(even.widest(first) < 0.6 * old.widest(first));
        }
    { // it stands still: all where they were
        Bolt b{ 60 };
        for (int i = 0; i < 20; ++i)
            b.frame(0.05, 0);
        CHECK(!b.mBorn.empty() && b.widest(0) == 0);
    }
    { // turned off for a second while it goes on: nothing is born on the way in between
        Bolt b{ 60 };
        for (int i = 0; i < 20; ++i)
            b.frame(0.05, 100);
        const double stopped = b.mX;
        for (int i = 0; i < 20; ++i)
            b.frame(0.05, 100, false);
        const double again = b.mX;
        for (int i = 0; i < 20; ++i)
            b.frame(0.05, 100);
        for (const double x : b.mBorn)
            CHECK(x <= stopped + 1e-9 || x >= again + 5 - 1e-9);
    }
    { // out of the picture for two seconds while it goes on: osgParticle makes up for them in one step, all of it here
        Bolt b{ 60 };
        for (int i = 0; i < 20; ++i)
            b.frame(0.05, 100);
        const std::size_t before = b.mBorn.size();
        b.frame(2, 100); // 200 units: less than sLongestWay
        CHECK(b.mBorn.size() > before + 100);
        for (std::size_t i = before; i < b.mBorn.size(); ++i)
            CHECK(b.mBorn[i] == b.mX);
        const std::size_t after = b.mBorn.size();
        b.frame(0.05, 100); // and the next frame has its way again
        CHECK(b.widest(after) > 1);
    }
    { // put elsewhere: no line drawn across
        Bolt b{ 60 };
        for (int i = 0; i < 20; ++i)
            b.frame(0.05, 100);
        b.mX += 5000;
        b.frame(0.05, 100);
        for (const double x : b.mBorn)
            CHECK(x < 200 || x > 5000);
    }
    { // frames of different lengths, one of them long
        Bolt b{ 40 };
        for (const double dt : { 0.05, 0.02, 0.2, 0.03, 0.05, 0.1 })
            b.frame(dt, 1000);
        CHECK(b.widest(2) < 60);
    }
    return failed;
}`;

test('a bolt leaves an even trail at 60 to 10 frames, and nothing where it was not', host, () => {
  const dir = tmpDir('omw-eventrail-'), src = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(src, DRIVER);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-Wno-missing-field-initializers', '-I', NIF, '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const run = spawnSync(exe, [], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout.slice(0, 2000));
});

test('the emitter: the clock at every step, the place before one is picked by chance, a copy of a model keeps the switch', engine, () => {
  const s = readFileSync(join(NIF, 'particle.cpp'), 'utf8');
  srcMatch(s, /mTrail\.step\(getCurrentTime\(\), dt\);\s*if \(n == 0\)\s*return;/);
  srcMatch(s, /osg::Matrix emitterToPs = ltw \* worldToPs;[^;]*mEvenTrail \? mTrail\.move\(emitterToPs\.getTrans\(\)\) : osg::Vec3d\(\);/);
  srcMatch(s, /, mEvenTrail\(copy\.mEvenTrail\)/);
  srcMatch(readFileSync(join(NIF, 'nifloader.cpp'), 'utf8'), /emitter->setEvenTrail\(Settings::shaders\(\)\.mWebEvenTrails\);/);
  srcMatch(readFileSync(join(NIF, '..', '..', 'files', 'settings-default.cfg'), 'utf8'), /^web even trails = false$/m);
});

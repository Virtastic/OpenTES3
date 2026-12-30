// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3165 (finding 1974): the feet of walking and running creatures slid on the page. The simulator says in each pose
// where in its stride a creature is, and the copy's animation is played to be there too. Here: the pose as netmanager.cpp
// packs it (its own lines, cut out) and inbounddecode.cpp reads it, and the rule of the speed (mwmp/stride.hpp). That the
// foot then stays where it is, is the Lua runner's (wasm-build/lua-tests/otherplayers.lua).
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const NET = join(MWMP, 'netmanager.cpp');
const CXX = process.env.CXX || 'c++';
const srcOpts = existsSync(NET) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(NET) ? srcOpts
  : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

/** netmanager.cpp's own packing of a pose. */
function packing(): string {
  const s = readFileSync(NET, 'utf8');
  const from = s.indexOf('        template <typename T>\n        void appendLE('), to = s.indexOf('        // OT3-764: the same clock');
  assert.ok(from > 0 && to > from, 'netmanager.cpp is not as this test knows it');
  return s.slice(from, to);
}

const driver = (pack: string): string => `
#include "inbounddecode.hpp"
#include "stride.hpp"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
using namespace MWMP;
namespace {
${pack}
int checks = 0, failed = 0;
void check(const char* what, bool ok) { ++checks; if (!ok && ++failed) std::printf("FAIL %s\\n", what); }
// The number that follows \`key\` in a decoded batch; -99: the key is not there.
double value(const std::string& body, const std::string& key)
{
    const std::string k = std::string(1, static_cast<char>(0x20 | key.size())) + key;
    const std::size_t at = body.find(k);
    if (at == std::string::npos) return -99;
    double v;
    std::memcpy(&v, body.data() + at + k.size() + 1, sizeof(v));
    return v;
}
std::string sent(float animVel, std::int32_t stamp, float stride)
{
    std::string f;
    appendLE<std::uint16_t>(f, 0x0200);
    appendLE<std::uint32_t>(f, 1);
    appendLE<std::uint32_t>(f, 5);
    appendLE<std::uint8_t>(f, 1);
    appendLE<std::uint32_t>(f, 77);
    appendLE<std::uint32_t>(f, 0);
    const std::size_t head = f.size();
    appendPose(f, 1.f, 2.f, 3.f, 0.5f, 0.f, 17, animVel, stamp, stride);
    check("a pose is as long as it was", f.size() == head + 20);
    std::uint32_t seq = 0;
    InboundEvent ev;
    check("the page reads the batch", decodeInbound(false, f, seq, ev) == InboundResult::Event);
    return ev.mBody;
}
}
int main()
{
    for (int gait = 0; gait < 8; ++gait)
        for (float part : { 0.f, 0.25f, 0.5f, 0.999f })
        {
            const std::string b = sent(1.f, 40000, gait + part);
            const double got = value(b, "stride");
            check("a stride arrives, its gait whole and its moment to 1/256", static_cast<int>(got) == gait && std::fabs(got - gait - part) <= 1 / 256.);
            check("the time of the pose is untouched by it", value(b, "st") == 40000);
            check("its byte is not read as a speed", value(b, "animVel") == -99);
        }
    const std::string still = sent(1.f, 40000, -1.f);
    check("no stride: none arrives", value(still, "stride") == -99);
    check("no stride: the speed as before", std::fabs(value(still, "animVel") - 1) < 0.01);
    check("no time, no stride", value(sent(1.f, -1, 4.5f), "stride") == -99);

    check("walks and runs are told", strideKind("walkforward") == 0 && strideKind("walkforward1h") == 0 && strideKind("walkback") == 1
        && strideKind("walkleft") == 2 && strideKind("walkright") == 3 && strideKind("runforward") == 4 && strideKind("runright") == 7);
    check("nothing else is", strideKind("") == -1 && strideKind("idle") == -1 && strideKind("swimwalkforward") == -1
        && strideKind("turnleft") == -1 && strideKind("attack1") == -1 && strideKind("walk") == -1);

    // A copy that begins anywhere in the stride, a loop of 0.8 s that the creature plays at 1.25: at 60 and at 20 pictures a second.
    for (float dt : { 1 / 60.f, 1 / 20.f })
        for (float begin : { 0.f, 0.3f, 0.49f, 0.51f, 0.9f })
        {
            const float length = 0.8f, rate = 1.25f / length;
            float phase = begin, off = 1.f, slowest = 100.f, fastest = 0.f;
            for (int i = 0; i * dt < 1.5f; ++i)
            {
                const float t = i * dt;
                const float mult = strideSpeed(phase, t * rate - std::floor(t * rate), rate, length, dt);
                slowest = std::min(slowest, mult);
                fastest = std::max(fastest, mult);
                phase += mult * dt / length;
                phase -= std::floor(phase);
                off = phase - (t + dt) * rate;
                off = std::fabs(off - std::floor(off + 0.5f));
            }
            check("the legs are in step within one and a half seconds", off < 0.01f);
            check("...they never stood and never raced", slowest > 0.62f && fastest < 2.51f);
        }
    check("nothing to go by", strideSpeed(0.f, 0.5f, 0.f, 1.f, 0.1f) == -1.f && strideSpeed(0.f, 0.5f, 1.f, 0.f, 0.1f) == -1.f
        && strideSpeed(0.f, 0.5f, 1.f, 1.f, 0.f) == -1.f);
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('OT3-3165: a pose carries the stride of its creature, and a copy comes into step', opts, () => {
  assert.ok(existsSync(join(MWMP, 'stride.hpp')), 'a pose says nothing of the stride (no mwmp/stride.hpp)');
  const out = tmpDir('omw-stride-');
  try {
    const main = join(out, 'main.cpp'), exe = join(out, 'stride');
    writeFileSync(main, driver(packing()));
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-I', MWMP, '-o', exe, main, join(MWMP, 'inbounddecode.cpp')], { encoding: 'utf8', timeout: 120_000 });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(0, 4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-3165: the simulator reads it off the playing animation, and only a creature\'s copy is played by it', srcOpts, () => {
  const b = readFileSync(join(MWMP, 'luabindings.cpp'), 'utf8');
  srcMatch(b, /= cls\.isNpc\(\) \? nullptr : [^\n]*getAnimation\(ptr\)\)\s*\{\s*const std::string_view group = anim->getActiveGroup\(MWRender::BoneGroup_LowerBody\);/);
  srcMatch(b, /e\.get_or\("stride", -1\.f\) \}\);/, 'the batch takes it from the pose');
  srcMatch(readFileSync(NET, 'utf8'), /e\.mAnimVel, stamp, e\.mStride\);/, 'and packs it');
  const c = readFileSync(join(APP, 'mwmechanics', 'character.cpp'), 'utf8');
  const own = c.indexOf('mAnimation->adjustSpeedMult(mCurrentMovement, std::min(maxSpeedMult, speedMult));');
  const stride = c.indexOf('MWMP::strideSpeed(phase, want, stride->mRate, length, duration)');
  assert.ok(own > 0 && stride > own && stride - own < 1200, 'after the speed every body has');
  srcMatch(c.slice(own, stride), /cls\.isNpc\(\) \? nullptr/);
  srcMatch(c.slice(own, stride), /strideKind\(mCurrentMovement\) == static_cast<int>\(stride->mStride\)/, 'only in the same gait');
  const max = /sStrideMaxSpeed = (\d+)\.f/.exec(readFileSync(join(MWMP, 'stride.hpp'), 'utf8'));
  const lua = /friend\.STRIDE_MAX = (\d+) /.exec(readFileSync(join(APP, '..', '..', 'files', 'data', 'scripts', 'mp', 'puppet.lua'), 'utf8'));
  assert.ok(max && lua && max[1] === lua[1], 'the engine lets a copy go as fast as the script asks');
});

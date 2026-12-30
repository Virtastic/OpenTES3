// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3385: rain that turned into a thunderstorm thinned out to nothing halfway, under a dark sky, and came again. The part
// of WeatherManager::calculateTransitionResult that says how much falls is compiled for the host and run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const SRC = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp');
const CXX = process.env['CXX'] || 'c++';
const ready = existsSync(SRC) && spawnSync(CXX, ['--version'], { stdio: 'ignore' }).status === 0;

test('the same rain goes on from one weather to the next, another one fades out and in', ready ? {} : { skip: 'no engine tree or no host compiler' }, () => {
  const s = readFileSync(SRC, 'utf8'), fn = s.slice(s.indexOf('inline void WeatherManager::calculateTransitionResult('));
  const from = fn.indexOf('        if (factor < threshold)'), to = fn.indexOf('\n    }\n', from);
  assert.ok(from > 0 && to > from, 'the part that chooses what falls');
  const part = fn.slice(from, to), fields = new Set([...part.matchAll(/current\.(m\w+)/g)].map((m) => m[1]!));
  const text = ['mParticleEffect', 'mRainEffect'];
  const dir = tmpDir('rainchange-');
  try {
    writeFileSync(join(dir, 'r.cpp'), `#include <cstdio>
#include <string>
struct Result { std::string mParticleEffect, mRainEffect; float mAmbientSoundVolume = 0, mPrecipitationAlpha = 1; ${[...fields].filter((f) => !text.includes(f)).map((f) => `int ${f} = 0;`).join(' ')} };
static Result change(const Result& current, const Result& other, float factor, float threshold) { Result mResult; ${part}
 return mResult; }
static float falls(const Result& a, const Result& b, float f, float t) { return change(a, b, f, t).mPrecipitationAlpha; }
static float heard(const Result& a, const Result& b, float f, float t) { return change(a, b, f, t).mAmbientSoundVolume; }
int main() {
 Result clear, rain, thunder, ash, blight, snow; rain.mRainEffect = thunder.mRainEffect = "raindrop"; ash.mParticleEffect = "ash"; blight.mParticleEffect = "blight"; snow.mParticleEffect = "snow";
 float rainLeast = 1, ashLeast = 1, quiet = 1; for (int i = 0; i <= 100; ++i) { rainLeast = std::min(rainLeast, std::min(falls(rain, thunder, i / 100.f, 0.6f), falls(thunder, rain, i / 100.f, 0.6f))); ashLeast = std::min(ashLeast, falls(ash, blight, i / 100.f, 0.5f)); quiet = std::min(quiet, std::min(heard(rain, thunder, i / 100.f, 0.6f), heard(thunder, rain, i / 100.f, 0.6f))); }
 std::printf("%.2f %.2f %.2f %.2f %.2f %.2f %.2f %.2f %.2f", rainLeast, ashLeast, falls(clear, rain, 0.f, 0.6f) , falls(clear, rain, 0.8f, 0.6f), falls(rain, snow, 0.3f, 0.5f), falls(rain, clear, 0.59f, 0.6f), quiet, heard(rain, thunder, 0.f, 0.6f), heard(rain, clear, 0.59f, 0.6f)); }
`.replace('#include <string>', '#include <string>\n#include <algorithm>'));
    const cc = spawnSync(CXX, ['-std=c++20', '-o', join(dir, 'r'), join(dir, 'r.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const [rain, ash, , starts, toSnow, ends, quiet, full, silent] = spawnSync(join(dir, 'r'), [], { encoding: 'utf8' }).stdout.split(' ').map(Number);
    assert.equal(rain, 1, 'rain to thunder and back: it never thins out');
    assert.ok(ash! < 0.05, 'ash to blight: the dust changes its mesh, so it fades out and in');
    assert.ok(Math.abs(starts! - 0.5) < 0.01, 'out of a clear sky it comes from nothing');
    assert.ok(Math.abs(toSnow! - 0.4) < 0.01, 'rain to snow: the drops thin out first');
    assert.ok(ends! < 0.05, 'and it stops when the sky clears');
    assert.deepEqual([quiet, full], [0.5, 1], 'rain that goes on is heard all the time');
    assert.ok(silent! < 0.05, 'rain that stops falls silent');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1530: OpenMW's own mends taken over. The moon model (!5608) is compiled for the host and asked with the values we ship;
// the others are held by their place in the source, because they need the whole engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), APP = join(ROOT, 'openmw', 'apps', 'openmw');
const opts = existsSync(join(APP, 'mwworld', 'weather.cpp')) && existsSync(join(ROOT, 'fsroot', 'openmw.cfg')) ? {} : { skip: 'openmw/ is not part of the server image' };
const CXX = process.env['CXX'] || 'c++';
const read = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8');

/** One night after another: [angle, phase, alpha] of a moon for every quarter of an hour of `days` days. */
function moon(name: string, days: number): number[][] | null {
  const hpp = read('mwworld', 'weather.hpp'), cpp = read('mwworld', 'weather.cpp');
  const decl = /class MoonModel\s*\{[\s\S]*?\n    \};/.exec(hpp)?.[0];
  const from = cpp.indexOf('    MoonModel::MoonModel(const std::string& name)'), to = cpp.indexOf('\n    WeatherManager::WeatherManager(', from);
  const divide = /        float safeDivide\([\s\S]*?\n        \}\n/.exec(cpp)?.[0];
  assert.ok(decl && divide && from > 0 && to > from, 'the moon model');
  const cfg = [...readFileSync(join(ROOT, 'fsroot', 'openmw.cfg'), 'utf8').matchAll(/^fallback=(Moons_\w+|Weather_Sun(?:rise|set)_Time),([-\d.]+)/gm)];
  const dir = tmpDir('moon-');
  try {
    writeFileSync(join(dir, 'm.cpp'), `#include <algorithm>
#include <cmath>
#include <cstdio>
#include <limits>
#include <map>
#include <string>
namespace Fallback { struct Map { static float getFloat(const std::string& k) { static const std::map<std::string, float> m{ ${cfg.map((m) => `{"${m[1]}", ${Number(m[2])}}`).join(', ')} }; return m.at(k); } }; }
namespace MWRender { struct MoonState { enum class Phase { Full, WaningGibbous, ThirdQuarter, WaningCrescent, New, WaxingCrescent, FirstQuarter, WaxingGibbous }; float mRotationFromHorizon, mRotationFromNorth; Phase mPhase; float mShadowBlend, mMoonAlpha; }; }
struct TimeStamp { float h; int d; float getHour() const { return h; } int getDay() const { return d; } };
namespace { ${divide} }
${decl}
${cpp.slice(from, to).replace(/^\s*\/\/\/.*$/gm, '')}
int main() { const MoonModel m("${name}"); for (int d = 16; d < 16 + ${days}; ++d) for (int q = 0; q < 96; ++q) { const auto s = m.calculateState({ q / 4.f, d }); std::printf("%g %d %g\\n", s.mRotationFromHorizon, static_cast<int>(s.mPhase), s.mMoonAlpha); } }
`);
    const cc = spawnSync(CXX, ['-std=c++20', '-o', join(dir, 'm'), join(dir, 'm.cpp')], { encoding: 'utf8' });
    if (cc.error) return null;
    assert.equal(cc.status, 0, cc.stderr.slice(0, 3000));
    return spawnSync(join(dir, 'm'), [], { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' ').map(Number));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('!5608: both moons never jump or change their phase in sight, and come round every 24 days', opts, (t) => {
  for (const name of ['Masser', 'Secunda']) {
    const m = moon(name, 49);
    if (!m) return t.skip('no host C++ compiler');
    assert.equal(m.length, 49 * 96);
    let seen = 0, jumps = 0, changes = 0, odd = 0;
    for (let i = 1; i < m.length; i++) {
      const [a, p, alpha] = m[i]!, [a0, p0, alpha0] = m[i - 1]!;
      if (alpha! > 0) seen++;
      if (alpha! > 0 && alpha0! > 0) { if (Math.abs(a! - a0!) > 5) jumps++; if (p !== p0) changes++; }
      const later = m[i + 24 * 96];
      if (later && (Math.abs(later[0]! - a!) > 0.05 || later[1] !== p)) odd++;
    }
    assert.ok(seen > 200, `${name} is in the sky at all: ${seen} quarters of an hour`);
    assert.deepEqual([jumps, changes, odd], [0, 0, 0], `${name}: jumps in sight, phases changed in sight, quarters unlike those 24 days on`);
  }
});

test('!5636: the stars stand where the clock of the sky puts them, for two friends alike', opts, () => {
  const sky = read('mwrender', 'sky.cpp');
  srcMatch(sky, /const MWWorld::TimeStamp time = timeManager\.getSkyTimeStamp\(\);\s*const double rollAngle = \(time\.getDay\(\) \* 24\.0 \+ time\.getHour\(\)\) \* osg::DegreesToRadians\(-360\.0\) \/ 96\.0;/);
  srcNoMatch(sky + read('mwrender', 'sky.hpp'), /mAtmosphereNightRoll/);
});

test('!5470, !5401, !5652: levels of detail and saved particles', opts, () => {
  const paging = read('mwrender', 'objectpaging.cpp'), nif = readFileSync(join(ROOT, 'openmw', 'components', 'nifosg', 'nifloader.cpp'), 'utf8');
  assert.equal(paging.split('mDistances = lodDistances / ref.mScale;').length - 1, 2);
  srcMatch(paging, /lodDistances = activeGrid \? LODRange\{ 0\.f, std::numeric_limits<float>::max\(\) \}/);
  srcMatch(nif, /handleQueuedParticleEmitters\(created, nif\);\s*RemoveLodOverlapVisitor removeLodOverlaps;\s*created->accept\(removeLodOverlaps\);/);
  assert.equal(nif.split('applyToSavedParticles(*program, *affector);').length - 1, 2);
  assert.ok(nif.indexOf('partsys->update(0.0, nv);') > nif.indexOf('handleParticlePrograms(partctrl->mModifier'), 'after the programs');
});

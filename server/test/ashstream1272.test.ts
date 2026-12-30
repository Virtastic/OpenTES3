// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1272, ?ashstream=1: the dust and flakes of an ash or blight storm stay in the air as the player walks (mwrender/stormanchor.hpp
// StormStream). The rule is run on the host over the six emitters of puffs meshes/ashcloud.nif has; the retail part checks those numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasGpp } from './glslhost';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const RENDER = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const DATA = process.env['OMW_MWDATA'] ?? join(ROOT, 'play', 'mwdata');
const here = existsSync(join(RENDER, 'stormanchor.hpp'));
const opts = here ? {} : { skip: 'openmw/ is not part of the server image' };

/** The puffs of the ash storm: speed downwind and life (NiParticleSystemController), and how far upwind they start. */
const PUFFS = [[375, 2.67, 547], [225, 3.33, 675], [75, 4, 675]];

// The wind blows to +y. Each emitter keeps 12 puffs in 12 slots; a slot is used again as soon as its puff is gone, as osgParticle does.
const SIM = `#include "stormanchor.hpp"
#include <cstdio>
#include <vector>
using namespace MWRender;
struct Puff { StormStream::Vec at; float age, life; };
struct Emitter { float x, y, speed, life; std::vector<Puff> puffs; StormStream stream; float since = 0; };
int main() {
  const float runs[][2] = { {0,0}, {300,0}, {-300,0}, {0,-300}, {0,300}, {212,212} };
  for (const auto& run : runs) {
    std::vector<Emitter> all;
    const float kinds[][3] = { ${PUFFS.map((p) => `{${p.join(',')}}`).join(', ')} }, sides[] = { 200, 712, 1224 };
    for (int k = 0; k < 3; ++k) for (int s = -1; s <= 1; s += 2) all.push_back({ s * sides[k], -kinds[k][2], kinds[k][0], kinds[k][1] });
    const float dt = 1.f / 30.f; double near = 0, ahead = 0, slip = 0, least = 1, startNear = 1; long n = 0, frames = 0;
    const float way = std::hypot(run[0], run[1]);
    for (int f = 0; f < 30 * 60; ++f) {
      const StormStream::Vec step{ run[0] * dt, run[1] * dt, 0 };
      for (auto& e : all) {
        e.stream.begin(step, dt);
        for (e.since += dt; e.since >= e.life / 12; e.since -= e.life / 12) {
          std::size_t i = 0; while (i < e.puffs.size() && e.puffs[i].age <= e.puffs[i].life) ++i;
          if (i == e.puffs.size()) e.puffs.emplace_back();
          e.puffs[i] = { { e.x, e.y, 116 }, 0, e.life };
        }
        for (std::size_t i = 0; i < e.puffs.size(); ++i) {
          Puff& p = e.puffs[i]; if (p.age > p.life) continue;
          const bool fresh = p.age == 0; p.age += dt; p.at[1] += e.speed * dt; const auto was = p.at;
          const float alpha = e.stream.hold(i, p.age, p.life, p.at);
          if (f < 600) continue;
          if (fresh) startNear = std::min<double>(startNear, 1 - alpha);
          else { slip += std::hypot(p.at[0] - was[0] + step[0], p.at[1] - was[1] + step[1]) / dt; ++n; if (p.age > 0.5f + dt) least = std::min<double>(least, alpha); }
        }
      }
      if (f < 600) continue;
      ++frames;
      for (auto& e : all) for (auto& p : e.puffs) if (p.age <= p.life && std::hypot(p.at[0], p.at[1]) < 900) {
        ++near; if (way > 0 && p.at[0] * run[0] + p.at[1] * run[1] > 0) ++ahead; }
    }
    std::printf("%g %g %.2f %.3f %.4f %.2f %.2f\\n", run[0], run[1], near / frames, ahead / near, slip / n, startNear, least);
  }
  StormStream one; StormStream::Vec at{ 100, 200, 0 };
  one.begin({ 0, 0, 0 }, 0.03f); one.hold(0, 1, 3, at); one.begin({ 60000, 0, 0 }, 0.03f); one.hold(0, 1.03f, 3, at);
  std::printf("jump %g %g\\n", at[0], at[1]);
  // The camera goes from the first to the third person beside one who stands; ten puffs are born in the next frame.
  StormStream two; two.begin({ 0, 0, 0 }, 1 / 60.f); two.begin({ 192, 0, 0 }, 1 / 60.f); two.begin({ 0, 0, 0 }, 1 / 60.f);
  float off = 0;
  for (std::size_t i = 0; i < 10; ++i) { StormStream::Vec p{ 0, 0, 0 }; two.hold(i, 0, 4, p); off = std::max(off, std::hypot(p[0], p[1])); }
  std::printf("camera %g\\n", off);
}
`;

test('dust stays where it is in the world while the player runs, and none is missing before or behind', here && hasGpp ? {} : { skip: 'no g++ or no openmw/' }, () => {
  const dir = tmpDir('ashstream-');
  writeFileSync(join(dir, 't.cpp'), SIM);
  const c = spawnSync(process.env['CXX'] || 'g++', ['-std=c++20', '-O1', '-I', RENDER, join(dir, 't.cpp'), '-o', join(dir, 't')], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr.slice(0, 2000));
  const lines = spawnSync(join(dir, 't'), { encoding: 'utf8' }).stdout.trim().split('\n');
  const rows = lines.slice(0, 6).map((l) => l.split(' ').map(Number)), standing = rows[0]![2]!;
  assert.ok(standing > 15, `the storm of one who stands: ${lines[0]}`);
  for (const [vx, vy, near, ahead, slip, thin, full] of rows as number[][]) {
    const what = `running ${vx},${vy}: ${near} near (standing ${standing}), ${ahead} of them ahead, slip ${slip}, a new one lacks ${thin} of its alpha, a grown one has ${full}`;
    assert.ok(slip! < 0.5, what);
    assert.equal(full, 1, what);
    if (!vx && !vy) { assert.equal(thin, 0, `one who stands sees the storm as before: ${what}`); continue; }
    assert.ok(near! > standing * 0.55 && near! < standing * 1.5, what);
    // Standing, most of it is upwind. Whoever runs with the wind must still have some before him.
    assert.ok(ahead! > 0.12, what);
    assert.ok(thin! > 0.8, `a new one may start in full view, so it comes in slowly: ${what}`);
  }
  assert.equal(lines[6], 'jump 100 200', 'after a teleport the storm is there');
  const off = Number(lines[7]?.split(' ')[1]);
  assert.ok(off < 200, `a camera that moves 192 units at once is no walk: puffs of 4 s start ${off} units off`);
});

test('only ash and blight get the rule, only with the switch, and after the alpha it thins', opts, () => {
  const sky = readFileSync(join(RENDER, 'sky.cpp'), 'utf8');
  srcMatch(sky, /addOperator\(new WeatherAlphaOperator\(mPrecipitationAlpha, false\)\);\s+if \(Settings::game\(\)\.mWebAshStream && storm\s+&& mCurrentParticleEffect != Settings::models\(\)\.mWeatherblizzard\.get\(\)\)\s+program->addOperator\(new StormStreamOperator\(mCamera\)\);/);
  srcMatch(readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /\nweb ash stream = false\n/);
});

const bsa = join(DATA, 'Morrowind.bsa');
test('the retail ash and blight storms are the storm of this test', here && existsSync(bsa) ? {} : { skip: 'needs the retail data' }, async () => {
  const { openArchives } = await import(join(ROOT, 'server', 'tools', 'mesh-cost.mjs'));
  const a = openArchives([bsa]);
  try {
    for (const name of ['ashcloud', 'blightcloud']) {
      const b: Buffer = a.read(`meshes\\${name}.nif`), s = b.toString('latin1'), found = new Set<string>();
      for (let at = s.indexOf('NiParticleSystemController'); at >= 0; at = s.indexOf('NiParticleSystemController', at + 1)) {
        const f = (o: number) => Math.round(b.readFloatLE(at + 26 + o) * 100) / 100;
        found.add(`${f(26)} ${f(95)}`); // speed, life
      }
      for (const [speed, life] of PUFFS) assert.ok(found.has(`${speed} ${life}`), `${name}: ${speed} units a second for ${life} s; found ${[...found].join(', ')}`);
    }
  } finally { a.close?.(); }
});

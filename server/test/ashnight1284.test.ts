// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1284 (?ashnight=1): the puffs of an ash storm have an emission of 0.22, 0.14, 0, the same at midnight as at noon, and
// stood in the night as orange blobs. Now it takes the light of the hour. The engine's own function runs on the host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const OMW = join(import.meta.dirname, '..', '..', 'openmw');
const CXX = process.env.CXX || 'g++';
const engine = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = !existsSync(OMW) ? engine : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]): string => readFileSync(join(OMW, ...p), 'utf8');

test('noon as before; at night under half, and no longer orange', host, () => {
  const cfg = read('files', 'openmw.cfg');
  const colour = (what: string, hour: string) => new RegExp(`^fallback=Weather_Ashstorm_${what}_${hour}_Color,(\\d+),(\\d+),(\\d+)`, 'm').exec(cfg)!.slice(1).map(Number);
  const light = (hour: string) => colour('Ambient', hour).map((v, i) => (v + colour('Sun', hour)[i]!) / 255);
  const dir = tmpDir('omw-ashnight-'), src = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(src, `#include "components/sceneutil/webclamps.hpp"\n#include <cstdio>\nint main() { float n, d; while (std::scanf("%f %f", &n, &d) == 2) std::printf("%.4f\\n", SceneUtil::WebClamps::shareOfDay(n, d)); }`);
  const cc = spawnSync(CXX, ['-std=c++20', '-I', OMW, '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const day = light('Day'), glow = [0.22, 0.14, 0];
  const share = (now: number[]) => spawnSync(exe, [], { encoding: 'utf8', input: now.map((v, i) => `${v} ${day[i]}`).join('\n') }).stdout.trim().split('\n').map(Number);
  assert.deepEqual(share(day), [1, 1, 1]);
  assert.deepEqual(share([9, 9, 9]), [1, 1, 1], 'never more than by day, not in a flash of lightning');
  const night = share(light('Night')).map((v, i) => v * glow[i]!), dusk = share(light('Sunset')).map((v, i) => v * glow[i]!);
  assert.ok(night[0]! + night[1]! < 0.5 * (glow[0]! + glow[1]!), `night: ${night}`);
  assert.ok(night[0]! < 1.1 * night[1]!, `not orange: ${night}`);
  assert.ok(dusk[0]! > night[0]! && dusk[0]! < glow[0]!, `sunset lies between: ${dusk}`);
  const zero = spawnSync(exe, [], { encoding: 'utf8', input: '0 0' }).stdout.trim();
  assert.equal(Number(zero), 1, 'a weather without light by day keeps its glow');
});

test('the engine: only the ash storm, only with the switch, on states of its own, each frame from the weather', engine, () => {
  const sky = read('apps', 'openmw', 'mwrender', 'sky.cpp'), weather = read('apps', 'openmw', 'mwworld', 'weather.cpp');
  srcMatch(sky, /recreateShaders\(mParticleNode\);\s*if \(Settings::shaders\(\)\.mWebAshNight\s*&& mCurrentParticleEffect == Settings::models\(\)\.mWeatherashcloud\.get\(\)\)\s*\{\s*CollectGlowVisitor visitor\(mAshGlow\);/);
  const visitor = sky.slice(sky.indexOf('class CollectGlowVisitor'), sky.indexOf('class SkyRTT'));
  srcMatch(visitor, /osg_FrontMaterial_emission/); // what WebGL2 and WebGPU read
  srcMatch(visitor, /new osg::StateSet\(\*old, osg::CopyOp::SHALLOW_COPY\)[\s\S]*new osg::Uniform\(name, glow\)[\s\S]*setStateSet\(stateset\)/); // the template's are shared
  srcMatch(sky, /mAshGlow\.clear\(\);[\s\S]{0,200}?if \(mParticleEffect\)/);
  assert.ok(sky.lastIndexOf(': mAshGlow)') > sky.indexOf('CollectGlowVisitor visitor(mAshGlow)'), 'set in the same call that makes them');
  srcMatch(weather, /mShareOfDay = lerp\(current\.mShareOfDay, other\.mShareOfDay, factor\);/);
  srcMatch(weather, /getDayValue\(\) \+ current\.mSunColor\.getDayValue\(\)/);
  srcMatch(read('files', 'settings-default.cfg'), /\nweb ash night = false\n/);
});

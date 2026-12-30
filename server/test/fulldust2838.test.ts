// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2838, ?fulldust=1: the dust of storms and the flakes of snow fade near the eye by the distance alone. The other rule also takes the
// angle to the particle's normal, which is one fixed direction, so the dust depended on where one looked. The shader's own function runs here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { glslCut, hasGpp, runGlsl } from './glslhost';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..'), SOFT = ['lib', 'particle', 'soft.glsl'];
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const have = existsSync(join(ROOT, 'openmw', 'files'));
const opts = have ? {} : { skip: 'openmw/ is not part of the server image' };
const host = have && hasGpp ? {} : { skip: 'openmw/ or g++ is absent' };

test('a negative depth fades by the distance alone; a positive one as before, by the angle too', host, () => {
  const soft = read('openmw', 'files', 'shaders', ...SOFT).replace(/#if @reverseZ[\s\S]*?#endif/, '').replace(/\bin (vec3|float)\b/g, '$1');
  const quick = glslCut(read('openmw', 'files', 'shaders', 'lib', 'util', 'quickstep.glsl'), 'float quickstep(', 'quickstep');
  // Straight ahead, nothing behind the particle: depth 1 is the far plane. c: the cosine between the line of sight and the normal.
  const out = runGlsl(`${quick}\n${glslCut(soft, 'float viewDepth(', 'calcSoftParticleFade')}`, `
    auto fade = [](float d, float c, bool on, float depth) { return calcSoftParticleFade(vec3(0, 0, -1), vec3(0, 0, -d), vec3(std::sqrt(1 - c * c), 0, -c), 1.f, 10000.f, 1.f, 400.f, on, depth); };
    for (float c : { 0.f, .5f, 1.f }) std::printf("%.3f %.3f %.3f %.3f %.3f\\n", fade(1000, c, true, -200), fade(100, c, true, -200), fade(1, c, true, -200), fade(1000, c, true, 450), fade(1000, c, false, 300));`);
  const rows = out.map((l) => l.split(' ').map(Number));
  for (const r of rows) assert.deepEqual([r[0], r[1], r[2], r[4]], [0.845, 0.37, 0, 0.845], 'whole at 1,000 units, 0.44 of it at half the depth, none at the eye, whichever way the normal points');
  assert.deepEqual(rows.map((r) => r[3]), [0, 0.251, 0.845], 'the rule before: nothing is left at a right angle');
});

const LOOKS = join(ROOT, 'wasm-build', 'outdoor-looks.mjs');
test('the pictures look along the thinnest and the thickest direction, mirrored about the storm', have && existsSync(LOOKS) ? {} : { skip: 'openmw/ or wasm-build/ is absent' }, async () => {
  const m = await import(LOOKS), weather = read('openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp');
  srcMatch(weather, /redMountainPos = osg::Vec3f\(25000\.f, 70000\.f, 0\.f\);\s*stormDirection = \(playerPos - redMountainPos\);/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp'), /mWeatherblizzard\.get\(\)\)\s*quat\.makeRotate\(osg::Vec3f\(-1, 0, 0\), mStormParticleDirection\);/);
  // How squarely a view meets the particles' normal; it lies at (1, 1) in the model, whose own wind is `wind`, turned with the storm that blows towards `to`.
  const rad = Math.PI / 180, meets = (yaw: number, wind: number, to: number) => Math.abs(Math.cos((yaw - (45 - wind + to)) * rad));
  const scene = (name: string) => m.LOOKS.fulldust.scenes.find((s: { name: string }) => s.name === name);
  const into = m.intoStorm(scene('dust-into'));
  assert.equal(into, 69.4);
  for (const [kind, axis, wind] of [['dust', into, 0], ['bliz', 180, -90], ['snow', 90, null]] as const) {
    const [thin, thick] = [scene(`${kind}-thin`).yaw, scene(`${kind}-thick`).yaw], to = wind === null ? 0 : axis - 180;
    assert.ok(meets(thin, wind ?? 0, to) < 0.01 && meets(thick, wind ?? 0, to) > 0.99, `${kind}: ${thin} and ${thick}`);
    assert.ok(Math.abs(Math.abs(thin - axis) - 45) < 0.01 && Math.abs(thin + thick - 2 * axis) < 0.01, `${kind}: mirrored`);
  }
});

test('both shader trees have it, and the storm asks for it only with the switch', opts, () => {
  const body = (s: string) => s.slice(s.indexOf('#ifndef'));
  assert.equal(body(read('openmw', 'files', 'shaders', ...SOFT)) === body(read('fsroot', 'resources', 'shaders', ...SOFT)), true, 'the copies are alike');
  srcMatch(read('openmw', 'components', 'sceneutil', 'extradata.cpp'), /config\.mByAngle \? config\.mFalloffDepth : -config\.mFalloffDepth/);
  srcMatch(read('openmw', 'components', 'sceneutil', 'extradata.hpp'), /bool mByAngle = true;/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp'), /const bool full = Settings::shaders\(\)\.mWebFullDust;[\s\S]{0,300}?\.mByAngle = !full/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb full dust = false\n/);
  // Every storm goes through that one place, and only surfaces with real normals ask for the rule by the angle elsewhere.
  assert.equal((read('openmw', 'components', 'nifosg', 'nifloader.cpp').match(/\.mFalloff = true/g) ?? []).length, 2, 'a material file and a shader property');
  // Why: a particle's normal is one direction, whatever the view.
  srcMatch(read('openmw', 'components', 'nifosg', 'particle.cpp'), /\(\*mNormalArray\.get\(\)\)\[0\] = osg::Vec3\(0\.3f, 0\.3f, 0\.3f\);/);
});

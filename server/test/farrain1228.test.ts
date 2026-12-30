// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1228, ?farrain=1: rain beyond the drops (sky.cpp createFarRain, compatibility/rainfar.frag). The shader's own functions run here on
// the host; how it looks, and what it costs, only a played run says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { glslCut, hasGpp, runGlsl } from './glslhost';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const TREES = [join(ROOT, 'openmw', 'files', 'shaders'), join(ROOT, 'fsroot', 'resources', 'shaders')];
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const frag = join(TREES[0]!, 'compatibility', 'rainfar.frag'), have = existsSync(frag);
const opts = have ? {} : { skip: 'openmw/ is not part of the server image' };

test('streaks fall and drift with the wind, and have no seam where a ring closes, where the rows repeat, or where the fall starts anew', have && hasGpp ? {} : { skip: 'openmw/ or g++ is absent' }, () => {
  const out = runGlsl(glslCut(readFileSync(frag, 'utf8'), 'const float FAR_COLUMNS', 'farRainCell'), `
    const float pi2 = 6.2831853f; float cover = 0, least = 1, most = 0, seam = 0, anew = 0, fall = 0, wind = 0; const int n = 40000;
    auto ring = [&](float round, float r, float z) { return vec4(round, r, z, std::cos(round * pi2)); };
    for (int i = 0; i < n; ++i) {
      const float round = fract(i * 0.61803f), z = 1800.f * (fract(i * 0.41421f) - 0.5f), r = i % 2 ? 900.f : 2500.f, ground = 700.f;
      const auto at = [&](float ro, float zz, float fallen, float drift) { return farRainStreak(farRainCell(ring(ro, r, zz), ground + zz, fallen, drift), 0.05f); };
      const float s = at(round, z, 5000, -0.1f);
      cover += s / n; least = min(least, s); most = max(most, s);
      seam = max(seam, std::fabs(at(0, z, 5000, -0.1f) - at(1, z, 5000, -0.1f)));
      anew = max(anew, std::fabs(at(round, z, 0, 0) - at(round, z, 2700.f * 512.f, 0)));
      fall = max(fall, std::fabs(at(round, z, 5000, 0) - at(round, z - 40, 5040, 0))); // 40 units later it is 40 lower
      // East of the eye (round 0) the way north is round: 40 lower it is 4 units farther south.
      const float e = 0.004f * (fract(i * 0.7f) - 0.5f);
      wind = max(wind, std::fabs(at(1 + e, z, 5000, -0.1f) - at(1 + e - 4.f / (pi2 * r), z - 40, 5040, -0.1f)));
    }
    std::printf("%.4f %.3f %.3f %.3f %.3f %.3f %.3f\\n", cover, least, most, seam, anew, fall, wind);`);
  const [cover, least, most, seam, anew, fall, wind] = out[0]!.split(' ').map(Number);
  assert.ok(cover! > 0.01 && cover! < 0.06 && least === 0 && most! > 0.9 && most! <= 1, `a few thin streaks: ${out[0]}`);
  for (const [name, off] of Object.entries({ seam, anew, fall, wind })) assert.ok(off! < 0.15, `${name}: ${out[0]}`);
});

test('one shader in both trees, drawn after the rain got its own, only with the switch and the map of the roofs', opts, () => {
  const body = (s: string) => s.slice(s.indexOf('#version')), sky = read('openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp');
  for (const x of ['vert', 'frag']) {
    const [a, b] = TREES.map((t) => body(readFileSync(join(t, 'compatibility', `rainfar.${x}`), 'utf8')));
    assert.equal(a === b, true, `rainfar.${x}: the copies are alike`);
    srcMatch(read('openmw', 'files', 'shaders', 'CMakeLists.txt'), new RegExp(`compatibility/rainfar\\.${x}\\n`));
    for (const [, name] of a!.matchAll(/^uniform \w+ (\w+);/gm)) if (!/^osg_|^orthoDepthMap$|^depthSpaceMatrix$/.test(name!)) assert.ok(sky.includes(`new osg::Uniform("${name}"`), name);
  }
  srcMatch(sky, /recreateShaders\(mRainNode\);[\s\S]{0,300}?createFarRain\(\);/);
  srcMatch(sky, /if \(!Settings::shaders\(\)\.mWebFarRain \|\| !mPrecipitationOcclusion\)\s+return;/);
  srcMatch(sky, /mFarRainFallen = std::fmod\(mFarRainFallen \+ duration \* [^;]+, 2700\.f \* 512\.f\);/); // the fall: summed, not time by speed
  srcMatch(sky, /rainRange\.x\(\) = std::max\(rainRange\.x\(\), 2\.f \* sFarRainNear \+ 100\.f\);/); // the first ring lies in the map
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb far rain = false\n/);
});

test('OT3-1209: with the curved sky the far rain has the colour of the sky behind it, asked for only where there is a streak', opts, () => {
  for (const t of TREES) {
    const f = readFileSync(join(t, 'compatibility', 'rainfar.frag'), 'utf8');
    srcMatch(f, /#include "lib\/sky\/horizon\.glsl"/);
    srcMatch(f, /vec3 air = farRainLook\.rgb;\n#if @useGLES\n\s*if \(gl_Fog\.density != 0\.0 && streak > 0\.0\)[^\n]*\n\s*air = airAlong\(farLook, osg_ViewMatrixInverse\);\n#endif\n\s*gl_FragData\[0\] = vec4\(air, streak\);/);
    srcMatch(readFileSync(join(t, 'compatibility', 'rainfar.vert'), 'utf8'), /farLook = modelToView\(gl_Vertex\)\.xyz;/);
  }
});

const LOOKS = join(ROOT, 'wasm-build', 'outdoor-looks.mjs');
test('its pictures have the splashes too, whose ground is looked up in the wider map, and its cost can be read on the run', existsSync(LOOKS) ? {} : { skip: 'wasm-build/ is absent' }, async () => {
  const p = (await import(LOOKS)).outdoorPlan({ looks: ['farrain'], tiers: ['mid'], scenes: ['rain-steps', 'rain-fields'] });
  assert.deepEqual(p.map((c: any) => c.query), [0, 1].map((on) => `&tier=mid&shelter=1&splash=1&farrain=${on}`));
  assert.deepEqual(p[0].groups.flatMap((g: any) => g.scenes).map((s: any) => [s.name, s.run ?? 0]).sort(), [['rain-fields', 6000], ['rain-steps', 0]]);
  srcMatch(read('wasm-build', 'mp-scenarios', 's2009-outdoor-looks-ab.mjs'), /if \(s\.run\) await c\.cmd\(`walk:0,1,\$\{sample \* 1000 \+ 2000\}/);
});

const KEYCHECK = join(ROOT, 'wasm-build', 'webgpu', 'keycheck.mjs');
test('the WebGPU bake has the new shader, and the check would miss it', have && existsSync(KEYCHECK) ? {} : { skip: 'openmw/ or wasm-build/ is absent' }, async () => {
  const k = await import(KEYCHECK), { permutations } = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs'));
  const of = (perms: unknown[][]) => k.check({ perms }).missing.filter((g: { key: string }) => /rainfar/.test(g.key)).length;
  const all = permutations() as unknown[][];
  assert.equal(of(all), 0);
  assert.equal(of(all.filter((p) => !/^rainfar/.test(String(p[0])))), 2, 'without it: the vertex and the fragment stage are gaps');
});

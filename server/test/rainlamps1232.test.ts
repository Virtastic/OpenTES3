// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1232, ?rainlamps=1: a lantern lights the rain round it (lib/core/lighting_vertex_impl.glsl, sky.cpp createRain). The shader's own
// lines run here on the host; that the rain gets its lamps in the game, and how it looks, only a played run says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { glslCut, hasGpp, runGlsl } from './glslhost';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const IMPL = ['lib', 'core', 'lighting_vertex_impl.glsl'], have = existsSync(join(ROOT, 'openmw', 'files', 'shaders', ...IMPL));
const opts = have ? {} : { skip: 'openmw/ is not part of the server image' };

test('a lamp lights every drop round it alike, and three times as much the one it stands behind', have && hasGpp ? {} : { skip: 'openmw/ or g++ is absent' }, () => {
  const util = read('openmw', 'files', 'shaders', 'lib', 'light', 'util.glsl').replace(/@(?:classicFalloff|lightingMethodClustered)/g, '0');
  const impl = read('openmw', 'files', 'shaders', ...IMPL), at = impl.indexOf('#if @rainPointLighting\n'), rain = impl.slice(impl.indexOf('\n', at), impl.indexOf('#else', at));
  assert.ok(at > 0 && rain.length > 100, 'the rain\'s own lines');
  const cut = (from: string, last: string) => glslCut(util, from, last).replace(/\binout (vec3|float) /g, '$1& ');
  const glsl = `struct PointLight { vec4 position, diffuse, ambient; vec3 specular; float constant, linear, quadratic, radius; };
${cut('float fade(', 'lambert')}
${cut('float darkShare(', 'specularIntensity')}
${cut('float calcAttenuation(', 'calcAttenuation')}
${cut('float clusterFade(', 'calcPointLighting')}
void rainOne(PointLight light, vec3 viewDir, vec3 viewPos, float shininess, vec3& diffuseLight, vec3& ambientLight, vec3& specularLight, float& roomShare) {${rain}}`;
  // The eye is at the origin and looks along -z; the drop is 200 units off, the lamp 100 from the drop.
  const out = runGlsl(glsl, `
    auto lit = [](vec3 off) {
      const vec3 drop(0, 0, -200), at = drop + off; vec3 d, a, s; float room = 1;
      PointLight light{ vec4(at, 1), vec4(1, .5f, .2f, 0), vec4(0.f), vec3(0.f), 1.f, 0.f, 0.f, 223.f };
      rainOne(light, normalize(drop), drop, 1.f, d, a, s, room);
      return d.x;
    };
    std::printf("%.3f %.3f %.3f %.3f %.3f %.3f\\n", lit(vec3(0, 0, -100)), lit(vec3(100, 0, 0)), lit(vec3(0, 100, 0)), lit(vec3(0, -100, 0)), lit(vec3(0, 0, 100)), lit(vec3(0, 0, -230)));`);
  assert.deepEqual(out[0]!.split(' ').map(Number), [3, 1, 1, 1, 1, 0], 'behind the drop, right, above, below, at the eye, out of reach');
});

test('only the rain gets it, with a light list of its own, and only with the switch', opts, () => {
  const sky = read('openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp'), body = (s: string) => s.slice(s.indexOf('#ifndef'));
  assert.equal(body(read('openmw', 'files', 'shaders', ...IMPL)) === body(read('fsroot', 'resources', 'shaders', ...IMPL)), true, 'the copies are alike');
  srcMatch(sky, /if \(lamps\)\s*\{[\s\S]{0,200}?new SceneUtil::LightListCallback\);\s+lit->addChild\(mRainParticleSystem\);/);
  assert.equal(sky.match(/"rainPointLighting"/g)?.length, 1);
  srcMatch(read('openmw', 'components', 'shader', 'shadermanager.cpp'), /\{ "rainPointLighting", "0" \}/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb rain lamps = false\n/);
});

const LOOKS = join(ROOT, 'wasm-build', 'outdoor-looks.mjs');
test('one picture has a torch in the hand, taken up after the pose and put away before the next scene', existsSync(LOOKS) ? {} : { skip: 'wasm-build/ is absent' }, async () => {
  const p = (await import(LOOKS)).outdoorPlan({ looks: ['rainlamps'], tiers: ['mid'] });
  assert.deepEqual(p[0].groups.flatMap((g: any) => g.scenes).filter((s: any) => s.holds).map((s: any) => [s.name, s.holds]), [['rain-torch', 'torch']]);
  const run = read('wasm-build', 'mp-scenarios', 's2009-outdoor-looks-ab.mjs'), up = run.indexOf('`equip:${s.holds}'), away = run.indexOf('`unequip:');
  assert.ok(up > run.indexOf('await atPose(ctx, c, s, { snap: false });') && up < run.indexOf('await shoot(c') && away > run.indexOf('out.shots[s.name] ='));
});

const KEYCHECK = join(ROOT, 'wasm-build', 'webgpu', 'keycheck.mjs');
test('the WebGPU bake has the lit rain, with and without roofs, and the check would miss it', have && existsSync(KEYCHECK) ? {} : { skip: 'openmw/ or wasm-build/ is absent' }, async () => {
  const k = await import(KEYCHECK), { permutations } = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs'));
  const all = permutations() as [string, Record<string, string>][];
  const of = (perms: unknown[]) => k.check({ perms }).missing.filter((g: { rule: string }) => /lamplight/.test(g.rule)).length;
  assert.equal(of(all), 0);
  assert.ok(of(all.filter(([, d]) => d['rainPointLighting'] !== '1')) >= 2);
});

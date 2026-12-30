// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1320, ?evenlight=1: blood, dust, steam and exhaust are lit from above, however their object was turned in the editor. The engine's
// own headers run here: which systems, and the normal that ends up pointing to the sky for any object and any camera.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasGpp } from './glslhost';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), ENGINE = join(ROOT, 'openmw');
const have = existsSync(join(ENGINE, 'components', 'nifosg', 'upnormal.hpp'));
const opts = have ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

function run(main: string): string[] {
  const dir = tmpDir('evenlight-'), cpp = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(cpp, `#include "${join(ENGINE, 'components', 'nifosg', 'upnormal.hpp')}"\n#include "${join(ENGINE, 'components', 'sceneutil', 'webclamps.hpp')}"\n#include <cstdio>\n${main}`);
  const c = spawnSync(process.env['CXX'] || 'g++', ['-std=c++20', '-O1', '-o', exe, cpp], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr.slice(0, 2000));
  return spawnSync(exe, { encoding: 'utf8' }).stdout.trim().split('\n');
}

test('the normal points to the sky for any object and any camera, scaled objects too', have && hasGpp ? {} : { skip: 'openmw/ or g++ is absent' }, () => {
  // osg matrices: a row vector times the matrix. The shader's normal is n * transpose(inverse(modelView)); for a turn and a scale
  // (or a stretch) along the model's axes the rows of modelView are at right angles, so that is n_i * row_i / |row_i|^2, summed.
  const out = run(String.raw`
struct M { double v[3][3]; double operator()(int i, int j) const { return v[i][j]; } };
M mul(const M& a, const M& b) { M r{}; for (int i = 0; i < 3; ++i) for (int j = 0; j < 3; ++j) for (int k = 0; k < 3; ++k) r.v[i][j] += a.v[i][k] * b.v[k][j]; return r; }
M turn(int axis, double a) { M r{ { { 1, 0, 0 }, { 0, 1, 0 }, { 0, 0, 1 } } }; int p = (axis + 1) % 3, q = (axis + 2) % 3; r.v[p][p] = r.v[q][q] = std::cos(a); r.v[p][q] = std::sin(a); r.v[q][p] = -std::sin(a); return r; }
int main() {
  double worst = 1;
  for (double yaw : { 0., 1., 2.5, 4. }) for (double tilt : { 0., 0.7, 3.1 }) for (double stretch : { 1., 2. }) for (double look : { 0., 2. }) for (double pitch : { -1.2, 0.3 }) {
    const M size{ { { 0.5, 0, 0 }, { 0, 0.5, 0 }, { 0, 0, 0.5 * stretch } } };
    const M view = mul(turn(2, look), turn(0, pitch - 1.5708)), mv = mul(mul(mul(size, turn(0, tilt)), turn(2, yaw)), view);
    const auto n = NifOsg::upNormal(mv, view);
    double seen[3]{}, length = 0, cosine = 0;
    for (int i = 0; i < 3; ++i) { double row = 0; for (int j = 0; j < 3; ++j) row += mv(i, j) * mv(i, j); for (int j = 0; j < 3; ++j) seen[j] += n[i] * mv(i, j) / row; }
    for (int j = 0; j < 3; ++j) { length += seen[j] * seen[j]; cosine += seen[j] * view(2, j); }
    worst = std::min(worst, cosine / std::sqrt(length));
  }
  const M none{}; const auto n = NifOsg::upNormal(none, none);
  std::printf("%.5f %g %g %g\n", worst, n[0], n[1], n[2]);
}`);
  assert.deepEqual(out, ['1.00000 0 0 0'], 'the worst cosine to the sky; and nothing for a model of no size');
});

test('which: what light falls on; not what shines, no spell, no smoke of a lamp', have && hasGpp ? {} : { skip: 'openmw/ or g++ is absent' }, () => {
  const blended = ['meshes/bloodsplat.nif', 'meshes/ashcloud.nif', 'meshes/blightcloud.nif', 'meshes/snow.nif', 'meshes/r/steam_centurions.nif', 'meshes/f/furn_dwrv_steam_00.nif'];
  const pools = ['mold', 'mud', 'lava', 'bone', 'py'].map((p) => `meshes/f/furn_${p}cave_pool00.nif`);
  const not = ['meshes/e/magic_hit_poison.nif', 'meshes/w/magic_target.nif', 'meshes/l/light_fire.nif'];
  const shines = ['meshes/r/atronach_fire.nif', 'meshes/f/furn_moldcave_pool00x.nif', 'meshes/f/furn_', 'meshes/x/ex_vivec_waterfall_01.nif', ''];
  const ask = (l: string[], additive: boolean) => l.map((p) => `std::printf("%d", (int)isEvenlyLit("${p}", ${additive}));`).join('') + 'std::puts("");';
  const out = run(`using namespace SceneUtil::WebClamps;\nint main() { ${ask(blended, false)} ${ask(pools, true)} ${ask(not, false)} ${ask([...shines, 'meshes/bloodsplat.nif'], true)} }`);
  assert.deepEqual(out, ['111111', '11111', '000', '000000']);
});

test('both renderers turn it before they read it, and it is off as shipped', opts, () => {
  const particle = read('openmw', 'components', 'nifosg', 'particle.cpp');
  srcMatch(particle, /void ParticleSystem::drawImplementation\(osg::RenderInfo& renderInfo\) const\n\s+\{\n(?:\s+\/\/[^\n]*\n)*\s+osg::State& state = \*renderInfo\.getState\(\);\n\s+turnNormal\(state\);/);
  srcMatch(particle, /, mFacesUp\(copy\.mFacesUp\)/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb even light = false\n/);
  const loader = read('openmw', 'components', 'nifosg', 'nifloader.cpp'), rule = loader.indexOf('partsys->setFacesUp(');
  assert.ok(rule > loader.indexOf('applyDrawableProperties(parentNode, drawableProps, composite, true, animflags);') && rule > 0, 'the blending is known by then');
  srcMatch(loader, /if \(Settings::shaders\(\)\.mWebEvenLight\)/);
  const bridge = join(ROOT, 'wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  if (existsSync(bridge)) srcMatch(readFileSync(bridge, 'utf8'), /nif->turnNormal\(state\);[^\n]*\n\s+const osg::ref_ptr<osg::Vec3Array>& n = nif->\*get\(NifParticleNormalTag\{\}\);/);
});

const LOOKS = join(ROOT, 'wasm-build', 'outdoor-looks.mjs');
test('the pictures stand where and when it shows: the sun on the old normal, and on one that points up', existsSync(LOOKS) ? {} : { skip: 'wasm-build/ is absent' }, async () => {
  const m = await import(LOOKS), rad = Math.PI / 180, on = (yaw: number) => [Math.sin(yaw * rad), Math.cos(yaw * rad)];
  // weather.cpp: the sun's place at an hour of the day (as in plumelight.test.ts). The old normal is (1, 1, 1), its y downwind in a storm.
  const seen = (name: string) => {
    const s = m.LOOKS.evenlight.scenes.find((x: { name: string }) => x.name === name), orbit = 1 - (2 * (s.hour - 6)) / 14;
    const sun = [400 * orbit, -75, 400 - Math.abs(400 * orbit)], length = Math.hypot(...sun), down = s.weather === 'ash' ? m.intoStorm(s) + 180 : 0;
    const [y, x] = [on(down), on(down + 90)], old = [x[0]! + y[0]!, x[1]! + y[1]!, 1];
    return { before: Math.max(0, (old[0]! * sun[0]! + old[1]! * sun[1]! + sun[2]!) / length / Math.sqrt(3)), after: sun[2]! / length };
  };
  const west = seen('even-west'), south = seen('even-south'), snow = seen('even-snow');
  assert.ok(west.before < 0.05 && south.before > 0.4, `the two sides of the mountain, before: ${west.before} and ${south.before}`);
  assert.ok(Math.abs(west.after - south.after) < 0.01 && west.after > 0.3, `after: ${west.after} and ${south.after}`);
  assert.ok(snow.before < 0.05 && snow.after > 0.7, `snow in the afternoon: ${snow.before} and ${snow.after}`);
});

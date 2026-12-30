// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1317 (?snowsoft=1): sunlit snow on Solstheim keeps its paint under the display curve. lib/light/clamp.glsl's snowLight runs here
// on the host, with the engine's half (components/sceneutil/webclamps.hpp) beside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { glslCut, hasGpp, runGlsl } from './glslhost';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');
const TREES = [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']];
const engine = { skip: existsSync(join(ROOT, 'openmw', 'files', 'shaders')) ? false as const : 'openmw/ is not part of the server image' };
const host = { skip: engine.skip || (hasGpp ? false as const : 'no host g++') };

/** The light snowLight leaves, per [paint, light, webDayCap]. */
function held(cases: [number[], number[], number][]): number[][] {
  const fn = glslCut(read('openmw', 'files', 'shaders', 'lib', 'light', 'clamp.glsl'), 'const float SNOW_ROOM', 'snowLight');
  const v = (x: number[]): string => `vec3(${x.map((n) => `${n.toFixed(6)}f`).join(',')})`;
  return runGlsl(`float webDayCap = 0.0;\n${fn}`, cases.map(([p, l, cap]) => `{ webDayCap = ${cap.toFixed(3)}f; vec3 r = snowLight(${v(p)}, ${v(l)}); printf("%.9g %.9g %.9g\\n", r.x, r.y, r.z); }`).join('\n'))
    .map((s) => s.split(' ').map(Number));
}
// What the screen shows of a grey (adjustments.omwfx: exposure by the light, the curve above 0.88, gamma 1.2), 0..255.
const NOON = 1.42;
const shown = (x: number): number => {
  const l = (x * NOON ** -0.3) ** 2.2, y = l > 0.76 ? 1 - 0.0576 / (l - 0.52) : l;
  return 255 * (y ** (1 / 2.2)) ** (1 / 1.2);
};
const grey = (x: number): number[] => [x, x, x];

test('OT3-1317: the paint of sunlit snow covers more than twice the steps it did, and snow stays the brightest thing about', host, () => {
  // tx_bm_snow_02, the darkest tenth and the brightest: 0.71 and 0.84.
  const [dark, bright] = held([[grey(0.71), grey(NOON), 1.25], [grey(0.84), grey(NOON), 1.25]]).map((r) => r[0]!) as [number, number];
  const before = shown(0.84 * NOON) - shown(0.71 * NOON), after = shown(0.84 * bright) - shown(0.71 * dark);
  assert.ok(after > 2 * before, `${before.toFixed(1)} -> ${after.toFixed(1)}`);
  assert.ok(shown(0.71 * dark) > 195 && shown(0.84 * bright) < 243, `${shown(0.71 * dark).toFixed(0)} to ${shown(0.84 * bright).toFixed(0)}`);
});

test('OT3-1317: off, on low and in the shade nothing changes, to the last bit; wood, rock and grass keep their light', host, () => {
  const l = [1.42, 1.38, 1.3], bits = l.map(Math.fround);
  for (const cap of [0, 1, 2]) assert.deepEqual(held([[grey(0.8), l, cap]])[0]!.map(Math.fround), bits, `webDayCap ${cap}`);
  assert.deepEqual(held([[grey(0.8), [1, 0.9, 0.55], 1.25]])[0]!.map(Math.fround), [1, 0.9, 0.55].map(Math.fround));
  assert.deepEqual(held([[[0.7, 0.6, 0.4], l, 1.25]])[0]!.map(Math.fround), bits, 'by the darkest channel');
});

test('OT3-1317: brighter paint and brighter light are never darker, and the light keeps its colour', host, () => {
  const paints = Array.from({ length: 66 }, (_, i) => 0.35 + i / 100), lights = Array.from({ length: 16 }, (_, i) => 0.95 + i * 0.05);
  const r = held(lights.flatMap((l) => paints.map((p): [number[], number[], number] => [grey(p), grey(l), 1.25]))).map((x) => x[0]!);
  const at = (i: number, j: number): number => paints[j]! * r[i * paints.length + j]!;
  lights.forEach((l, i) => paints.forEach((p, j) => {
    if (j) assert.ok(at(i, j) > at(i, j - 1), `paint ${p.toFixed(2)} at light ${l.toFixed(2)}`);
    if (i) assert.ok(at(i, j) > at(i - 1, j), `light ${l.toFixed(2)} on paint ${p.toFixed(2)}`);
  }));
  const [c] = held([[grey(0.8), [1.42, 1.38, 1.3], 1.25]]) as [number[]];
  for (const i of [1, 2]) assert.ok(Math.abs(c[i]! / c[0]! - [1.42, 1.38, 1.3][i]! / 1.42) < 1e-5);
});

test('OT3-1317: the engine says so on Solstheim alone, with a display curve alone; its twin says what the shader does; people in white keep theirs', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'snowsoft-'));
  try {
    const at: [string, number, number, number][] = [['the Skaal village', -159500, 212400, 1.25], ['Fort Frostmoth\'s shore', -170000, 140000, 1.25], ['Sheogorad', 60000, 200000, 1], ['Seyda Neen', -10000, -70000, 1], ['the west coast', -118000, 100000, 1]];
    writeFileSync(join(dir, 't.cpp'), `#include "${join(ROOT, 'openmw', 'components', 'sceneutil', 'webclamps.hpp')}"\n#include <cstdio>\nusing namespace SceneUtil::WebClamps;\nint main() {
      ${at.map(([, x, y]) => `std::printf("%g ", snowCapLevel(1.f, true, true, ${x}.f, ${y}.f));`).join('\n')}
      std::printf("%g %g %g %g ", snowCapLevel(1.f, false, true, -159500.f, 212400.f), snowCapLevel(1.f, true, false, -159500.f, 212400.f), snowCapLevel(2.f, true, false, -159500.f, 212400.f), snowCapLevel(0.f, true, true, -159500.f, 212400.f));
      std::printf("%g ", actorCapLevel(1.25f));
      for (float p : { 0.4f, 0.55f, 0.65f, 0.8f }) for (float l : { 0.9f, 1.1f, 1.42f }) std::printf("%.6f ", snowLight(p, l)); }\n`);
    execFileSync('g++', ['-std=c++17', '-Wall', '-Wextra', '-Werror', join(dir, 't.cpp'), '-o', join(dir, 't')]);
    const got = execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split(' ').map(Number);
    at.forEach(([where, , , want], i) => assert.equal(got[i], want, where));
    assert.deepEqual(got.slice(5, 9), [1, 1, 2, 0], 'switched off, no display curve, the whole sum capped already, the lamps\' cap off');
    assert.equal(got[9], 1);
    const cases = [0.4, 0.55, 0.65, 0.8].flatMap((p) => [0.9, 1.1, 1.42].map((l): [number[], number[], number] => [grey(p), grey(l), 1.25]));
    held(cases).forEach((r, i) => assert.ok(Math.abs(r[0]! - got[10 + i]!) < 1e-5, `${cases[i]![0][0]} ${cases[i]![1][0]}`));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-1317: ground, its grouped layers and things take it, in both trees, off by default', engine, () => {
  const cut = (t: string[]): string => glslCut(read(...t, 'lib', 'light', 'clamp.glsl'), 'const float SNOW_ROOM', 'snowLight');
  assert.equal(cut(TREES[0]!), cut(TREES[1]!));
  for (const t of TREES) {
    for (const f of ['terrain.frag', 'terrain_layers.frag'])
      srcMatch(read(...t, 'compatibility', f), /#if PER_PIXEL_LIGHTING\n    lighting = snowLight\(gl_FragData\[0\]\.xyz, lighting\);[^\n]*\n#endif\n    gl_FragData\[0\]\.xyz = gl_FragData\[0\]\.xyz \* lighting \+ specular;/, f);
    srcMatch(read(...t, 'compatibility', 'objects.frag'), /    lighting = snowLight\(gl_FragData\[0\]\.xyz, lighting\);[^\n]*\n#endif\n    gl_FragData\[0\]\.xyz = gl_FragData\[0\]\.xyz \* lighting \+ specular;/);
  }
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb snow soft = false\n/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), /setWebDayCap\(SceneUtil::WebClamps::snowCapLevel\([^;]*Settings::shaders\(\)\.mWebSnowSoft, WebScene::floatSceneActive\(\), eye\.x\(\), eye\.y\(\)\)\);/);
});

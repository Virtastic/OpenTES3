// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1209, OT3-1225, OT3-1218 (?skycurve=1): the sky's gradient and the haze over the far land come from one function,
// lib/sky/horizon.glsl. It runs here on the host with the engine's half, components/sceneutil/skycurve.hpp.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { glslCut, hasGpp, runGlsl } from './glslhost';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');
const TREES = [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']];
const header = join(ROOT, 'openmw', 'components', 'sceneutil', 'skycurve.hpp');
const engine = { skip: existsSync(join(ROOT, 'openmw', 'files', 'shaders')) ? false as const : 'openmw/ is not part of the server image' };
const host = { skip: engine.skip || (hasGpp ? false as const : 'no g++') };

/** Runs `main` (C++) with the shader's functions and the engine's; every line it prints, as numbers. */
const run = (main: string): number[][] =>
  runGlsl(`#include "${header}"\n${glslCut(read('openmw', 'files', 'shaders', 'lib', 'sky', 'horizon.glsl'), 'const float SKY_GLOW', 'airColour')}`,
    `using namespace SceneUtil; auto say = [](vec3 c) { std::printf("%.6f %.6f %.6f\\n", c.x, c.y, c.z); };\n${main}`).map((l) => l.split(' ').map(Number));
const near = (a: number[], b: number[], by: number, what: string): void => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) <= by, `${what}: ${a} and ${b}`));

// Clear in the retail Morrowind.ini, 0 to 255.
const DAY = { fog: [206, 227, 255], sky: [95, 135, 203], sun: [255, 252, 238] };
const SUNSET = { fog: [255, 189, 157], sky: [56, 89, 129], sun: [255, 114, 79] };
const vec = (c: number[]): string => `vec3(${c.map((v) => `${v}/255.f`).join(',')})`;
const air = (w: typeof DAY, glow: string, up: number, toSun: number): string => `say(airColour(${vec(w.fog)}, ${vec(w.sky)}, ${vec(w.sun)}, ${glow}, ${up.toFixed(6)}f, ${toSun.toFixed(6)}f));`;
const f = (c: number[]): number[] => c.map((v) => v / 255);

test('the sky colour travels as one whole number and comes out as it went in, in the mirror too; black is not "off"', host, () => {
  const colours = [[95, 135, 203], [255, 255, 255], [9, 10, 11], [0, 0, 1], [1, 0, 0], [0, 255, 0], [90, 35, 35]];
  const out = run(`${colours.map((c) => `{ const float n = SkyCurve::number(${c.map((v) => `${v}/255.f`).join(',')}); say(skyZenith(n)); say(skyZenith(-n)); }`).join('\n')}
    std::printf("%.1f %.1f %.1f\\n", SkyCurve::number(0.f, 0.f, 0.f), SkyCurve::number(9.f, 9.f, 9.f), SkyCurve::number(-1.f, 0.f, 0.f));`);
  colours.forEach((c, i) => { near(out[2 * i]!, f(c), 1e-6, 'straight'); near(out[2 * i + 1]!, f(c), 1e-6, 'mirror'); });
  assert.deepEqual(out.at(-1), [1, 0xffffff, 1]);
});

test('no glow: the fog\'s colour at the horizon and below, the sky\'s from 30 degrees up, one way between; one colour stays one colour', host, () => {
  const ups = Array.from({ length: 41 }, (_, i) => i / 40);
  const out = run([-1, -0.2, ...ups].map((u) => air(DAY, '0.f', u, 0.7)).join('\n'));
  for (const i of [0, 1, 2]) near(out[i]!, f(DAY.fog), 1e-6, 'at and under the horizon it is the fog');
  for (let i = 3; i < out.length; i++) for (const k of [0, 1, 2]) assert.ok(out[i]![k]! <= out[i - 1]![k]! + 1e-6, `up ${i}`);
  for (const [i, u] of ups.entries()) if (u >= 0.5) near(out[i + 2]!, f(DAY.sky), 1e-6, `up ${u}`);
  // Overcast, rain, storms, snow: the fog and the sky have one colour in the game's table, and no sun.
  const flat = { fog: [143, 146, 149], sky: [143, 146, 149], sun: [163, 169, 183] };
  for (const c of run([0, 0.1, 0.4, 1].flatMap((u) => [-1, 0, 1].map((s) => air(flat, 'SkyCurve::glow(0.f, 0.3f)', u, s))).join('\n'))) near(c, f(flat.fog), 1e-6, 'overcast');
});

test('a low sun: the sky is bright toward it and cooler away from it, never above white; at noon next to nothing at the horizon', host, () => {
  const low = 'SkyCurve::glow(1.f, 0.2f)';
  const [toward, aside, away, high] = run([[0.05, 0.99], [0.05, 0], [0.05, -0.99], [0.95, 0.3]].map(([u, s]) => air(SUNSET, low, u!, s!)).join('\n'));
  const luma = (c: number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  assert.ok(luma(toward!) > luma(aside!) + 0.03 && luma(aside!) > luma(away!) + 0.05, `${[toward, aside, away].map((c) => luma(c!).toFixed(3))}`);
  assert.ok(away![2]! / away![0]! > aside![2]! / aside![0]!, 'bluer away from the sun');
  near(high!, f(SUNSET.sky), 0.02, 'overhead it is the sky\'s own colour');
  for (const c of run([0, 0.1, 0.3, 1].flatMap((u) => [-1, 0.5, 1].flatMap((s) => [DAY, SUNSET].map((w) => air(w, '1.f', u, s)))).join('\n'))) assert.ok(c.every((v) => v >= 0 && v <= 1), String(c));
  const noon = run(air(DAY, 'SkyCurve::glow(1.f, 1.f)', 0, 0.3))[0]!;
  near(noon, f(DAY.fog), 0.02, 'noon');
});

test('the glow comes with the sun and goes with it, without a jump, and is weaker the higher it stands', host, () => {
  const v = run('for (int i = 0; i <= 100; ++i) std::printf("%.6f\\n", SkyCurve::glow(1.f, i / 100.f));').map((l) => l[0]!);
  assert.equal(v[0], 0, 'none at sunrise, at nightfall and all night: the moon does not light the air');
  assert.ok(v[8]! > 0.9 && v[100]! > 0.25 && v[100]! < 0.35, `${v[8]} ${v[100]}`);
  for (let i = 1; i <= 100; i++) assert.ok(Math.abs(v[i]! - v[i - 1]!) < 0.2, String(i));
  assert.deepEqual(run('std::printf("%.6f %.6f\\n", SkyCurve::glow(0.f, 0.2f), SkyCurve::glow(0.25f, 0.2f) / SkyCurve::glow(1.f, 0.2f));')[0], [0, 0.25], 'by the weather\'s share of sun');
});

test('land, sea and sky take the one function; switched off each runs the line it had', engine, () => {
  const strip = (s: string): string => s.replace(/^\/\/ Modified by[^\n]*\n\/\/ See WASM_ADAPTATIONS[^\n]*\n/, '');
  for (const p of [['lib', 'sky', 'horizon.glsl'], ['compatibility', 'fog.glsl'], ['compatibility', 'sky.frag'], ['compatibility', 'sky.vert'], ['compatibility', 'water.frag']])
    assert.equal(strip(read(...TREES[0]!, ...p)), strip(read(...TREES[1]!, ...p)), p.join('/'));
  const fog = read(...TREES[0]!, 'compatibility', 'fog.glsl'), sky = read(...TREES[0]!, 'compatibility', 'sky.frag');
  srcMatch(fog, /#if @useGLES\n\s+if \(gl_Fog\.density != 0\.0 && fogValue > 0\.0\)[^\n]*\n\s+return airAlong\(fogLook, osg_ViewMatrixInverse\);\n#endif\n\s+return gl_Fog\.color\.xyz;/);
  srcMatch(fog, /color\.xyz = mix\(color\.xyz, fogColour\(fogValue\), fogValue\);/);
  srcMatch(fog, /vec4 applyFogAtDistView\([^)]*vec3 viewPos\)\n\{\n\s+fogLook = viewPos;/);
  assert.equal(fog.match(/gl_Fog\.color/g)?.length, 1);
  srcMatch(read(...TREES[0]!, 'compatibility', 'water.frag'), /fogLook = lampViewPos;\n\s+gl_FragData\[0\] = applyFogAtDistZ\(/);
  assert.equal(sky.match(/if \(gl_Fog\.density != 0\.0\)/g)?.length, 3, 'the dome, the clouds, the moons');
  srcMatch(sky, /color = skyMaterialEmission;\n\s+color\.a \*= passColor\.a;/);
  srcMatch(sky, /color = mix\(vec4\(gl_Fog\.color\.xyz, color\.a\), color, passColor\.a\);/);
  srcMatch(read(...TREES[0]!, 'compatibility', 'sky.vert'), /gl_Position = modelToClip\(gl_Vertex\);/);
  // The block of the sun's uniforms must be the lights' own, word for word: whichever comes first in a merged shader stands.
  const block = (s: string): string => /#ifndef OMW_SUN_UNIFORMS\n[^]*?#endif/.exec(s)![0];
  assert.equal(block(read(...TREES[0]!, 'lib', 'sky', 'horizon.glsl')), block(read(...TREES[0]!, 'lib', 'light', 'bindings.glsl')));
  srcMatch(read('openmw', 'files', 'shaders', 'CMakeLists.txt'), /lib\/sky\/horizon\.glsl/);
});

test('the engine: off by default, nothing in rooms and under water, below zero in the mirror, after the last word on the sun\'s colour', engine, () => {
  const mw = (f: string): string => read('openmw', 'apps', 'openmw', 'mwrender', f);
  const rm = mw('renderingmanager.cpp');
  srcMatch(rm, /mSkyCurve = 0\.f;\n\s+if \(!Settings::shaders\(\)\.mWebSkyCurve\)\n\s+return;/);
  srcMatch(rm, /setShadeShape\(0\.f\);\n\s+mSkyCurve = 0\.f;/, 'a room');
  for (const who of ['mStateUpdater', 'mWater']) assert.ok(rm.includes(`${who}->setSkyCurve(isUnderwater ? 0.f : mSkyCurve);`), who);
  srcMatch(mw('water.cpp'), /mSkyCurve->set\(-number\);/);
  const w = read('openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp');
  const at = ['setSunColour(', 'setMoonLight(', 'setSkyCurve('].map((c) => w.indexOf(`mRendering.${c}`));
  assert.ok(at[0]! > 0 && at[0]! < at[1]! && at[1]! < at[2]!, String(at));
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb sky curve = false\n/);
  srcNoMatch(read('openmw', 'files', 'shaders', 'lib', 'core', 'lighting_fragment_impl.glsl'), /sun\.diffuse\.(?:w|a)\b|sun\.diffuse[^.]/, 'nobody lights with the fourth number');
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2067: the shallows' tint and the soft waterline in water.frag. The two GLSL expressions that decide
// how much and how bright are cut out of the shader and evaluated here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const FRAG = [join(ROOT, 'openmw/files/shaders/compatibility/water.frag'), join(ROOT, 'fsroot/resources/shaders/compatibility/water.frag')];
const opts = existsSync(FRAG[0]!) ? {} : { skip: 'openmw/ is not part of the server image' };
const src = (): string => readFileSync(FRAG[0]!, 'utf8');
const smoothstep = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

test('the tint is nothing at the waterline and in deep water, and fullest about knee deep', opts, () => {
  const s = src();
  const at = /const float SHORE_TINT_NEAR = ([\d.]+);/.exec(s), from = /const float SHORE_TINT_FROM = ([\d.]+);/.exec(s), to = /const float SHORE_TINT_TO = ([\d.]+);/.exec(s);
  assert.ok(at && from && to, 'the three depths');
  srcMatch(s, /float shallow = smoothstep\(0\.0, SHORE_TINT_NEAR, omwFloorDepth\) \* \(1\.0 - smoothstep\(SHORE_TINT_FROM, SHORE_TINT_TO, omwFloorDepth\)\) \* waterLook\.w;/);
  const [n, f, t] = [Number(at[1]), Number(from[1]), Number(to[1])];
  const w = (d: number): number => smoothstep(0, n, d) * (1 - smoothstep(f, t, d));
  assert.equal(w(0), 0, 'no film on the edge');
  assert.equal(w(50), 1, 'knee deep (70 units a metre)');
  assert.equal(w(300), 0, 'over 4 m the sea has its own colour');
});

test('the tint is lit like the foam: dark at night, never a glow', opts, () => {
  const s = src();
  srcMatch(s, /vec3 shoreLight = sun\.diffuse\.rgb \* max\(sunWorldDir\.z, 0\.0\) \* shadow \+ sun\.ambient\.rgb;/);
  srcMatch(s, /vec3 shoreColour = min\(waterDeep \* 3\.0 \+ vec3\(0\.03, 0\.06, 0\.05\), vec3\(1\.0\)\) \* shoreLight;/);
});

test('both parts are behind waterLook.w, before the foam, and the two shader trees match', opts, () => {
  const [a, b] = FRAG.map((f) => readFileSync(f, 'utf8').replace(/^(\/\/ (?:Modified by|See WASM).*\n)+/, ''));
  assert.equal(a, b);
  const soft = a!.indexOf('smoothstep(0.0, SHORE_SOFT_DEPTH, omwFloorDepth)'), foam = a!.indexOf('float foamBand');
  assert.ok(soft > 0 && foam > soft, 'the waterline is softened before the foam goes on top');
  srcMatch(a!, /if \(cameraPos\.z >= 0\.0 && waterLook\.w > 0\.0\)/);
  const rm = readFileSync(join(ROOT, 'openmw/apps/openmw/mwrender/renderingmanager.cpp'), 'utf8');
  srcMatch(rm, /foam \? mWaterSurf : 0\.f,\s*Settings::water\(\)\.mWebShoreTint && !interior \? 1\.f : 0\.f\)/, 'off in caves and pools');
});

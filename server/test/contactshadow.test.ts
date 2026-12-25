// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1133: contact shadows of the sun (shaders/contact.omwfx), drawn over a small known scene: shade where a thing meets
// the ground on the side away from the sun, and nowhere else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { boxScene, effectDefaults, noSunMap, project, renderEffect, sunMap, unit, type Camera, type Vec } from './fxrender';

const root = join(import.meta.dirname, '..', '..');
const file = join(root, 'openmw', 'files', 'data', 'shaders', 'contact.omwfx');
const engine = existsSync(join(root, 'openmw', 'files', 'data')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');

const camera: Camera = { eye: [0, 0, 130], at: [0, 400, 40], width: 960, height: 540, fovY: 60, near: 1, far: 7168 };
const post: [Vec, Vec] = [[-6, 394, 0], [6, 406, 120]];
const block: [Vec, Vec] = [[-300, 500, 0], [-160, 640, 160]]; // its right-hand side is turned away from the sun
const farPost: [Vec, Vec] = [[300, 3000, 0], [340, 3040, 300]];
const passes = { march: { target: 'RT_Contact', scale: 0.5, format: 'r16f' }, final: { reads: { RT_Contact: 'RT_Contact' } } };

const spots: Record<string, Vec> = {
  'the ground at the foot of the post, away from the sun': [11, 401, 0],
  'the ground at the foot of the block, away from the sun': [-152, 575, 0],
  'the ground on the sunny side of the post': [-14, 398, 0],
  'open ground near by': [90, 300, 0],
  'open ground far off': [-60, 1500, 0],
  'the side of the block that gets no sun': [-160, 560, 80],
  'the sunny front of the block': [-230, 500, 80],
  'the sunny front of the post': [0, 394, 70],
  'ground well behind the post, beside it in the picture': [24, 1000, 0],
  'the foot of a post past the fade': [345, 3010, 0],
  'the sky': [0, 4000, 1500],
};

async function shade(toSun: Vec, sunVis = 1, png?: string): Promise<Record<string, number> | null> {
  const shot = await renderEffect('contact.omwfx', passes, camera, boxScene([post, block, farPost], toSun),
    { ...effectDefaults(readFileSync(file, 'utf8')), omw_sunVec: [-toSun[0], -toSun[1], -toSun[2], 0], omw_sunVis: sunVis, ...noSunMap.uniforms },
    Object.values(spots).map((p) => project(camera, p)), png, noSunMap.shadows);
  return shot && Object.fromEntries(Object.keys(spots).map((k, i) => [k, shot.after[i]![0]! / shot.before[i]![0]!]));
}

test('OT3-1133: a post and a block are shaded at the foot, away from the sun; open ground, sunless faces and the sky are not', engine, async (t) => {
  for (const [hour, sun] of [['midday', [-0.6, -0.3, 0.9]], ['late afternoon', [-0.9, -0.3, 0.35]]] as [string, Vec][]) {
    const got = await shade(unit(sun), 1, hour === 'midday' ? process.env.OMW_FX_PNG : undefined);
    if (!got) return t.skip('no software GLES here');
    for (const [spot, ratio] of Object.entries(got)) {
      const want = spot.includes('the foot of the') ? ratio > 0.55 && ratio < 0.8 : ratio > 0.99 && ratio < 1.01;
      assert.ok(want, `${hour}: ${spot}: ${ratio.toFixed(3)} of its light left`);
    }
  }
});

test('OT3-1133: with no direct sun (overcast, night) nothing is shaded, and it comes in with the sun', engine, async (t) => {
  const foot = 'the ground at the foot of the post, away from the sun', sun = unit([-0.6, -0.3, 0.9]);
  const none = await shade(sun, 0);
  if (!none) return t.skip('no software GLES here');
  for (const [spot, ratio] of Object.entries(none)) assert.ok(Math.abs(ratio - 1) < 0.002, `${spot}: ${ratio}`);
  const dawn = (await shade(sun, 0.1))![foot]!, day = (await shade(sun, 0.4))![foot]!, noon = (await shade(sun, 1))![foot]!;
  assert.ok(dawn < 0.97 && dawn > day + 0.05, `dawn ${dawn}, day ${day}`);
  assert.ok(Math.abs(day - noon) < 0.002, 'the same from mid-morning to late afternoon');
});

// OT3-2420. The wall stands between the sun and the post, off to the side of the picture; `caught` is how much of it the
// shadow map holds: a thing the map is too coarse for is what contact shade is there to draw.
test('OT3-2420: ground the shadow map has shaded gets no contact shade on top, sunlit ground keeps all of it', engine, async (t) => {
  const sun = unit([-0.6, -0.3, 0.9]), wall: [Vec, Vec] = [[-130, 200, 0], [-110, 600, 400]];
  const foot = spots['the ground at the foot of the post, away from the sun']!, probes = [foot, spots['open ground near by']!].map((p) => project(camera, p));
  const run = async (inMap: [Vec, Vec][], reach: number[]): Promise<number[] | null> => {
    const near = sunMap(inMap, sun, [0, 400, 0], 300, camera), far = sunMap(inMap, sun, [0, 400, 0], 1500, camera);
    const shot = await renderEffect('contact.omwfx', passes, camera, boxScene([post], sun),
      { ...effectDefaults(readFileSync(file, 'utf8')), omw_sunVec: [-sun[0], -sun[1], -sun[2], 0], omw_sunVis: 1, omwSunSpace0: near.space, omwSunSpace1: far.space, omwSunReach: reach },
      probes, undefined, { omwSunMap0: near.map, omwSunMap1: far.map });
    return shot && probes.map((_, i) => shot.after[i]![0]! / shot.before[i]![0]!);
  };
  const lit = await run([], [2, 2700, 3072, 1]);
  if (!lit) return t.skip('no software GLES here');
  assert.ok(lit[0]! < 0.8, `in the sun: ${lit[0]}`);
  assert.ok(Math.abs(lit[1]! - 1) < 0.01, `open ground: ${lit[1]}`);
  const shaded = await run([wall], [2, 2700, 3072, 1]);
  assert.ok(shaded![0]! > 0.99, `in the wall's shade: ${shaded![0]} of its light left`);
  const off = await run([wall], [0, 0, 0, 1]);
  assert.ok(Math.abs(off![0]! - lit[0]!) < 0.002, 'no shadow map: as before');
  const past = await run([wall], [2, 100, 200, 1]);
  assert.ok(Math.abs(past![0]! - lit[0]!) < 0.002, 'past the end of the shadow map: as before');
});

test('OT3-1133: contact.omwfx ships in both trees, is not drawn indoors or under water, and reads level 0 in its loop', engine, () => {
  const a = readFileSync(file, 'utf8');
  assert.equal(read('fsroot', 'resources', 'vfs', 'shaders', 'contact.omwfx'), a, 'fsroot copy identical');
  srcMatch(read('openmw', 'files', 'data', 'CMakeLists.txt'), /\n {4}shaders\/contact\.omwfx\n/);
  srcMatch(a, /flags = disable_interiors, disable_underwater;/);
  const march = a.slice(a.indexOf('fragment march'), a.indexOf('fragment final'));
  assert.ok(!/\b(texture|omw_Texture2D|omw_GetLastShader|omw_GetLinearDepth|omw_GetDepth)\s*\(/.test(march.replace(/\/\/.*$/gm, '')), 'level-0 reads only');
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// bloomlinear.omwfx, drawn on the CPU: a dark post in front of the sky keeps its colour by day, a sun and a moon still
// glow. s2145 (high, 2026-12-22): the whole day sky glowed, and a brown trunk came out grey.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { boxScene, effectDefaults, project, renderEffect, type Camera, type Vec } from './fxrender';

const A = join(import.meta.dirname, '..', '..', 'openmw', 'files', 'data', 'shaders', 'bloomlinear.omwfx');
const opts = { skip: existsSync(A) ? false : 'no openmw/ tree (the peer image build)' };

const camera: Camera = { eye: [0, 0, 120], at: [0, 400, 200], width: 960, height: 540, fovY: 60, near: 1, far: 7168 };
const post: [Vec, Vec] = [[-30, 400, -10], [30, 440, 900]];
const quarter = { scale: 0.25, format: 'rgba16f' };
const passes = { nomipmap: { target: 'RT_NoMipmap', ...quarter }, horizontal: { target: 'RT_Horizontal', ...quarter, reads: { RT_NoMipmap: 'RT_NoMipmap' } },
  vertical: { target: 'RT_Vertical', ...quarter, reads: { RT_Horizontal: 'RT_Horizontal' } }, final: { reads: { RT_Vertical: 'RT_Vertical' } } };

// `light`: a disc in the sky beside the post, as bright as it says. The post itself: a trunk's dark brown.
async function trunk(sky: Vec, light: number): Promise<number[] | null> {
  const v = `vec3(${sky.map((x) => x.toFixed(3)).join(',')})`;
  const scene = boxScene([post], [0, 0, 1], `(length((at - vec2(0.57, 0.5)) * vec2(1.78, 1.0)) < 0.06 ? vec3(${light.toFixed(2)}) : ${v})`)
    .replace('color = vec4(vec3(0.3 + ', 'color = vec4(vec3(0.094, 0.086, 0.063) + 0.0 * vec3(0.3 + ');
  const shot = await renderEffect('bloomlinear.omwfx', passes, camera, scene, { ...effectDefaults(readFileSync(A, 'utf8')),
    omw_skyColor: [...sky, 1], omw_fogColor: [...sky, 1], omw_simulationTime: 0 }, [project(camera, [26, 400, 200])]);
  return shot && shot.after[0]!.slice(0, 3).map((c, i) => (c - shot.before[0]![i]!) * 255);
}

test('OT3-2522: a dark trunk in front of a clear day or sunset sky stays brown; the sun beside it, and a moon at night, still glow', opts, async (t) => {
  const day: Vec = [0.79, 0.87, 0.99], sunset: Vec = [1, 0.741, 0.616], night: Vec = [0.04, 0.05, 0.08]; // the weather table's own horizons
  const plain = await trunk(day, 0.88);
  if (plain === null) return t.skip('no software GLES here');
  assert.ok(Math.max(...plain) < 3, `the plain sky adds ${plain.map((x) => x.toFixed(1))} of 255`);
  const red = (await trunk(sunset, 0.7))!;
  assert.ok(Math.max(...red) < 3, `a sunset sky adds ${red.map((x) => x.toFixed(1))} of 255`);
  // The sun's disc is a plain white picture: 1.0 and never more, however bright the sun is.
  const sun = (await trunk(day, 1))!, low = (await trunk(sunset, 1))!, moon = (await trunk(night, 0.8))!;
  assert.ok(Math.min(...sun) > 5, `the noon sun: ${sun.map((x) => x.toFixed(1))}`);
  assert.ok(Math.min(...low) > 5, `the setting sun: ${low.map((x) => x.toFixed(1))}`);
  assert.ok(Math.min(...moon) > 3, `the moon: ${moon.map((x) => x.toFixed(1))}`);
});

// Steps of one screen pixel read each texel of the quarter-size, unfiltered targets four times: about 100 million reads a frame at 1080p.
test('the two blurs go one texel of the picture they read a step', opts, () => {
  const src = readFileSync(A, 'utf8'), step = Number(/const float BLUR_STEP = ([\d.]+);/.exec(src)?.[1]);
  for (const target of ['RT_NoMipmap', 'RT_Horizontal']) {
    const block = new RegExp(`render_target ${target} \\{([^}]*)\\}`).exec(src)![1]!;
    for (const side of ['width', 'height']) assert.equal(step * Number(new RegExp(`${side}_ratio = ([\\d.]+);`).exec(block)?.[1]), 1, `${target} ${side}`);
  }
  assert.equal(src.match(/ceil\(radius \/ BLUR_STEP\)/g)?.length, 2);
  assert.equal(src.match(/\* BLUR_STEP \/ omw\.resolution\.xy/g)?.length, 2);
  assert.equal(src.match(/gauss\(float\([xy]\)\*BLUR_STEP\/radius\*2\.0\)/g)?.length, 2);
});

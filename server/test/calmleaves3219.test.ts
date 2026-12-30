// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3219 (?calmleaves=1): distant leaves and ropes flicker while one walks, for each pixel asks once and a twig thinner than
// a pixel is hit in one frame and missed in the next. The pass the game ships (shaders/edgeaa.omwfx) is drawn on the CPU over
// twigs that glide past in eighths of a pixel, against their true picture. How it looks is for the eye: s2009, look
// calmleaves, a film. Skips without openmw/ or a software GLES.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { renderEffect, type Camera } from './fxrender';

const root = join(import.meta.dirname, '..', '..');
const shaders = join(root, 'openmw', 'files', 'data', 'shaders');
const engine = existsSync(shaders) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(root, 'openmw', ...p), 'utf8');

const W = 64, H = 48, FINE = 4, STEPS = 8;
const camera = (k: number): Camera => ({ eye: [0, 0, 100], at: [0, 100, 100], width: W * k, height: H * k, fovY: 55, near: 1, far: 7168 });
const all = (k: number): [number, number][] => Array.from({ length: W * H * k * k }, (_, i) => [((i % (W * k)) + 0.5) / (W * k), (Math.floor(i / (W * k)) + 0.5) / (H * k)]);
const inside = (i: number): boolean => i % W > 5 && i % W < W - 6 && i > 6 * W && i < (H - 6) * W;

/** Dark twigs before the sky, `width` pixels thick, `shift` pixels on their way across. */
const twigs = (width: number, shift: number): string => `void scene(vec2 at, out vec4 color, out float depth) {
  vec2 p = at * vec2(${W}.0, ${H}.0); depth = 0.5; float near = 1e9;
  for (int i = 0; i < 6; ++i) { float a = 0.35 + 0.45 * float(i); vec2 n = vec2(-sin(a), cos(a));
    near = min(near, abs(dot(p - vec2(${W / 2}.0, ${H / 2}.0), n) - (float(i) * 5.3 - 13.0) - ${shift.toFixed(4)})); }
  color = vec4(vec3(near < ${(width / 2).toFixed(4)} ? 0.2 : 0.75), 1.0); }`;

/** What flickers: how much each pixel's distance from the true picture changes from step to step (root of the mean square, in 1/255). */
async function flicker(width: number, softness: number): Promise<number | null> {
  const off: number[][] = [];
  for (let s = 0; s < STEPS; s++) {
    const scene = twigs(width, s / STEPS), fine = await renderEffect('edgeaa.omwfx', { main: {} }, camera(FINE), scene, { uSubpix: 0.5 }, all(FINE));
    if (!fine) return null;
    const shot = (await renderEffect('edgeaa.omwfx', { main: {} }, camera(1), scene, { uSubpix: softness }, all(1)))!;
    off.push(shot.after.map((v, i) => {
      let t = 0;
      for (let a = 0; a < FINE * FINE; a++) t += fine.before[((Math.floor(i / W) * FINE + (a >> 2)) * W + (i % W)) * FINE + (a & 3)]![0]!;
      return v[0]! - t / (FINE * FINE);
    }));
  }
  let sum = 0, n = 0;
  for (let i = 0; i < W * H; i++) if (inside(i)) {
    const mean = off.reduce((t, f) => t + f[i]!, 0) / STEPS;
    for (const f of off) { sum += (f[i]! - mean) ** 2; n++; }
  }
  return 255 * Math.sqrt(sum / n);
}

test('twigs thinner than a pixel flicker less at 0.75 than at 0.5', engine, async (t) => {
  for (const width of [0.35, 0.6]) {
    const today = await flicker(width, 0.5);
    if (today === null) return t.skip('no software GLES here');
    const calm = (await flicker(width, 0.75))!;
    t.diagnostic(`${width} pixels: ${today.toFixed(2)} today, ${calm.toFixed(2)} calmer`);
    assert.ok(calm < 0.95 * today, `${width} pixels: ${today.toFixed(2)} today, ${calm.toFixed(2)} with the switch`);
  }
});

test('a wall close by keeps its grain: what differs by less than an eighth is not touched at all', engine, async (t) => {
  const grain = `void scene(vec2 at, out vec4 color, out float depth) { vec2 p = floor(at * vec2(${W}.0, ${H}.0)); depth = 0.5;
    color = vec4(vec3(0.5 + 0.055 * (fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5)), 1.0); }`;
  const shot = await renderEffect('edgeaa.omwfx', { main: {} }, camera(1), grain, { uSubpix: 0.75 }, all(1));
  if (!shot) return t.skip('no software GLES here');
  assert.ok(Math.max(...shot.after.map((v, i) => Math.abs(v[0]! - shot.before[i]![0]!))) < 0.25 / 255);
});

test('the films are taken while the player still moves, and one of them watches the rope that may get worse', async (t) => {
  const file = join(root, 'wasm-build', 'outdoor-looks.mjs');
  if (!existsSync(file)) return t.skip('wasm-build/ is not part of the server image');
  const { LOOKS } = await import(file), films = LOOKS.calmleaves.scenes.filter((s: { clip?: number }) => s.clip);
  assert.ok(films.some((s: { name: string; stroll?: boolean }) => s.name === 'calm-rope' && s.stroll));
  for (const s of films) assert.ok(s.run >= 1500 + 2000 + 1000 * s.clip, `${s.name}: moves for ${s.run} ms, but the film ends later`); // 1.5 s of start, some 2 for the picture
});

test('off by default, and the pass that ships is told so every frame', engine, () => {
  srcMatch(read('files', 'settings-default.cfg'), /^web calm leaves = false$/m);
  srcMatch(read('components', 'settings', 'categories', 'postprocessing.hpp'), /SettingValue<bool> mWebCalmLeaves\{ mIndex, "Post Processing", "web calm leaves" \};/);
  srcMatch(read('apps', 'openmw', 'mwrender', 'postprocessor.cpp'),
    /technique->getName\(\) == sEdgeAntialiasingTechnique\)\s*\{[^}]*setUniform\(technique, "uSubpix", Settings::postProcessing\(\)\.mWebCalmLeaves\.get\(\) \? 0\.75f : 0\.5f\);/);
  srcMatch(readFileSync(join(shaders, 'edgeaa.omwfx'), 'utf8'), /^uniform_float uSubpix \{\s*default = 0\.5;\s*static = false;/m);
});

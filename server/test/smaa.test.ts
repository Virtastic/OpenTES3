// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2069: smooth edges on the high tier (shaders/smaa.omwfx), drawn on the CPU over edges whose true picture is known
// (the same scene with 16 samples a pixel), beside the pass the other tiers have (edgeaa.omwfx).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderEffect, type Camera, type PassUse, type Shot } from './fxrender';
import { bootPage } from './outdoorpage';
import { srcMatch } from './srcassert';

const root = join(import.meta.dirname, '..', '..');
const shaders = join(root, 'openmw', 'files', 'data', 'shaders');
const engine = existsSync(shaders) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');

const W = 96, H = 72, FINE = 4;
const camera = (k: number): Camera => ({ eye: [0, 0, 100], at: [0, 100, 100], width: W * k, height: H * k, fovY: 55, near: 1, far: 7168 });
const target = (name: string): PassUse => ({ target: name, format: 'rgba8' });
const EDGES = { RT_SmaaEdges: 'RT_SmaaEdges' }, WEIGHTS = { RT_SmaaWeights: 'RT_SmaaWeights' };
const SMAA = { edges: target('RT_SmaaEdges'), weights: { ...target('RT_SmaaWeights'), reads: EDGES }, blend: { reads: { ...EDGES, ...WEIGHTS } } };

/** `inside`: a GLSL condition on p, in pixels of the plain picture. */
const scene = (inside: string, dark: number, bright: number): string => `void scene(vec2 at, out vec4 color, out float depth) {
  vec2 p = at * vec2(${W}.0, ${H}.0) - vec2(${W / 2}.0, ${H / 2}.0); depth = 0.5; color = vec4(vec3((${inside}) ? ${dark.toFixed(4)} : ${bright.toFixed(4)}), 1.0); }`;
/** The distance to a line through the middle, `off` pixels aside, at `deg` degrees. */
const line = (deg: number, off: number): string => { const a = (deg * Math.PI) / 180; return `(p.y * ${Math.cos(a).toFixed(6)} - p.x * ${Math.sin(a).toFixed(6)} + ${off.toFixed(3)})`; };
const all = (k: number): [number, number][] => Array.from({ length: W * H * k * k }, (_, i) => [((i % (W * k)) + 0.5) / (W * k), (Math.floor(i / (W * k)) + 0.5) / (H * k)]);
const value = (shot: number[][], i: number): number => shot[i]![0]!;

/** How far each picture is from the true one on the pixels an edge goes through, in percent of the step. */
async function errors(inside: string, dark = 0.3, bright = 0.75): Promise<{ none: number; edgeaa: number; smaa: number } | null> {
  const s = scene(inside, dark, bright);
  const fine = await renderEffect('edgeaa.omwfx', { main: {} }, camera(FINE), s, { uSubpix: 0.5 }, all(FINE));
  if (!fine) return null;
  const truth = Array.from({ length: W * H }, (_, i) => {
    let t = 0;
    for (let a = 0; a < FINE * FINE; a++) t += value(fine.before, ((Math.floor(i / W) * FINE + (a >> 2)) * W + (i % W)) * FINE + (a & 3));
    return t / (FINE * FINE);
  });
  const old = (await renderEffect('edgeaa.omwfx', { main: {} }, camera(1), s, { uSubpix: 0.5 }, all(1)))!;
  const now = (await renderEffect('smaa.omwfx', SMAA, camera(1), s, {}, all(1)))!;
  const on = truth.flatMap((v, i) => (i % W > 5 && i % W < W - 6 && i > 6 * W && i < (H - 6) * W && Math.abs(v - value(old.before, i)) > 0.02 * (bright - dark) ? [i] : []));
  const far = (shot: number[][]): number => (100 * Math.sqrt(on.reduce((t, i) => t + (value(shot, i) - truth[i]!) ** 2, 0) / on.length)) / (bright - dark);
  return { none: far(old.before), edgeaa: far(old.after), smaa: far(now.after) };
}

/** The mean over a few places of the line, or null without a software GLES. */
async function over(shapes: string[], dark?: number, bright?: number): Promise<{ none: number; edgeaa: number; smaa: number } | null> {
  const sum = { none: 0, edgeaa: 0, smaa: 0 };
  for (const s of shapes) {
    const e = await errors(s, dark, bright);
    if (!e) return null;
    for (const k of ['none', 'edgeaa', 'smaa'] as const) sum[k] += e[k] / shapes.length;
  }
  return sum;
}
const say = (e: Record<string, number>): string => Object.entries(e).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ');
const edge = (deg: number, off: number): string => `${line(deg, off)} < 0.0`;
const strand = (deg: number, width: number, off: number): string => `abs(${line(deg, off)}) < ${(width / 2).toFixed(2)}`;

// [what a player sees, the shapes, how much of the plain picture's error may be left, and of edgeaa's]
const CASES: [string, string[], number, number, number?, number?][] = [
  ['a roof line', [edge(7, 0.1), edge(27, 0.6), edge(-14, 0.3)], 0.4, 0.95],
  ['a steep gable or a rope near 45 degrees', [edge(42, 0.1), edge(-41, 0.6), edge(48, 0.3)], 0.5, 0.75],
  ['a fence post', [strand(85, 4, 0.1), strand(-60, 3, 0.6)], 0.5, 0.95],
  ['a strand of hair', [strand(60, 1.4, 0.1), strand(30, 1.5, 0.6), strand(-42, 1.4, 0.3)], 0.6, 0.85],
  ['the same roof line at night', [edge(7, 0.1), edge(27, 0.6), edge(42, 0.3)], 0.45, 0.9, 0.07, 0.11],
];
for (const [what, shapes, ofNone, ofOld, dark, bright] of CASES) test(`OT3-2069: ${what} comes closer to the true picture than before`, engine, async (t) => {
  const e = await over(shapes, dark, bright);
  if (!e) return t.skip('no software GLES here');
  assert.ok(e.smaa < ofNone * e.none, `still jagged: ${say(e)}`);
  assert.ok(e.smaa < ofOld * e.edgeaa, `no better than edgeaa: ${say(e)}`);
});

test('OT3-2069: what is no edge stays as it is: a flat wall, a soft gradient, faint grain, the straight side of a wall', engine, async (t) => {
  const moved = async (color: string): Promise<number | null> => {
    const shot: Shot | null = await renderEffect('smaa.omwfx', SMAA, camera(1), `void scene(vec2 at, out vec4 color, out float depth) { vec2 p = floor(at * vec2(${W}.0, ${H}.0)); depth = 0.5; color = vec4(vec3(${color}), 1.0); }`, {}, all(1));
    return shot && Math.max(...shot.after.map((v, i) => Math.abs(v[0]! - value(shot.before, i))));
  };
  const flat = await moved('0.5');
  if (flat === null) return t.skip('no software GLES here');
  const same = 0.25 / 255; // a quarter of a display step: the half-float target rounds
  assert.ok(flat < same, `a flat wall: ${flat}`);
  assert.ok((await moved('0.2 + 0.006 * p.x'))! < same, 'a gradient');
  assert.ok((await moved('0.5 + 0.02 * mod(p.x + p.y, 2.0)'))! < same, 'grain');
  assert.ok((await moved('p.x < 40.0 ? 0.3 : 0.7'))! < 0.012, 'an upright wall');
});

test('OT3-2069: both trees ship it, it is installed, and its licence is named', engine, () => {
  const fx = readFileSync(join(shaders, 'smaa.omwfx'), 'utf8');
  assert.equal(read('fsroot', 'resources', 'vfs', 'shaders', 'smaa.omwfx'), fx);
  srcMatch(read('openmw', 'files', 'data', 'CMakeLists.txt'), /^\s*shaders\/smaa\.omwfx$/m);
  srcMatch(read('THIRD-PARTY-LICENSES.md'), /smaa\.omwfx[\s\S]*Copyright \(C\) 2013 Jorge Jimenez[\s\S]*Permission is hereby granted/);
});

test('OT3-2069: it stands in the place of edgeaa, one or the other, and gives its memory back when the card runs out', engine, () => {
  const pp = read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp');
  const from = (s: string): string => { const at = pp.indexOf(s); assert.ok(at > 0, s); return pp.slice(at, pp.indexOf('\n    }\n', at)); };
  srcMatch(from('PostProcessor::edgeAntialiasingTechnique()'), /loadTechnique\(Settings::postProcessing\(\)\.mWebSmaa && !WebRtCaps::sNoScreenEffects\s*\? sSmaaTechnique\s*: sEdgeAntialiasingTechnique\)/);
  srcMatch(from('void PostProcessor::dropScreenEffects()'), /getName\(\) == sSmaaTechnique[\s\S]*mTechniques\.push_back\(edgeAntialiasingTechnique\(\)\);[\s\S]*dirtyTechniques\(\);/);
  srcMatch(from('void PostProcessor::loadChain()'), /\[pp\] anti-aliasing pass " << edgeAA->getName\(\)/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /^web smaa = false$/m);
});

test('OT3-2069: the page leaves the chain and the player\'s own switch alone', existsSync(join(root, 'play', 'index.html')) ? {} : { skip: 'play/ is not part of the server image' }, () => {
  const [on, off] = ['?stream&tier=high', '?stream&tier=high&smaa=0'].map((q) => bootPage(q).cfg);
  assert.equal(on!.get('Post Processing/chain'), off!.get('Post Processing/chain'));
  for (const cfg of [on!, off!]) assert.equal(cfg.has('Post Processing/edge antialiasing'), false);
});

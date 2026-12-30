// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3672: where the world has fewer points than the screen, its edges are smoothed first and the picture is enlarged
// then. Drawn on the CPU over roof lines whose true picture is known; the WebGPU plan is in wg_post_test.cpp.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderEffect, type Camera, type PassUse } from './fxrender';
import { srcMatch } from './srcassert';

const root = join(import.meta.dirname, '..', '..');
const engine = existsSync(join(root, 'openmw', 'files', 'data', 'shaders')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');

const W = 96, H = 72, SCALE = 0.75, CW = W / SCALE, CH = H / SCALE, DARK = 0.3, BRIGHT = 0.75;
const camera = (width: number, height: number): Camera => ({ eye: [0, 0, 100], at: [0, 100, 100], width, height, fovY: 55, near: 1, far: 7168 });
const middles = (w: number, h: number): [number, number][] => Array.from({ length: w * h }, (_, i) => [((i % w) + 0.5) / w, (Math.floor(i / w) + 0.5) / h]);

// Both passes, as they are drawn onto the canvas: smaa's own two targets have the world's size whatever the option says.
const targets = (scale: number): Record<string, Record<string, PassUse>> => {
  const own = (target: string): PassUse => ({ target, format: 'rgba8', scale }), EDGES = { RT_SmaaEdges: 'RT_SmaaEdges' }, WEIGHTS = { RT_SmaaWeights: 'RT_SmaaWeights' };
  return { edgeaa: { main: {} }, smaa: { edges: own('RT_SmaaEdges'), weights: { ...own('RT_SmaaWeights'), nearest: true, reads: EDGES }, blend: { reads: { ...EDGES, ...WEIGHTS } } } };
};

const UNI = { edgeaa: { uSubpix: 0.5 }, smaa: {} }; // as shipped

/** A roof line at `deg` degrees through the middle, `off` world points aside: how far each way of drawing it is from the true picture. */
async function roof(pass: 'edgeaa' | 'smaa', deg: number, off: number): Promise<{ today: number; first: number } | null> {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  const side = (x: number, y: number): number => (y * H - H / 2) * c - (x * W - W / 2) * s + off; // x, y in 0..1, the answer in world points
  const wall = `void scene(vec2 at, out vec4 color, out float depth) { vec2 p = at * vec2(${W}.0, ${H}.0) - vec2(${W / 2}.0, ${H / 2}.0); depth = 0.5;
    color = vec4(vec3(p.y * ${c.toFixed(6)} - p.x * ${s.toFixed(6)} + ${off.toFixed(3)} < 0.0 ? ${DARK} : ${BRIGHT}), 1.0); }`;
  // Today: the last pass runs in the canvas's points and reads the small picture through the sampler.
  const today = await renderEffect(`${pass}.omwfx`, targets(SCALE)[pass]!, camera(CW, CH), wall, UNI[pass], middles(CW, CH), undefined, {}, {}, [W, H]);
  if (!today) return null;
  const small = (await renderEffect(`${pass}.omwfx`, targets(1)[pass]!, camera(W, H), wall, UNI[pass], middles(W, H)))!;
  const point = (x: number, y: number): number => small.after[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))]![0]!;
  const sum = { today: 0, first: 0 };
  let n = 0;
  middles(CW, CH).forEach(([x, y], i) => {
    const px = i % CW, py = Math.floor(i / CW);
    if (px < 8 || px >= CW - 8 || py < 8 || py >= CH - 8 || Math.abs(side(x, y)) > 2) return; // the edge and what is beside it
    let dark = 0;
    for (let k = 0; k < 64; k++) if (side((px + ((k & 7) + 0.5) / 8) / CW, (py + ((k >> 3) + 0.5) / 8) / CH) < 0) dark++;
    const truth = BRIGHT + ((DARK - BRIGHT) * dark) / 64;
    const u = x * W - 0.5, v = y * H - 0.5, a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b;
    const first = (point(a, b) * (1 - f) + point(a + 1, b) * f) * (1 - g) + (point(a, b + 1) * (1 - f) + point(a + 1, b + 1) * f) * g;
    sum.today += (today.after[i]![0]! - truth) ** 2; sum.first += (first - truth) ** 2; n++;
  });
  assert.ok(n > 200, `${n} points on the edge`);
  return { today: (100 * Math.sqrt(sum.today / n)) / (BRIGHT - DARK), first: (100 * Math.sqrt(sum.first / n)) / (BRIGHT - DARK) };
}

for (const pass of ['edgeaa', 'smaa'] as const) test(`OT3-3672: ${pass}: a roof line of a smaller world ${pass === 'edgeaa' ? 'comes closer to the true picture when it is smoothed before it is enlarged' : 'gains nothing by it, so smaa is drawn as ever'}`, engine, async (t) => {
  const sum = { today: 0, first: 0 }, lines: [number, number][] = [[7, 0.1], [14, 0.6], [27, 0.3], [-20, 0.4], [42, 0.1]], told: string[] = [];
  for (const [deg, off] of lines) {
    const e = await roof(pass, deg, off);
    if (!e) return t.skip('no software GLES here');
    sum.today += e.today; sum.first += e.first;
    told.push(`${deg} degrees: ${e.today.toFixed(1)} -> ${e.first.toFixed(1)}`);
  }
  t.diagnostic(told.join(', '));
  if (pass === 'edgeaa') assert.ok(sum.first < sum.today, `no better: ${told.join(', ')}`);
  else assert.ok(sum.first > 0.97 * sum.today, `smaa gains by it now, so the engine should do it for smaa too: ${told.join(', ')}`);
});

test('OT3-3672: the comparison reads smaa\'s targets with the filters the effect asks for', engine, () => {
  const fx = read('openmw', 'files', 'data', 'shaders', 'smaa.omwfx'), filter = (name: string): string[] => [...new RegExp(`render_target ${name} \\{([^}]*)\\}`).exec(fx)![1]!.matchAll(/(?:min|mag)_filter = (\w+);/g)].map((m) => m[1]!);
  assert.deepEqual([filter('RT_SmaaEdges'), filter('RT_SmaaWeights')], [['linear', 'linear'], ['nearest', 'nearest']]);
});

test('OT3-3672: WebGL2 draws the last effect into the free buffer of the world\'s size, and that onto the canvas', engine, () => {
  const cpp = read('openmw', 'apps', 'openmw', 'mwrender', 'pingpongcanvas.cpp');
  const draw = cpp.slice(cpp.indexOf('void PingPongCanvas::drawImplementation('));
  // Only where the sizes differ: at the canvas's own size nothing changes.
  srcMatch(draw, /const bool smoothFirst = !Stereo::getStereo\(\)\s*&& smoothsFirst\(filtered,\s*mTextureScene->getTextureWidth\(\) != static_cast<int>\(resolveViewport->width\(\)\)\s*\|\| mTextureScene->getTextureHeight\(\) != static_cast<int>\(resolveViewport->height\(\)\)\);/);
  // Its branch comes before the canvas's and does not claim the canvas, so the viewport is the small picture's.
  const mine = /else if \(pass\.mResolve && index == filtered\.back\(\) && smoothFirst\)\s*\{([^}]*)\}\s*else if \(pass\.mResolve && index == filtered\.back\(\)\)\s*\{/.exec(draw);
  assert.ok(mine, 'the branch stands before the one of the canvas');
  srcMatch(mine[1]!, /smoothed = buffer\[0\];\s*mFbos\[smoothed - GL_COLOR_ATTACHMENT0_EXT\]->apply\(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER\);/);
  assert.doesNotMatch(mine[1]!, /canvasPass|bindDestinationFbo/);
  const after = draw.slice(draw.indexOf('if (smoothed != 0)'));
  srcMatch(after, /^if \(smoothed != 0\)\s*\{\s*bindDestinationFbo\(\);\s*state\.pushStateSet\(mFallbackStateSet\);\s*state\.apply\(\);\s*state\.applyTextureAttribute\(0,\s*mFbos\[smoothed - GL_COLOR_ATTACHMENT0_EXT\]->getAttachment\(osg::Camera::COLOR_BUFFER0\)\.getTexture\(\)\);\s*resolveViewport->apply\(state\);[^\n]*\s*drawGeometry\(renderInfo\);\s*state\.popStateSet\(\);/);
});

test('OT3-3672: only the edge pass, only with the option, and both renderers ask the same question', engine, () => {
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /^web world edges = false$/m);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp'), /node\.mAtWorldSize = Settings::postProcessing\(\)\.mWebWorldEdges && technique->getName\(\) == sEdgeAntialiasingTechnique;/);
  srcMatch(read('openmw', 'components', 'fx', 'technique.hpp'), /, mAtWorldSize\(other\.mAtWorldSize\)/); // the canvas gets a copy
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'pingpongcanvas.hpp'), /return scaled && !filtered\.empty\(\) && mPasses\[filtered\.back\(\)\]\.mAtWorldSize;/);
  const bridge = read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  srcMatch(bridge, /const bool smooth = canvas\.smoothsFirst\(filtered, scene\.postSceneScaled\(\)\) && chain\(true\);\s*if \(!smooth && !chain\(false\)\)/);
  srcMatch(bridge, /post::planPingPong\(techniques, smoothFirst \? &smoothed : nullptr\);/);
  srcMatch(bridge, /return !smoothFirst \|\| scene\.presentPostScene\(smoothed\);/);
});

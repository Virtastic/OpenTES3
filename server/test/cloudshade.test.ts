// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1205: the clouds of a Cloudy day shade the land (shaders/cloudshade.omwfx), drawn over a small known scene under a
// made picture of clouds: darker where the line toward the sun meets a dense part, brighter elsewhere, and the same on the mean.
import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, existsSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { srcMatch } from './srcassert';
import { boxScene, effectDefaults, noSunMap, project, renderEffect, sunMap, unit, type Camera, type Vec } from './fxrender';

const root = join(import.meta.dirname, '..', '..');
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');
const engine = existsSync(join(root, 'openmw', 'files', 'data')) ? {} : { skip: 'openmw/ is not part of the server image' };
const effect = (): string => read('openmw', 'files', 'data', 'shaders', 'cloudshade.omwfx');

const camera: Camera = { eye: [0, -3000, 2500], at: [0, 1500, 0], width: 960, height: 540, fovY: 70, near: 1, far: 20000 };
const TILE = 16384;
const clouds = (dense: string): { size: number; scene: string } => ({ size: 64, scene: `vec4 picture(vec2 uv) { return vec4(1.0, 1.0, 1.0, (${dense}) ? 1.0 : 0.5); }` });
const eastHalf = clouds('fract(uv.x) > 0.5'), all = clouds('true'), none = clouds('false');

interface Sky { toSun?: Vec; vis?: number; layers?: number[]; haze?: number[]; water?: number; now?: typeof all; next?: typeof all; view?: Camera; boxes?: [Vec, Vec][]; sun?: ReturnType<typeof sunMap>; depth24?: boolean }
// What is left of the light at each point.
async function left(points: Vec[], s: Sky = {}): Promise<number[] | null> {
  const toSun = unit(s.toSun ?? [0, 0, 1]), view = s.view ?? camera;
  let scene = boxScene(s.boxes ?? [], toSun);
  if (s.depth24) { // the steps of a 24 bit depth without reverse-Z: as coarse at every distance as these
    const exact = scene;
    scene = scene.replace('depth = max(clip.z / clip.w, 0.0);', 'depth = floor(max(clip.z / clip.w, 0.0) * 16777215.0 + 0.5) / 16777215.0;');
    assert.notEqual(scene, exact);
  }
  const shot = await renderEffect('cloudshade.omwfx', { main: {} }, view, scene,
    { ...effectDefaults(effect()), ...noSunMap.uniforms, omw_sunVec: [-toSun[0], -toSun[1], -toSun[2], 0], omw_sunVis: s.vis ?? 1, omw_waterHeight: s.water ?? -1000,
      omwCloudLayers: s.layers ?? [1, 0, 0, 0], omwCloudHaze: s.haze ?? [0, 0, 1800, 0], ...(s.sun ? { omwSunSpace0: s.sun.space, omwSunReach: [1, 2700, 3072, 1] } : {}) },
    points.map((p) => project(view, p)), process.env.OMW_FX_PNG, { ...noSunMap.shadows, ...(s.sun ? { omwSunMap0: s.sun.map } : {}) },
    { omwCloudMap0: s.now ?? eastHalf, omwCloudMap1: s.next ?? none });
  return shot && points.map((_, i) => shot.after[i]![0]! / shot.before[i]![0]!);
}
// Three quarters of the open sky's light under a dense cloud, laid so that a picture dense over 0.55 of itself changes nothing on the mean.
const DARK = 1 - 0.25 * 0.45, OPEN = 1 + 0.25 * 0.55;
const near = (got: number, want: number, what: string, by = 0.004): void => assert.ok(Math.abs(got - want) < by, `${what}: ${got.toFixed(3)}, not ${want}`);

test('OT3-1205: under a dense cloud the land is darker, beside it brighter, and the sky keeps its own', engine, async (t) => {
  // The dense half of the picture lies over x from -8192 to 0.
  const got = await left([[-2500, 1000, 0], [2500, 1000, 0], [0, 9000, 3200]]);
  if (!got) return t.skip('no software GLES here');
  near(got[0]!, DARK, 'under the cloud');
  near(got[1]!, OPEN, 'beside it');
  near(got[2]!, 1, 'the sky');
});

test('OT3-1205: a low sun throws the shade the other way, by how high the clouds are', engine, async (t) => {
  // From the ground at x the line meets the clouds 6000 up, 0.75 * 6000 = 4500 further east.
  const got = await left([[-2500, 1000, 0], [2500, 1000, 0], [-6500, 3500, 0]], { toSun: [0.6, 0, 0.8] });
  if (!got) return t.skip('no software GLES here');
  near(got[0]!, OPEN, 'x -2500 looks up at 2000: open');
  near(got[1]!, OPEN, 'x 2500 at 7000: open');
  near(got[2]!, DARK, 'x -6500 at -2000: dense');
});

test('OT3-1205: the shade drifts north with the clouds, by the drift the sky has', engine, async (t) => {
  // v = -y / 16384 + drift, dense where its fraction is above a half: y from 0 to 8192 with no drift.
  const now = clouds('fract(uv.y) > 0.5'), at: Vec[] = [[0, 1500, 0], [0, -1000, 0]];
  const still = await left(at, { now });
  if (!still) return t.skip('no software GLES here');
  near(still[0]!, DARK, 'y 1500'); near(still[1]!, OPEN, 'y -1000');
  const later = await left(at, { now, layers: [1, 0, 3000 / TILE, 0] });
  near(later![0]!, OPEN, 'the southern edge has passed y 1500'); near(later![1]!, OPEN, 'y -1000');
  near((await left(at, { now, layers: [1, 0, 4 + 3000 / TILE, 0] }))![0]!, OPEN, 'where the sky starts its count anew, nothing jumps');
});

test('OT3-1205: a change of weather brings the shade in and out by what the sky shows; no sun, no shade', engine, async (t) => {
  const p: Vec[] = [[0, 1000, 0]];
  const half = await left(p, { now: all, layers: [0.5, 0, 0, 0] });
  if (!half) return t.skip('no software GLES here');
  near(half[0]!, (1 + DARK) / 2, 'half faded');
  near((await left(p, { now: all, next: all, layers: [0.5, 0.5, 0, 0] }))![0]!, DARK, 'from Cloudy to Cloudy: all of it');
  near((await left(p, { now: all, next: none, layers: [0.5, 0.5, 0, 0] }))![0]!, (DARK + OPEN) / 2, 'dense in one layer, open in the other');
  near((await left(p, { now: all, layers: [0, 0, 0, 0] }))![0]!, 1, 'another weather');
  near((await left(p, { now: all, vis: 0 }))![0]!, 1, 'night');
  near((await left(p, { now: all, vis: 0.1 }))![0]!, 1 - (1 - DARK) * 0.3, 'dusk');
});

test('OT3-1205: less through haze, half on water, none where something else has taken the sun', engine, async (t) => {
  const points: Vec[] = [[0, -500, 0], [0, 9000, 0]];
  const clear = await left(points, { now: all });
  if (!clear) return t.skip('no software GLES here');
  near(clear[1]!, DARK, 'far off in clear air');
  const hazy = (await left(points, { now: all, haze: [3.43e-5, 1024, 1800, 0] }))!;
  assert.ok(hazy[0]! < 0.901 && hazy[1]! > hazy[0]! + 0.009 && hazy[1]! < 0.9955, `near ${hazy[0]}, far ${hazy[1]}`);
  near((await left([[0, 1000, 0]], { now: all, water: 0 }))![0]!, (1 + DARK) / 2, 'the sea');

  const view: Camera = { eye: [0, 0, 130], at: [0, 400, 40], width: 960, height: 540, fovY: 60, near: 1, far: 7168 };
  const toSun: Vec = [-0.6, -0.3, 0.9], wall: [Vec, Vec] = [[-130, 200, 0], [-110, 600, 400]];
  const got = (await left([[0, 400, 0], [220, 400, 0]], { now: all, toSun, view, sun: sunMap([wall], unit(toSun), [0, 400, 0], 300, view) }))!;
  near(got[0]!, 1, 'in the shade of the wall');
  near(got[1]!, DARK, 'on open ground, no pattern of the shadow map on it');
});

test('OT3-1205: on the mean the land keeps the light it had', engine, async (t) => {
  // Twenty places over one whole picture, eleven of them under its dense part.
  const at = Array.from({ length: 20 }, (_, i): Vec => [((i + 0.5) / 20 - 0.5) * TILE, 0, 0]);
  const got = await left(at, { now: clouds('fract(uv.x) < 0.55'), view: { ...camera, eye: [0, -12000, 14000], at: [0, 0, 0], far: 60000 } });
  if (!got) return t.skip('no software GLES here');
  assert.ok(Math.min(...got) < 0.9 && Math.max(...got) > 1.1, `patches: ${got.map((x) => x.toFixed(2)).join(' ')}`);
  near(got.reduce((a, b) => a + b, 0) / got.length, 1, 'the mean');
});

const archive = join(process.env.OMW_MWDATA ?? join(root, 'play', 'mwdata'), 'Morrowind.bsa');
test('OT3-1205: that mean is the one of the original\'s own clouds', existsSync(archive) && !engine.skip ? {} : { skip: 'no Morrowind.bsa' }, async () => {
  const { readBsa } = await import(pathToFileURL(join(root, 'server', 'tools', 'play-order.mjs')).href);
  const bsa = readBsa(archive), file = bsa.by.get('textures/tx_sky_cloudy.dds'), dds = Buffer.alloc(file.size);
  readSync(bsa.fd, dds, 0, file.size, bsa.start + file.at);
  closeSync(bsa.fd);
  assert.equal(dds.readUInt32LE(88), 32, 'four bytes a pixel, alpha last');
  const width = dds.readUInt32LE(16), height = dds.readUInt32LE(12);
  const [, lo, hi] = /smoothstep\(([\d.]+), ([\d.]+), textureLod\(clouds, uv, 2\.0\)\.a\)/.exec(effect())!.map(Number);
  let sum = 0;
  for (let y = 0; y < height; y += 4) for (let x = 0; x < width; x += 4) { // the third level: four by four
    let a = 0;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) a += dds[128 + ((y + j) * width + x + i) * 4 + 3]! / 255 / 16;
    const s = Math.min(Math.max((a - lo!) / (hi! - lo!), 0), 1);
    sum += s * s * (3 - 2 * s);
  }
  near((sum * 16) / (width * height), Number(/CLOUD_MEAN = ([\d.]+);/.exec(effect())![1]), 'the dense share', 0.01);
});

test('OT3-1205: a wall the sun only grazes shows no stripes of the shadow map', engine, async (t) => {
  // The map's texels are one unit wide: on this wall one of them is six and a half deep along the light.
  const view: Camera = { eye: [0, 0, 130], at: [-60, 400, 100], width: 960, height: 540, fovY: 60, near: 1, far: 7168 };
  const toSun = unit([0.15, -0.3, 0.94]), wall: [Vec, Vec] = [[-130, 200, 0], [-110, 600, 400]];
  const at = Array.from({ length: 60 }, (_, i): Vec => [-110, 260 + 4.3 * i, 60 + 31 * (i % 5)]);
  const got = await left(at, { now: all, toSun, view, boxes: [wall], sun: sunMap([wall], toSun, [0, 400, 0], 500, view) });
  if (!got) return t.skip('no software GLES here');
  const k = (toSun[0] - 0.05) / 0.2, want = 1 - (1 - DARK) * k * k * (3 - 2 * k);
  got.forEach((x, i) => near(x, want, `at ${at[i]!.map((v) => v.toFixed(0)).join(', ')}`, 0.006));
});

test('OT3-1205: a far cliff does not shimmer with the coarse depth of a browser without reverse-Z', engine, async (t) => {
  // 18,000 off a step of the depth is 20 units and a pixel 47: the normal of two pixels leans any way.
  const view: Camera = { ...camera, eye: [0, -3000, 2500], at: [0, 15000, 2500], far: 40000 }, toSun: Vec = [0.7, -0.15, 0.5];
  const at = Array.from({ length: 40 }, (_, i): Vec => [-5000 + 251 * i, 15000, 600 + 97 * i]);
  const got = await left(at, { now: all, toSun, view, depth24: true, boxes: [[[-6000, 15000, 0], [6000, 15100, 5000]]] });
  if (!got) return t.skip('no software GLES here');
  got.forEach((x, i) => near(x, DARK, `at ${at[i]!.join(', ')}`));
});

test('OT3-1205: grass as thin as a pixel, with land behind it, is shaded as the ground is', engine, async (t) => {
  const view: Camera = { eye: [0, 0, 300], at: [0, 1500, 300], width: 960, height: 540, fovY: 70, near: 1, far: 20000 };
  const pixel = (2 * Math.tan((35 * Math.PI) / 180) * 1500) / 540; // at the blades: one on every other column
  const x = Array.from({ length: 21 }, (_, i) => (2 * (i - 10) + 0.5) * pixel);
  const got = await left(x.map((c): Vec => [c, 1500, 200]), { now: all, view, boxes: x.map((c): [Vec, Vec] => [[c - 0.45 * pixel, 1500, 0], [c + 0.45 * pixel, 1503, 280]]),
    sun: { map: noSunMap.shadows.omwSunMap0, space: noSunMap.uniforms.omwSunSpace0 } }); // a map with nothing in it
  if (!got) return t.skip('no software GLES here');
  got.forEach((v, i) => near(v, DARK, `blade ${i}`));
});

test('OT3-1205: both trees have the effect; it asks for names the engine gives, and for the sun as the contact shadows do', engine, () => {
  const a = effect();
  assert.equal(read('fsroot', 'resources', 'vfs', 'shaders', 'cloudshade.omwfx'), a);
  srcMatch(read('openmw', 'files', 'data', 'CMakeLists.txt'), /\n {4}shaders\/cloudshade\.omwfx\n/);
  srcMatch(a, /flags = disable_interiors, disable_underwater;/);
  const ask = (s: string): string => / {4}\/\/ OT3-2420[^]*?float sunReaches[^]*?\n {4}\}\n/.exec(s)![0];
  assert.equal(ask(a), ask(read('openmw', 'files', 'data', 'shaders', 'contact.omwfx')));
  const given = read('openmw', 'components', 'sceneutil', 'postcloudshade.hpp');
  for (const m of a.matchAll(/uniform (?:sampler2D|vec4) (omwCloud\w+?)[01]?;/g)) assert.ok(given.includes(`"${m[1]!}"`), m[1]!);
  // The haze is fog.glsl's.
  const fog = read('openmw', 'files', 'shaders', 'compatibility', 'fog.glsl');
  for (const sum of ['1.0 - 0.5 * a : (1.0 - exp(-a)) / a;', '- 1300.0) / ']) for (const s of [a, fog]) assert.ok(s.includes(sum), sum);
});

test('OT3-1205: only a Cloudy day by daylight counts, the clouds are the sky\'s own, and nothing is drawn while none count', engine, () => {
  srcMatch(read('openmw', 'components', 'sceneutil', 'postcloudshade.hpp'), /sCloudy = 1;[^]*?return weather == sCloudy && sun \? opacity : 0\.f;/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp'), /addWeather\("Clear"[^\n]*\n\s*addWeather\("Cloudy"/);
  const mw = (f: string): string => read('openmw', 'apps', 'openmw', 'mwrender', f);
  srcMatch(mw('renderingmanager.cpp'), /share\(world->getCurrentWeatherScriptId\(\), 1\.f - clouds\.mBlend, mSunVis > 0\.f\), clouds\.mNext,\s*Shade::share\(world->getNextWeatherScriptId\(\), clouds\.mBlend, mSunVis > 0\.f\), clouds\.mDrift\);/);
  srcMatch(mw('sky.cpp'), /mCloudUpdater->getTexture\(\)\.get\(\), mNextCloudUpdater->getTexture\(\)\.get\(\), mCloudBlendFactor, mCloudAnimationTimer \}/);
  const pp = mw('postprocessor.cpp');
  srcMatch(pp, /if \(Settings::postProcessing\(\)\.mWebCloudShade\)\s*mCloudShade = new SceneUtil::PostCloudShade/); // off: no state, no pass
  srcMatch(pp, /if \(mCloudShade\)\s*\{\s*auto technique = loadTechnique\(sCloudShadeTechnique\);\s*technique->setInternal\(true\);/);
  srcMatch(pp, /return mCloudShade->active\(\);/);
  srcMatch(pp, /if \(technique->getName\(\) == sCloudShadeTechnique\)\s*node\.mFlags \|= Fx::Technique::Flag_Cloud_Shade;/);
  srcMatch(mw('pingpongcanvas.cpp'), /mMask \|= cloudShade \? 0 : Fx::Technique::Flag_Cloud_Shade;/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb cloud shade = false\n/);
});

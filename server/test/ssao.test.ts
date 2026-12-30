// OT3-1192 (O3) / OT3-1133: shaders/ssao.omwfx, the depth-only half-resolution ambient occlusion
// pass, off by default behind the page's ?ssao=1. The look half is s990's OT3-1192 ticket
// (lookab.test.ts); this is the shader's contract, which a browser would only show as a black frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { boxScene, effectDefaults, noSunMap, project, renderEffect, sunMap, unit, type Camera, type Vec } from './fxrender';

const ROOT = join(import.meta.dirname, '..', '..');
const A = join(ROOT, 'openmw', 'files', 'data', 'shaders', 'ssao.omwfx');
const B = join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders', 'ssao.omwfx');
const opts = { skip: existsSync(A) ? false : 'no openmw/ tree (the peer image build)' };

test('ssao.omwfx: shipped twice, byte-identical, and baked into openmw.data', opts, () => {
  assert.equal(readFileSync(B, 'utf8'), readFileSync(A, 'utf8'));
  srcMatch(readFileSync(join(ROOT, 'openmw', 'files', 'data', 'CMakeLists.txt'), 'utf8'), /^\s+shaders\/ssao\.omwfx$/m);
});

test('ssao.omwfx: the passes, the half-resolution r16f targets, and a strength that follows the hidden sun', opts, () => {
  const s = readFileSync(A, 'utf8');
  srcMatch(s, /passes = ao, blurh, blurv, final;/);
  for (const rt of ['RT_AO', 'RT_AOBlur']) {
    const m = new RegExp(`render_target ${rt} \\{([^}]+)\\}`).exec(s);
    assert.ok(m, rt);
    srcMatch(m![1]!, /width_ratio = 0\.5;/);
    srcMatch(m![1]!, /internal_format = r16f;/);
    srcMatch(m![1]!, /source_format = red;/); // omwfx has no r8 and an unsized red is not a WebGL2 render format
  }
  // The overcast boost: base strength in interiors and under a sun, up to uOvercast x when the sun is hidden by day.
  srcMatch(s, /omw\.isInterior \? 0\.0 : \(1\.0 - clamp\(omw\.sunVis/);
  srcMatch(s, /mix\(1\.0, uOvercast, hidden\)/);
  srcMatch(s, /smoothstep\(5\.0, 7\.0, h\)/); // night is not "hidden sun"
  // The sky is left alone, and no pass returns early before its texture reads (WGSL uniform control flow).
  srcMatch(s, /dist > omw\.far \* 0\.999/);
  srcNoMatch(s.replace(/\/\/.*$/gm, ''), /\breturn;|\bcontinue;|\bdiscard\b/);
  // The vertex stage the passes share has no depth sampler: the depth helpers are fragment-only.
  const shared = /shared \{([\s\S]*?)\n\}\n/.exec(s)![1]!;
  srcNoMatch(shared, /omw_Get|omw_Texture/);
});

// OT3-2420: occlusion takes light from the sky, never the sun's own. In the corner of the ground and a wall that faces the
// sun, by day: in full sun, in the shade of something the shadow map holds, under a veiled sun and in a room.
test('OT3-2420: ambient occlusion darkens the sky light only, and is whole where the sun does not reach', opts, async (t) => {
  const camera: Camera = { eye: [0, 0, 130], at: [0, 400, 40], width: 960, height: 540, fovY: 60, near: 1, far: 7168 };
  const sun = unit([-0.3, -0.6, 0.9]), wall: [Vec, Vec] = [[-300, 420, 0], [300, 460, 260]], roof: [Vec, Vec] = [[-600, 0, 500], [600, 500, 520]];
  const half = { scale: 0.5, format: 'r16f' };
  const passes = { ao: { target: 'RT_AO', ...half }, blurh: { target: 'RT_AOBlur', ...half, reads: { RT_AO: 'RT_AO' } },
    blurv: { target: 'RT_AO', ...half, reads: { RT_AOBlur: 'RT_AOBlur' } }, final: { reads: { RT_AO: 'RT_AO' } } };
  const at = [project(camera, [0, 412, 0])];
  const left = async (inMap: [Vec, Vec][], direct: number, extra: Record<string, number | number[]> = {}): Promise<number | null> => {
    const near = sunMap(inMap, sun, [0, 400, 0], 800, camera), far = sunMap(inMap, sun, [0, 400, 0], 2000, camera);
    const shot = await renderEffect('ssao.omwfx', passes, camera, boxScene([wall], sun), { ...effectDefaults(readFileSync(A, 'utf8')),
      omw_sunVec: [-sun[0], -sun[1], -sun[2], 0], omw_sunVis: 1, omw_gameHour: 12, omw_isInterior: 0, omw_sunColor: [1, 0.99, 0.93, 1], omw_ambientColor: [0.54, 0.55, 0.63, 1],
      omwSunSpace0: near.space, omwSunSpace1: far.space, omwSunReach: [2, 2700, 3072, direct], ...extra }, at, undefined, { omwSunMap0: near.map, omwSunMap1: far.map });
    return shot && shot.after[0]![0]! / shot.before[0]![0]!;
  };
  const shade = await left([roof], 1);
  if (shade === null) return t.skip('no software GLES here');
  assert.ok(shade < 0.93, `in shade: ${shade}`);
  const lit = (await left([], 1))!, veiled = (await left([], 0))!, room = (await left([], 1, { omw_isInterior: 1 }))!;
  // The sun gives (0.99 x cos 37 deg) of that and the sky 0.55: about 0.4 of the shade is left.
  const share = (1 - lit) / (1 - shade);
  assert.ok(share > 0.33 && share < 0.5, `in the sun ${lit}, in shade ${shade}: ${share}`);
  assert.ok(Math.abs(veiled - shade) < 0.005, `no direct sun: ${veiled}`);
  assert.ok(Math.abs(room - shade) < 0.005, `a room: ${room}`);
  // The effect comes after the fog is in the picture: it may darken what still shows through the fog, not the fog.
  const thin = (await left([roof], 1, { omw_fogNear: 0, omw_fogFar: 840 }))!, thick = (await left([roof], 1, { omw_fogNear: 0, omw_fogFar: 300 }))!;
  assert.ok(Math.abs((1 - thin) / (1 - shade) - 0.5) < 0.05, `half in the fog: ${thin}, in clear air ${shade}`);
  assert.ok(thick > 0.999, `behind the fog: ${thick}`);
});

test('OT3-2420: both effects ask the shadow map in the same words, and only in the pass that reads it', opts, () => {
  const passes = (f: string): string[] => readFileSync(join(ROOT, 'openmw', 'files', 'data', 'shaders', f), 'utf8').split(/\n(?=fragment )/).filter((p) => p.includes('omwSunMap0'));
  const ask = (p: string): string => /    \/\/ OT3-2420[^]*?float sunReaches[^]*?\n    \}\n/.exec(p)![0];
  const [ao, march] = [passes('ssao.omwfx'), passes('contact.omwfx')];
  assert.deepEqual([ao.length, march.length], [1, 1], 'naga types a depth map by its use: declared and unread, it comes out as a colour texture');
  assert.equal(ask(ao[0]!), ask(march[0]!));
});

test('OT3-2420: the engine gives both effects every name they ask, on units of its own, from the scene camera alone', opts, () => {
  const cpp = (...p: string[]): string => readFileSync(join(ROOT, 'openmw', ...p), 'utf8');
  const given = cpp('components', 'sceneutil', 'postsunshadow.hpp');
  const asked = [...readFileSync(A, 'utf8').matchAll(/uniform (?:sampler2DShadow|mat4|vec4) (omwSun\w+?)([01]?);/g)].map((m) => m[1]!);
  assert.deepEqual([...new Set(asked)].sort(), ['omwSunMap', 'omwSunReach', 'omwSunSpace']);
  for (const name of new Set(asked)) assert.ok(given.includes(`"${name}"`), name);
  srcMatch(cpp('apps', 'openmw', 'mwrender', 'postprocessor.hpp'), /Unit_Distortion,\s*Unit_SunShadow,[^\n]*\s*Unit_CloudShade = Unit_SunShadow \+ SceneUtil::PostSunShadow::sMaps,[^\n]*\s*Unit_NextFree = Unit_CloudShade \+ SceneUtil::PostCloudShade::sLayers/);
  const technique = cpp('components', 'sceneutil', 'mwshadowtechnique.cpp');
  srcMatch(technique, /getName\(\) == Constants::SceneCamera\s*\? mPostSunShadow\.get\(\)/);
  srcMatch(technique, /if \(!_enableShadows\)\s*\{\s*if \(post\)\s*post->setReach\(0, 0\.f, 0\.f\);/); // indoors, a hidden sun
});

// Half the picture's size puts a pixel of these passes exactly on the edge between two pixels of the depth: which one a
// nearest read takes is the rounding of the coordinate, a pattern 15 pixels wide on a 1920 screen (s2005, the rock at Vivec).
test('a flat wall close to the camera has no stripes: every read is at the middle of a pixel', opts, async (t) => {
  const camera: Camera = { eye: [0, 0, 120], at: [100, 400, 110], width: 1920, height: 1080, fovY: 55, near: 1, far: 7168 };
  const wall: [Vec, Vec] = [[60, -200, -10], [80, 900, 400]], half = { scale: 0.5, format: 'r16f' };
  const row = Array.from({ length: 240 }, (_, i): [number, number] => [(1300 + i + 0.5) / 1920, 0.6]);
  const uniforms = { ...effectDefaults(readFileSync(A, 'utf8')), ...noSunMap.uniforms, omw_sunVec: [0, 0, -1, 0], omw_sunVis: 1, omw_gameHour: 1,
    omw_isInterior: 0, omw_sunColor: [0, 0, 0, 1], omw_ambientColor: [0.3, 0.3, 0.4, 1] };
  const shot = await renderEffect('ssao.omwfx', { ao: { target: 'RT_AO', ...half }, blurh: { target: 'RT_AOBlur', ...half, reads: { RT_AO: 'RT_AO' } },
    blurv: { target: 'RT_AO', ...half, reads: { RT_AOBlur: 'RT_AOBlur' } }, final: { reads: { RT_AO: 'RT_AO' } } }, camera, boxScene([wall], [0, 0, 1]), uniforms, row, process.env.AO_PNG, noSunMap.shadows);
  if (!shot) return t.skip('no software GLES here');
  const left = shot.after.map((p, i) => p[0]! / shot.before[i]![0]!), low = Math.min(...left), high = Math.max(...left);
  assert.ok(high - low < 0.01, `a flat wall runs from ${low.toFixed(3)} to ${high.toFixed(3)} along one row`);
});

// The arms and the weapon of the first-person view lie in the front 1% of the depth range (OT3-1185): 1.0096 units off.
test('OT3-2942: the player\'s own arms put no dark rim on a wall within reach', opts, async (t) => {
  const camera: Camera = { eye: [0, 0, 1200], at: [0, 100, 1200], width: 960, height: 540, fovY: 60, near: 1, far: 7168 };
  const wall: [Vec, Vec] = [[-900, 40, 100], [900, 60, 2900]], arms: [Vec, Vec] = [[-0.2, 1.0096, 1199.5], [0.2, 1.02, 1199.9]], half = { scale: 0.5, format: 'r16f' };
  const uniforms = { ...effectDefaults(readFileSync(A, 'utf8')), ...noSunMap.uniforms, omw_sunVec: [0, 0, -1, 0], omw_sunVis: 1, omw_gameHour: 12,
    omw_isInterior: 1, omw_sunColor: [0, 0, 0, 1], omw_ambientColor: [0.3, 0.3, 0.4, 1] };
  const beside = async (boxes: [Vec, Vec][]): Promise<number[] | null> => {
    const shot = await renderEffect('ssao.omwfx', { ao: { target: 'RT_AO', ...half }, blurh: { target: 'RT_AOBlur', ...half, reads: { RT_AO: 'RT_AO' } },
      blurv: { target: 'RT_AO', ...half, reads: { RT_AOBlur: 'RT_AOBlur' } }, final: { reads: { RT_AO: 'RT_AO' } } }, camera, boxScene(boxes, [0, 0, 1]), uniforms,
    [0.61, 0.615, 0.63, 0.66].map((x): [number, number] => [x, 0.3]), undefined, noSunMap.shadows);
    return shot && shot.after.map((p) => p[0]!);
  };
  const without = await beside([wall]);
  if (!without) return t.skip('no software GLES here');
  const withArms = (await beside([wall, arms]))!;
  withArms.forEach((x, i) => assert.ok(Math.abs(x / without[i]! - 1) < 0.01, `beside the arms the wall is ${(x / without[i]!).toFixed(2)} of itself`));
});

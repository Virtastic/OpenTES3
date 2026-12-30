// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1256, ?splash=1: drops of rain break on the ground (sky.cpp createRainSplashes, compatibility/rainsplash.vert). The shader's own
// functions run here on the host; that a card reads the map in the vertex shader, and how it looks, only a played run says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { glslCut, hasGpp, runGlsl } from './glslhost';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const TREES = [join(ROOT, 'openmw', 'files', 'shaders'), join(ROOT, 'fsroot', 'resources', 'shaders')];
const DATA = process.env['OMW_MWDATA'] ?? join(ROOT, 'play', 'mwdata');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const vert = join(TREES[0]!, 'compatibility', 'rainsplash.vert'), have = existsSync(vert);
const opts = have ? {} : { skip: 'openmw/ is not part of the server image' };

test('a splash stays where it is in the world, stands on the ground of the map, and not on water or above the eye', have && hasGpp ? {} : { skip: 'openmw/ or g++ is absent' }, () => {
  const out = runGlsl(glslCut(readFileSync(vert, 'utf8'), 'const float SPLASH_LIFE', 'splashSeen'), `
    float slip = 0, far = 0, mean = 0, least = 1, most = 0; const int n = 300; int quarter[4] = {};
    for (int i = 0; i < n; ++i) {
      const vec2 roll(splashRoll(vec3(i + 7.f, 3.f, 0.f)), splashRoll(vec3(i + 7.f, 3.f, 19.f)));
      const vec2 a = splashPlace(roll, vec2(-11350.f, 56957.f)), b = splashPlace(roll, vec2(-11340.f, 56952.f)); // the eye walked (10, -5)
      far = max(far, max(std::fabs(a.x), std::fabs(a.y)));
      if (std::fabs(a.x) < 270 && std::fabs(a.y) < 270) slip = max(slip, max(std::fabs(a.x - b.x - 10), std::fabs(a.y - b.y + 5)));
      mean += roll.x / n; least = min(least, roll.y); most = max(most, roll.y); ++quarter[(a.x > 0) + 2 * (a.y > 0)];
    }
    std::printf("%.3f %.1f %.3f %.3f %.3f %d\\n", slip, far, mean, least, most, std::min({ quarter[0], quarter[1], quarter[2], quarter[3] }));
    // The map as PrecipitationOccluder::update makes it, reversed: 1 at the top, 0 at the bottom, 17,084 units apart.
    const float perUnit = 1 / 17084.f, eyeDepth = 0.5f;
    std::printf("%.1f %.1f\\n", splashHeight(eyeDepth - 120 * perUnit, eyeDepth, perUnit), splashHeight(eyeDepth + 300 * perUnit, eyeDepth, perUnit));
    std::printf("%.2f %.2f %.2f %.2f\\n", splashSeen(vec2(100, 50), -120, 400), splashSeen(vec2(100, 50), 300, 800), splashSeen(vec2(100, 50), -120, 0), splashSeen(vec2(285, 80), -120, 400));`);
  const [slip, far, mean, least, most, quarter] = out[0]!.split(' ').map(Number);
  assert.ok(slip! < 0.05 && far! <= 290, `the place: ${out[0]}`);
  assert.ok(Math.abs(mean! - 0.5) < 0.08 && least! < 0.05 && most! > 0.95 && quarter! > 40, `all round, none in a heap: ${out[0]}`);
  assert.equal(out[1], '-120.0 300.0', 'the height of the ground from the eye');
  assert.equal(out[2], '1.00 0.00 0.00 0.00', 'on the ground; on a roof above the eye; on water; at the end of the rain');
});

test('one shader in both trees, with the raindrop\'s picture and the game\'s own crown, after the rain got its own', opts, () => {
  const body = (s: string) => s.slice(s.indexOf('#version'));
  for (const x of ['vert', 'frag']) {
    const [a, b] = TREES.map((t) => body(readFileSync(join(t, 'compatibility', `rainsplash.${x}`), 'utf8')));
    assert.equal(a === b, true, `rainsplash.${x}: the copies are alike`);
    srcMatch(read('openmw', 'files', 'shaders', 'CMakeLists.txt'), new RegExp(`compatibility/rainsplash\\.${x}\\n`));
  }
  srcMatch(readFileSync(vert, 'utf8'), /#if @useGLES\nuniform highp sampler2D orthoDepthMap;/);
  const sky = read('openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp');
  srcMatch(sky, /mSceneManager->recreateShaders\(mRainNode\);\s+(?:\/\/.*\s+)?createRainSplashes\(raindropTex\);/);
  srcMatch(sky, /if \(count <= 0 \|\| !mPrecipitationOcclusion \|\| !mSceneManager->getVFS\(\)->exists\(sRainSplashModel\)\)\s+return;/);
  // Every uniform of the two shaders that is not the engine's own is given; one that is not reads 0, and WebGPU keeps no such draw.
  for (const x of ['vert', 'frag']) for (const [, name] of readFileSync(join(TREES[0]!, 'compatibility', `rainsplash.${x}`), 'utf8').matchAll(/^uniform (?:highp )?\w+ (\w+);/gm))
    if (!/^osg_|^orthoDepthMap$|^depthSpaceMatrix$/.test(name!)) assert.ok(sky.includes(`new osg::Uniform("${name}"`), name);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb rain splashes = 0\n/);
});

test('the map holds the land while there are splashes, and only then', opts, () => {
  const occ = read('openmw', 'apps', 'openmw', 'mwrender', 'precipitationocclusion.cpp'), sky = read('openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp');
  assert.equal(occ.match(/setCullMask\(/g)?.length, 1);
  srcMatch(occ, /setCullMask\(Mask_Scene \| Mask_Object \| Mask_Static \| Mask_Claimed \| \(shown \? Mask_Terrain : 0u\)\);/);
  for (const [from, name] of [['        mCamera = new osg::Camera;', 'at the start'], ['PrecipitationOccluder::disable()', 'after the rain']] as const) {
    const body = occ.slice(occ.indexOf(from)); assert.ok(body.slice(0, body.indexOf('\n    }')).includes('showLand(false);'), name);
  }
  srcMatch(sky, /createRainSplashes\(raindropTex\);[\s\S]{0,300}?mPrecipitationOccluder->enable\(\);\s+if \(mSplashLight\)\s+mPrecipitationOccluder->showLand\(true\);/);
  // The map's shader leaves out what is see-through: a land vertex is opaque, and so is every land texture of the original.
  srcMatch(read('openmw', 'components', 'terrain', 'material.cpp'), /new osg::Uniform\("colorMode", 2\)/);
  srcMatch(read('openmw', 'components', 'esmterrain', 'storage.cpp'), /osg::Vec4ub color\(255, 255, 255, 255\);/);
});

const KEYCHECK = join(ROOT, 'wasm-build', 'webgpu', 'keycheck.mjs');
test('the WebGPU bake has the new shader, and the check would miss it', have && existsSync(KEYCHECK) ? {} : { skip: 'openmw/ or wasm-build/ is absent' }, async () => {
  const k = await import(KEYCHECK), { permutations } = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs'));
  const of = (perms: unknown[][]) => k.check({ perms }).missing.filter((g: { key: string }) => /rainsplash/.test(g.key)).length;
  const all = permutations() as unknown[][];
  assert.equal(of(all), 0);
  assert.equal(of(all.filter((p) => !/^rainsplash/.test(String(p[0])))), 2, 'without it: the vertex and the fragment stage are gaps');
});

const bsa = join(DATA, 'Morrowind.bsa');
test('the original has the crown, with the raindrop for its picture', existsSync(bsa) && existsSync(join(ROOT, 'server', 'tools', 'mesh-cost.mjs')) ? {} : { skip: 'needs the retail data' }, async () => {
  const { openArchives } = await import(join(ROOT, 'server', 'tools', 'mesh-cost.mjs')), a = openArchives([bsa]);
  try {
    const nif: string = a.read('meshes\\rainsplash.nif').toString('latin1'), at = nif.indexOf('NiTriShapeData');
    assert.match(nif, /tx_raindrop_01\.tga/i);
    assert.equal(nif.charCodeAt(at + 14) + 256 * nif.charCodeAt(at + 15), 96, 'corners: 200 or 300 of it are one small draw');
  } finally { a.close?.(); }
});

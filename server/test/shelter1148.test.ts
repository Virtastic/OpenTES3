// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1148, OT3-1305 (?shelter=1): rain and flakes stay out from under roofs. A map of the roofs seen from above decides which drops
// are drawn. When it is drawn again is a rule of its own (precipitationredraw.hpp), run here on the host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const RENDER = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender');
const CXX = process.env.CXX || 'g++';
const engine = existsSync(RENDER) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = !existsSync(RENDER) ? engine : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (f: string): string => readFileSync(join(RENDER, f), 'utf8');

test('the map is drawn twice a second standing, before the eye leaves its slack, and at once when asked', host, () => {
  const dir = tmpDir('omw-shelter-'), src = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(src, `#include "precipitationredraw.hpp"
#include <cstdio>
int drawn(float speed) { // 10 s at 60 a second; -1: an eye outside the slack of the map it looks through
  MWRender::PrecipitationRedraw r; int n = 0; float map = 0;
  for (int i = 0; i < 600; ++i) { const float x = speed * i / 60.f; if (r.needed(1 / 60.f, x, 0, 0)) { ++n; map = x; } if (x - map > r.sSlack) return -1; }
  return n; }
int main() {
  std::printf("%d %d %d\\n", drawn(0), drawn(200), drawn(700));
  MWRender::PrecipitationRedraw r; r.needed(0, 0, 0, 0);
  const bool rest = r.needed(0.1f, 10, 10, 0), fell = r.needed(0.1f, 10, 10, -3000);
  r.forget(); std::printf("%d %d %d\\n", rest, fell, r.needed(0.f, 10, 10, -3000));
}`);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Werror', '-I', RENDER, '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const [a, b] = spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' ').map(Number));
  const [standing, walking, running] = a!;
  assert.ok(standing! >= 18 && standing! <= 21, `standing: ${standing} in 10 s, not 600`);
  assert.ok(walking! >= standing! && walking! < 40, `walking: ${walking}`);
  assert.ok(running! > walking! && running! < 130, `running: ${running}`);
  assert.deepEqual(b, [0, 1, 1]);
});

test('the drops are held against the matrix their map was drawn with; one callback on the sky; nothing drawn in a house', engine, () => {
  const c = read('precipitationocclusion.cpp'), sky = read('sky.cpp');
  const updater = c.slice(c.indexOf('class PrecipitationOcclusionUpdater'), c.indexOf('class DepthCameraUpdater'));
  srcNoMatch(updater, /getCurrentCamera/); // whichever camera walked the sky last: right only while the map's own walked it every frame
  srcMatch(c, /setNodeMask\(redraw \? Mask_RenderToTexture : 0u\);\s*if \(!redraw\)\s*return;[\s\S]*setViewMatrixAsLookAt\([\s\S]*?\*mDepthSpaceMatrix = mCamera->getViewMatrix\(\) \* mCamera->getProjectionMatrix\(\);/);
  // the rain reaches range / 2 from the eye, and the eye sSlack from the middle of the map
  srcMatch(c, /const float margin = 50 \+ 2 \* PrecipitationRedraw::sSlack;/);
  srcMatch(c, /void PrecipitationOccluder::enable\(\)\s*\{[^}]*?if \(mSkyCullCallback\)\s*return;/);
  srcMatch(sky, /if \(!enabled\)\s*mPrecipitationOccluder->pause\(\);\s*mEnabled = enabled;/);
  srcMatch(sky, /mPrecipitationOccluder->update\(duration\);/);
});

test('OT3-1305: in an ash storm, a blight storm and a blizzard the flakes are held against the roofs, the puffs not, and the map reaches as far as the flakes do', engine, () => {
  const sky = read('sky.cpp');
  const size = Number(/constexpr float sStormFlakeSize = (\d+)\.f;/.exec(sky)?.[1]);
  assert.ok(size > 150 * 1.5 && size < 400 / 1.5, `between a flake (4.5 units, in a blizzard 150) and a puff (400 and 500): ${size}`);
  srcMatch(sky, /bool storm = mCurrentParticleEffect == Settings::models\(\)\.mWeatherashcloud\.get\(\)\s*\|\| mCurrentParticleEffect == Settings::models\(\)\.mWeatherblightcloud\.get\(\)\s*\|\| mCurrentParticleEffect == Settings::models\(\)\.mWeatherblizzard\.get\(\);/);
  srcMatch(sky, /\|\| \(storm && ps->getDefaultParticleTemplate\(\)\.getSizeRange\(\)\.maximum < sStormFlakeSize\)\)\s*ps->setUserValue\("particleOcclusion", true\);/);
  srcMatch(sky, /mPrecipitationOcclusion && \(occlusionEnabledForEffect \|\| storm\)\)\s*\{\s*mPrecipitationOccluder->enable\(\);[\s\S]{0,600}?updateRange\(storm \? osg::Vec3\(2048, 2048, 800\) : defaultWrapRange\);\s*\}\s*else if \(mRainEffect\.empty\(\)\)\s*mPrecipitationOccluder->disable\(\);/);
  srcMatch(sky, /if \(occlusionEnabledForEffect\)\s*program->addOperator\(new WrapAroundOperator/); // the flakes of a storm keep their way: only snow is wrapped
});

// Finding 3867: the program of the map (depthclipped) writes no colour. OSG gave its camera a colour target of its own, and WebGL2 refused every draw of the map.
test('finding 3867: the camera of the map has no colour target where its program writes none', engine, () => {
  const c = read('precipitationocclusion.cpp'), h = read('../../../components/sceneutil/rendertargets.hpp');
  const frag = read('../../../files/shaders/compatibility/depthclipped.frag');
  srcMatch(c, /getProgram\("depthclipped"\)/);
  srcNoMatch(frag, /gl_Frag(?:Data|Color)/);
  srcMatch(c, /void PrecipitationOccluder::enable\(\)[\s\S]*?SceneUtil::depthAlone\(\*mCamera\);[\s\S]*?mRootNode->addChild\(mCamera\);/);
  srcMatch(h, /inline void depthAlone[\s\S]*?if \(MWRender::WebGpu::ownsPicture\(\)\)\s*return;[\s\S]*?setImplicitBufferAttachmentMask\(0, 0\);/);
});

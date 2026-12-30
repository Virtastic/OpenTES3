// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1415: "when you look around the shadows move" (the maintainer, release 8). The web build's
// base shadow ortho snapped its centre to whole texels RELATIVE to frustum.center, a point half the
// shadow distance in front of the eye that moves when the player only turns: the texel grid slid
// with the yaw. The fit is now webshadowfit.hpp: a bounding-sphere size and a snap on the
// world-anchored light coordinate. Both renderers draw the cascades the cull sets up, so one engine
// change covers WebGL2 and WebGPU.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const tech = join(root, 'openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp');
const fit = join(root, 'openmw', 'components', 'sceneutil', 'webshadowfit.hpp');
const hostTest = join(root, 'wasm-build', 'shadowfit-hosttest', 'test.cpp');
const engine = existsSync(tech) ? {} : { skip: 'openmw/ is not part of the server image' };
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = existsSync(tech) && hasGxx ? {} : { skip: existsSync(tech) ? 'no host g++' : 'openmw/ is not part of the server image' };

test('OT3-1415: the host test of the shadow fit passes (turning keeps the texel grid, walking moves it by whole texels)', host, () => {
  assert.ok(existsSync(fit), 'components/sceneutil/webshadowfit.hpp exists');
  const dir = mkdtempSync(join(tmpdir(), 'shadowfit-'));
  try {
    const exe = join(dir, 'shadowfit');
    execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(root, 'openmw'), hostTest, '-o', exe],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 20 });
    const out = String(run.stdout ?? '');
    assert.equal(run.status, 0, `shadowfit host test failed:\n${out.split('\n').filter((l) => l.startsWith('FAIL')).join('\n') || out.slice(-2000)}`);
    srcMatch(out, /0 failure\(s\)/);
    srcMatch(out, /^ok {3}the old center-relative snap slides [\d.]+ texel/m, 'the test still shows the old fit sliding');
    srcMatch(out, /^ok {3}a grid laid out from the world's zero point runs [\d.]+ texels/m, 'the test still shows the grid racing under a moving sun');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-1415, finding 2162: computeShadowCameraSettings uses the fit on the grid carried with the eye, not a frustum.center-relative snap', engine, () => {
  const src = readFileSync(tech, 'utf8');
  const fn = src.slice(src.indexOf('bool MWShadowTechnique::computeShadowCameraSettings('), src.indexOf('projectionMatrix.makeOrtho(xMin,xMax, yMin, yMax,0.0,zMax-zMin);'));
  // Finding 2162: the coordinate is taken on a grid carried with the eye, one per view camera, not from the world's zero.
  srcMatch(fn, /Grid<osg::Vec3d>& grid = sGrid\[_emsLatchViewCamera\];\s*grid\.follow\(frustum\.eye, lightSide, lightUp\);/);
  srcMatch(fn, /const osg::Vec3d ahead = frustum\.center - frustum\.eye;/);
  srcMatch(fn, /WebShadowFit::fit\(grid\.side \+ ahead \* lightSide, grid\.up \+ ahead \* lightUp,/);
  srcMatch(fn, /\(corner - frustum\.center\)\.length\(\)/, 'the size is the bounding sphere');
  srcNoMatch(fn, /cx = std::floor\(cx \/ texelSize\) \* texelSize/, 'the old relative snap is gone');
  srcMatch(fn, /lightSide = positionedLight\.lightDir \^ beside;/, 'the light basis stays fixed to the world, square to the path of the light (finding 2167)');
});

// OT3-2128: with the sun at the player's back a house behind them cast no shadow in front of them: the crop fitted the
// near plane to the view slice, which is right only with GL_DEPTH_CLAMP, and the web has none on either renderer.
test('OT3-2128: the cascade crop leaves room towards the sun for casters outside the view', engine, () => {
  const src = readFileSync(tech, 'utf8');
  const crop = src.slice(src.indexOf('bool MWShadowTechnique::cropShadowCameraToMainFrustum('), src.indexOf('bool MWShadowTechnique::adjustPerspectiveShadowMapCameraSettings('));
  const web = crop.slice(crop.indexOf('#ifdef __EMSCRIPTEN__'), crop.indexOf('#endif\n        osg::Matrix m;'));
  srcMatch(web, /zMin = SceneUtil::WebShadowFit::casterNear\(zMin, 1\.0 \/ std::abs\(oldLightP\(2, 2\)\)\);/);
  srcMatch(crop, /Don't add a zMax culling plane/, 'the casters towards the sun are still drawn');
  // The reason: neither renderer clamps. A renderer that does may drop the room again.
  srcMatch(readFileSync(join(root, 'wasm-build', 'patches', 'osg-emscripten.patch'), 'utf8'), /setModeValidity\(GL_DEPTH_CLAMP,\s*false\)/);
  srcNoMatch(readFileSync(join(root, 'wasm-build', 'webgpu', 'wgpu_scene.cpp'), 'utf8'), /unclippedDepth = true/);
});

// OT3-3353, finding 2172 ("web snug fit", ?snugshadow=1): the host test above counts what the crop does; here, that the engine
// hands it what it needs and uses all of what it gives, and that the shader still mixes the maps where the crop thinks it does.
test('OT3-3353: the cascades use the snug crop: the first from the eye, the next from where the shader reads it, the casters of all of it', engine, () => {
  const src = readFileSync(tech, 'utf8');
  srcMatch(src, /if \(_webSnugFit\)\s*\{[^}]*cascaseNear = sm_i == 0 \? 0\.0 : std::min\(cascaseNear, _webSnugFrom\);\s*_webSnugLast = sm_i \+ 1 == numShadowMapsPerLight;/);
  srcMatch(src, /_webGridAt\[0\] = grid\.side \+ ahead \* lightSide;[^\n]*\n\s*_webGridAt\[1\] = grid\.up \+ ahead \* lightUp;/);
  const crop = src.slice(src.indexOf('bool MWShadowTechnique::cropShadowCameraToMainFrustum('), src.indexOf('bool MWShadowTechnique::adjustPerspectiveShadowMapCameraSettings('));
  srcMatch(crop, /snugCrop\(rays, viewNear, viewFar, _webSnugLast, _webGridAt,[^;]*sSnugHalf\[camera\]\.at\(_webShapes\),\s*_webOwnEnd\);/);
  // A split raised to the nearest thing in view is no reason to keep a coarser map: the end by the settings alone, unclamped.
  srcMatch(src, /_webOwnEnd = sm_i \+ 1 == numShadowMapsPerLight \? maxZFar\s*: webCascadeSplit\(maxZFar, sm_i \+ 1, numShadowMapsPerLight,\s*_splitPointUniformLogRatio, _splitPointDeltaBias, 0\.0, 0\.0\);/);
  srcMatch(crop, /xMin = crop\.lo\[0\];\s*xMax = crop\.hi\[0\];\s*yMin = crop\.lo\[1\];\s*yMax = crop\.hi\[1\];\s*\}\s*#endif\s*planeList\.emplace_back/);
  srcMatch(readFileSync(join(root, 'openmw', 'components', 'sceneutil', 'shadow.cpp'), 'utf8'), /setWebSnugFit\(settings\.mWebSnugFit\)/);
  const shader = readFileSync(join(root, 'openmw', 'files', 'shaders', 'compatibility', 'shadows_fragment.glsl'), 'utf8');
  srcMatch(shader, /CASCADE_BLEND = 0\.1;/);
  srcMatch(shader, /min\(shadowXYZ\.xy - vec2\(0\.05, 0\.05\), vec2\(0\.95, 0\.95\) - shadowXYZ\.xy\);/);
  const header = readFileSync(fit, 'utf8');
  srcMatch(header, /sMapEnds = 1\.0 - 2\.0 \* 0\.05;\s*constexpr double sMapAlone = 1\.0 - 2\.0 \* \(0\.05 \+ 0\.1\);/);
});

// OT3-3500, finding 2173: the host test above plays a room and then a street; here, that the engine calls what it tests: for every
// cascade, with the box and the scale of each axis of the base map, and that nothing keeps a share any more.
test('OT3-3500: a cascade keeps its size in units, and none from a frame whose split was raised', engine, () => {
  const src = readFileSync(tech, 'utf8');
  const crop = src.slice(src.indexOf('bool MWShadowTechnique::cropShadowCameraToMainFrustum('), src.indexOf('bool MWShadowTechnique::adjustPerspectiveShadowMapCameraSettings('));
  srcMatch(crop, /const double scale\[2\] = \{ std::abs\(oldLightP\(0, 0\)\), std::abs\(oldLightP\(1, 1\)\) \};/);
  srcMatch(crop, /cropShare\(box, scale, viewFar > _webOwnEnd \+ 1\.0, sStableCropHalf\[camera\]\.at\(_webShapes\), half\);/);
  assert.equal(crop.match(/sStableCropHalf\[camera\]/g)?.length, 1, 'nothing else writes the size that is kept');
  srcMatch(crop, /xMin = cx - half\[0\]; xMax = cx \+ half\[0\];\s*yMin = cy - half\[1\]; yMax = cy \+ half\[1\];/);
  // The end is known before either crop is made, with one map (low) as well.
  srcMatch(src, /_webOwnEnd = [^;]+;\s*#endif\s*if \(settings->getMultipleShadowMapHint\(\) == ShadowSettings::CASCADED\)/);
});

// OT3-3673: after a wide and low window every shadow stayed two to four times as coarse. The host test plays the resize; here, that
// the engine asks for the shape before it reads a kept size, and that each of the three tables is emptied by it.
test('OT3-3673: a window of another shape lets every kept size go', engine, () => {
  const src = readFileSync(tech, 'utf8');
  srcMatch(src, /shapeChanged\(sViewShape\[_emsLatchViewCamera\], frustum\.projectionMatrix\(1, 1\) \/ frustum\.projectionMatrix\(0, 0\)\)\)\s*\+\+_webShapes;[^\n]*\n[^\n]*Kept> sStableBaseHalf;\s*double& stableBase = sStableBaseHalf\[_emsLatchViewCamera\]\.at\(_webShapes\);/);
  for (const table of ['sStableBaseHalf', 'sStableCropHalf', 'sSnugHalf']) {
    srcMatch(src, new RegExp(`WebShadowFit::Kept> ${table};`));
    assert.equal(src.match(new RegExp(`${table}\\[\\w+\\](?!\\.at\\(_webShapes\\))`, 'g'))?.length ?? 0, 0, `${table} is read past a resize`);
  }
});

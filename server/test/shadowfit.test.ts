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
  srcMatch(fn, /lightSide = positionedLight\.lightDir \^ worldUp;/, 'the light basis stays fixed to the world');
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

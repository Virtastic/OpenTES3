// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A post-processing pass that drew nothing (its pipeline is still compiling, OT3-1789, or failed) must not
// become the picture: the last pass clears the canvas to black first, a middle one leaves the next pass last
// frame's texture. Skips when wasm-build/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build', 'webgpu');
const BRIDGE = join(DIR, 'osg', 'osg_wgpu_bridge.cpp');
const opts = existsSync(BRIDGE) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const fn = (src: string, sig: string): string => {
  const at = src.indexOf(sig);
  assert.ok(at >= 0, `${sig} is gone`);
  return src.slice(at, src.indexOf('\n    }\n', at));
};

test('OT3-2100: the scene is shown without post-processing while a pass of the chain has no pipeline', opts, () => {
  const bridge = readFileSync(BRIDGE, 'utf8');
  const canvas = fn(bridge, 'void Recorder::recordPostCanvas(osg::RenderInfo& info, const MWRender::PingPongCanvas& canvasConst)');
  // OT3-3672: the chain is a function that says whether every pass drew.
  const before = canvas.indexOf('const std::uint64_t skipped = scene.deferredDraws();');
  const chain = canvas.indexOf('recordPostPass(state, p, plan[k++], distortion);');
  const after = canvas.search(/if \(scene\.deferredDraws\(\) != skipped\)\s*return false;/);
  assert.ok(before > 0 && before < chain && chain < after, 'counted before the chain, asked after it');
  assert.ok(after < canvas.search(/&& !chain\(false\)\)\s*\{[^}]*scene\.presentPostScene\(\);\s*return;/), 'and the plain scene is shown when it says no');
  // The premises: the canvas pass clears; a skipped draw is counted; the plain scene covers the whole canvas
  // from a texture no pass of the chain draws into.
  srcMatch(fn(bridge, 'void Recorder::recordPostPass('), /t\.surface = true;\s*t\.clearColor = true;/);
  const scene = readFileSync(join(DIR, 'wgpu_scene.cpp'), 'utf8');
  srcMatch(scene, /if \(pipe == nullptr\)\s*\{[^}]*\+\+I\.pipelineStats\.deferredDraws;/);
  srcMatch(fn(scene, 'std::uint64_t Scene::deferredDraws() const'), /return mImpl->pipelineStats\.deferredDraws;/);
  srcMatch(fn(scene, 'bool Scene::presentPostScene(int target)'), /shown = omw::wg::post::textureFor\(I\.post, target\);[\s\S]*encodeBlit\(I\.encoder, shown, I\.surfaceView/);
  srcMatch(readFileSync(join(DIR, 'wgpu_scene.hpp'), 'utf8'), /presentPostScene\(int target = omw::wg::post::Scene\);/);
  srcMatch(readFileSync(join(DIR, 'wg_post.hpp'), 'utf8'), /io\.dst = Canvas;[\s\S]*io\.dst = buffer\[0\];/);
});

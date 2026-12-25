// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1041: the WebGPU bridge let go of its geometry buffers with wgpuBufferRelease alone. In the
// browser that only drops the bridge's own reference: the GPU keeps the memory until the page's garbage
// collector happens to run, and the collector does not see GPU memory, so on a machine whose graphics
// share its 8 GB the buffers of the places left behind wait there. wgpuBufferDestroy gives it back.
// The when (after the frame's submit, or the whole frame is refused) is wg_graveyard.hpp, run on the
// host by webgpu-logic.test.ts; this pins the bridge to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SCENE = join(import.meta.dirname, '..', '..', 'wasm-build', 'webgpu', 'wgpu_scene.cpp');
const opts = existsSync(SCENE) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const code = () => readFileSync(SCENE, 'utf8').replace(/\/\/[^\n]*/g, '');

test('finding 1041: a buffer the bridge lets go of is destroyed, not only released', opts, () => {
  const s = code();
  const releases = [...s.matchAll(/wgpuBufferRelease\((\w+)\)/g)];
  assert.ok(releases.length > 0);
  for (const m of releases)
    assert.ok(s.slice(0, m.index).trimEnd().endsWith(`wgpuBufferDestroy(${m[1]});`),
      `line ${s.slice(0, m.index).split('\n').length}: released without wgpuBufferDestroy, its GPU memory waits for the garbage collector`);
});

test('finding 1041: the ring, the geometry buffers and the outgrown arenas all go through the graveyard, emptied after the submit', opts, () => {
  const s = code();
  const body = (sig: string) => { const at = s.indexOf(sig); assert.ok(at > 0, sig); return s.slice(at, s.indexOf('\n        }\n', at)); };
  srcMatch(body('void beginRingFrame('), /for \(WGPUBuffer b : r\.buffers\)\s*bufGraveyard\.drop\(b, frameOpen\);/);
  srcMatch(body('void releaseBuffer('), /bufGraveyard\.drop\(b, frameOpen\);/);
  srcMatch(body('void retireArenas('), /for \(WGPUBuffer b : a->retired\)\s*bufGraveyard\.drop\(b, false\);/);
  const submit = s.indexOf('wgpuQueueSubmit(omw::wg::queue(), 1, &cmd);', s.indexOf('runBeforeSubmitHooks('));
  const empty = s.indexOf('I.bufGraveyard.submitted();');
  assert.ok(submit > 0 && empty > submit, 'emptied before the submit would lose the frame');
  assert.ok(empty < s.indexOf('I.frameOpen = false;', submit));
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 831 (OT3-2457): the GPU time reading (OT3-1893) copied into its buffer inside the frame's own submit while the
// buffer was still being read: WebGPU refuses such a submit as a whole, the frame with it, and the page counts the error
// towards WebGL2. Which frames are timed runs on the host (wg_gputime_test.cpp slowReadback); here: that no frame and no
// renderer decision can depend on the reading at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { srcMatch, srcNoMatch } from './srcassert';
import { html, indexUrl, rendererBlock } from './rendererboot';

const url = new URL('../../wasm-build/webgpu/wgpu_scene.cpp', import.meta.url);
const tree = existsSync(url) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const page = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };

test('831: the reading has a submit and an error scope of its own, after the frame\'s', tree, () => {
  const s = readFileSync(url, 'utf8');
  const i = s.indexOf('void readGpuTime('), j = s.indexOf('static void onTimeMapped(', i);
  assert.ok(i > 0 && j > i, 'readGpuTime');
  const read = s.slice(i, j), end = s.slice(s.indexOf('void Scene::endFrame()'));
  srcMatch(read, /wgpuDevicePushErrorScope\([^;]*WGPUErrorFilter_Validation\);[^]*wgpuCommandEncoderResolveQuerySet\(enc, [^]*wgpuQueueSubmit\([^]*wgpuBufferMapAsync\(timeRead, [^]*wgpuDevicePopErrorScope\(/);
  srcNoMatch(read, /I\.encoder/);
  // Nothing else names its buffers, but where they are made and where the callback reads them.
  const rest = s.slice(0, i) + s.slice(j);
  srcNoMatch(rest, /(?:Submit|ResolveQuerySet|CopyBufferToBuffer|MapAsync)\([^;]*\btime(?:Read|Resolve|Set)\b/);
  const submit = end.indexOf('wgpuQueueSubmit('), call = end.indexOf('I.readGpuTime(timeQueries)');
  assert.ok(submit > 0 && call > submit, 'the frame is on its way before the reading begins');
});

test('831: one error every half second would not have sent a player to WebGL2 alone, with any others it would', page, () => {
  const { trip, limit } = new Function(`${rendererBlock('RENDERER')}; return { trip: omwGpuErrorTrip, limit: OMW_GPU_ERROR_LIMIT };`)() as
    { trip: (t: number[], now: number, l: unknown) => boolean; limit: { count: number; windowMs: number } };
  const run = (everyMs: number) => { const times: number[] = []; for (let t = 0; t <= 60_000; t += everyMs) if (trip(times, t, limit)) return true; return false; };
  assert.equal(run(500), false, 'wg_gputime.hpp kEveryMs');
  assert.equal(run(250), true, 'as many again of any kind do: the reading\'s must not be counted');
  srcMatch(html, /r\.gpuErr = \(r\.gpuErr \| 0\) \+ 1;/);
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1074: the telemetry line's draws= and gpuMs= (play/index.html GLPERF) filed into histograms
// by renderer and tier, so a graphics change is read off players' machines, not one laptop.

import test from 'node:test';
import assert from 'node:assert/strict';
import { observeClientDraws } from '../src/net/http';
import { metrics, renderMetrics } from '../src/metrics';

test('draws per frame by renderer and tier; GPU ms where the timer exists; clamped, closed labels', () => {
  metrics.clientDraws.reset();
  metrics.clientGpuMs.reset();
  assert.equal(observeClientDraws('[telemetry] fps=60.0 worstFrameMs=20 pumps=60 frameMs=8 tier=high heapMb=2600 jsMb=40 taps=0 draws=1466 progs=212 texb=1804 gpuMs=7.46 gpuMaxMs=12.3 cell=x'), true);
  assert.equal(observeClientDraws('[telemetry] fps=40.0 tier=mid heapMb=2100 jsMb=40 taps=0 renderer=webgpu rAsk=url adapter=intel/gen-12hp gpuLost=0 gpuErr=0 draws=1674 gpuMs=- cell=x'), true);
  assert.equal(observeClientDraws('[telemetry] fps=60.0 tier=<script> heapMb=1536 draws=99999999 gpuMs=-'), true);
  assert.equal(observeClientDraws('[telemetry] fps=60.0 tier=high heapMb=2600 jsMb=40'), false, 'no counter yet (an older page, or no frame window)');
  assert.equal(observeClientDraws('chat: draws=5'), false, 'only the telemetry line');
  const out = renderMetrics();
  assert.match(out, /omwmp_client_draws_per_frame_bucket\{renderer="webgl2",tier="high",le="1500"\} 1/);
  assert.match(out, /omwmp_client_draws_per_frame_bucket\{renderer="webgl2",tier="high",le="1250"\} 0/);
  assert.match(out, /omwmp_client_draws_per_frame_bucket\{renderer="webgpu",tier="mid",le="1750"\} 1/);
  assert.match(out, /omwmp_client_draws_per_frame_count\{renderer="webgl2",tier="unknown"\} 1/, 'an unknown tier is one label, not the client\'s text');
  assert.match(out, /omwmp_client_draws_per_frame_sum\{renderer="webgl2",tier="unknown"\} 100000/, 'clamped');
  assert.match(out, /omwmp_client_gpu_frame_ms_bucket\{tier="high",le="8"\} 1/);
  assert.match(out, /omwmp_client_gpu_frame_ms_count\{tier="high"\} 1/);
  assert.doesNotMatch(out, /omwmp_client_gpu_frame_ms_count\{tier="mid"\}/, 'gpuMs=- files nothing');
});

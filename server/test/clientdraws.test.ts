// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1074: the telemetry line's draws= and gpuMs= (play/index.html GLPERF) filed into histograms
// by renderer and tier, so a graphics change is read off players' machines, not one laptop.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { observeClientActorDraws, observeClientDraws, observeClientRenderHealth } from '../src/net/http';
import { readFileSync } from 'node:fs';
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
  srcMatch(out, /omwmp_client_draws_per_frame_bucket\{renderer="webgl2",tier="high",le="1500"\} 1/);
  srcMatch(out, /omwmp_client_draws_per_frame_bucket\{renderer="webgl2",tier="high",le="1250"\} 0/);
  srcMatch(out, /omwmp_client_draws_per_frame_bucket\{renderer="webgpu",tier="mid",le="1750"\} 1/);
  srcMatch(out, /omwmp_client_draws_per_frame_count\{renderer="webgl2",tier="unknown"\} 1/, 'an unknown tier is one label, not the client\'s text');
  srcMatch(out, /omwmp_client_draws_per_frame_sum\{renderer="webgl2",tier="unknown"\} 100000/, 'clamped');
  srcMatch(out, /omwmp_client_gpu_frame_ms_bucket\{renderer="webgl2",tier="high",le="8"\} 1/);
  srcMatch(out, /omwmp_client_gpu_frame_ms_count\{renderer="webgl2",tier="high"\} 1/);
  srcNoMatch(out, /omwmp_client_gpu_frame_ms_count\{renderer="webgpu",tier="mid"\}/, 'gpuMs=- files nothing');
  // OT3-1893: WebGPU's measured time is filed under its own renderer; an estimate is not a measurement.
  observeClientDraws('[telemetry] fps=40.0 tier=mid renderer=webgpu draws=1674 gpuMs=- gpuEstMs=11.3 cell=x');
  srcNoMatch(renderMetrics(), /omwmp_client_gpu_frame_ms_count\{renderer="webgpu",tier="mid"\}/);
  observeClientDraws('[telemetry] fps=40.0 tier=mid renderer=webgpu draws=1674 gpuMs=7.46 gpuMaxMs=12.3 gpuParts=shadow:1.0,before:0.0,scene:4.4,post:1.2,canvas:0.6 cell=x');
  srcMatch(renderMetrics(), /omwmp_client_gpu_frame_ms_bucket\{renderer="webgpu",tier="mid",le="8"\} 1/);
});

test('OT3-1108: the actors\' draws per frame by pass and tier; an older page or engine files nothing; clamped', () => {
  metrics.clientActorDraws.reset();
  const line = '[telemetry] fps=60.0 worstFrameMs=20 pumps=60 frameMs=8 tier=high heapMb=2600 jsMb=40 taps=0 draws=1466 progs=212 texb=1804 gpuMs=7.46 gpuMaxMs=12.3 atlas=0 actorDraws=412 actorShadowDraws=180 actorsDrawn=19 cell=x';
  assert.equal(observeClientActorDraws(line), true);
  assert.equal(observeClientDraws(line), true, 'draws= is still read (actorDraws= is not draws=)');
  assert.equal(observeClientActorDraws('[telemetry] fps=60.0 tier=mid draws=900 cell=x'), false, 'no actor counter: an engine before OT3-1108');
  assert.equal(observeClientActorDraws('[telemetry] tier=low actorDraws=999999999 actorShadowDraws=0'), true);
  assert.equal(observeClientActorDraws('chat: actorDraws=5 actorShadowDraws=1'), false);
  const out = renderMetrics();
  srcMatch(out, /omwmp_client_actor_draws_per_frame_bucket\{pass="main",tier="high",le="400"\} 0/);
  srcMatch(out, /omwmp_client_actor_draws_per_frame_bucket\{pass="main",tier="high",le="600"\} 1/);
  srcMatch(out, /omwmp_client_actor_draws_per_frame_bucket\{pass="shadow",tier="high",le="200"\} 1/);
  srcMatch(out, /omwmp_client_actor_draws_per_frame_sum\{pass="main",tier="low"\} 100000/, 'clamped');
});

test('OT3-1793: WebGPU health windows counted by renderer and kind; the line is still logged whole; older lines file nothing', () => {
  metrics.clientRenderHealthWindows.reset();
  const line = '[telemetry] fps=40.0 tier=mid renderer=webgpu draws=1674 gpuMs=- missModules=0 missTextures=1500 missUniforms=0 skippedDraws=7 keptDraws=41000 pendingPipelines=4 asyncFail=0 texSkipped=1 cell=x';
  assert.deepEqual(observeClientRenderHealth(line), ['all', 'missTextures', 'skippedDraws', 'texSkipped']);
  assert.deepEqual(observeClientRenderHealth(line.replace('missTextures=1500', 'missTextures=0').replace('skippedDraws=7', 'skippedDraws=0').replace('texSkipped=1', 'texSkipped=0')), ['all']);
  assert.equal(observeClientRenderHealth('[telemetry] fps=40.0 renderer=webgpu draws=1674 gpuMs=-'), undefined, 'an engine before OT3-1793');
  assert.equal(observeClientRenderHealth('chat: missModules=1 missTextures=1 missUniforms=1 skippedDraws=1'), undefined);
  const out = renderMetrics();
  srcMatch(out, /_client_render_health_windows_total\{kind="all",renderer="webgpu"\} 2/);
  srcMatch(out, /_client_render_health_windows_total\{kind="missTextures",renderer="webgpu"\} 1/);
  srcNoMatch(out, /_client_render_health_windows_total\{kind="missModules",renderer="webgpu"\}/);
  srcMatch(readFileSync(new URL('../src/net/http.ts', import.meta.url), 'utf8'), /observeClientRenderHealth\(text\); \/\/ OT3-1793[\s\S]*?log\(level, 'client\.log', \{ ip, session, text \}\)/);
});

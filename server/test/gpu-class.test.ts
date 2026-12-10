// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1499 IG1/IG4: the adapter class (play/index.html omwGpuClass) and the integrated-GPU tier cap
// (omwTierGpuCap): an Intel UHD on "high" got 4096x2 shadows and hung (DXGI_ERROR_DEVICE_HUNG).
// The Arc A750 harness must stay dgpu (uncapped), and a dGPU or unknown adapter keeps today's tier.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { observeClientGpuClass } from '../src/net/http';
import { metrics, renderMetrics } from '../src/metrics';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = (): Any => {
  const m = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html);
  assert.ok(m, 'RENDERER block present');
  return new Function(`${m[1]}; return { omwGpuClass, omwTierGpuCap };`)();
};
const HIGH = { vd: '16384', minSize: '0.005', shadowRes: '4096', shadowMaps: '2', shadowDist: '4096', shadowFade: '0.45', rtt: '1024', actors: '7168', lru: 192, objShadow: true, godrays: true };
const MID = { vd: '12288', minSize: '0.01', shadowRes: '2048', shadowMaps: '2', shadowDist: '3072', shadowFade: '0.45', rtt: '1024', actors: '7168', lru: 96, objShadow: true, godrays: false };

test('omwGpuClass: WebGPU adapter info and WebGL renderer strings', opts, () => {
  const { omwGpuClass } = lib();
  const cases: [Any, string, string][] = [
    [{ vendor: 'intel', architecture: 'gen-12lp' }, '', 'igpu'],         // OT3-1499's hung Tiger Lake
    [{ vendor: 'intel', architecture: 'gen-9' }, '', 'igpu'],
    [{ vendor: 'intel', architecture: 'xe-lpg' }, '', 'igpu'],
    [{ vendor: 'intel', architecture: 'gen-12hp' }, '', 'dgpu'],         // Arc A750 (the harness)
    [{ vendor: 'intel', architecture: 'xe-hpg' }, '', 'dgpu'],
    [{ vendor: 'nvidia', architecture: 'ampere' }, '', 'dgpu'],
    [{ vendor: 'apple', architecture: 'metal-3' }, '', 'apple'],
    [{ vendor: 'google', architecture: 'swiftshader' }, '', 'sw'],
    [{ fallback: true }, '', 'sw'],
    [null, 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'igpu'],
    [null, 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'igpu'],
    [null, 'ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL ES 3.2)', 'dgpu'],
    [null, 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'igpu'],
    [null, 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'dgpu'],
    [null, 'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)', 'dgpu'],
    // pass 175: WebGPU says vendor 'amd' for every Radeon; APUs share the cards' architecture.
    [{ vendor: 'amd', architecture: 'rdna-3', description: 'AMD Radeon 780M Graphics' }, '', 'igpu'],
    [{ vendor: 'amd', architecture: 'rdna-3', description: 'AMD Radeon(TM) 760M Graphics' }, '', 'igpu'],
    [{ vendor: 'amd', architecture: 'rdna-3', device: '0x15bf' }, '', 'igpu'],          // 780M, no description
    [{ vendor: 'amd', architecture: 'rdna-3', device: '15c8' }, '', 'igpu'],            // 760M (Phoenix2)
    [{ vendor: 'amd', architecture: 'rdna-2', description: 'AMD Radeon(TM) Graphics' }, '', 'igpu'],
    [{ vendor: 'amd', architecture: 'rdna-3' }, 'ANGLE (AMD, AMD Radeon 780M Graphics (0x000015BF) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'igpu'],
    [{ vendor: 'amd', architecture: 'rdna-3', description: 'AMD Radeon RX 7900 XTX', device: '0x744c' }, '', 'dgpu'],
    [{ vendor: 'amd', architecture: 'rdna-3', description: 'AMD Radeon RX 7600M XT' }, '', 'dgpu'],
    [{ vendor: 'amd', architecture: 'rdna-3' }, '', 'dgpu'],                             // masked: stays discrete
    [null, 'Apple M2', 'apple'],
    [null, 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'sw'],
    [null, '', ''],
    [null, 'WebKit WebGL', ''],                                           // masked: today's tier
  ];
  for (const [info, gl, want] of cases) assert.equal(omwGpuClass(info, gl), want, JSON.stringify([info, gl]));
});

test('omwTierGpuCap: igpu capped to shadow 2048 / vd 12288; dgpu, unknown and overrides untouched', opts, () => {
  const { omwTierGpuCap } = lib();
  const c = omwTierGpuCap(HIGH, 'igpu', '');
  assert.equal(c.cap, 'shadow2048,vd12288,godrays0');
  assert.deepEqual(c.tier, { ...HIGH, shadowRes: '2048', vd: '12288', godrays: false, ssao: false, hdr: false });
  assert.equal(HIGH.godrays, true, 'the tier table itself is not changed (god rays)');
  assert.equal(HIGH.shadowRes, '4096', 'the tier table itself is not changed');
  for (const g of ['dgpu', 'apple', 'sw', '']) assert.equal(omwTierGpuCap(HIGH, g, '').tier, HIGH, g + ' keeps today\'s tier (same object)');
  assert.equal(omwTierGpuCap(HIGH, 'igpu', '?tier=high').tier, HIGH, 'a forced tier wins');
  assert.equal(omwTierGpuCap(HIGH, 'igpu', '?x=1&igpucap=0').tier, HIGH, 'rollback switch');
  assert.equal(omwTierGpuCap(HIGH, 'igpu', '?igpucap=01').cap, 'shadow2048,vd12288,godrays0', 'only igpucap=0 exactly');
  const mid = omwTierGpuCap(MID, 'igpu', '');
  assert.deepEqual(mid.tier, { ...MID, ssao: false, hdr: false }, 'mid is within the shadow/vd/god-ray cap; only the SSAO/HDR guards are set');
  assert.equal(mid.cap, '');
});

test('the boot applies the cap before the settings are written; ?shadowres=/?vd= are read after it', opts, () => {
  const capAt = html.indexOf('omwTierGpuCap(TIER, __gpuClass, location.search)');
  assert.ok(capAt > 0, 'cap applied in the tier block');
  assert.ok(capAt < html.indexOf("var __vd = Number((/[?&]vd=(\\d+)/.exec(location.search)||[])[1] || TIER.vd);"), 'before __vd');
  assert.ok(capAt < html.indexOf("'shadow map resolution = ' + ((/[?&]shadowres=(\\d+)/"), 'before the shadow setting');
  srcMatch(html, /window\.__omwTier = \{ tier: __tier, deviceMemory: __devMem \|\| null, gpu: __gpuClass \}/);
  srcMatch(html, /window\.__omwGlRenderer = omwGl\.renderer/);
  assert.ok(capAt < html.indexOf('__godrays = __godrays ? __godrays'), 'before the god-ray default reads TIER.godrays');
  srcMatch(html, /all = __tier !== 'low' && TIER\.hdr !== false && /, 'the HDR tier default stays off on a capped iGPU');
  srcMatch(html, /withAo = ao === 'force' \|\| \(__tier !== 'low' && \(ao === '1' \|\| \(ao !== '0' && TIER\.ssao !== false\)\)\)/, 'the SSAO tier default stays off on a capped iGPU; ?ssao=1 still wins');
  srcMatch(html, /VOLFOG_TIER_DEFAULTS && TIER\.godrays/, 'god rays follow the capped TIER');
  srcMatch(html, /'\[telemetry\] fps=[\s\S]{0,400}' tier=' \+ \(\(window\.__omwTier && window\.__omwTier\.tier\) \|\| '-'\) \+ ' gpu=' \+/, 'IG4: gpu= on the telemetry line, after tier=');
  srcMatch(html, /append\('\[mem\] ' \+ kind [\s\S]{0,300}' growFailed=' \+ M\.growFailed \+ ' gpu=' \+/, 'IG4: gpu= on the [mem] line');
});

test('IG4: the server files frameMs by adapter class and tier; closed labels; older pages file nothing', () => {
  metrics.clientFrameMsByGpu.reset();
  assert.equal(observeClientGpuClass('[telemetry] fps=12.0 worstFrameMs=2038 pumps=12 frameMs=164 tier=high gpu=igpu heapMb=2600 jsMb=40 taps=0 draws=900'), true);
  assert.equal(observeClientGpuClass('[telemetry] fps=60.0 frameMs=8 tier=high gpu=dgpu heapMb=2600'), true);
  assert.equal(observeClientGpuClass('[telemetry] fps=60.0 frameMs=9 tier=<x> gpu=<script> heapMb=2600'), true);
  assert.equal(observeClientGpuClass('[telemetry] fps=60.0 frameMs=8 tier=high heapMb=2600'), false, 'an older page');
  assert.equal(observeClientGpuClass('[telemetry] fps=60.0 frameMs=- tier=high gpu=igpu'), false, 'no frame window');
  assert.equal(observeClientGpuClass('chat: gpu=igpu frameMs=5'), false);
  const out = renderMetrics();
  srcMatch(out, /_client_frame_ms_by_gpu_bucket\{gpu="igpu",tier="high",le="200"\} 1/);
  srcMatch(out, /_client_frame_ms_by_gpu_bucket\{gpu="igpu",tier="high",le="100"\} 0/);
  srcMatch(out, /_client_frame_ms_by_gpu_count\{gpu="dgpu",tier="high"\} 1/);
  srcMatch(out, /_client_frame_ms_by_gpu_count\{gpu="unknown",tier="unknown"\} 1/);
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1499 IG1/IG4: the adapter class (play/index.html omwGpuClass) and the integrated-GPU tier cap
// (omwTierGpuCap): an Intel UHD on "high" got 4096x2 shadows and hung (DXGI_ERROR_DEVICE_HUNG).
// The Arc A750 harness must stay dgpu (uncapped), and a dGPU or unknown adapter keeps today's tier.

import { pageLib } from './outdoorpage';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { observeClientGpuClass } from '../src/net/http';
import { metrics, renderMetrics } from '../src/metrics';
import vm from 'node:vm';
import { withPageFns } from './pagecut';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = (): Any => {
  const m = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html);
  assert.ok(m, 'RENDERER block present');
  return new Function(`${m[1]}; return { omwGpuClass, omwTierGpuCap, omwDeviceTier };`)();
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
    // Intel's built-in graphics called Arc, on WebGL 2 (no adapter): the 140V is a live machine's name, 17 December 2026.
    [null, 'ANGLE (Intel, Intel(R) Arc(TM) 140V GPU (8GB) (0x000064A0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'igpu'],
    [null, 'ANGLE (Intel, Intel(R) Arc(TM) 130T GPU (0x00007DD1) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'igpu'],
    [null, 'ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'igpu'],
    [null, 'ANGLE (Intel, Mesa Intel(R) Arc(tm) Graphics (MTL), OpenGL ES 3.2)', 'igpu'],
    [null, 'ANGLE (Intel, Intel(R) Arc(TM) B390 GPU Direct3D11 vs_5_0 ps_5_0, D3D11)', 'igpu'],
    [null, 'ANGLE (Intel, Intel(R) Arc(TM) A370M Graphics (0x00005693) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'dgpu'],
    [null, 'ANGLE (Intel, Intel(R) Arc(TM) B570 Graphics (0x0000E20C) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'dgpu'],
    [null, 'ANGLE (Intel, Intel(R) Arc(TM) Pro A40 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'dgpu'],
    [null, 'ANGLE (Intel, Intel(R) Arc(TM) A750 Graphics Direct3D11 vs_5_0 ps_5_0), or similar', 'dgpu'], // Firefox: every Arc
    // Firefox hides the name. 'AMD Radeon(TM) Graphics' comes out as the first, a Vega or an RX as the second (stays as it was).
    [{ vendor: '', architecture: '' }, 'ANGLE (AMD, Radeon HD 3200 Graphics Direct3D11 vs_5_0 ps_5_0), or similar', 'igpu'],
    [null, 'ANGLE (AMD, Radeon R9 200 Series Direct3D11 vs_5_0 ps_5_0), or similar', 'dgpu'],
    [null, 'Apple M2', 'apple'],
    [null, 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'sw'],
    [null, '', ''],
    [null, 'WebKit WebGL', ''],                                           // masked: today's tier
  ];
  for (const [info, gl, want] of cases) assert.equal(omwGpuClass(info, gl), want, JSON.stringify([info, gl]));
});

// Finding 1665: names Chrome sent from live machines, 13 to 22 December 2026. WebGPU gives neither a description nor a
// device id there, only the maker and a family that cards share, so the WebGL name has to tell.
test('finding 1665: the AMD chips seen live are told from the cards', opts, () => {
  const { omwGpuClass, omwTierGpuCap } = lib();
  const d3d = (n: string) => `ANGLE (AMD, ${n} Direct3D11 vs_5_0 ps_5_0, D3D11)`;
  const chips: [string, string][] = [
    ['rdna-2', 'AMD Radeon (TM) Graphics (0x000015E7)'], ['gcn-5', 'AMD Radeon(TM) Graphics (0x00001638)'],
    ['rdna-2', 'AMD Radeon(TM) Graphics (0x0000164C)'], ['gcn-5', 'AMD Radeon(TM) Vega 3 Graphics (0x000015D8)'],
    ['rdna-2', 'AMD Radeon(TM) 660M (0x00001681)'], ['rdna-3', 'AMD Radeon(TM) 740M (0x000015BF)'],
    ['rdna-3', 'AMD Radeon(TM) 610M (0x00001506)'], ['rdna-3', 'AMD Radeon 740M Graphics (0x00001901)'],
    ['rdna-3', 'AMD Radeon(TM) 8060S Graphics (0x00001586)'], ['rdna-3', 'AMD Radeon(TM) Graphics (0x00001900)'],
  ];
  const cards: [string, string][] = [
    ['gcn-4', 'Radeon RX 580 Series (0x000067DF)'], ['gcn-4', 'Radeon (TM) RX 480 Graphics (0x000067DF)'],
    ['gcn-4', 'Radeon(TM) RX 460 Graphics (0x000067EF)'], ['gcn-4', 'Radeon(TM) RX 550 (0x0000699F)'],
    ['gcn-4', 'AMD Radeon RX 640 (0x00006987)'], ['gcn-2', 'AMD Radeon (TM) R9 390 Series (0x000067B0)'],
    ['gcn-1', 'AMD RADEON R9 M290 (0x00006819)'], ['rdna-3', 'AMD Radeon RX 7600 XT (0x00007480)'],
    ['rdna-3', 'AMD Radeon RX 7900 XT (0x0000744C)'], ['rdna-4', 'AMD Radeon RX 9070 XT (0x00007550)'],
  ];
  for (const [want, list] of [['igpu', chips], ['dgpu', cards]] as const)
    for (const [architecture, name] of list) {
      assert.equal(omwGpuClass({ vendor: 'amd', architecture, description: '', device: '' }, d3d(name)), want, 'WebGPU: ' + name);
      assert.equal(omwGpuClass(null, d3d(name)), want, 'WebGL 2: ' + name);
    }
  assert.equal(omwGpuClass(null, 'ANGLE (AMD, AMD Radeon R3 Graphics (stoney LLVM 15.0.7), OpenGL ES 3.2)'), 'igpu');
  assert.equal(omwTierGpuCap({ ...HIGH, vd: '24576' }, omwGpuClass({ vendor: 'amd', architecture: 'rdna-2' }, d3d(chips[0]![1]!)), '').tier.vd, '12288');
});

// OT3-3530: chips the page took for a card. "Live": a name a player's browser sent. "Memory": the chip's name is written from memory,
// in the shape of the live one; nobody has seen it in our logs.
test('OT3-3530: RX Vega 10 and 11, a Radeon 780M on Linux, the Steam Deck and Xe Graphics are chips, and no card is taken for one', opts, () => {
  const { omwGpuClass, omwTierGpuCap, omwDeviceTier } = lib();
  const mesa = (n: string) => `ANGLE (AMD, ${n}, OpenGL ES 3.2)`, d3d = (n: string) => `ANGLE (AMD, ${n} Direct3D11 vs_5_0 ps_5_0, D3D11)`;
  const chips = [
    mesa('AMD Radeon Vega 8 Graphics (radeonsi raven ACO)'), mesa('AMD Radeon R3 Graphics (stoney LLVM 15.0.7)'), // live
    // memory, all of these:
    mesa('AMD Radeon RX Vega 10 Graphics (radeonsi raven ACO)'), mesa('AMD Radeon RX Vega 11 Graphics (raven LLVM 15.0.7)'),
    d3d('AMD Radeon(TM) RX Vega 10 Graphics'), d3d('AMD Radeon(TM) RX Vega 11 Graphics'),
    mesa('AMD Radeon 780M (radeonsi phoenix ACO)'), mesa('AMD Radeon 680M (radeonsi, rembrandt, LLVM 17.0.6, DRM 3.57, 6.8.0)'), d3d('AMD Radeon(TM) 780M'),
    mesa('AMD Radeon 890M (radeonsi strix1 ACO)'), mesa('AMD Radeon 8060S (radeonsi strix_halo ACO)'),
    mesa('AMD Custom GPU 0405 (radeonsi vangogh ACO)'), 'ANGLE (AMD, Vulkan 1.3.255 (AMD Custom GPU 0405 (RADV VANGOGH) (0x0000163F)), radv)',
  ];
  const cards = [
    d3d('Radeon RX 580 Series (0x000067DF)'), d3d('AMD Radeon RX 7900 XT (0x0000744C)'), d3d('Radeon (TM) RX 480 Graphics (0x000067DF)'), // live
    // memory, all of these:
    d3d('Radeon RX Vega (0x0000687F)'), d3d('AMD Radeon RX Vega 56'), d3d('Radeon RX Vega 64'), mesa('AMD Radeon RX Vega 64 (radeonsi vega10 ACO)'),
    mesa('AMD Radeon RX Vega (vega10 LLVM 15.0.7)'), d3d('AMD Radeon VII'), mesa('AMD Radeon VII (radeonsi vega20 ACO)'),
    d3d('AMD Radeon RX 6800M'), d3d('AMD Radeon RX 6800S'), d3d('AMD Radeon RX 7600M XT'), d3d('AMD Radeon RX 7700S'), d3d('AMD Radeon RX 7900M'),
    mesa('AMD Radeon RX 7600 (radeonsi navi33 ACO)'), mesa('AMD Radeon RX 9070 XT (radeonsi navi48 ACO)'), mesa('AMD Radeon RX 580 Series (radeonsi polaris10 ACO)'),
    'ANGLE (AMD, Vulkan 1.3.255 (AMD Radeon RX 6800 XT (RADV NAVI21) (0x000073BF)), radv)', d3d('AMD Radeon Pro W6800'),
    mesa('AMD Radeon Graphics (radeonsi navi48 ACO)'), 'ANGLE (AMD, Vulkan 1.3.255 (AMD Radeon Graphics (RADV NAVI33) (0x00007480)), radv)', // a card its Mesa has no name for
  ];
  for (const [want, list] of [['igpu', chips], ['dgpu', cards]] as const) for (const gl of list) {
    assert.equal(omwGpuClass(null, gl), want, 'WebGL 2: ' + gl);
    assert.equal(omwGpuClass({ vendor: 'amd', architecture: 'x', description: '', device: '' }, gl), want, 'WebGPU: ' + gl);
  }
  assert.equal(omwGpuClass({ vendor: 'amd', architecture: 'rdna-3', description: 'AMD Radeon 780M (RADV PHOENIX)' }, ''), 'igpu', "WebGPU's own words; memory");
  assert.equal(omwGpuClass({ vendor: 'amd', architecture: 'gcn-5', description: 'AMD Radeon RX Vega 64 (RADV VEGA10)' }, ''), 'dgpu', 'memory');
  assert.equal(omwGpuClass({ vendor: 'nvidia', architecture: 'ampere' }, mesa('AMD Radeon 780M (radeonsi phoenix ACO)')), 'dgpu', 'two in one laptop, WebGPU on the card');
  const both = mesa('AMD Radeon RX 7600M XT (radeonsi navi33 ACO)');
  assert.equal(omwGpuClass({ vendor: 'amd', architecture: 'rdna-3', description: 'AMD Radeon 780M Graphics' }, both), 'igpu', 'two AMD in one laptop, WebGPU on the chip');
  assert.equal(omwGpuClass({ vendor: 'amd', architecture: 'rdna-3', description: 'AMD Radeon RX 7600M XT (RADV NAVI33)' }, both), 'dgpu', 'and on the card');
  const intel = (n: string) => `ANGLE (Intel, ${n}, OpenGL ES 3.2)`;
  assert.equal(omwGpuClass(null, intel('Mesa Intel(R) Xe Graphics (TGL GT2)')), 'igpu', 'memory');
  assert.equal(omwGpuClass(null, intel('Mesa Intel(R) Arc(tm) A750 Graphics (DG2)')), 'dgpu', 'our own card');
  for (const n of ['Mesa Intel(R) Graphics (DG2)', 'Mesa Intel(R) Graphics (BMG G21)', 'Mesa Intel(R) Arc(tm) B580 Graphics (BMG G21)'])
    assert.equal(omwGpuClass(null, intel(n)), 'dgpu', 'memory: ' + n);
  // The limits, not the low quality: eight threads and more stay on what the memory gives.
  for (const cores of [8, 16]) assert.equal(omwDeviceTier(8, cores, 'igpu', '').tier, 'high');
  assert.equal(omwTierGpuCap({ ...HIGH, vd: '24576' }, omwGpuClass(null, chips[6]!), '').tier.vd, '12288');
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
  // Rows 33-35: an iGPU gets no PBR-lite, generated maps or bloom.
  const full = { ...HIGH, vd: '24576', pbr: 1, genNormals: 2, bloom: true };
  const fc = omwTierGpuCap(full, 'igpu', '');
  assert.equal(fc.cap, 'shadow2048,vd12288,godrays0,pbr0,gen0,bloom0');
  assert.deepEqual(fc.tier, { ...full, shadowRes: '2048', vd: '12288', godrays: false, pbr: 0, genNormals: 0, bloom: false, ssao: false, hdr: false });
  assert.equal(omwTierGpuCap(full, 'igpu', '?igpucap=0').tier, full);
  const mid = omwTierGpuCap(MID, 'igpu', '');
  assert.deepEqual(mid.tier, { ...MID, ssao: false, hdr: false }, 'mid is within the shadow/vd/god-ray cap; only the SSAO/HDR guards are set');
  assert.equal(mid.cap, '');
});

test('the boot applies the cap before the settings are written; ?shadowres=/?vd= are read after it', opts, () => {
  const capAt = html.indexOf('omwTierGpuCap(TIER, __gpuClass, location.search, ');
  assert.ok(capAt > 0, 'cap applied in the tier block');
  assert.ok(capAt < html.indexOf("var __vd = Number((/[?&]vd=(\\d+)/.exec(location.search)||[])[1] || TIER.vd);"), 'before __vd');
  assert.ok(capAt < html.indexOf("'shadow map resolution = ' + ((/[?&]shadowres=(\\d+)/"), 'before the shadow setting');
  srcMatch(html, /window\.__omwTier = \{ tier: __tier, deviceMemory: __devMem \|\| null, gpu: __gpuClass, cores: __cores \}/);
  srcMatch(html, /window\.__omwGlRenderer = omwGl\.renderer/);
  assert.ok(capAt < html.indexOf('__godrays = __godrays ? __godrays'), 'before the god-ray default reads TIER.godrays');
  srcMatch(html, /all = __tier !== 'low' && TIER\.hdr !== false && /, 'the HDR tier default stays off on a capped iGPU');
  srcMatch(html, /withAo = ao === 'force' \|\| \(__tier !== 'low' && \(ao === '1' \|\| \(ao !== '0' && TIER\.ssao !== false\)\)\)/, 'the SSAO tier default stays off on a capped iGPU; ?ssao=1 still wins');
  srcMatch(html, /VOLFOG_TIER_DEFAULTS && TIER\.godrays/, 'god rays follow the capped TIER');
  srcMatch(html, /'\[telemetry\] fps=[\s\S]{0,400}' tier=' \+ \(\(window\.__omwTier && window\.__omwTier\.tier\) \|\| '-'\) \+ ' gpu=' \+/, 'IG4: gpu= on the telemetry line, after tier=');
  srcMatch(html, /append\('\[mem\] ' \+ kind [\s\S]{0,300}' growFailed=' \+ M\.growFailed \+ ' gpu=' \+/, 'IG4: gpu= on the [mem] line');
});

// The settings block run per GPU class (no ?tier=, which would lift the cap): deviceMemory picks the tier.
const RENDERERS: Record<string, string> = {
  dgpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  arc: 'ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL ES 3.2)',
  igpu: 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  apu: 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)',
};
function bootCfg(gpu: string, mem: number, search = '', fxOff: string[] = [], cores = 8, seen: Record<string, any> = {}, renderer3d?: object): Map<string, string> {
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: { __omwGlRenderer: RENDERERS[gpu], __omwFxOff: fxOff, ...(renderer3d ? { __omwRenderer: renderer3d } : {}) }, omwGl: { renderer: RENDERERS[gpu] }, OMW_HDR_TIER_DEFAULTS: true,
    navigator: { deviceMemory: mem, hardwareConcurrency: cores }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {}, StreamFS: { engineOpts: () => [], applySetting: (c: string) => c },
  };
  // The RENDERER block first: omwGpuClass reads its constants (OMW_AMD_IGPU_NAME, ...).
  const renderer = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html)![1];
  vm.runInNewContext(`${renderer}\n${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  Object.assign(seen, ctx.window);
  const out = new Map<string, string>();
  let sec = '';
  for (const raw of String(ctx.__out).split('\n')) {
    const h = /^\[(.+)\]$/.exec(raw); if (h) { sec = h[1]!; continue; }
    const kv = /^([^=]+?) = (.*)$/.exec(raw); if (kv) out.set(`${sec}/${kv[1]}`, kv[2]!);
  }
  return out;
}
// OT3-3529: how many other players are drawn past the actors' range (finding 1512).
test('OT3-3529: 5 far players on built-in graphics and on low, the others as before; farfriends draws nobody', opts, () => {
  const far = (gpu: string, mem: number, search = '', off: string[] = [], cores = 8) => bootCfg(gpu, mem, search, off, cores).get('Game/far players');
  assert.deepEqual([far('igpu', 8), far('apu', 8), far('igpu', 6), far('igpu', 4), far('dgpu', 4)], ['5', '5', '5', '5', '5'], 'built-in on every quality, and low');
  assert.deepEqual([far('dgpu', 8), far('arc', 8), far('dgpu', 6), far('igpu', 8, '?igpucap=0')], ['256', '256', '24', '256'], 'a card of its own');
  assert.deepEqual([far('igpu', 8, '', ['farfriends']), far('dgpu', 8, '', ['farfriends']), far('dgpu', 4, '?farfriends=0')], ['0', '0', '0'], 'nobody there');
  assert.deepEqual([far('igpu', 8, '?farfriends=1', ['farfriends']), far('dgpu', 8, '?farfriends=1', ['farfriends'])], ['5', '256'], 'the address wins');
  assert.equal(bootCfg('dgpu', 8, '', ['farfriends']).get('Game/actors processing range'), '7168', 'near by nothing changes');
});

// Finding 1666.
test('finding 1666: a hidden name without a WebGPU adapter keeps the picture it had; a Snapdragon is an integrated GPU', opts, () => {
  const { omwGpuClass, omwTierGpuCap } = lib();
  assert.equal(omwGpuClass(null, 'ANGLE (Qualcomm, Qualcomm(R) Adreno(TM) X1-45 GPU (0x37314430) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'igpu');
  assert.equal(omwGpuClass({ vendor: 'qualcomm', architecture: 'adreno-7xx' }, ''), 'igpu');
  assert.equal(omwGpuClass(null, 'Brave'), '');
  const looks = (r?: object, q = '', name = 'Hidden', mem = 8) => {
    RENDERERS.hidden = name;
    const c = bootCfg('hidden', mem, q, [], 8, {}, r);
    return [c.get('Camera/viewing distance'), c.get('Shaders/pbr lite'), c.get('Shaders/web generated normal maps') ?? '0',
      /ssao|godrays|bloom/.test(c.get('Post Processing/chain') ?? ''), c.get('Shadows/shadow map resolution')];
  };
  const none = { chosen: 'webgl2', fellBack: true, reason: 'no-adapter', adapterInfo: null };
  const held = looks(none), full = looks({ chosen: 'webgpu', fellBack: false, reason: '', adapterInfo: { vendor: '', architecture: '' } });
  assert.equal(held[0], '16384.0'); assert.notEqual(held[1], 'true'); assert.equal(held[2], '0'); assert.equal(held[3], false);
  assert.equal(held[4], full[4], 'the shadows stay as they were');
  assert.deepEqual([full[0], full[1], full[3]], ['24576.0', 'true', true], 'another browser that hides the name, with WebGPU: everything');
  assert.deepEqual(looks(none, '?igpucap=0'), full, 'the switch lifts it');
  // OT3-3356: Brave gives no name on any path (live: 30 of 47 sessions on WebGPU), so its laptops cannot be told from its cards.
  const webgpu = { chosen: 'webgpu', fellBack: false, reason: '', adapterInfo: { vendor: '', architecture: '' } };
  assert.deepEqual(looks(webgpu, '', 'Brave'), held, 'Brave with WebGPU: the view and the shadows of the live build');
  assert.deepEqual(looks(webgpu, '?igpucap=0', 'Brave'), full, 'and the switch lifts it');
  assert.equal(looks(webgpu, '', 'Brave', 4)[0], '12288.0', 'Brave saying 4 GB is a lot drawn, not a small machine');
  assert.equal(looks(webgpu, '', 'Hidden', 4)[0], '8192.0', 'anybody else saying 4 GB is one');
  for (const g of ['dgpu', 'apple', 'sw']) assert.equal(omwTierGpuCap(HIGH, g, '', true).tier, HIGH, g + ': a name speaks for it');
});
const look = (c: Map<string, string>) => ({
  pbr: c.get('Shaders/pbr lite') === 'true', gen: c.get('Shaders/web generated normal maps') ?? '0',
  bloom: (c.get('Post Processing/chain') ?? '').split(',').includes('bloomlinear'), vd: c.get('Camera/viewing distance') ?? c.get('Terrain/viewing distance'),
});

test('rows 33-36 (maintainer 2026-12-10): PBR-lite, generated maps, bloom, vd 24576 per tier and GPU class; the iGPU cap and the off switches', opts, () => {
  const vdKey = [...bootCfg('dgpu', 8).keys()].find((k) => k.endsWith('/viewing distance'));
  assert.ok(vdKey, 'the page writes a viewing distance');
  const L = (gpu: string, mem: number, q = '', off: string[] = []) => { const c = bootCfg(gpu, mem, q, off); return { ...look(c), vd: c.get(vdKey!) }; };
  // A discrete GPU (and the Arc harness): everything on mid and high, high draws to 24576.
  for (const g of ['dgpu', 'arc']) {
    assert.deepEqual(L(g, 8), { pbr: true, gen: '2', bloom: true, vd: '24576.0' }, `${g} high`);
    assert.deepEqual(L(g, 6), { pbr: true, gen: '1', bloom: true, vd: '12288.0' }, `${g} mid`);
    assert.deepEqual(L(g, 4), { pbr: false, gen: '0', bloom: false, vd: '8192.0' }, `${g} low: none of them`);
  }
  assert.ok(/bloomlinear,adjustments$/.test(bootCfg('dgpu', 8).get('Post Processing/chain')!), 'bloom sits right before the colour pass');
  // An iGPU: none of them, view distance capped at 12288; ?igpucap=0 lifts the cap.
  for (const g of ['igpu', 'apu']) {
    assert.deepEqual(L(g, 8), { pbr: false, gen: '0', bloom: false, vd: '12288.0' }, `${g} high (capped)`);
    assert.deepEqual(L(g, 6), { pbr: false, gen: '0', bloom: false, vd: '12288.0' }, `${g} mid (capped)`);
    assert.deepEqual(L(g, 8, '?igpucap=0&hdr=1'), { pbr: true, gen: '2', bloom: true, vd: '24576.0' }, `${g} ?igpucap=0 (with ?hdr=1, which the HDR name table needs on an iGPU)`);
    assert.deepEqual(L(g, 8, '?igpucap=0'), { pbr: true, gen: '2', bloom: false, vd: '24576.0' }, `${g} ?igpucap=0: bloom still needs HDR`);
  }
  // Bloom needs the HDR scene: ?hdr=0 / ?floatscene=0 drop it; ?bloom=1 forces it, ?bloom=0 drops it.
  assert.equal(L('dgpu', 8, '?hdr=0').bloom, false);
  assert.equal(L('dgpu', 8, '?floatscene=0').bloom, false);
  assert.equal(L('dgpu', 8, '?bloom=0').bloom, false);
  assert.equal(L('dgpu', 4, '?bloom=1').bloom, true);
  // Per player: ?pbr=0, ?gennormals=0, ?vd=16384.
  assert.equal(L('dgpu', 8, '?pbr=0').pbr, false);
  assert.equal(L('dgpu', 8, '?gennormals=0').gen, '0');
  assert.equal(L('dgpu', 8, '?vd=16384').vd, '16384.0');
  // The live kill list ([fx] off, OT3-1743): each name turns its own feature off and nothing else.
  assert.deepEqual(L('dgpu', 8, '', ['pbr']), { pbr: false, gen: '2', bloom: true, vd: '24576.0' });
  assert.deepEqual(L('dgpu', 8, '', ['gennormals']), { pbr: true, gen: '0', bloom: true, vd: '24576.0' });
  assert.deepEqual(L('dgpu', 8, '', ['bloom']), { pbr: true, gen: '2', bloom: false, vd: '24576.0' });
  assert.deepEqual(L('dgpu', 8, '', ['vd24k']), { pbr: true, gen: '2', bloom: true, vd: '16384.0' });
  assert.deepEqual(L('dgpu', 6, '', ['vd24k']).vd, '12288.0', 'vd24k leaves mid alone');
  // A player's explicit switch still wins over the kill list.
  assert.equal(L('dgpu', 8, '?pbr=1', ['pbr']).pbr, true);
  assert.equal(L('dgpu', 8, '?vd=20480', ['vd24k']).vd, '20480.0');
  assert.equal(L('dgpu', 8, '?bloom=1', ['bloom']).bloom, true);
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

// OT3-1837: Chrome gives 'high' to any machine with 8 GB, so 41 of the 43 live joined sessions of
// 2026-12-13..22 ran high, a 4-thread Celeron with a UHD 605 at 7 fps among them.
test('tier: an integrated GPU on four cores or fewer is low; everything else keeps the memory rule', opts, () => {
  const { omwDeviceTier } = lib();
  const t = (mem: number, cores: number, gpu: string, q = '') => omwDeviceTier(mem, cores, gpu, q);
  assert.deepEqual(t(8, 4, 'igpu'), { tier: 'low', mem: 'high' }, 'the UHD 605 machine');
  assert.deepEqual(t(0, 4, 'igpu'), { tier: 'low', mem: 'mid' }, 'the same in Firefox');
  assert.deepEqual(t(8, 2, 'igpu'), { tier: 'low', mem: 'high' });
  assert.deepEqual(t(8, 8, 'igpu'), { tier: 'high', mem: 'high' }, 'a Ryzen or Iris Xe laptop: high under the iGPU cap, as before');
  assert.deepEqual(t(8, 0, 'igpu'), { tier: 'high', mem: 'high' }, 'cores unknown: as before');
  for (const g of ['dgpu', 'apple', '']) assert.equal(t(8, 4, g).tier, 'high', `'${g}' on four cores: as before`);
  assert.equal(t(4, 8, 'dgpu').tier, 'low'); assert.equal(t(6, 8, 'dgpu').tier, 'mid');
  assert.equal(t(0, 8, '').tier, 'high'); assert.equal(t(0, 6, '').tier, 'mid');
  assert.deepEqual(t(8, 4, 'igpu', '?tier=high'), { tier: 'high', mem: 'high' }, 'picked by hand: wins');
  assert.deepEqual(t(8, 4, 'igpu', '?igpucap=0'), { tier: 'high', mem: 'high' }, 'the rollback switch');
});

test('tier: the boot on that machine writes the low settings but keeps the streaming cache its memory allows', opts, () => {
  const w: Record<string, Any> = {};
  const c = bootCfg('igpu', 8, '', [], 4, w);
  const vdKey = [...c.keys()].find((k) => k.endsWith('/viewing distance'))!;
  assert.equal(c.get(vdKey), '8192.0');
  assert.equal(w.__omwTier.tier, 'low'); assert.equal(w.__omwTier.cores, 4);
  assert.equal(w.__omwLruDefault, 192, 'a 48-chunk cache re-reads the town from the network');
  const forced: Record<string, Any> = {};
  assert.equal(bootCfg('igpu', 8, '?tier=low', [], 4, forced).get(vdKey), '8192.0');
  assert.equal(forced.__omwLruDefault, 48, '?tier=low is the whole low tier (QA)');
  assert.equal(bootCfg('igpu', 8, '', [], 8).get(vdKey), '12288.0', 'eight threads: the capped high tier');
});

test('tier: the [tier] line reaches the client log and the telemetry line carries the core count', opts, () => {
  srcMatch(html, /\/\^\\\[\(boot\|sfs\|renderer\|gpu\|tier\|miss\)\\\] \/\.test\(text\)/);
  srcMatch(html, /\+ ' cores=' \+ \(\(window\.__omwTier && window\.__omwTier\.cores\) \|\| '-'\)/);
  assert.equal(observeClientGpuClass('[telemetry] fps=12.0 frameMs=64 tier=low gpu=igpu cores=4 heapMb=512'), true);
  // OT3-2488: the picture's size in megapixels, one digit: whether a slow machine draws 1080p (2.1) or more. Not its exact size.
  srcMatch(html, /\+ ' mpix=' \+ omwMegapixels\(window\.__renderW, window\.__renderH\)/);
  const mp = pageLib().omwMegapixels;
  assert.deepEqual([mp(1920, 1080), mp(1366, 768), mp(2880, 1800), mp(undefined, 0), mp(1, 1)], ['2.1', '1.0', '5.2', '-', '-']);
});

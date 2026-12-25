// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 820: the page load after a lost WebGPU device. The GPU process is restarting then:
// Chrome answers requestAdapter with null for a moment, or hands out a device that is lost already
// (toji.dev/webgpu-best-practices/device-loss; the Intel Xe-LP hangs of 2026-12-15/21/22 are followed by
// refused devices in other games). One such answer used to mean WebGL2.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { srcMatch } from './srcassert';
import { adapter, boot as bootPage, HW, indexUrl } from './rendererboot';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const dflt = { webgpu: 'default', webgpuFor: ['chrome-desktop'] };
const HUNG = 'ID3D12Device::GetDeviceRemovedReason failed with DXGI_ERROR_DEVICE_HUNG (0x887A0006)';

/** A GPU that gives, per requestAdapter call: null, a device already lost, a refusal, or a good one. */
function flaky(answers: ('null' | 'throws' | 'lost' | 'refused' | 'good')[]) {
  let asked = 0, devices = 0, given = 0, destroyed = 0;
  const gpu = { requestAdapter: async () => {
    const what = answers[Math.min(asked++, answers.length - 1)]!;
    if (what === 'null') return null;
    if (what === 'throws') throw new Error('gone');
    const a: Any = adapter(['texture-compression-bc'], { vendor: 'intel', architecture: 'xe-lpg' });
    a.requestDevice = async () => {
      devices++;
      if (what === 'refused') throw new Error('D3D12 create command queue failed with DXGI_ERROR_DEVICE_REMOVED');
      given++;
      return { lost: what === 'lost' ? Promise.resolve({ reason: 'unknown' }) : new Promise(() => {}), destroy() { destroyed++; } };
    };
    return a;
  } };
  return { gpu, asked: () => asked, devices: () => devices, kept: () => given - destroyed };
}
const start = async (o: Any) => {
  const b = bootPage('', { policy: dflt, worlds: async () => ({ renderer: dflt }), ...o,
    globals: { setTimeout: (f: () => void, ms = 0) => { if (ms === 1500) f(); else setImmediate(f); }, ...o.globals } });
  return { ...b, r: await b.g.omwSelectRenderer() as Any };
};
async function lose(o: Any = {}) {
  const a = await start({ gpu: HW(), ...o });
  a.g.omwWebGpuDeviceLost(1, HUNG);
  assert.equal(a.reloaded(), 1);
  return { ls: a.ls, ss: a.ss };
}

test('after a lost device the page waits for the GPU to come back before it gives up WebGPU', opts, async () => {
  for (const answers of [['null', 'null', 'good'], ['lost', 'good'], ['refused', 'refused', 'good'], ['throws', 'good']] as const) {
    const f = flaky([...answers]);
    const b = await start({ ...(await lose()), gpu: f.gpu });
    assert.equal(b.r.chosen, 'webgpu', answers.join(' '));
    assert.equal(f.asked(), answers.length);
    assert.equal(f.kept(), 0, 'a device made only to ask is given back');
    assert.ok(b.logs.some(([t]) => /^\[renderer\] the GPU is not back yet/.test(t)), 'the log says why the boot waited');
  }
});

test('the same after a lost WebGL context: the GPU process took both with it', opts, async () => {
  const f = flaky(['null', 'good']);
  const b = await start({ ss: new Map([['opentes3.gpuReloadAt', String(Date.now() - 3000)]]), gpu: f.gpu });
  assert.equal(b.r.chosen, 'webgpu');
});

test('a GPU that does not come back: WebGL2 for this load, asked again on the next', opts, async () => {
  const f = flaky(['null']);
  const b = await start({ ...(await lose()), gpu: f.gpu });
  assert.deepEqual([b.r.chosen, b.r.reason], ['webgl2', 'no-adapter']);
  assert.ok(f.asked() >= 4 && f.asked() <= 8, String(f.asked()));
  assert.equal(b.ss.has('opentes3.gpuFallback'), false);
  const again = await start({ ls: b.ls, ss: b.ss, gpu: flaky(['good']).gpu });
  assert.equal(again.r.chosen, 'webgpu');
});

test('a boot with no recent loss asks once and makes no device', opts, async () => {
  const none = flaky(['null']);
  assert.equal((await start({ gpu: none.gpu })).r.reason, 'no-adapter');
  assert.equal(none.asked(), 1, 'a browser without an adapter must not wait for one');
  const good = flaky(['good']);
  assert.equal((await start({ gpu: good.gpu })).r.chosen, 'webgpu');
  assert.deepEqual([good.asked(), good.devices()], [1, 0]);
  // A loss of an hour ago is no reason to wait either.
  const old = await lose();
  old.ss.set('opentes3.gpuRetry', JSON.stringify({ n: 1, at: Date.now() - 3600_000 }));
  const later = flaky(['null']);
  await start({ ...old, gpu: later.gpu });
  assert.equal(later.asked(), 1);
});

// The engine asks for an adapter and a device of its own (omw_webgpu.cpp; the tries: wg_adapter_test.cpp).
const engineUrl = new URL('../../wasm-build/webgpu/omw_webgpu.cpp', import.meta.url);
test('the engine tries a refused start again before the page hears of it', existsSync(engineUrl) ? {} : { skip: 'wasm-build/ is not here' }, () => {
  const cpp = readFileSync(engineUrl, 'utf8');
  for (const what of ['requestAdapter', 'requestDevice'])
    srcMatch(cpp, new RegExp(String.raw`if \(!startAgain\("${what}", str\(message\)\)\)\s*fail\("${what}"`));
  const lost = cpp.slice(cpp.indexOf('void onDeviceLost('), cpp.indexOf('void onDevice('));
  srcMatch(lost, /DeviceLostReason_FailedCreation\s*\? omw::wg::adapter::Loss::Teardown[\s\S]*lossIsReal\([^;]*\)\)\s*return;[\s\S]*!g\.taken && startAgain\("device lost", msg\)\)\s*return;[\s\S]*notifyPageLost/);
});

// s1997 plays all of this in a browser: its stand-in for navigator.gpu answers as the scenario says.
const scenUrl = new URL('../../wasm-build/mp-scenarios/s1997-gpu-comes-back.mjs', import.meta.url);
test('s1997: the injected answers reach the page, and its lines are what the page and the engine print', existsSync(scenUrl) ? {} : { skip: 'wasm-build/ is not here' }, async () => {
  const { GPU_SCRIPT, ANSWERS, PAGE_WAITS, ENGINE_WAITS } = await import(scenUrl.href) as { GPU_SCRIPT: string; ANSWERS: string[]; PAGE_WAITS: RegExp; ENGINE_WAITS: RegExp };
  const store = new Map([['omwTestGpu', JSON.stringify(ANSWERS)]]);
  class GPU { async requestAdapter() { const a: Any = adapter(['texture-compression-bc']);
    let dead: (v: unknown) => void = () => {}; const lost = new Promise((r) => { dead = r; });
    a.requestDevice = async () => ({ lost, destroy() { dead({ reason: 'destroyed' }); } }); return a; } }
  const gpu = new GPU();
  vm.runInNewContext(GPU_SCRIPT, { GPU, navigator: { gpu }, Promise, JSON, Error,
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } });
  const b = await start({ ...(await lose()), gpu });
  assert.equal(b.r.chosen, 'webgpu');
  assert.equal(b.logs.filter(([t]) => PAGE_WAITS.test(t)).length, 2);
  await assert.rejects(async () => (await gpu.requestAdapter()).requestDevice(), /s1997/, 'the engine: refused once');
  await (await gpu.requestAdapter()).requestDevice();
  assert.deepEqual(JSON.parse(store.get('omwTestGpu')!), []);
  assert.match('[gpu] start refused (requestDevice: s1997 refused), asking again in 250 ms', ENGINE_WAITS);
  assert.ok(readFileSync(engineUrl, 'utf8').includes('"[gpu] start refused (%s: %s), asking again in %d ms%s\\n"'));
});

// The engine asks its second time 250 ms or more after the first refusal, and the join does not wait for the device
// (rc-2e333f58, 2026-12-22: Joined first, '["good"]' still in the list): s1997 waits for it.
test('s1997: a session that is Joined before the engine has its second device is waited for', existsSync(scenUrl) ? {} : { skip: 'wasm-build/ is not here' }, async () => {
  const scen = await import(scenUrl.href) as { default: (ctx: Any) => Promise<void> };
  let left = '', lost = false;
  const page = ['[renderer] the GPU is not back yet (no-adapter): asking again in 500 ms', '[renderer] the GPU is not back yet (no-device): asking again in 1000 ms',
    '[gpu] start refused (requestDevice: s1997 refused), asking again in 250 ms'];
  const c: Any = { close() {},
    eval: async (e: string) => {
      if (/setItem\('omwTestGpu'/.test(e)) { left = '["good"]'; return '1'; }
      if (/omwWebGpuDeviceLost/.test(e)) { lost = true; return '1'; }
      if (/getItem\("omwTestGpu"\)/.test(e)) return left;
      if (/__omwRenderer/.test(e)) return JSON.stringify({ chosen: 'webgpu', at: lost ? 2 : 1 });
      if (/_omw_webgpu_frames/.test(e)) return '0';
      return JSON.stringify(page);
    },
    waitFor: async (e: string) => { if (/omwTestGpu/.test(e)) left = '[]'; } };
  const was = process.env.HARNESS_RENDERER;
  process.env.HARNESS_RENDERER = 'webgpu';
  try { await scen.default({ log() {}, launchClient: async () => c }); } finally {
    if (was === undefined) delete process.env.HARNESS_RENDERER; else process.env.HARNESS_RENDERER = was;
  }
  assert.equal(left, '[]');
});

test('a GPU remembered as failing is tried again by a new version of the game', opts, async () => {
  // Two hangs in a row on version A: this browser is on WebGL2 there, in every tab.
  const A = { __ENGINE_VER: 'aaaaaaaaaaaa' }, B = { __ENGINE_VER: 'bbbbbbbbbbbb' };
  const s = await lose({ globals: A });
  const second = await start({ ...s, gpu: HW(), globals: A });
  second.g.omwWebGpuDeviceLost(1, HUNG);
  const ls = second.ls;
  assert.equal((await start({ ls, gpu: HW(), globals: A })).r.reason, 'failed-this-browser:device-lost');
  assert.equal((await start({ ls, gpu: HW(), globals: B })).r.chosen, 'webgpu', 'the update may be the fix');
  // What the versions before this rule wrote down (one hang was enough then) names no version.
  const old = new Map([['opentes3.gpuFailed', JSON.stringify({ why: 'device-lost', at: Date.now() - 3600_000 })],
    ['opentes3.gpuLostStrike', JSON.stringify({ at: Date.now() - 3600_000 })]]);
  const b = await start({ ls: old, gpu: HW(), globals: B });
  assert.equal(b.r.chosen, 'webgpu');
  // ... nor does an old strike make the next single loss a verdict.
  b.g.__omwRenderer.at = Date.now() - 3600_000;
  b.ss.set('opentes3.gpuRetry', JSON.stringify({ n: 1, at: Date.now(), lighter: true }));
  b.g.omwWebGpuDeviceLost(1, 'GPU process was lost');
  assert.equal(JSON.parse(b.ls.get('opentes3.gpuFailed')!).at < Date.now() - 60_000, true, 'no new verdict');
  assert.equal(JSON.parse(b.ls.get('opentes3.gpuLostStrike')!).ver, 'bbbbbbbbbbbb');
  // The tab that failed: on WebGL2 across its reloads, and back on WebGPU when a reload brings the new version.
  assert.equal((await start({ ls, ss: second.ss, gpu: HW(), globals: A })).r.reason, 'failed-this-tab:device-lost');
  assert.equal((await start({ ls, ss: second.ss, gpu: HW(), globals: B })).r.chosen, 'webgpu');
});

// On 2e333f582 the client was Joined before the engine had asked its second time (250 ms after the refusal, and
// only once the boot lets the main thread go): the scenario read the answers at once and failed, while the client
// drew on WebGPU a moment later.
test('s1997: the engine may ask its last time after the join, and a WebGL2 after that still fails', existsSync(scenUrl) ? {} : { skip: 'wasm-build/ is not here' }, async () => {
  const { default: run } = await import(scenUrl.href) as { default: (ctx: unknown) => Promise<void> };
  const play = async (end: string, comesBack = true) => {
    let used = false, frames = 0, lost = false;
    const log = ['no-adapter', 'no-device'].map((r) => `[renderer] the GPU is not back yet (${r}): asking again in 500 ms`)
      .concat('[gpu] start refused (requestDevice: s1997 refused), asking again in 250 ms');
    const c = {
      close() {},
      async eval(e: string) {
        if (e.includes('omwWebGpuDeviceLost')) { lost = true; return '1'; }
        if (e.includes('setItem')) return '1';
        if (e.includes('__omwRenderer')) return JSON.stringify({ chosen: used ? end : 'webgpu', fellBack: used && end !== 'webgpu', at: lost ? 2 : 1 });
        if (e.includes('__pageKept')) return JSON.stringify(log); // _wgproof.mjs pageLines
        if (e.includes('getElementById("log")')) return log.join('\n');
        if (e.includes('omwTestGpu')) return used ? '[]' : '["good"]';
        if (e.includes('_omw_webgpu_frames')) return String(frames);
        throw new Error(`not expected: ${e}`);
      },
      async waitFor(e: string, _ms: number, what: string) {
        if (e.includes('omwTestGpu')) { if (!comesBack) throw new Error(`timed out: ${what}`); used = true; }
        if (e.includes('_omw_webgpu_frames')) frames += 100;
      },
    };
    const renderer = process.env['HARNESS_RENDERER'];
    process.env['HARNESS_RENDERER'] = 'webgpu';
    try { await run({ launchClient: async () => c, log() {}, sleep: async () => {} }); }
    finally { if (renderer === undefined) delete process.env['HARNESS_RENDERER']; else process.env['HARNESS_RENDERER'] = renderer; }
  };
  await play('webgpu');
  await assert.rejects(play('webgl2'), /ended on/);
  await assert.rejects(play('webgpu', false), /timed out/, 'the engine never asked again');
});

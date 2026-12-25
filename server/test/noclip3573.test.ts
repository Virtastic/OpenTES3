// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3573 (finding 2640): a phone with an Adreno 840 offers clip-distances, and its driver refuses the vertex shaders
// that use it: two failed starts, then WebGL2. The page keeps the feature from the engine there, and on any card
// whose driver has refused such a shader once.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { adapter, boot as bootPage, indexUrl, rendererBlock } from './rendererboot';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const L = (): Any => new Function(`${rendererBlock('RENDERER')}; return { omwGpuNoClip, omwGpuClipRefused, omwGpuFailRemembered };`)();

const PHONE_UA = 'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const DESK_UA = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0 Safari/537.36';
const ADRENO = { vendor: 'qualcomm', architecture: 'adreno-8xx' }, ARC = { vendor: 'intel', architecture: 'gen-12hp' };
const HAS = ['texture-compression-bc', 'float32-filterable', 'clip-distances', 'timestamp-query'];
const REFUSED = 'CreateGraphicsPipelines failed with VK_ERROR_UNKNOWN\n - While calling [Device].CreateRenderPipeline([RenderPipelineDescriptor "545986b4db03b34a.vert.clip.wgsl"]).';
const DRAW = '[Invalid RenderPipeline "545986b4db03b34a.vert.clip.wgsl"] is invalid due to a previous error.';
const dflt = { webgpu: 'default', webgpuFor: ['chrome-desktop', 'chrome-android'] };

/** One page load on a card. start(): what the engine does at _omw_webgpu_start: it asks the browser for its adapter,
 *  wants every feature that adapter shows, and gets a device; returns those features (null = no WebGPU start). */
async function page(o: { info?: Any; ua?: string; search?: string; ls?: Map<string, string>; ss?: Map<string, string>; has?: string[]; frozen?: boolean } = {}) {
  const card: Any = adapter(o.has ?? HAS, o.info ?? ARC), wanted: string[][] = [], asked: Any[] = [];
  card.requestDevice = async function (this: Any, d: Any) { assert.equal(this, card, 'the browser takes its own adapter only'); wanted.push(d?.requiredFeatures ?? []); return { lost: new Promise(() => {}), destroy() {} }; };
  if (o.frozen) Object.freeze(card);
  const g: Any = { requestAdapter(this: Any, a: Any) { assert.equal(this, g, 'called as the browser wants it'); asked.push(a); return Promise.resolve(card); } };
  const nav = { userAgent: o.ua ?? DESK_UA, gpu: g };
  const b = bootPage(o.search ?? '', { policy: dflt, gpu: g, worlds: async () => ({ renderer: dflt }), ls: o.ls, ss: o.ss, globals: { navigator: nav } });
  const r = await b.g.omwSelectRenderer();
  let request: Promise<unknown> | null = null;
  const start = async () => {
    b.g.omwRendererEngineReady({ canvas: 'orig', _omw_webgpu_start: () => {
      request = nav.gpu.requestAdapter({ powerPreference: 'high-performance' }).then((a: Any) => a.requestDevice({ requiredFeatures: HAS.filter((f) => a.features.has(f)) }));
      return 1; } });
    if (!request) return null;
    await request;
    assert.deepEqual(asked.at(-1), { powerPreference: 'high-performance' }, 'the engine\'s question reaches the browser');
    return wanted.at(-1)!;
  };
  return { ...b, r, start };
}
const REST = HAS.filter((f) => f !== 'clip-distances');
const said = (p: Any) => p.logs.map(([t]: [string]) => t).filter((t: string) => /clip-distances (left out|could not)/.test(t));

test('who goes without: every phone chip that can run WebGPU here, any Android, a card that refused before', opts, () => {
  const l = L();
  for (const [vendor, why] of [['qualcomm', 'qualcomm'], ['Qualcomm', 'qualcomm'], ['arm', 'arm'], ['img-tec', 'img-tec'], ['samsung', 'samsung']] as const)
    assert.equal(l.omwGpuNoClip({ vendor, architecture: 'x' }, DESK_UA, '', ''), why, 'also when the phone asks for the desktop site');
  assert.equal(l.omwGpuNoClip({ vendor: '', architecture: '' }, PHONE_UA, '', ''), 'android', 'a browser that hides the card');
  assert.equal(l.omwGpuNoClip(null, PHONE_UA, '', ''), 'android');
  for (const vendor of ['intel', 'nvidia', 'amd', 'apple', 'microsoft', '']) assert.equal(l.omwGpuNoClip({ vendor, architecture: 'x' }, DESK_UA, '', ''), '', vendor);
  assert.equal(l.omwGpuNoClip(ARC, DESK_UA, '', 'intel/gen-12hp'), 'refused-before');
  assert.equal(l.omwGpuNoClip(ARC, DESK_UA, '', 'amd/rdna-3'), '', 'the other card of this computer');
  assert.equal(l.omwGpuNoClip(ARC, DESK_UA, '?a=1&wgclip=0', ''), 'asked');
  assert.equal(l.omwGpuNoClip(ADRENO, PHONE_UA, '?wgclip=1', 'qualcomm/adreno-8xx'), '');
});

test('what counts as a refused clip shader', opts, () => {
  const l = L();
  assert.equal(l.omwGpuClipRefused(4, REFUSED), true);
  assert.equal(l.omwGpuClipRefused(2, DRAW), true);
  assert.equal(l.omwGpuClipRefused(4, REFUSED.replace('.vert.clip.', '.vert.')), false, 'another shader');
  assert.equal(l.omwGpuClipRefused(2, 'Invalid BindGroup\n - While encoding [RenderPassEncoder].SetPipeline([RenderPipeline "545986b4db03b34a.vert.clip.wgsl"]).'), false,
    'a draw that only names the pipeline');
  assert.equal(l.omwGpuClipRefused(4, ''), false);
});

test('an Adreno phone: the engine never sees the feature, every other one it does, and nothing fails', opts, async () => {
  const p = await page({ info: ADRENO, ua: PHONE_UA });
  assert.equal(p.r.chosen, 'webgpu');
  assert.deepEqual(await p.start(), REST);
  assert.deepEqual(said(p), ['[gpu] clip-distances left out: qualcomm']);
  assert.equal(p.ls.has('opentes3.gpuNoClip'), false, 'nothing was refused');
});

test('a desktop card keeps it, and nothing is said', opts, async () => {
  const p = await page();
  assert.deepEqual(await p.start(), HAS); assert.deepEqual(said(p), []);
  const q = await page({ search: '?wgclip=0' });
  assert.deepEqual(await q.start(), REST);
  const none = await page({ info: ADRENO, ua: PHONE_UA, has: REST });
  assert.deepEqual(await none.start(), REST); assert.deepEqual(said(none), [], 'it had none to leave out');
});

test('a driver nobody knew refuses the shader: one reload, on WebGPU, and never again on this card', opts, async () => {
  for (const message of [REFUSED, DRAW]) {
    const a = await page(); await a.start();
    a.g.omwWebGpuError(4, message); a.g.omwWebGpuError(2, DRAW); // every draw says it again
    assert.equal(a.reloaded(), 1); assert.equal(a.synced(), 1, 'the saves first');
    assert.equal(a.ss.has('opentes3.gpuFallback'), false); assert.equal(a.ls.has('opentes3.gpuFailed'), false);
    assert.ok(a.logs.some(([t, c]) => /^\[renderer\] webgpu failed: gpu-errors-pipeline \([^]* -- reloading on webgpu, without clip-distances$/.test(t) && c === 'err'));
    const b = await page({ ls: a.ls, ss: a.ss });
    assert.equal(b.r.chosen, 'webgpu'); assert.deepEqual(await b.start(), REST);
    assert.deepEqual(said(b), ['[gpu] clip-distances left out: refused-before']);
    const c = await page({ ls: a.ls }); // another day
    assert.deepEqual(await c.start(), REST);
    const d = await page({ ls: a.ls, info: { vendor: 'nvidia', architecture: 'ampere' } });
    assert.deepEqual(await d.start(), HAS, 'the other card of this computer was not asked');
  }
});

test('it is WebGPU again even when this tab has used up its fresh start, but it does not go round', opts, async () => {
  const ss = new Map([['opentes3.gpuRetry', JSON.stringify({ n: 1, at: Date.now() - 60_000, lighter: true })]]);
  const used = new Map(ss);
  const a = await page({ ss }); await a.start(); a.g.omwWebGpuError(4, REFUSED);
  assert.equal(a.ss.has('opentes3.gpuFallback'), false); assert.equal(a.reloaded(), 1);
  // The next start goes without and a pipeline fails all the same: that is the card, as before.
  const b = await page({ ls: a.ls, ss: a.ss }); assert.deepEqual(await b.start(), REST);
  b.g.omwWebGpuError(2, DRAW.replace('.clip', ''));
  assert.equal(b.ss.get('opentes3.gpuFallback'), 'gpu-errors-pipeline');
  assert.equal(JSON.parse(b.ls.get('opentes3.gpuFailed')!).noClip, 1);
  // A browser that keeps nothing cannot tell the next start: the ladder there was.
  const c = await page({ ss: used });
  assert.deepEqual(await c.start(), HAS); c.g.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  c.g.omwWebGpuError(4, DRAW);
  assert.equal(c.ss.get('opentes3.gpuFallback'), 'gpu-errors-pipeline');
  // A browser that does not let the page change what a card shows: the same.
  const e = await page({ frozen: true, ls: new Map([['opentes3.gpuNoClip', JSON.stringify({ card: 'intel/gen-12hp', at: Date.now() - 1000 })]]) });
  assert.deepEqual(await e.start(), HAS); assert.match(said(e)[0]!, /could not be left out/);
  e.g.omwWebGpuError(4, DRAW); assert.equal(e.reloaded(), 1);
  const f = await page({ frozen: true, ls: e.ls, ss: e.ss }); await f.start(); f.g.omwWebGpuError(4, DRAW);
  assert.equal(f.ss.get('opentes3.gpuFallback'), 'gpu-errors-pipeline', 'once anew, then WebGL2');
  // Support asked for the feature: no answer of ours changes that.
  const d = await page({ search: '?wgclip=1' }); await d.start(); d.g.omwWebGpuError(2, DRAW);
  assert.equal(d.ls.has('opentes3.gpuNoClip'), false);
});

test('a phone that was sent to WebGL2 for two weeks by these shaders is asked again at once; by others it is not', opts, async () => {
  const rec = (more: Any = {}) => new Map([['opentes3.gpuFailed', JSON.stringify({ why: 'gpu-errors-pipeline', at: Date.now() - 3600_000, ver: '', ...more })]]);
  assert.equal((await page({ info: ADRENO, ua: PHONE_UA, ls: rec() })).r.chosen, 'webgpu');
  assert.equal((await page({ info: ADRENO, ua: PHONE_UA, ls: rec({ noClip: 1 }) })).r.chosen, 'webgl2', 'it failed without them too');
  assert.equal((await page({ info: ADRENO, ua: PHONE_UA, ls: rec({ why: 'device-lost' }) })).r.chosen, 'webgl2');
  assert.equal((await page({ ls: rec() })).r.chosen, 'webgl2', 'a desktop card: as it was');
});

test('the card is marked for a refusal only, for 90 days, and until the player picks a renderer', opts, async () => {
  const a = await page(); await a.start();
  a.g.omwWebGpuError(3, 'Out of memory'); a.g.omwWebGpuError(2, DRAW); // no room for the pipeline: every draw then names it
  assert.equal(a.reloaded(), 1); assert.equal(a.ls.has('opentes3.gpuNoClip'), false, 'the driver refused nothing');
  const DAY = 24 * 3600_000, mark = (days: number) => new Map([['opentes3.gpuNoClip', JSON.stringify({ card: 'intel/gen-12hp', at: Date.now() - days * DAY })]]);
  assert.deepEqual(await (await page({ ls: mark(89) })).start(), REST);
  assert.deepEqual(await (await page({ ls: mark(91) })).start(), HAS);
  const b = await page({ ls: mark(1) }); b.g.omwSetRenderer('webgpu');
  assert.equal(b.ls.has('opentes3.gpuNoClip'), false);
});

test('two cards in one computer: what one refused does not make the page forget that the other failed', opts, async () => {
  const ls = new Map([['opentes3.gpuNoClip', JSON.stringify({ card: 'intel/gen-12hp', at: Date.now() - 1000 })]]);
  const ss = new Map([['opentes3.gpuRetry', JSON.stringify({ n: 1, at: Date.now() - 60_000, lighter: true })]]);
  const other = { vendor: 'nvidia', architecture: 'ampere' };
  const a = await page({ ls, ss, info: other }); assert.deepEqual(await a.start(), HAS);
  a.g.omwWebGpuError(2, DRAW.replace('.clip', ''));
  assert.equal(JSON.parse(a.ls.get('opentes3.gpuFailed')!).why, 'gpu-errors-pipeline');
  assert.equal((await page({ ls: a.ls, info: other })).r.chosen, 'webgl2');
});

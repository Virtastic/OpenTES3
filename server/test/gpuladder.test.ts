// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The way down from WebGPU, step by step (findings 1310 to 1315): what is excused, that nothing goes round for
// ever, that a request nobody answers ends, and that a player on WebGL2 gets WebGPU back at the next visit.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { observeClientRenderer } from '../src/net/http';
import { renderMetrics } from '../src/metrics';
import { adapter, boot as bootPage, HW, html, indexUrl } from './rendererboot';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const dflt = { webgpu: 'default', webgpuFor: ['chrome-desktop'] };
const MIN = 60_000, T0 = 1_800_000_000_000;

/** A page with a clock and timers of its own. pass(s): seconds go by; sleep(s): the computer is off for them. */
async function page(o: Any = {}) {
  let now = o.at ?? T0;
  const every: (() => void)[] = [];
  const b = bootPage('', { policy: dflt, gpu: HW(), worlds: async () => ({ renderer: dflt }), ls: o.ls, ss: o.ss, ...o.boot,
    globals: { Date: class extends Date { static override now() { return now; } }, addEventListener() {},
      setInterval: (f: () => void) => every.push(f), clearInterval: (i: number) => { every[i - 1] = () => {}; }, ...o.globals } });
  b.g.document.addEventListener = () => {}; b.g.document.visibilityState = o.hidden ? 'hidden' : 'visible';
  const r = await b.g.omwSelectRenderer();
  const beat = () => every.forEach((f) => f());
  return { ...b, r, now: () => now,
    start: (state: () => number = () => 2, more: Any = {}) => b.g.omwRendererEngineReady({ canvas: 'orig', __omwRuntimeUp: true,
      _omw_webgpu_start: () => 1, _omw_webgpu_state: state, _omw_webgpu_frames: () => 0, ...more }),
    pass: (s: number) => { for (let i = 0; i < s; i++) { now += 1000; beat(); } }, sleep: (s: number) => { now += s * 1000; } };
}
const next = (p: Any, after = 5000, o: Any = {}) => page({ ls: p.ls, ss: p.ss, at: p.now() + after, ...o });
const LOST = 'GPU process was lost';

test('1310: a laptop that sleeps through its evening stays on WebGPU; a card that dies in use does not go round', opts, async () => {
  let p = await page(); p.start(); p.pass(300);
  for (let i = 0; i < 3; i++) {
    p.sleep(600); p.g.omwWebGpuDeviceLost(1, LOST); // told before any timer runs
    assert.equal(p.reloaded(), 1);
    p = await next(p); assert.equal(p.r.chosen, 'webgpu', 'sleep ' + (i + 1));
    p.start(); p.pass(150);
  }
  // ... and with the timer first: the beat after the sleep notices it.
  const q = await page(); q.start(); q.pass(300);
  q.ss.set('opentes3.gpuRetry', JSON.stringify({ n: 1, at: q.now() - 60_000 }));
  q.sleep(600); q.pass(1); q.g.omwWebGpuDeviceLost(1, LOST);
  assert.equal(q.ss.has('opentes3.gpuFallback'), false);
  // A load that keeps the page busy for 25 s is no sleep (seen with the engine: the line said "away").
  const b = await page(); b.start(); b.sleep(25); b.pass(3); b.g.omwWebGpuDeviceLost(1, LOST);
  assert.ok(b.logs.some(([t]) => /lost the device \(reason=1 GPU process/.test(t)), 'not called away');
  // The same with the player at the keyboard: as it was, then lighter (finding 1515), then WebGL2, and the log says so.
  const u = await page(); u.start(); u.pass(300); u.g.omwWebGpuDeviceLost(1, LOST);
  const w = await next(u); assert.equal(w.g.__omwRt.mask, 0); w.start(); w.pass(300); w.g.omwWebGpuDeviceLost(1, LOST);
  assert.equal(w.ss.has('opentes3.gpuFallback'), false);
  assert.ok(w.logs.some(([t]) => /^\[renderer\] webgpu lost the device \(.*-- reloading on webgpu, lighter \(R4\)$/.test(t)));
  const v = await next(w); assert.equal(v.r.chosen, 'webgpu'); assert.ok(v.g.__omwRt.mask, 'lighter');
  v.start(); v.pass(300); v.g.omwWebGpuDeviceLost(1, LOST);
  assert.equal(v.ss.get('opentes3.gpuFallback'), 'device-lost');
  assert.ok(v.logs.some(([t]) => /^\[renderer\] webgpu failed: device-lost \(.*-- reloading on webgl2$/.test(t)));
  assert.equal(v.ls.has('opentes3.gpuFailed'), false, 'this tab only');
});

test('1310: a driver installed while playing resets the card twice: WebGL2 for this visit, not for two weeks', opts, async () => {
  const a = await page(); a.start(); a.pass(300); a.g.omwWebGpuDeviceLost(1, LOST);
  const b = await next(a); b.start(); b.pass(20); b.g.omwWebGpuDeviceLost(1, LOST);
  assert.equal(b.ls.has('opentes3.gpuFailed'), false);
  assert.equal((await page({ ls: b.ls, at: b.now() + 60_000 })).r.chosen, 'webgpu', 'the next tab');
});

test('1311: a pipeline that could not be built, or a burst of refused frames: WebGPU anew once, then WebGL2', opts, async () => {
  const BAD = '[Invalid RenderPipeline "omw-post"] is invalid.';
  const burst = (p: Any) => { for (let i = 0; i < 30; i++) p.g.omwWebGpuError(2, '[Invalid CommandBuffer] is invalid.'); };
  for (const [why, fail] of [['gpu-errors-pipeline', (p: Any) => p.g.omwWebGpuError(2, BAD)], ['gpu-errors', burst]] as const) {
    const a = await page(); a.start(); a.pass(60); fail(a); fail(a);
    assert.equal(a.reloaded(), 1); assert.equal(a.synced(), 1);
    assert.equal(a.ss.has('opentes3.gpuFallback'), false, why); assert.equal(a.ls.has('opentes3.gpuFailed'), false, why);
    assert.ok(a.logs.some(([t, c]) => t.startsWith(`[renderer] webgpu failed: ${why} (`) && /-- reloading on webgpu(, every draw in full)?$/.test(t) && c === 'err'));
    const b = await next(a); assert.equal(b.r.chosen, 'webgpu'); b.start(); b.pass(60); fail(b);
    assert.equal(b.ss.get('opentes3.gpuFallback'), why, 'the card or its driver cannot');
    assert.equal(b.ls.has('opentes3.gpuFailed'), why === 'gpu-errors-pipeline');
    assert.equal((await next(b)).r.chosen, 'webgl2');
  }
});

test('1421: after a burst of refused frames WebGPU starts anew with every draw in full; nothing else turns kept draws off', opts, async () => {
  const burst = (p: Any) => { for (let i = 0; i < 30; i++) p.g.omwWebGpuError(2, '[Invalid CommandBuffer] is invalid.'); };
  const a = await page(); assert.equal(a.g.__omwWgpuKeep, undefined); a.start(); a.pass(60); burst(a);
  assert.ok(a.logs.some(([t]) => /^\[renderer\] webgpu failed: gpu-errors \(.* -- reloading on webgpu, every draw in full$/.test(t)));
  const b = await next(a); assert.deepEqual([b.r.chosen, b.g.__omwWgpuKeep], ['webgpu', false]);
  const c = await next(b, 90 * MIN); assert.equal(c.g.__omwWgpuKeep, false, 'for as long as the tab lives: the cause is still there');
  // A card lost or a pipeline that cannot be built has nothing to do with them.
  for (const fail of [(p: Any) => p.g.omwWebGpuDeviceLost(1, LOST), (p: Any) => p.g.omwWebGpuError(2, '[Invalid RenderPipeline "x"] is invalid.')]) {
    const d = await page(); d.start(); d.pass(300); fail(d);
    assert.equal((await next(d)).g.__omwWgpuKeep, undefined);
  }
  // Another version of the game may have it cured.
  a.ss.set('opentes3.gpuTabVer', 'an older one'); assert.equal((await next(a)).g.__omwWgpuKeep, undefined);
});

test('1312: the tab\'s mark is for this visit: WebGPU again at the next page load half an hour later', opts, async () => {
  const a = await page({ ss: new Map([['opentes3.gpuRetry', JSON.stringify({ n: 1, at: T0 - MIN, lighter: true })]]) });
  a.start(); a.pass(60); a.g.omwWebGpuDeviceLost(1, LOST);
  assert.equal((await next(a, 29 * MIN)).r.reason, 'failed-this-tab:device-lost');
  const b = await next(a, 31 * MIN);
  assert.equal(b.r.chosen, 'webgpu'); assert.equal(b.ss.has('opentes3.gpuFallback'), false);
  assert.ok(b.logs.some(([t]) => /^\[renderer\] webgpu failed in this tab 31 min ago \(device-lost\): trying it again/.test(t)), 'the log says why');
});

test('1313: a graphics card lost after every load: four reloads, then the panel waits for the player', opts, async () => {
  const m = /\/\*GPURELOAD\*\/([\s\S]*?)\/\*END GPURELOAD\*\//.exec(html);
  assert.ok(m, 'GPURELOAD block present');
  const ss = new Map<string, string>(), logs: string[] = [];
  let reloads = 0, now = T0, text = '';
  const load = async (times = 1) => {
    const win: Any = {}, d = { textContent: 'The browser lost the graphics card for a moment. Your game is safe. Reloading…' };
    new Function('window', 'location', 'fetch', 'setTimeout', 'clearTimeout', 'sessionStorage', 'document', 'append', 'Date', m[1]!)(win,
      { pathname: '/', reload: () => { reloads++; } }, async () => ({ status: 200 }), () => 0, () => {},
      { getItem: (k: string) => ss.get(k) ?? null, setItem: (k: string, v: string) => ss.set(k, v) }, { getElementById: (id: string) => (id === 'omw-fatal-d' ? d : null) },
      (t: string) => logs.push(t), { now: () => now });
    for (let i = 0; i < times; i++) win.__omwGpuReload();
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    text = d.textContent; now += 5000;
  };
  await load(2);
  assert.equal(reloads, 1, 'the device and the hidden context lost together are one reload');
  for (let i = 0; i < 6; i++) await load();
  assert.equal(reloads, 4);
  assert.match(text, /^The browser lost the graphics card for a moment\. Your game is safe\. It was lost 5 times .* press Reload\.$/);
  assert.ok(logs.some((t) => t.startsWith('[gpu] lost again after 4 reloads')));
  now += 10 * MIN; await load();
  assert.equal(reloads, 5, 'another evening');
});

test('1314: a graphics card that never answers does not leave the player at the loading screen', opts, async () => {
  const never = () => new Promise(() => {});
  const soon = { setTimeout: (f: () => void) => { setImmediate(f); } };
  const a = await page({ boot: { gpu: { requestAdapter: never } }, globals: soon });
  assert.deepEqual([a.r.chosen, a.r.reason], ['webgl2', 'request-adapter-timeout']);
  assert.equal(a.ss.has('opentes3.gpuFallback'), false, 'the next load asks again');
  // After a loss a device is asked for too, and a timeout is not asked for five times over.
  let asked = 0;
  const mute: Any = { ...adapter(['texture-compression-bc']), requestDevice: never };
  const c = await page({ ss: new Map([['opentes3.gpuReloadAt', String(T0 - 3000)]]),
    boot: { gpu: { requestAdapter: async () => { asked++; return mute; } } }, globals: soon });
  assert.deepEqual([c.r.chosen, c.r.reason, asked], ['webgl2', 'request-device-timeout', 1]);
  // The engine's own request: state 1 = asking.
  const e = await page(); e.start(() => 1); e.pass(29);
  assert.equal(e.reloaded(), 0);
  e.pass(1);
  assert.equal(e.reloaded(), 1); assert.equal(e.ss.get('opentes3.gpuFallback'), 'start-failed');
  assert.ok(e.logs.some(([t]) => /start-failed \(the graphics card did not answer in 30 s\)/.test(t)));
  let st = 1; const ok = await page(); ok.start(() => st); ok.pass(20); st = 2; ok.pass(300);
  assert.equal(ok.reloaded(), 0);
});

test('1315: a game reloaded in a hidden tab waits for the graphics card as long as nobody looks', opts, async () => {
  let asked = 0;
  const good = HW();
  const gpu = { requestAdapter: async () => { if (++asked === 20) p.g.document.visibilityState = 'visible'; return asked < 23 ? null : good.requestAdapter(); } };
  const p: Any = bootPage('', { policy: dflt, gpu, worlds: async () => ({ renderer: dflt }), ss: new Map([['opentes3.gpuReloadAt', String(Date.now() - 3000)]]),
    globals: { setTimeout: (f: () => void, ms = 0) => { if (ms !== 15000) setImmediate(f); } } });
  p.g.document.visibilityState = 'hidden';
  const r = await p.g.omwSelectRenderer();
  assert.equal(r.chosen, 'webgpu'); assert.equal(asked, 23);
  assert.equal(p.logs.filter(([t]: Any) => /the tab is hidden: asking until it is/.test(t)).length, 1, 'said once');
});

test('1319: a frame the graphics card never finishes, and no word of a loss: WebGPU anew, then the way down', opts, async () => {
  const play = async (o: Any = {}, from: Any = null) => { // two minutes of play: a new frame is waited for every second
    let frame = 0, stuck = 0, pipes = 0, told = 0;
    const p = from ? await next(from) : await page(o);
    p.start(() => 2, { _omw_webgpu_stuck_frame: () => stuck || ++frame, _omw_webgpu_stuck_pipelines: () => pipes, _omw_webgpu_tell_stuck: () => { told++; throw new Error('gone'); } });
    p.pass(130);
    return { p, told: () => told, hang: (n = 0) => { stuck = ++frame; pipes = n; }, goOn: () => { stuck = 0; pipes = 0; } };
  };
  const a = await play();
  assert.equal(a.p.reloaded(), 0, 'a slow card finishes one frame after the other');
  a.hang(); a.p.pass(19);
  assert.equal(a.p.reloaded(), 0); assert.equal(a.told(), 0);
  a.p.pass(3);
  assert.equal(a.told(), 1, 'OT3-2107: the engine says once what the frame held, and whatever comes of that the page goes on');
  assert.equal(a.p.reloaded(), 1); assert.equal(a.p.synced(), 1, 'the saves are written');
  assert.equal(a.p.ss.has('opentes3.gpuFallback'), false);
  assert.ok(a.p.logs.some(([t, c]) => /^\[renderer\] webgpu failed: gpu-stuck \(.*20 s.*-- reloading on webgpu, lighter \(R/.test(t) && c === 'err'));
  // It hangs again: WebGL2 for this visit, and the next visit has WebGPU.
  const b = await play({}, a.p);
  assert.equal(b.p.r.chosen, 'webgpu'); assert.ok(b.p.g.__omwRt.mask, 'lighter');
  b.hang(); b.p.pass(22);
  assert.equal(b.p.ss.get('opentes3.gpuFallback'), 'gpu-stuck'); assert.equal(b.p.ls.has('opentes3.gpuFailed'), false);
  assert.equal((await page({ ls: b.p.ls, at: b.p.now() + 60_000 })).r.chosen, 'webgpu');

  // Nobody looks: not counted, and from nothing when somebody does.
  const c = await play(); c.hang(); c.p.pass(15); c.p.g.document.visibilityState = 'hidden'; c.p.pass(600);
  c.p.g.document.visibilityState = 'visible'; c.p.pass(15);
  assert.equal(c.p.reloaded(), 0, 'hidden');
  // The computer slept, and the card needs a moment.
  const d = await play(); d.hang(); d.p.pass(15); d.p.sleep(3600); d.p.pass(15);
  assert.equal(d.p.reloaded(), 0, 'asleep');
  // A cell loads: the page is busy for seconds at a time, and nobody could have heard the answer.
  const e = await play(); e.hang(); for (let i = 0; i < 12; i++) { e.p.sleep(5); e.p.pass(1); }
  assert.equal(e.p.reloaded(), 0, 'loading'); e.goOn(); e.p.pass(300); assert.equal(e.p.reloaded(), 0);
  // Pipelines were made just before the frame, or the game has only just started: a driver may build for long.
  const f = await play(); f.hang(23); f.p.pass(55);
  assert.equal(f.p.reloaded(), 0, 'compiling'); f.p.pass(10); assert.equal(f.p.reloaded(), 1);
  const g = await page(); g.start(() => 2, { _omw_webgpu_stuck_frame: () => 1, _omw_webgpu_stuck_pipelines: () => 0 }); g.pass(55);
  assert.equal(g.reloaded(), 0, 'the first frame'); g.pass(10); assert.equal(g.reloaded(), 1);
  // Nothing to wait for (the menu of a paused game draws too; a stopped pump does not), and an engine without the question.
  const h = await page(); h.start(() => 2, { _omw_webgpu_stuck_frame: () => 0, _omw_webgpu_stuck_pipelines: () => 0 }); h.pass(600);
  const k = await page(); k.start(); k.pass(600);
  assert.deepEqual([h.reloaded(), k.reloaded()], [0, 0]);
  // The device is lost or being made: other steps have that.
  let st = 2; const m = await page(); m.start(() => st, { _omw_webgpu_stuck_frame: () => 7, _omw_webgpu_stuck_pipelines: () => 0 }); m.pass(5); st = 4; m.pass(600);
  assert.equal(m.reloaded(), 0);
});

test('1397: every step down and every boot say where to and why, in one form the server counts', opts, async () => {
  const said = (p: Any): Any => p.counted;
  const a = await page(); a.start(); a.pass(300); a.g.omwWebGpuDeviceLost(1, LOST);
  assert.deepEqual(said(a), ['[renderer] boot to=webgpu why=policy fam=chrome-desktop', '[renderer] step to=webgpu why=device-lost fam=chrome-desktop']);
  const b = await next(a); b.start(); b.pass(20); b.g.omwWebGpuDeviceLost(1, LOST);
  assert.equal(said(b)[1], '[renderer] step to=webgpu why=device-lost fam=chrome-desktop');
  const l = await next(b); l.start(); l.pass(300); l.g.omwWebGpuDeviceLost(1, LOST);
  assert.equal(said(l)[1], '[renderer] step to=webgl2 why=device-lost fam=chrome-desktop');
  const c = await next(l);
  assert.deepEqual(said(c), ['[renderer] boot to=webgl2 why=failed-this-tab:device-lost fam=chrome-desktop']);
  // The other steps.
  const one = async (f: (p: Any) => void) => { const p = await page(); p.start(); p.pass(60); f(p); return said(p)[1]; };
  assert.match(await one((p) => p.g.omwWebGpuError(3, 'no memory')), /step to=webgpu why=gpu-oom /);
  assert.match(await one((p) => p.g.omwWebGpuError(2, '[Invalid RenderPipeline "x"] is invalid.')), /step to=webgpu why=gpu-errors-pipeline /);
  assert.match(await one((p) => p.g.omwWebGpuFail('start-failed', 'x')), /step to=webgl2 why=start-failed /);
  assert.match(await one((p) => p.g.omwWebGpuRtOom('SceneColor', 'oom', 1, 4, 1, 1e6, false)), /step to=(lighter|webgpu) why=rt-oom /);
  // Nobody asked for WebGPU: the player's own choice, a server that does not offer it to this browser, an old engine.
  const own = await page({ ls: new Map([['opentes3.renderer', 'webgl2']]) });
  assert.deepEqual(said(own), ['[renderer] boot to=webgl2 why=setting fam=chrome-desktop']);
  const off = await page({ boot: { policy: { webgpu: 'opt-in', webgpuFor: [] } } });
  assert.deepEqual(said(off), ['[renderer] boot to=webgl2 why=default fam=chrome-desktop']);
  const none = await page({ boot: { gpu: undefined } });
  assert.deepEqual(said(none), ['[renderer] boot to=webgl2 why=no-navigator-gpu fam=chrome-desktop']);
  const old = await page(); old.g.omwRendererEngineReady({ canvas: 'orig' });
  assert.match(said(old)[1], /step to=webgl2 why=engine-without-webgpu /);
  // The page that stops reloading itself.
  assert.match(html, /append\('\[renderer\] step to=panel why=lost-again/);

  // The server counts them; the words are a closed set, as anybody can post.
  assert.equal(observeClientRenderer(said(a)[1]), 'step webgpu device-lost');
  assert.equal(observeClientRenderer(said(c)[0]), 'boot webgl2 failed-this-tab:device-lost');
  assert.equal(observeClientRenderer('[renderer] boot to=webgl2 why=missing-feature:texture-compression-bc fam=-'), 'boot webgl2 missing-feature');
  assert.equal(observeClientRenderer('[renderer] step to=moon why=x{y="z"} fam=-'), 'step other other');
  assert.equal(observeClientRenderer('[renderer] webgpu (asked by policy)'), undefined);
  const counted = renderMetrics().split('\n').filter((l) => l.startsWith('opentes3_client_renderer_total{') && l.includes('to="webgpu"'));
  assert.equal(counted.length, 1); for (const l of ['what="step"', 'why="device-lost"', '} 1']) assert.ok(counted[0]!.includes(l), counted[0]);
  // Every reason the page can give is one the server knows.
  const page_ = html, whys = [...page_.matchAll(/omwWebGpuFail\('([a-z0-9-]+)'|gpuBroken\('([a-z0-9-]+)'|reason: '([a-z0-9-]+)'|return fb\('([a-z0-9-]+)'\)/g)].map((m) => m[1] || m[2] || m[3] || m[4]!);
  assert.ok(whys.length > 10);
  for (const w of whys) assert.equal(observeClientRenderer(`[renderer] step to=webgl2 why=${w} fam=-`), `step webgl2 ${w}`);
});

test('1775: the player in the world again after a lost card is one more line, with the seconds it took; nobody back, no line', opts, async () => {
  const a = await page(); a.start(); a.g.__omwCross = { n: 4 }; a.pass(300);
  assert.equal(a.counted.length, 1, 'a start that follows no loss says nothing');
  a.g.omwWebGpuDeviceLost(1, LOST);
  const b = await next(a); b.start(); b.pass(20);
  assert.equal(b.counted.length, 1, 'still loading');
  b.g.__omwCross = { n: 1 }; b.pass(60);
  assert.deepEqual(b.counted.slice(1), ['[renderer] back to=webgpu why=device-lost fam=chrome-desktop after=26'], 'once');
  assert.equal(observeClientRenderer(b.counted[1]!), 'back webgpu device-lost');
  // The last step down, and a page left alone for an hour.
  b.g.omwWebGpuDeviceLost(1, LOST); const c = await next(b); c.start(); c.g.omwWebGpuDeviceLost(1, LOST);
  const d = await next(c); d.g.__omwCross = { n: 1 }; d.pass(3);
  assert.match(d.counted[1]!, /back to=webgl2 why=device-lost fam=chrome-desktop after=\d+$/);
  const e = await page(); e.start(); e.pass(200); e.g.omwWebGpuDeviceLost(1, LOST);
  const f = await next(e, 60 * MIN); f.start(); f.g.__omwCross = { n: 1 }; f.pass(3);
  assert.equal(f.counted.length, 1, 'that is another visit');
  // A lost WebGL context is counted, once, and not when it only goes with the device.
  assert.match(html, /if \(!window\.__omwGpuGone && window\.__omwGpuStep\) window\.__omwGpuStep\(.*'context-lost'\)/);
  const g = await page({ ls: new Map([['opentes3.renderer', 'webgl2']]) });
  g.g.__omwGpuStep('webgl2', 'context-lost'); g.g.__omwGpuStep('webgl2', 'context-lost');
  assert.deepEqual(g.counted.slice(1), ['[renderer] step to=webgl2 why=context-lost fam=chrome-desktop']);
  assert.equal(observeClientRenderer(g.counted[1]!), 'step webgl2 context-lost');
});

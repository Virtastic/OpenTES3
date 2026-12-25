// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1732 (W6): a tab the browser (or the driver) killed while WebGPU was starting reports nothing:
// no error, no device loss, no pagehide. A marker in localStorage, set just before the engine starts
// WebGPU and cleared once the game has run in the world (or the page left normally), is what the next
// boot finds. One such death: start with lighter graphics (R2 + R4). Two in a row: WebGL2 for this
// session only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { boot as bootPage, HW, indexUrl, rendererBlock } from './rendererboot';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const L = (): Any => new Function(`${rendererBlock('RENDERER')}; return { omwBootPending, OMW_BOOT_PENDING_MS };`)();
const KEY = 'opentes3.gpuBootPending';
const bits = (...r: number[]) => r.reduce((m, k) => m | (1 << k), 0);
const NOW = 1_800_000_000_000;

test('what a marker means to the next boot', opts, () => {
  const { omwBootPending: read, OMW_BOOT_PENDING_MS } = L();
  const rec = { n: 1, beat: NOW - 60_000, tab: 'a', hidden: false };
  const deaths = (o: Any = {}, tab = 'b') => read(JSON.stringify({ ...rec, ...o }), NOW, tab);
  assert.equal(deaths(), 1);
  assert.equal(deaths({ n: 2 }), 2);
  assert.equal(deaths({ beat: NOW - OMW_BOOT_PENDING_MS }), 0, 'an old one says nothing about now');
  assert.equal(deaths({ beat: NOW + 60_000 }), 0, 'a clock that went back');
  assert.equal(deaths({ hidden: true }), 0, 'phones kill hidden tabs all day');
  assert.equal(deaths({ beat: NOW - 4000 }), 0, 'another tab is starting right now');
  assert.equal(deaths({ beat: NOW - 4000 }, 'a'), 1, 'this very tab, reloaded after "Aw, Snap!"');
  assert.equal(read(null, NOW, 'b'), 0); assert.equal(read('{bad', NOW, 'b'), 0); assert.equal(read('{"n":-3}', NOW, 'b'), 0);
});

// A page with a clock and events of its own.
const dflt = { webgpu: 'default', webgpuFor: ['chrome-desktop'] };
async function page(o: { ls?: Map<string, string>; ss?: Map<string, string>; at?: number; locks?: Any } = {}) {
  let now = o.at ?? NOW, frames = 0;
  const every: (() => void)[] = [], on: Record<string, (() => void)[]> = {};
  const listen = (t: string, f: () => void) => { (on[t] ||= []).push(f); };
  const b = bootPage('', { policy: dflt, gpu: HW(), worlds: async () => ({ renderer: dflt }), ls: o.ls, ss: o.ss,
    globals: { Date: class extends Date { static override now() { return now; } }, addEventListener: listen,
      setInterval: (f: () => void) => every.push(f), clearInterval: (i: number) => { every[i - 1] = () => {}; } } });
  b.g.document.addEventListener = listen; b.g.document.hidden = false;
  if (o.locks) { b.g.navigator.locks = o.locks; b.g.setTimeout = (f: () => void, ms = 0) => { if (ms !== 15000) setImmediate(f); }; } // later, not at once: a race with the locks' answer
  const r = await b.g.omwSelectRenderer();
  const start = () => b.g.omwRendererEngineReady({ canvas: 'orig', __omwRuntimeUp: true, _omw_webgpu_start: () => 1, _omw_webgpu_frames: () => frames });
  return { b, r, start, pass: (s: number, fps = 60) => { for (let i = 0; i < s; i += 3) { now += 3000; frames += 3 * fps; every.forEach((f) => f()); } },
    fire: (t: string) => (on[t] || []).forEach((f) => f()), marker: () => JSON.parse(b.ls.get(KEY) || 'null'), now: () => now };
}

test('a good start clears the marker, and only a good one', opts, async () => {
  const p = await page();
  assert.equal(p.marker(), null, 'nothing before the engine starts WebGPU');
  p.start();
  assert.equal(p.marker().n, 1);
  p.pass(60);
  assert.equal(p.marker().n, 1, 'a minute in the main menu is not the world: the big textures are still to come');
  assert.ok(p.now() - p.marker().beat <= 3000, 'kept alive');
  p.b.g.__omwCross = { n: 1 };
  p.pass(12);
  assert.ok(p.marker(), 'not yet');
  p.pass(12);
  assert.equal(p.marker(), null, '20 s in the world');
  p.pass(30);
  assert.equal(p.marker(), null);
  // In the world but hardly drawing: not good.
  const slow = await page(); slow.start(); slow.b.g.__omwCross = { n: 1 }; slow.pass(30, 2);
  assert.ok(slow.marker());
  // Leaving normally is no death; nor is a tab the player put away.
  slow.fire('pagehide'); assert.equal(slow.marker(), null);
  const away = await page(); away.start(); away.b.g.document.hidden = true; away.fire('visibilitychange');
  assert.equal(away.marker().hidden, true);
  away.b.g.document.hidden = false; away.fire('visibilitychange');
  assert.equal(away.marker().hidden, false);
});

test('one silent death starts lighter, a second one is WebGL2 for this session only', opts, async () => {
  const a = await page(); a.start(); a.pass(9); // killed here
  const b = await page({ ls: a.b.ls, at: a.now() + 60_000 });
  assert.equal(b.r.chosen, 'webgpu'); assert.equal(b.b.g.__omwRt.mask, bits(2, 4)); assert.equal(b.b.g.__omwRt.start, bits(2, 4));
  assert.ok(b.b.logs.some(([t, c]) => /^\[renderer\] boot-pending: /.test(t) && c === 'err'), 'the only trace there will ever be of it');
  assert.equal(b.b.ls.has('opentes3.gpuRtRung'), false, 'not kept yet: one death may be anything');
  b.start(); assert.equal(b.marker().n, 2);
  // It ran: lighter graphics are what this machine needs, so the next days start there.
  const good = { ls: new Map(b.b.ls), ss: new Map<string, string>() };
  b.b.g.__omwCross = { n: 1 }; b.pass(24);
  assert.equal(b.marker(), null); assert.equal(JSON.parse(b.b.ls.get('opentes3.gpuRtRung')!).mask, bits(2, 4));
  // It was killed again: WebGL2 at once, no probe, and nothing for the next session.
  const c = await page({ ...good, at: b.now() + 60_000 });
  assert.deepEqual([c.r.chosen, c.r.reason, c.r.fellBack], ['webgl2', 'failed-this-tab:boot-killed', true]);
  assert.equal(c.b.gpuAsked(), 0);
  assert.equal(c.b.ss.get('opentes3.gpuFallback'), 'boot-killed'); assert.equal(c.b.ls.has('opentes3.gpuFailed'), false);
  assert.equal(c.marker(), null);
  const d = await page({ ls: c.b.ls, at: c.now() + 60_000 });
  assert.equal(d.r.chosen, 'webgpu', 'a new tab tries WebGPU again');
});

test('a reload the page starts itself is no death', opts, async () => {
  const a = await page(); a.start();
  a.b.g.omwWebGpuDeviceLost(1, 'GPU process was lost');
  assert.equal(a.marker(), null, 'cleared before the overlay, whatever happens to the page then');
  const f = await page(); f.start();
  f.b.g.omwWebGpuFail('gpu-errors', 'x');
  assert.equal(f.marker(), null);
  const s = await page(); s.start(); s.b.g.omwSetRenderer('webgl2');
  assert.equal(s.marker(), null);
});

test('1396: a tab duplicated while the game starts is not a dead start', opts, async () => {
  // The browser's locks: a tab that dies takes its own with it.
  const held = new Set<string>();
  const locks = { request: (n: string) => { held.add(n); return new Promise(() => {}); }, query: async () => ({ held: [...held].map((name) => ({ name })) }) };
  const a = await page({ locks }); a.start(); a.pass(9);
  // "Duplicate tab" into a window beside it: the copy has the tab's own storage, the tab's id with it.
  const copy = await page({ ls: a.b.ls, ss: new Map(a.b.ss), at: a.now() + 1000, locks });
  assert.equal(copy.r.chosen, 'webgpu'); assert.equal(copy.b.g.__omwRt.mask, 0, 'not lighter');
  assert.ok(!copy.b.logs.some(([t]) => /boot-pending/.test(t)));
  assert.notEqual(copy.b.ss.get('opentes3.tabId'), a.b.ss.get('opentes3.tabId'), 'a tab of its own from here on');
  assert.equal(copy.b.ss.get('opentes3.gpuFallback'), undefined);
  // The tab itself, crashed and reloaded within the same seconds: its lock went with it.
  const b = await page({ locks }); b.start(); b.pass(9); held.clear();
  const again = await page({ ls: b.b.ls, ss: b.b.ss, at: b.now() + 2000, locks });
  assert.equal(again.b.g.__omwRt.mask, bits(2, 4)); assert.equal(again.marker().n, 1);
  // No locks, or a browser that does not answer: as before.
  const c = await page(); c.start(); c.pass(9);
  assert.equal((await page({ ls: c.b.ls, ss: c.b.ss, at: c.now() + 2000 })).b.g.__omwRt.mask, bits(2, 4));
  const mute = { request: () => new Promise(() => {}), query: () => new Promise(() => {}) };
  const d = await page({ locks: mute }); d.start(); d.pass(9);
  assert.equal((await page({ ls: d.b.ls, ss: d.b.ss, at: d.now() + 2000, locks: mute })).b.g.__omwRt.mask, bits(2, 4));
});

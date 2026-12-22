// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The page's frame pump (play/index.html onRuntimeInitialized). Every hide/show of the tab used to
// leave one more rAF loop running, each a full engine frame per refresh, so fps fell with every
// alt-tab (prod 2026-10-10/26: 0.72x after two hide/show cycles, 0.39x after three). The scheduler
// is lifted out of the page and run against stub rAF / timers / MessageChannel.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const indexPath = join(process.cwd(), '..', 'play', 'index.html');
const html = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
const opts = html === '' ? { skip: 'play/index.html is not part of the server image' } : {};
const start = html.indexOf('       var scheduled = false');
const src = start < 0 ? '' : html.slice(start, html.indexOf("append('[pump] frame pump started", start));

test('one engine frame per refresh, however often the tab hides and shows', opts, () => {
  assert.ok(src.includes('function pumpFrame'), 'the scheduler was found in the page');
  let raf: Array<() => void> = [], timers: Array<() => void> = [];
  const msgs: unknown[] = [], vis: Array<() => void> = [];
  let pumps = 0;
  const document = { hidden: false, addEventListener: (_t: string, f: () => void) => vis.push(f) };
  const mc = { port1: {} as { onmessage?: (e: { data: unknown }) => void }, port2: { postMessage: (d: unknown) => msgs.push(d) } };
  new Function('document', 'mc', 'Module', 'window', 'requestAnimationFrame', 'setTimeout', 'performance', 'append',
    `var __frames = 0, __accum = 0, __t0 = 0;\n${src}`)(
    document, mc, { _omw_pump_frame: () => pumps++ }, {},
    (f: () => void) => raf.push(f), (f: () => void) => timers.push(f), { now: () => 0 }, () => {});
  const drain = () => { while (msgs.length) mc.port1.onmessage!({ data: msgs.shift() }); };
  const refresh = () => { const q = raf; raf = []; q.forEach((f) => f()); drain(); };
  const timer = () => { const q = timers; timers = []; q.forEach((f) => f()); drain(); };
  drain();
  for (let cycle = 0; cycle < 5; cycle++) {
    pumps = 0;
    for (let i = 0; i < 10; i++) refresh();
    assert.equal(pumps, 10, `after ${cycle} hide/show cycles: one engine frame per refresh`);
    document.hidden = true; vis.forEach((f) => f()); drain(); // the rAF tick stays queued, frozen
    pumps = 0;
    for (let i = 0; i < 3; i++) timer();
    assert.ok(pumps >= 3, 'a hidden tab keeps running on the timer');
    document.hidden = false; vis.forEach((f) => f());
    refresh(); timer(); refresh(); // the frozen tick fires; the timer chain hands back to rAF
  }
});

// Finding 1317: seen with the engine in Chromium after a crash of the GPU process: frames went on behind the
// "Graphics context lost" panel, against a WebGL context that is gone, until one threw.
test('1317: no engine frame after the graphics card is lost', opts, () => {
  const win: { __omwGpuGone?: boolean } = {};
  const p = runPump(undefined, win);
  p.drain(); p.refresh(); p.refresh();
  assert.equal(p.pump.n, 3);
  win.__omwGpuGone = true;
  p.refresh(); p.refresh(); p.hide(); p.timer();
  assert.equal(p.pump.n, 3, 'the world stands still behind the panel');
  const overlay = html.slice(html.indexOf('/*GPUSAVE*/'), html.indexOf('/*END GPUSAVE*/'));
  assert.match(overlay, /window\.__omwGpuGone = true;/, 'every panel before a reload for the graphics sets it');
});

// OT3-504 (client #6): Chrome's intensive throttling wakes a hidden page's chained timers once a
// minute after five minutes, so the hidden tab is paced by a dedicated worker instead; without
// one (or when it dies) the page timer carries on.
function runPump(WorkerCtor: unknown, win: object = {}) {
  let raf: Array<() => void> = [], timers: Array<() => void> = [];
  const msgs: unknown[] = [], vis: Array<() => void> = [];
  const pump = { n: 0 };
  const document = { hidden: false, addEventListener: (_t: string, f: () => void) => vis.push(f) };
  const mc = { port1: {} as { onmessage?: (e: { data: unknown }) => void }, port2: { postMessage: (d: unknown) => msgs.push(d) } };
  new Function('document', 'mc', 'Module', 'window', 'requestAnimationFrame', 'setTimeout', 'performance', 'append', 'Worker',
    `var __frames = 0, __accum = 0, __t0 = 0;\n${src}`)(
    document, mc, { _omw_pump_frame: () => pump.n++ }, win,
    (f: () => void) => raf.push(f), (f: () => void) => timers.push(f), { now: () => 0 }, () => {}, WorkerCtor);
  const drain = () => { while (msgs.length) mc.port1.onmessage!({ data: msgs.shift() }); };
  const timer = () => { const q = timers; timers = []; q.forEach((f) => f()); drain(); };
  const refresh = () => { const q = raf; raf = []; q.forEach((f) => f()); drain(); };
  const hide = () => { document.hidden = true; vis.forEach((f) => f()); drain(); };
  return { pump, drain, timer, refresh, hide, timers: () => timers.length };
}

test('a hidden tab is paced by a worker, not a page timer', opts, () => {
  const workers: Array<{ posted: unknown[]; onmessage?: (e: { data: unknown }) => void }> = [];
  class FakeWorker { posted: unknown[] = []; onmessage?: (e: { data: unknown }) => void; onerror?: () => void;
    constructor() { workers.push(this); } postMessage(d: unknown) { this.posted.push(d); } terminate() {} }
  const p = runPump(FakeWorker);
  p.drain();
  p.hide();
  assert.equal(workers.length, 1, 'one worker, created on the first hidden tick');
  for (let i = 0; i < 5; i++) {
    const w = workers[0]!;
    assert.equal(w.posted.length, 1, 'exactly one tick in flight');
    assert.equal(p.timers(), 0, 'no page timer while the worker paces');
    const d = w.posted.shift();
    const before = p.pump.n;
    w.onmessage!({ data: d }); p.drain();
    assert.equal(p.pump.n, before + 1, 'the echoed tick runs one engine frame');
  }
  assert.equal(workers.length, 1, 'the worker is reused');
});

test('a dead worker hands the hidden tab back to the page timer', opts, () => {
  const workers: Array<{ posted: unknown[]; onerror?: () => void }> = [];
  class FakeWorker { posted: unknown[] = []; onmessage?: unknown; onerror?: () => void;
    constructor() { workers.push(this); } postMessage(d: unknown) { this.posted.push(d); } terminate() {} }
  const p = runPump(FakeWorker);
  p.drain();
  p.hide();
  workers[0]!.onerror!(); // the tick it held is lost
  const before = p.pump.n;
  for (let i = 0; i < 3; i++) p.timer();
  assert.ok(p.pump.n >= before + 3, 'the page timer keeps the hidden tab running');
  assert.equal(workers.length, 1, 'no second worker is tried');
  // No worker at all (Node has none): the page timer, as before.
  const q = runPump(undefined);
  q.drain(); q.hide();
  const b = q.pump.n;
  for (let i = 0; i < 3; i++) q.timer();
  assert.ok(q.pump.n >= b + 3);
});

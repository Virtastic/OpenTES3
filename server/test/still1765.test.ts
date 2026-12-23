// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1765: a page that stands still for good said nothing. The page's half (index.html STILL, StreamFS.look/frame) and the
// file worker's (streamfs.js still()) run against each other here on a simulated clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { clientLogLevel } from '../src/core/clientquirks';

const indexUrl = new URL('../../play/index.html', import.meta.url), sfsUrl = new URL('../../play/streamfs.js', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

function game(o: { online?: boolean; session?: string } = {}) {
  let now = 1_800_000_000_000;
  const html = readFileSync(indexUrl, 'utf8'), sfs = readFileSync(sfsUrl, 'utf8');
  const block = /\/\*STILL\*\/([\s\S]*?)\/\*END STILL\*\//.exec(html), tpl = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(sfs);
  assert.ok(block && tpl, 'the STILL block or the worker source is gone');
  const posts: { url: string; body: Any }[] = [], ofWorker: (() => void)[] = [], ofPage: (() => void)[] = [], on: Record<string, (() => void)[]> = {};
  class Clock extends Date { static override now() { return now; } }
  const toWorker = new Function('postMessage', 'fetch', 'caches', 'navigator', 'setInterval', 'clearInterval', 'Date', `let onmessage;\n${tpl[1]!}\nreturn onmessage;`)(
    () => {}, async (url: string, r: Any) => { posts.push({ url, body: JSON.parse(r.body) }); throw new Error('no answer needed'); }, {}, {},
    (f: () => void) => ofWorker.push(f), (id: number) => { ofWorker[id - 1] = () => {}; }, Clock) as (e: Any) => void;
  // The page's half of streamfs.js, as far as this goes: the real frame() and look() over the real counters.
  const S: Any = { ctrl: new Int32Array(new SharedArrayBuffer(48)), stillTold: false };
  toWorker({ data: { init: 1, ctrl: S.ctrl.buffer, data: new SharedArrayBuffer(8), t0: now } });
  const half = /\n {4}frame\(\) \{[^\n]*\},\n {4}look\(on, cells, line\) \{[\s\S]*?\n {4}\},/.exec(sfs);
  assert.ok(half, 'StreamFS.frame and look are gone');
  const StreamFS = new Function('S', 'tell', `return {${half[0]}};`)(S, (m: Any) => toWorker({ data: m }));
  const document: Any = { hidden: false, focus: true, hasFocus() { return this.focus; }, addEventListener: (t: string, f: () => void) => (on[t] ||= []).push(f) };
  const Module: Any = { __omwRunning: true };
  const window: Any = { StreamFS, Module, __omwLogSession: 'session' in o ? o.session : 'abcd1234', __omwBoot: { firstFrame: 900 }, __omwLoading: { up: () => false }, __omwMPEnabled: o.online !== false,
    __omwRenderer: { chosen: 'webgpu' }, __omwTier: { tier: 'low' }, addEventListener: (t: string, f: () => void) => (on[t] ||= []).push(f) };
  new Function('window', 'document', 'location', 'Module', 'globalThis', 'setInterval', '__ENGINE_VER', block[1]!)(
    window, document, { origin: 'https://h' }, Module, { __omwCross: { n: 3 } }, (f: () => void) => ofPage.push(f), 'aaaabbbbcccc');
  return { posts, window, document, Module, S, fire: (t: string) => (on[t] ?? []).forEach((f) => f()), sleep: (ms: number) => { now += ms; },
    /** s seconds; does the page run, does it draw, does the worker? */
    run(s: number, page = true, draws = page) { for (let i = 0; i < s; i++) { now += 1000; if (page) ofPage.forEach((f) => f()); if (draws) window.StreamFS.frame(); ofWorker.forEach((f) => f()); } } };
}

test('1765: a page that stands still says so once, by its worker, with reasons and nobody\'s name', opts, () => {
  const g = game();
  g.run(60); assert.equal(g.posts.length, 0, 'a game that runs says nothing');
  g.run(12, false); g.run(5); assert.equal(g.posts.length, 0, 'nor does a stop of 12 s');
  g.run(20, false);
  assert.equal(g.posts.length, 1);
  assert.equal(g.posts[0]!.url, 'https://h/clientlog');
  assert.deepEqual(g.posts[0]!.body, { session: 'abcd1234', lines: ['[freeze] warn: nothing drawn for 15 s page=held read=0 retries=0 frames=65 cells=3 online=1 renderer=webgpu tier=low engine=aaaabbbb'] });
  assert.equal(clientLogLevel(String(g.posts[0]!.body.lines[0])), 'warn');
  g.run(30); g.run(60, false); assert.equal(g.posts.length, 1, 'once in the page\'s life');
});

test('1765: the pictures alone have stopped', opts, () => {
  const g = game(); g.run(5); g.run(20, true, false);
  assert.match(g.posts[0]?.body.lines[0] ?? '', / page=alive /);
  const b = game(); b.document.focus = false; b.run(5); b.run(60, true, false);
  assert.equal(b.posts.length, 0, 'a window behind another may not be drawn by the browser');
  b.run(5); b.run(20, false); assert.match(b.posts[0]?.body.lines[0] ?? '', / page=held /, 'held is told without the focus too');
});

test('1765: nothing is said where nothing should be drawn', opts, () => {
  const cases: Record<string, (g: Any) => void> = {
    hidden: (g) => { g.document.hidden = true; g.fire('visibilitychange'); }, 'the loading picture': (g) => { g.window.__omwLoading.up = () => true; },
    'an error panel': (g) => { g.window.__omwStopped = true; }, 'the engine ended': (g) => { g.Module.__omwRunning = false; },
    'the graphics card is lost, the page reloads': (g) => { g.window.__omwGpuGone = true; }, parked: (g) => { g.window.__omwParked = true; },
    'before the first frame': (g) => { delete g.window.__omwBoot.firstFrame; },
  };
  for (const [name, set] of Object.entries(cases)) { const g = game(); g.run(5); set(g); g.run(2, true, false); g.run(60, false); assert.equal(g.posts.length, 0, name); }
  const leave = game(); leave.run(5); leave.fire('beforeunload'); leave.run(60, false); assert.equal(leave.posts.length, 0, 'the browser asks whether to leave');
  leave.run(3); leave.run(20, false); assert.equal(leave.posts.length, 1, 'and the player stayed');
  const lid = game(); lid.run(5); lid.run(10, false); lid.sleep(3_600_000); lid.run(10, false); lid.run(5); assert.equal(lid.posts.length, 0, 'the computer slept');
  const off = game({ session: undefined }); off.run(5); off.run(60, false); assert.equal(off.posts.length, 0, '?clientlog=0');
});

test('1765: the page counts each frame, and the worker hears it', opts, () => {
  const html = readFileSync(indexUrl, 'utf8');
  const pump = html.slice(html.indexOf('function pumpFrame(e){'), html.indexOf('mc.port1.onmessage = pumpFrame'));
  assert.ok(pump.includes('window.StreamFS.frame()'));
  assert.ok(html.includes('window.__omwLogSession = Math.random()'));
});

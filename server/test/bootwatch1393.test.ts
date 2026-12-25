// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1393: A START THAT STOOD STILL AT "100%" FOR EVER. The engine waits for all eight of its workers without a
// limit, and one whose script request fails only writes a line. The page replaces such a worker, and when nothing
// moves at all it starts again once by itself, then says so and offers the button.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { observeClientBootStuck } from '../src/net/http';
import { metrics } from '../src/metrics';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** The page around the block: a clock, the engine's own pool code (emscripten 6.0.1, openmw.js), workers that do as told. */
function page(o: { answers?: (n: number) => 'ok' | 'error' | 'silent' | number; ss?: Map<string, string>; held?: string[]; search?: string } = {}) {
  const src = readFileSync(indexUrl, 'utf8'), m = /\/\*BOOTWATCH\*\/([\s\S]*?)\/\*END BOOTWATCH\*\//.exec(src);
  assert.ok(m, 'index.html has no BOOTWATCH block');
  let now = 1_000_000, made = 0; const every: { f: () => void; ms: number; at: number }[] = [], later: { f: () => void; at: number }[] = [];
  const said: string[] = [], shown: string[] = [], panels: string[] = [], ss = o.ss ?? new Map<string, string>(); let reloads = 0, engineErrors = 0;
  class NativeWorker {
    onmessage: Any = null; onerror: Any = null; n = made++; dead = false; on: Record<string, ((e: Any) => void)[]> = {};
    constructor(public url: string, public opt?: Any) { if (this.how() === 'error') setT(() => this.fire('error', { type: 'error' }), 50); }
    how() { return (o.answers ?? (() => 'ok'))(this.n); }
    addEventListener(t: string, f: (e: Any) => void) { (this.on[t] ||= []).push(f); }
    fire(t: string, e: Any) { if (this.dead) return; let stop = false; e.stopImmediatePropagation = () => { stop = true; }; e.preventDefault = () => {}; for (const f of this.on[t] ?? []) { f(e); if (stop) return; } this['on' + t as 'onerror']?.(e); }
    postMessage(d: Any) { const h = this.how(); if (d.cmd === 1 && h !== 'error' && h !== 'silent') setT(() => this.fire('message', { data: { cmd: 3 } }), typeof h === 'number' ? h : 200); }
    terminate() { this.dead = true; }
  }
  const setT = (f: () => void, ms = 0) => { later.push({ f, at: now + ms }); };
  const window: Any = { Worker: NativeWorker, __omwBoot: {}, __omwAllowLeave: false, __omwLoading: { show: (a: string, b: string) => { shown.push(a + ' | ' + b); }, up: () => true }, omw: { state: {} }, __omwMPEnabled: true };
  const deps = new Set(o.held ?? ['ld-paint']);
  window.addRunDependency = (id: string) => { deps.add(id); window.__omwDepsLeft = deps.size; }; window.removeRunDependency = (id: string) => { deps.delete(id); window.__omwDepsLeft = deps.size; if (deps.size === 1 && deps.has('ld-paint')) { window.__omwDepsLeft = 0; window.Module.__omwRuntimeUp = true; } };
  window.Module = {};
  const PThread: Any = { unusedWorkers: [], allocateUnusedWorker() { const w = new window.Worker('openmw.js', { name: 'em-pthread' }); PThread.unusedWorkers.push(w); return w; },
    loadWasmModuleToWorker: (w: Any) => new Promise((done) => { w.onmessage = (e: Any) => { if (e.data.cmd === 3) done(w); }; w.onerror = (e: Any) => { engineErrors++; void e; }; w.postMessage({ cmd: 1 }); }) };
  window.PThread = PThread;
  const document = { hidden: false, getElementById: (id: string) => (id === 'ld-detail' ? { textContent: window.detail ?? '' } : id === 'ld-status' ? { textContent: '' } : null) };
  new Function('window', 'document', 'sessionStorage', 'location', 'performance', 'navigator', 'setInterval', 'clearInterval', 'setTimeout', 'Date', 'append', 'fatalOverlay', 'Module', m[1] + '\nomwBootWatch();')(
    window, document, { getItem: (k: string) => ss.get(k) ?? null, setItem: (k: string, v: string) => { ss.set(k, v); } }, { search: o.search ?? '', reload: () => { reloads++; } }, { now: () => now, getEntriesByType: () => window.res ?? [{ name: 'http://h/e/openmw.wasm', responseEnd: 5 }] },
    { hardwareConcurrency: 8, deviceMemory: 8 }, (f: () => void, ms: number) => { every.push({ f, ms, at: now + ms }); return every.length; }, (n: number) => { every[n - 1]!.ms = 0; }, setT, class extends Date { static override now() { return now; } },
    (t: string) => { said.push(t); }, (t: string, d: string) => { panels.push(t + ' | ' + d); }, window.Module);
  window.__omwBootNames(); // the first preRun step does this
  const flush = () => new Promise<void>((r) => setImmediate(r));
  const api = { window, said, shown, panels, ss, deps, document, get reloads() { return reloads; }, get made() { return made; }, get engineErrors() { return engineErrors; }, up: () => !!window.Module.__omwRuntimeUp,
    /** The engine starts its pool: the workers are made with the script, their module follows once it is compiled. */
    async pool(compileMs = 500) { for (let i = 0; i < 8; i++) PThread.allocateUnusedWorker(); await api.run(compileMs / 1000); window.__omwBoot.wasmCompiled = 1;
      window.addRunDependency('loading-workers'); void Promise.all(PThread.unusedWorkers.map(PThread.loadWasmModuleToWorker)).then(() => window.removeRunDependency('loading-workers')); },
    async run(s: number, step = 100) { for (const end = now + s * 1000; now < end;) { now += step; for (const l of later.filter((x) => x.at <= now)) { later.splice(later.indexOf(l), 1); l.f(); } for (const e of every) if (e.ms && e.at <= now) { e.at = now + e.ms; e.f(); } await flush(); } } };
  return api;
}

test('1393: a healthy start is left alone, however long the player then plays', opts, async () => {
  const p = page(); await p.pool(); await p.run(700);
  assert.ok(p.up()); assert.deepEqual([p.made, p.reloads, p.panels, p.said], [8, 0, [], []]);
});

test('1393: a worker whose script did not arrive is replaced at once, and the start goes on', opts, async () => {
  const p = page({ answers: (n) => (n === 7 ? 'error' : 'ok') }); await p.pool(); await p.run(5);
  assert.ok(p.up(), 'the engine starts'); assert.deepEqual([p.made, p.reloads, p.engineErrors], [9, 0, 0]);
  assert.match(p.said.join('\n'), /^\[boot\] worker replaced why=error try=1 /); assert.deepEqual(p.shown, [], 'the player is told nothing');
});

test('1393: the same when the replacement fails too, and when the module had been sent already', opts, async () => {
  const p = page({ answers: (n) => (n === 3 || n === 8 || n === 9 ? 'error' : 'ok') }); await p.pool(20); await p.run(12);
  assert.ok(p.up()); assert.equal(p.made, 11); assert.equal(p.reloads, 0);
});

test('1393: a worker that says nothing at all is replaced after a while without any progress', opts, async () => {
  const p = page({ answers: (n) => (n === 5 ? 'silent' : 'ok') }); await p.pool(); await p.run(20);
  assert.equal(p.made, 8, 'not in a hurry'); await p.run(20);
  assert.ok(p.up()); assert.equal(p.made, 9); assert.match(p.said[0]!, /why=silent/); assert.equal(p.reloads, 0);
});

test('1393: when that does not help the page starts again once by itself, then offers the button', opts, async () => {
  const p = page({ answers: (n) => (n >= 7 ? 'silent' : 'ok') }); await p.pool(); await p.run(85);
  assert.equal(p.reloads, 1); assert.equal(p.window.__omwAllowLeave, true, 'no "leave this page?"'); assert.match(p.shown[0]!, /start/i); assert.deepEqual(p.panels, []);
  const l = p.said.at(-1)!; assert.match(l, /^\[boot\] stuck stage=workers act=again secs=\d+ workers=7\/8 /); assert.doesNotMatch(l, /ticket|@|http/);
  await p.run(300); assert.equal(p.reloads, 1, 'asked once');
  const q = page({ answers: (n) => (n >= 7 ? 'silent' : 'ok'), ss: p.ss }); await q.pool(); await q.run(85);
  assert.equal(q.reloads, 0); assert.equal(q.panels.length, 1); assert.match(q.said.at(-1)!, / act=button /);
});

test('1393: every script request fails: again after seconds, not after a minute', opts, async () => {
  const p = page({ answers: () => 'error' }); await p.pool(); await p.run(20);
  assert.equal(p.reloads, 1); assert.match(p.said.at(-1)!, / workers=0\/8 failed=8 /);
});

test('1393: a slow machine that is still working is left alone', opts, async () => {
  const slow = page({ answers: (n) => 25_000 * (n + 1) }); await slow.pool(200_000); await slow.run(210);
  assert.ok(slow.up(), 'one worker every 25 s'); assert.deepEqual([slow.made, slow.reloads], [8, 0]);
  const stalls = page({ answers: () => 90_000 }); await stalls.pool(); await stalls.run(95, 4000);
  assert.deepEqual([stalls.up(), stalls.made, stalls.reloads], [true, 8, 0], 'a page that hardly gets a turn itself does not count the time');
  const line = page({ held: ['ld-paint', 'mw-data'] }); line.window.res = []; for (let mb = 0; mb < 30; mb++) { line.window.detail = mb + ' MB'; await line.run(60); }
  assert.equal(line.reloads, 0, 'a slow download that moves');
});

test('1393: nothing happens while the player is to choose a folder, on a page that already said why, or on a hidden page', opts, async () => {
  const pick = page({ held: ['ld-paint', 'mw-local'] }); pick.window.addRunDependency('mw-local'); await pick.run(1800); assert.deepEqual([pick.reloads, pick.panels], [0, []]);
  const told = page({ answers: () => 'silent' }); told.window.__omwStopped = true; await told.pool(); await told.run(300); assert.deepEqual([told.reloads, told.panels], [0, []]);
  const bg = page({ answers: (n) => (n === 5 ? 'silent' : 'ok') }); await bg.pool(); bg.document.hidden = true; await bg.run(600); assert.equal(bg.reloads, 0);
  bg.document.hidden = false; await bg.run(45); assert.ok(bg.up(), 'and it is put right when they look');
});

test('1393: nor while this game is open in another tab: the page says so and waits (finding 1080)', opts, async () => {
  const p = page({ held: ['ld-paint', 'sp-store'] }), cut = /\/\*SPTAB\*\/([\s\S]*?)\/\*END SPTAB\*\//.exec(readFileSync(indexUrl, 'utf8')); assert.ok(cut);
  p.window.OmwSpSaves = { sourceLabel: () => 'Morrowind' }; p.window.__omwLoading.set = (_n: Any, a: string) => { p.window.detail = a; };
  const wait = new Function('window', 'append', 'setInterval', 'clearInterval', cut[1] + '\nreturn __spTabWait;')(p.window, () => {}, () => 1, () => {});
  p.window.addRunDependency('sp-store'); await p.pool(); await p.run(2); wait.on(); await p.run(1800);
  assert.deepEqual([p.reloads, p.panels], [0, []]);
  wait.off(); await p.run(250); assert.equal(p.reloads, 1, 'the watch goes on once the other tab is closed');
});

test('1393: any other start that stops moving ends in the same way, later', opts, async () => {
  const p = page({ held: ['ld-paint', 'mw-data'] }); p.window.addRunDependency('mw-data'); p.window.__omwBoot.wasmCompiled = 1; await p.pool(); await p.run(200); assert.equal(p.reloads, 0);
  await p.run(60); assert.equal(p.reloads, 1); assert.match(p.said.at(-1)!, / stage=files .* waiting=\S*mw-data/);
});

test('1393: the page names the start conditions before it adds the first, and watches before the engine is asked for', opts, () => {
  const src = readFileSync(indexUrl, 'utf8'), at = (x: string) => { const i = src.indexOf(x); assert.ok(i > 0, x); return i; };
  assert.ok(at('window.__omwBootNames();') < at("addRunDependency('ld-paint')")); assert.ok(at('omwBootWatch(); }') < at('document.body.appendChild(s); }'));
});

test('1393: the live server counts them by closed labels', () => {
  assert.equal(observeClientBootStuck('[boot] stuck stage=workers act=again secs=62 workers=7/8 failed=0'), 'workers');
  assert.equal(observeClientBootStuck('[boot] stuck stage=<b>x act=<i> secs=1'), 'unknown');
  assert.equal(observeClientBootStuck('[boot] worker replaced why=error try=1 workers=7/8'), 'workers');
  assert.equal(observeClientBootStuck('[boot] scriptStart=5'), undefined);
  assert.ok(metrics.clientBootStuck);
});

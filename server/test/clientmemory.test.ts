// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-642: browser tab memory. The page measures the wasm heap (window.__omwMem, the harness's
// read), warns past its tier budget, offers a rejoin when close to running out, turns a failed
// growth into a message instead of a dead tab, and the server counts what the clients said.
// Executes the page's MEMWATCH block against a fake heap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { observeClientMemory } from '../src/net/http';
import { metrics, renderMetrics } from '../src/metrics';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

test('server: the telemetry heapMb is filed by tier; [mem] lines are counted by kind', () => {
  metrics.clientHeap.reset();
  metrics.clientMemoryEvents.reset();
  assert.equal(observeClientMemory('[telemetry] fps=60.0 worstFrameMs=20 pumps=60 frameMs=8 tier=high heapMb=2600 jsMb=40 taps=0'), 'heap');
  assert.equal(observeClientMemory('[telemetry] fps=60.0 tier=<script> heapMb=1536 jsMb=40'), 'heap');
  assert.equal(observeClientMemory('[telemetry] fps=60.0 tier=- heapMb=- jsMb=-'), undefined, 'no heap yet');
  assert.equal(observeClientMemory('[mem] warn heapMb=4200 budgetMb=4096 tier=high puppets=12 growFailed=0'), 'warn');
  assert.equal(observeClientMemory('[mem] critical heapMb=6200 budgetMb=4096 tier=high'), 'critical');
  assert.equal(observeClientMemory('[mem] oom heapMb=2000 peakMb=2000 tier=low abort: OOM'), 'oom');
  assert.equal(observeClientMemory('[mem] something else'), undefined);
  assert.equal(observeClientMemory('chat: [mem] oom'), undefined, 'only a line that starts with it');
  const out = renderMetrics();
  srcMatch(out, /omwmp_client_wasm_heap_mb_bucket\{tier="high",le="3072"\} 1/);
  srcMatch(out, /omwmp_client_wasm_heap_mb_bucket\{tier="high",le="2560"\} 0/);
  srcMatch(out, /omwmp_client_wasm_heap_mb_count\{tier="unknown"\} 1/, 'an unknown tier is one label, not the client\'s text');
  for (const k of ['warn', 'critical', 'oom']) srcMatch(out, new RegExp(`omwmp_client_memory_events_total\\{kind="${k}"\\} 1`));
});

type El = { id: string; className: string; textContent: string; style: Record<string, string>; children: El[];
  setAttribute(k: string, v: string): void; appendChild(c: El): El; addEventListener(e: string, f: () => void): void; click?: () => void; type?: string };
function fakeEl(): El {
  const e: El = { id: '', className: '', textContent: '', style: {}, children: [],
    setAttribute() {}, appendChild(c) { e.children.push(c); return c; },
    addEventListener(ev, f) { if (ev === 'click') e.click = f; } };
  Object.defineProperty(e, 'textContent', { get() { return (e as unknown as { _t: string })._t ?? ''; },
    set(v: string) { (e as unknown as { _t: string })._t = v; e.children = []; } });
  return e;
}

function page(search: string, tier: string, mp = true, used?: { mb: number | null }) {
  const m = /\/\*MEMWATCH\*\/([\s\S]*?)\/\*END MEMWATCH\*\//.exec(html);
  assert.ok(m, 'the MEMWATCH block is in play/index.html');
  let now = 1_000_000;
  const heap = { bytes: 1536 * 1048576 };
  class Memory { buffer = { get byteLength() { return heap.bytes; } }; grow(d: number | bigint) { const old = heap.bytes / 65536; heap.bytes += Number(d) * 65536; return old; } }
  const logs: [string, string | undefined][] = [];
  const body = fakeEl();
  let reloaded = 0;
  const later: (() => void)[] = [], panels: [string, string, boolean, { actionLabel: string }][] = [];
  const win: Record<string, unknown> = {
    __omwTier: { tier }, __omwMPEnabled: mp, Module: { wasmMemory: new Memory(), ...(used ? { _sbrk() {} } : {}) },
    omw: { state: { puppets: JSON.stringify({ 1: {}, 2: {}, 3: {} }) } },
  };
  const ctx = {
    window: win, location: { search, reload: () => { reloaded++; } }, performance: { memory: { usedJSHeapSize: 50 * 1048576 } },
    document: { body, createElement: () => fakeEl() }, setInterval: () => 0, setTimeout: (f: () => void) => later.push(f), fatalOverlay: (...a: unknown[]) => { panels.push(a as (typeof panels)[number]); }, clearTimeout: () => {},
    WebAssembly: { Memory }, Date: { now: () => now }, append: (t: string, c?: string) => logs.push([t, c]),
    ...(used ? { omwUsedHeapTelemetry: () => (used.mb === null ? '' : ' usedMb=' + used.mb) } : {}),
  };
  new Function(...Object.keys(ctx), m[1]!)(...Object.values(ctx));
  const M = win.__omwMem as { sample(): void; report(): Record<string, unknown>; level: string; heapMb: number; budgetMb: number;
    growFailed: number; grows: number; puppets: number; samples: unknown[]; peakMb: number; line(t: string): void; over(why: string): boolean };
  return { M, heap, logs, later, panels, note: () => body.children[0], advance: (ms: number) => { now += ms; }, mem: win.Module as { wasmMemory: Memory }, reloaded: () => reloaded };
}

test('page: heap measured; past the tier budget a note and one [mem] warn; past 1.5x a rejoin offer', opts, () => {
  const p = page('', 'high');
  p.M.sample();
  assert.equal(p.M.heapMb, 1536); assert.equal(p.M.budgetMb, 4096); assert.equal(p.M.level, 'ok'); assert.equal(p.M.puppets, 3);
  assert.equal(p.logs.length, 0);
  p.heap.bytes = 4200 * 1048576; p.M.sample();
  assert.equal(p.M.level, 'warn');
  srcMatch(p.logs[0]![0], /^\[mem\] warn heapMb=4200 budgetMb=4096 tier=high jsMb=50 puppets=3 growFailed=0/);
  srcMatch(p.note()!.textContent, /using a lot of memory \(4\.1 GB\)/);
  p.M.sample();
  assert.equal(p.logs.length, 1, 'said once');
  p.heap.bytes = 6200 * 1048576; p.M.sample();
  assert.equal(p.M.level, 'critical');
  assert.deepEqual([p.logs[1]![0].slice(0, 14), p.logs[1]![1]], ['[mem] critical', 'err'], 'critical ships as an error line');
  const n = p.note()!;
  srcMatch(n.textContent, /close to running out of memory .*Rejoin at a safe moment/);
  assert.equal(n.children.length, 1, 'the note carries the rejoin button');
  assert.equal(n.children[0]!.textContent, 'Rejoin now');
  n.children[0]!.click!();
  assert.equal(p.reloaded(), 1, 'the button rejoins (a reload resumes in place)');
  assert.equal(p.M.peakMb, 6200);
});

test('page: ?memcap makes growth fail like a full machine; ?membudget overrides the tier', opts, () => {
  const p = page('?memcap=2000&membudget=1800', 'low');
  p.M.sample();
  assert.equal(p.M.budgetMb, 1800);
  assert.equal(p.mem.wasmMemory.grow(BigInt(4096)), 1536 * 16, 'a growth inside the cap goes through (BigInt delta, as memory64)');
  assert.equal(p.M.grows, 1);
  assert.throws(() => p.mem.wasmMemory.grow(8192), /Maximum memory size exceeded \(memcap 2000 MB\)/);
  assert.equal(p.M.growFailed, 1);
  srcMatch(p.logs.find(([t]) => t.startsWith('[mem] oom'))![0], /growth refused at 2304 MB \(memcap test hook\)/);
  p.M.sample();
  assert.equal(p.M.level, 'critical', 'a failed growth is critical whatever the size');
});

test('page: one sample a minute, and the last hour\'s trend', opts, () => {
  const p = page('', 'mid');
  for (let i = 0; i < 70; i++) { p.heap.bytes = (2000 + i * 2) * 1048576; p.M.sample(); p.advance(60_000); }
  const r = p.M.report();
  assert.equal(r.samples, 70);
  assert.equal(r.tier, 'mid');
  assert.equal(r.slopeLastHourMbPerHour, 120, '2 MB a minute is 120 MB an hour');
  assert.equal(page('', 'mid').M.report().slopeLastHourMbPerHour, null, 'no trend from nothing');
});

test('page: an out-of-memory abort says so and offers a rejoin; other aborts unchanged', opts, () => {
  const at = html.indexOf('onAbort: function(w){');
  assert.ok(at > 0);
  const fn = html.slice(at, html.indexOf('setStatus:', at));
  srcMatch(fn, /__omwMem\.over\(String\(w \|\| ''\)\)\) return;/);
  srcMatch(fn, /'The game hit a fatal error'/);
  for (const [mp, label] of [[true, 'Rejoin'], [false, 'Reload']] as const) {
    const p = page('', 'low', mp);
    p.M.sample();
    assert.equal(p.M.over('Aborted(native code called abort())'), false, 'not the memory');
    assert.equal(p.M.over('memory access out of bounds'), false, 'a trap of its own kind');
    assert.equal(p.panels.length, 0);
    assert.equal(p.M.over('Aborted(OOM)'), true);
    assert.equal(p.panels[0]![0], 'The game ran out of memory');
    srcMatch(p.panels[0]![1], /it was using 1\.5 GB/);
    assert.equal(p.panels[0]![3].actionLabel, label);
    srcMatch(p.logs.at(-1)![0], /^\[mem\] oom heapMb=1536 peakMb=1536 tier=low abort: Aborted\(OOM\)/);
  }
});

// Finding 2084: the use alone had put the page at "critical" (a log line), and the refusal that followed was no change of level.
test('finding 2084: a refused growth is said also when the page was at critical for its use before', opts, () => {
  const used = { mb: 1700 }, p = page('?memcap=2000', 'low', true, used);
  p.M.sample();
  assert.equal(p.M.level, 'critical'); assert.equal(p.note(), undefined, 'use alone is a log line');
  assert.throws(() => p.mem.wasmMemory.grow(8192));
  p.M.sample();
  srcMatch(p.note()!.textContent, /close to running out of memory/);
  assert.equal(p.note()!.children.length, 1, 'with its button');
  p.note()!.style.display = 'none';
  p.M.sample();
  assert.equal(p.note()!.style.display, 'none', 'once');
});

// Finding 2085: the threads that load places ask for memory themselves; the page's own watch does not see their refusal.
test('finding 2085: bad_alloc from the engine counts as a refused growth, and the crash after it is called what it is', opts, () => {
  const p = page('', 'low', true, { mb: 900 });
  p.M.sample();
  p.M.line('[12:00:00.000 E] Error loading cell: something else');
  p.M.line(undefined as unknown as string);
  assert.equal(p.M.growFailed, 0);
  for (let i = 0; i < 3; i++) p.M.line('[12:00:01.000 E] Error in frame: std::bad_alloc');
  assert.equal(p.M.growFailed, 1);
  assert.equal(p.logs.filter(([t]) => t.startsWith('[mem] oom')).length, 1, 'one line, not one a frame');
  p.M.sample();
  srcMatch(p.note()!.textContent, /close to running out of memory/);
  assert.equal(p.M.over('memory access out of bounds'), true);
  assert.equal(p.panels[0]![0], 'The game ran out of memory');
  const trap = html.slice(html.indexOf('if (!window.__omwPumpTrap){'), html.indexOf("fatalOverlay('The game engine crashed'"));
  srcMatch(trap, /__omwMem\.over\(/, 'the frame that threw asks first');
  assert.equal(html.match(/omwMissing\.line\(t\); window\.__omwMem\.line\(t\);/g)?.length, 2, 'both of the engine\'s outputs');
});

test('finding 2086: "Reload now" saves a single-player game first; online it only rejoins', opts, () => {
  for (const [mp, answer, wait] of [[false, 1, true], [false, 0, false], [true, 1, false]] as const) {
    const p = page('?memcap=2000', 'low', mp, { mb: 900 }), mod = p.mem as unknown as Record<string, unknown>;
    let asked = 0;
    mod.__omwRuntimeUp = true; mod._omw_rescue_save = () => { asked++; return answer; };
    p.M.sample();
    assert.throws(() => p.mem.wasmMemory.grow(8192));
    p.M.sample();
    p.later.length = 0;
    p.note()!.children[0]!.click!();
    assert.equal(asked, mp ? 0 : 1);
    assert.equal(p.reloaded(), wait ? 0 : 1);
    if (wait) { p.later[0]!(); assert.equal(p.reloaded(), 1); }
  }
});

// OT3-1655: the old judgement read heapMb, the fixed 1.5 GiB reservation, so a low-tier tab holding
// 1.3 GB never warned. With the allocator export it judges usedMb + jsMb against per-tier budgets,
// as [mem] lines only: no note on screen unless a growth failed (clean HUD).
test('page: usedMb + jsMb is judged against the tier budget; usage alone puts nothing on screen', opts, () => {
  const used = { mb: 500 };
  const p = page('', 'low', true, used);
  p.M.sample();
  assert.equal(p.M.heapMb, 1536);
  assert.equal(p.M.budgetMb, 1100);
  assert.equal(p.M.level, 'ok', '500 + 50 is inside the low budget');
  used.mb = 1250; p.M.sample();
  assert.equal(p.M.level, 'warn', 'heapMb is still 1536 (under the old 2048) but 1250 + 50 is over 1100');
  srcMatch(p.logs[0]![0], /^\[mem\] warn heapMb=1536 usedMb=1250 judgedMb=1300 budgetMb=1100 tier=low jsMb=50/);
  assert.equal(p.note(), undefined, 'no note for usage');
  used.mb = 1700; p.M.sample();
  assert.equal(p.M.level, 'critical');
  assert.equal(p.note(), undefined, 'still no note');
  assert.equal(p.M.report().judgedMb, 1750);
  const q = page('', 'high', true, { mb: 900 });
  q.M.sample();
  assert.equal(q.M.budgetMb, 2200); assert.equal(q.M.level, 'ok');
});

test('page: with the allocator export a failed growth still shows the rejoin note', opts, () => {
  const p = page('?memcap=2000', 'low', true, { mb: 600 });
  p.M.sample();
  assert.throws(() => p.mem.wasmMemory.grow(8192));
  p.M.sample();
  assert.equal(p.M.level, 'critical');
  srcMatch(p.note()!.textContent, /close to running out of memory/);
});

// OT3-1831 (finding 424): 133 of 133 live sessions with a [mem] line had only a false "critical": the
// used count had gone below zero. No reading falls back to the wasm memory's size, still as log lines.
test('finding 424: with no used reading the watch judges the heap size, and puts nothing on screen', opts, () => {
  const used: { mb: number | null } = { mb: null };
  const p = page('', 'high', true, used);
  p.M.sample();
  assert.equal(p.M.level, 'ok', '1536 of 4096 is not critical');
  assert.equal(p.logs.length, 0);
  p.heap.bytes = 4200 * 1048576; p.M.sample();
  assert.equal(p.M.level, 'warn', 'a heap that grew past the budget is still said');
  srcMatch(p.logs[0]![0], /^\[mem\] warn heapMb=4200 budgetMb=4096 tier=high/);
  assert.equal(p.note(), undefined, 'no note for usage');
});

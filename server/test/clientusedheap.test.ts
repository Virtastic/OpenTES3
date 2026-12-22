// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1547: heapMb is the wasm memory's size (pinned at the 1.5 GiB initial memory), so the page also
// sends usedMb, the bytes below the allocator's break (sbrk(0), exported by link-openmw.sh): touched
// pages never go back to the browser. The server files usedMb by tier; heapMb stays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { observeClientMemory } from '../src/net/http';
import { metrics, renderMetrics } from '../src/metrics';

const pageUrl = new URL('../../play/index.html', import.meta.url);
const linkUrl = new URL('../../wasm-build/link-openmw.sh', import.meta.url);
const page = existsSync(pageUrl) ? readFileSync(pageUrl, 'utf8') : '';
const link = existsSync(linkUrl) ? readFileSync(linkUrl, 'utf8') : '';
const pageOpts = page ? {} : { skip: 'play/ is not part of the server image' };
const linkOpts = link ? {} : { skip: 'wasm-build/ is not part of the server image' };

function helper(): (mod: unknown) => string {
  const m = /\n function omwUsedHeapTelemetry\(mod\)\{[\s\S]*?\n \}\n/.exec(page);
  assert.ok(m, 'omwUsedHeapTelemetry is defined');
  return new Function(m![0] + '; return omwUsedHeapTelemetry;')() as (mod: unknown) => string;
}

test('page: the telemetry line keeps heapMb and adds usedMb', pageOpts, () => {
  const line = /var line = '\[telemetry\] [\s\S]*?\n\s*\+ omwUsedHeapTelemetry\(window\.Module\)/.exec(page);
  assert.ok(line, 'the telemetry line appends omwUsedHeapTelemetry(window.Module)');
  srcMatch(line![0], /' heapMb=' \+ heapMb/);
});

// The allocator's break: sbrk(0). i64 on wasm64, so the raw export takes and returns BigInt.
function fakeMod(brk: number, bigint: boolean, heap = 1536 * 1048576) {
  return {
    __omwRuntimeUp: true,
    wasmMemory: { buffer: { byteLength: heap } },
    _sbrk: (d: unknown) => {
      if (bigint && typeof d !== 'bigint') throw new TypeError('Cannot convert 0 to a BigInt');
      assert.equal(Number(d), 0, 'only ever asks, never moves the break');
      return bigint ? BigInt(brk) : brk;
    },
    // OT3-1819: all 133 live "[mem] critical" lines of 2026-12-13..22 were mimalloc's committed counter,
    // which emscripten's no-op decommit only ever lowers, wrapped below zero.
    _malloc: () => (bigint ? BigInt(1024) : 1024),
    _mi_process_info: () => { throw new Error('the drifting counter is not read'); },
  };
}

test('page: usedMb is the allocator break (sbrk), Number or BigInt, never the wrapped commit counter', pageOpts, () => {
  assert.equal(helper()(fakeMod(700 * 1048576, false)), ' usedMb=700');
  assert.equal(helper()(fakeMod(300 * 1048576, true)), ' usedMb=300');
  assert.equal(helper()(fakeMod(1700 * 1048576, true, 1536 * 1048576)), '', 'a break past the memory is no reading');
  assert.equal(helper()(fakeMod(-1, true)), '', 'sbrk failed');
  assert.equal(helper()({ wasmMemory: { buffer: { byteLength: 8 } }, _malloc: () => 8 }), '', 'older engine: nothing');
  assert.equal(helper()(undefined), '');
});

// OT3-1063 finding 455: the memory watch samples every 5 s from page load. On a first visit the game data
// is still downloading then: the wasm exports exist, but initRuntime has not run (the run dependencies
// hold it), and a call into the uninitialised allocator never returned. The tab froze for good.
test('page: the engine is never called before the runtime is up (a first visit froze for good)', pageOpts, () => {
  let calls = 0;
  const mod: Record<string, unknown> = { ...fakeMod(700 * 1048576, false) };
  const { _sbrk: sbrk, _malloc: malloc } = mod as { _sbrk: (d: unknown) => unknown; _malloc: () => unknown };
  mod._sbrk = (d: unknown) => { calls++; return sbrk(d); };
  mod._malloc = () => { calls++; return malloc(); };
  delete mod.__omwRuntimeUp; // exports assigned, main not started
  const read = helper();
  assert.equal(read(mod), '', 'nothing to report yet');
  assert.equal(calls, 0, 'no call into the engine while the run dependencies hold it');
  mod.__omwRuntimeUp = true;
  assert.equal(read(mod), ' usedMb=700', 'reported once the runtime is up');
});

test('page: onRuntimeInitialized marks the runtime up before anything else in it', pageOpts, () => {
  srcMatch(page, /onRuntimeInitialized: function\(\)\{\s*(?:\/\/[^\n]*\n\s*)*Module\.__omwRuntimeUp = true;/);
});

test('finding 424: the server files no impossible used-memory value (a page from before the fix)', () => {
  metrics.clientHeapUsed.reset();
  assert.equal(observeClientMemory('[telemetry] fps=60.0 tier=high heapMb=1536 jsMb=40 usedMb=17592186044376 peakUsedMb=17592186044376'), 'heap');
  assert.equal(observeClientMemory('[telemetry] fps=60.0 tier=high heapMb=1536 jsMb=40 peakUsedMb=676'), 'heap');
  srcNoMatch(renderMetrics(), /client_wasm_used_mb_count\{tier="high"\}/);
});

test('link: sbrk is exported (and the drifting mi_process_info is not); the ceiling comment says 16 GiB', linkOpts, () => {
  srcMatch(link, /-sEXPORTED_FUNCTIONS=\[[^\]]*'_sbrk'/);
  srcNoMatch(link, /-sEXPORTED_FUNCTIONS=\[[^\]]*'_mi_process_info'/);
  srcNoMatch(link, /8GB on wasm64 is a deliberate first step/);
  srcMatch(link, /MAX_MEMORY="\$\{OMW_MAX_MEMORY:-17179869184\}"/);
});

test('server: usedMb is filed by tier beside heapMb; absent on older engines', () => {
  metrics.clientHeap.reset();
  metrics.clientHeapUsed.reset();
  assert.equal(observeClientMemory('[telemetry] fps=60.0 tier=high heapMb=1536 jsMb=40 taps=0 usedMb=900'), 'heap');
  assert.equal(observeClientMemory('[telemetry] fps=60.0 tier=low heapMb=1536 jsMb=40 taps=0'), 'heap');
  const out = renderMetrics();
  srcMatch(out, /client_wasm_used_mb_bucket\{tier="high",le="1024"\} 1/);
  srcMatch(out, /client_wasm_used_mb_bucket\{tier="high",le="768"\} 0/);
  srcNoMatch(out, /client_wasm_used_mb_count\{tier="low"\}/);
  srcMatch(out, /client_wasm_heap_mb_count\{tier="low"\} 1/);
});

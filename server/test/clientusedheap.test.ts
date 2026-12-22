// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1547: heapMb is the wasm memory's size (pinned at the 1.5 GiB initial memory), so the page also
// sends usedMb/peakUsedMb, mimalloc's committed bytes now and at peak (mi_process_info, exported by
// link-openmw.sh). The server files usedMb by tier; heapMb stays.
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
  const m = /var omwMiBuf = 0;\n function omwUsedHeapTelemetry\(mod\)\{[\s\S]*?\n \}\n/.exec(page);
  assert.ok(m, 'omwUsedHeapTelemetry is defined');
  return new Function(m![0] + '; return omwUsedHeapTelemetry;')() as (mod: unknown) => string;
}

test('page: the telemetry line keeps heapMb and adds usedMb/peakUsedMb', pageOpts, () => {
  const line = /var line = '\[telemetry\] [\s\S]*?\n\s*\+ omwUsedHeapTelemetry\(window\.Module\)/.exec(page);
  assert.ok(line, 'the telemetry line appends omwUsedHeapTelemetry(window.Module)');
  srcMatch(line![0], /' heapMb=' \+ heapMb/);
});

function fakeMod(cur: number, peak: number, bigint: boolean) {
  const buf = new ArrayBuffer(4096);
  return {
    __omwRuntimeUp: true,
    wasmMemory: { buffer: buf },
    _malloc: () => (bigint ? BigInt(1024) : 1024),
    _mi_process_info: (...a: unknown[]) => {
      if (bigint && typeof a[0] !== 'bigint') throw new TypeError('Cannot convert 1024 to a BigInt');
      const dv = new DataView(buf);
      dv.setBigInt64(Number(a[5]), BigInt(cur), true);
      dv.setBigInt64(Number(a[6]), BigInt(peak), true);
    },
  };
}

test('page: usedMb/peakUsedMb come from mi_process_info, Number or BigInt pointers', pageOpts, () => {
  assert.equal(helper()(fakeMod(700 * 1048576, 900 * 1048576, false)), ' usedMb=700 peakUsedMb=900');
  assert.equal(helper()(fakeMod(300 * 1048576, 512 * 1048576, true)), ' usedMb=300 peakUsedMb=512');
  assert.equal(helper()({ wasmMemory: { buffer: new ArrayBuffer(8) }, _malloc: () => 8 }), '', 'older engine: nothing');
  assert.equal(helper()(undefined), '');
});

// OT3-1063 finding 455: the memory watch samples every 5 s from page load. On a first visit the game data
// is still downloading then: the wasm exports exist, but initRuntime has not run (the run dependencies
// hold it), and a _malloc into an uninitialised mimalloc never returns. The tab froze for good.
test('page: the allocator is never called before the runtime is up (a first visit froze for good)', pageOpts, () => {
  let calls = 0;
  const mod: Record<string, unknown> = { ...fakeMod(700 * 1048576, 900 * 1048576, false) };
  const { _malloc: malloc, _mi_process_info: info } = mod as { _malloc: () => number; _mi_process_info: (...a: unknown[]) => void };
  mod._malloc = () => { calls++; return malloc(); };
  mod._mi_process_info = (...a: unknown[]) => { calls++; info(...a); };
  delete mod.__omwRuntimeUp; // exports assigned, main not started
  const read = helper();
  assert.equal(read(mod), '', 'nothing to report yet');
  assert.equal(calls, 0, 'no call into the engine while the run dependencies hold it');
  mod.__omwRuntimeUp = true;
  assert.equal(read(mod), ' usedMb=700 peakUsedMb=900', 'reported once the runtime is up');
});

test('page: onRuntimeInitialized marks the runtime up before anything else in it', pageOpts, () => {
  srcMatch(page, /onRuntimeInitialized: function\(\)\{\s*(?:\/\/[^\n]*\n\s*)*Module\.__omwRuntimeUp = true;/);
});

// OT3-1831 (finding 424): on the web mimalloc's committed count drifts below zero; read unsigned it was
// 17592186044376 MB, on 11025 of 11664 live telemetry lines.
test('finding 424: a committed count below zero is no reading, not 16 exabytes', pageOpts, () => {
  assert.equal(helper()(fakeMod(-40 * 1048576, 676 * 1048576, false)), ' peakUsedMb=676');
  assert.equal(helper()(fakeMod(-40 * 1048576, 676 * 1048576, true)), ' peakUsedMb=676');
  assert.equal(helper()(fakeMod(-40 * 1048576, -1, false)), '');
  assert.equal(helper()(fakeMod(0, 0, false)), '');
});

test('finding 424: the server files no impossible used-memory value (a page from before the fix)', () => {
  metrics.clientHeapUsed.reset();
  assert.equal(observeClientMemory('[telemetry] fps=60.0 tier=high heapMb=1536 jsMb=40 usedMb=17592186044376 peakUsedMb=17592186044376'), 'heap');
  assert.equal(observeClientMemory('[telemetry] fps=60.0 tier=high heapMb=1536 jsMb=40 peakUsedMb=676'), 'heap');
  srcNoMatch(renderMetrics(), /client_wasm_used_mb_count\{tier="high"\}/);
});

test('link: mi_process_info is exported and the ceiling comment says 16 GiB', linkOpts, () => {
  srcMatch(link, /-sEXPORTED_FUNCTIONS=\[[^\]]*'_mi_process_info'/);
  srcNoMatch(link, /8GB on wasm64 is a deliberate first step/);
  srcMatch(link, /MAX_MEMORY="\$\{OMW_MAX_MEMORY:-17179869184\}"/);
});

test('server: usedMb is filed by tier beside heapMb; absent on older engines', () => {
  metrics.clientHeap.reset();
  metrics.clientHeapUsed.reset();
  assert.equal(observeClientMemory('[telemetry] fps=60.0 tier=high heapMb=1536 jsMb=40 taps=0 usedMb=900 peakUsedMb=1100'), 'heap');
  assert.equal(observeClientMemory('[telemetry] fps=60.0 tier=low heapMb=1536 jsMb=40 taps=0'), 'heap');
  const out = renderMetrics();
  srcMatch(out, /client_wasm_used_mb_bucket\{tier="high",le="1024"\} 1/);
  srcMatch(out, /client_wasm_used_mb_bucket\{tier="high",le="768"\} 0/);
  srcNoMatch(out, /client_wasm_used_mb_count\{tier="low"\}/);
  srcMatch(out, /client_wasm_heap_mb_count\{tier="low"\} 1/);
});

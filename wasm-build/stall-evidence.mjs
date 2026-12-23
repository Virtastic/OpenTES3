// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHAT A STUCK PAGE WAS DOING. The harness killed a tab whose main thread had not answered for the whole wait and
// said only that; two stops of 50 s and 42 s in the quest matrix (b2_ahemmusasafe, 2026-12-23) left nothing to tell a
// file read from an endless loop from a stuck GPU process. Asked in this order, none of it before the page is stuck:
//   1. the kernel: which threads of this Chrome work and which sleep, over one second (gpu-memory.mjs);
//   2. Runtime.terminateExecution, served off the main thread: it ends the script that holds it. A page that answers
//      after that was in a script; one that still does not is inside a browser call (a synchronous request, the GPU);
//   3. then the page itself: the file read it was in, its last long reads, the last frame, the heap.
import { chromeCpuSnapshot, cpuUsage } from './gpu-memory.mjs';

/** Runs in the page once its script was ended. */
export const PAGE_EXPR = `(function(){ var o = {}, w = window;
  var put = function(k, f){ try { o[k] = f(); } catch (e) { o[k] = 'error: ' + e; } };
  put('sfs', function(){ var s = w.StreamFS && w.StreamFS.stats(); return s && { reading: s.reading || null, misses: s.misses, stallMs: Math.round(s.stallMs), slow: s.slow, unacked: s.unacked, stopped: s.stopped, workerErr: s.workerErr, opfsSlow: s.opfsSlow, cacheSlow: s.cacheSlow }; });
  put('waiting', function(){ return w.StreamFS && w.StreamFS.waiting(); });
  put('longReads', function(){ return w.StreamFS && w.StreamFS.missLog(0).filter(function(m){ return m[1] > 300; }).slice(-8); });
  put('fps', function(){ return w.__fps; });
  put('cell', function(){ return w.omw && w.omw.state && w.omw.state.cell; });
  put('pose', function(){ return w.omw && w.omw.state && w.omw.state.pose; });
  put('heapMB', function(){ return Math.round(w.Module.HEAPU8.length / 1048576); });
  put('jsMB', function(){ return Math.round(performance.memory.usedJSHeapSize / 1048576); });
  return JSON.stringify(o); })()`;

export function cpuLine(u) {
  if (!u || u.error) return `threads: ${u?.error ?? 'unknown'}`;
  const busy = u.threads.filter((t) => t.cores >= 0.05).map((t) => `${t.type}/${t.comm} ${t.cores.toFixed(2)}`);
  const gpu = Object.entries(u.gpuBusy ?? {}).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${Math.round(v * 100)}%`);
  return `threads over 1 s (cores): ${busy.join(', ') || 'all asleep'}${gpu.length ? `; GPU: ${gpu.join(', ')}` : ''}`;
}

/** Resolves the report's text and never throws. `send(method, params)`: a CDP call on this page. */
export async function stallEvidence({ chromePid, send, answerMs = 5_000, sampleMs = 1_000, snapshot = chromeCpuSnapshot }) {
  const nap = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const lines = [];
  try {
    const a = snapshot(chromePid);
    await nap(sampleMs);
    lines.push(cpuLine(cpuUsage(a, snapshot(chromePid))));
  } catch (e) { lines.push(`threads: ${e?.message ?? e}`); }
  try {
    Promise.resolve(send('Runtime.terminateExecution', {})).catch(() => {});
    const said = await Promise.race([
      Promise.resolve(send('Runtime.evaluate', { expression: PAGE_EXPR, returnByValue: true })).catch((e) => ({ failed: e?.message ?? String(e) })),
      nap(answerMs),
    ]);
    if (said === undefined) lines.push(`the page did not answer for ${answerMs} ms after its script was ended either: it is inside a browser call, not in a script`);
    else if (said.failed) lines.push(`the page could not be asked: ${said.failed}`);
    else lines.push(`its script was ended and it answered: ${said.result?.value ?? JSON.stringify(said).slice(0, 400)}`);
  } catch (e) { lines.push(`the page could not be asked: ${e?.message ?? e}`); }
  return lines.join('\n');
}

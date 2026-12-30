// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHAT A STUCK PAGE WAS DOING. The harness killed a tab whose main thread had not answered for the whole wait and
// said only that; two stops of 50 s and 42 s in the quest matrix (b2_ahemmusasafe, 2026-12-23) left nothing to tell a
// file read from an endless loop from a stuck GPU process. Asked in this order, none of it before the page is stuck:
//   1. what needs no answer from the page (stallLook), all at the same time, 12 s at most:
//      - the kernel: which threads of this Chrome work and which sleep, over one second (gpu-memory.mjs), and the memory;
//      - the script it is in: V8 starts its profiler for a trace by an interrupt, so a loop is sampled where it stands (a
//        debugger or Profiler.start would wait for the page). Every thread that runs script is in it, the workers too.
//        No sample of the main thread: it runs no script, it is inside a browser call. The GPU process's tasks beside it;
//      - the worker that reads the files, asked on its own thread: its open requests, what it still has to store;
//   2. Runtime.terminateExecution, served off the main thread: it ends the script that holds it. A page that answers
//      after that was in a script; one that still does not is inside a browser call (a synchronous request, the GPU);
//   3. then the page itself: the file read it was in, its last long reads, the last frame, the heap.
import { readFileSync } from 'node:fs';
import { chromeCpuSnapshot, cpuUsage, rssOf } from './gpu-memory.mjs';
import { loadSymbols, traceThreads, wasmIndexOf } from './frame-profile.mjs';

const nap = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** `p`, or undefined after `ms`; an error is { failed }. */
const within = (p, ms) => Promise.race([Promise.resolve(p).catch((e) => ({ failed: e?.message ?? String(e) })), nap(ms)]);

/** Runs in every worker made from a blob: null in one that is not streamfs.js's file worker. */
export const WORKER_EXPR = `(function(){ if (typeof pfFlight === 'undefined' || typeof ctrl === 'undefined' || !ctrl) return null; var o = {};
  var put = function(k, f){ try { o[k] = f(); } catch (e) { /* another version */ } };
  put('gameReads', function(){ return fg; });
  put('lastReadMs', function(){ return lastFg ? Date.now() - lastFg : null; });
  put('asked', function(){ return [ctrl[5], ctrl[0], ctrl[6]]; }); // the last read taken up, done, given up by the page
  put('ticks', function(){ return ctrl[7]; });
  put('failedTries', function(){ return ctrl[4]; });
  put('fetches', function(){ return Array.from(pfFlight.keys()).slice(0, 6).map(function(k){ return decodeURIComponent(k).split('/').slice(-2).join('/'); }); });
  put('nFetches', function(){ return pfFlight.size; });
  put('nearFetches', function(){ return nearLive.size; });
  put('toStore', function(){ return dueCount; });
  put('openFiles', function(){ return opfsFiles.size; });
  return JSON.stringify(o); })()`;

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

/** The memory of the page and of the GPU process, and whether the page's main thread runs (R), sleeps (S) or waits for the disk (D). */
export function memoryLine(snap, read = (pid) => readFileSync(`/proc/${pid}/status`, 'utf8')) {
  const said = [];
  for (const p of snap?.procs ?? []) if (p.type === 'renderer' || p.type === 'gpu-process') {
    try { const t = read(p.pid); said.push(`${p.type} ${Math.round((rssOf(t) ?? 0) / 1048576)} MB ${/^State:\s*(\S)/m.exec(t)?.[1] ?? '?'}`); } catch { /* gone */ }
  }
  return `memory: ${said.join(', ') || 'unknown'}`;
}

/** The trace's CPU profiles (ProfileChunk), one line a thread that ran script: how often its heaviest stacks were seen, innermost first. */
export function stackLines(events, symbols = null, { stacks = 2, depth = 14 } = {}) {
  const threads = new Map(), profiles = new Map();
  for (const e of events ?? []) if (e.ph === 'M' && e.name === 'thread_name') threads.set(`${e.pid}:${e.tid}`, e.args?.name ?? '');
  for (const e of events ?? []) {
    if (e.name !== 'Profile' && e.name !== 'ProfileChunk') continue;
    const key = `${e.pid}:${e.id ?? e.id2?.local ?? e.id2?.global}`, p = profiles.get(key) ?? { nodes: new Map(), seen: new Map(), n: 0, tid: null, pid: e.pid };
    profiles.set(key, p);
    if (e.name === 'Profile') p.tid = e.tid; // a chunk is written by the profiler's own thread
    const c = e.args?.data?.cpuProfile;
    for (const n of c?.nodes ?? []) p.nodes.set(n.id, n);
    for (const s of c?.samples ?? []) { p.n++; p.seen.set(s, (p.seen.get(s) ?? 0) + 1); }
  }
  const nameOf = (cf) => { const i = wasmIndexOf(cf?.functionName); return String((i !== null && symbols?.get(i)) || cf?.functionName || '(anonymous)').slice(0, 90); };
  const out = [];
  for (const p of profiles.values()) {
    const by = new Map();
    for (const [id, k] of p.seen) {
      const names = [];
      for (let n = p.nodes.get(id); n && names.length < depth; n = p.nodes.get(n.parent)) if (nameOf(n.callFrame) !== '(root)') names.push(nameOf(n.callFrame));
      const stack = names.join(' < ') || '(unknown)';
      by.set(stack, (by.get(stack) ?? 0) + k);
    }
    const top = [...by].sort((a, b) => b[1] - a[1]);
    if (!p.n || /^\((idle|program|unknown)\)$/.test(top[0][0]) && top[0][1] > 0.95 * p.n) continue;
    out.push({ main: threads.get(`${p.pid}:${p.tid}`) === 'CrRendererMain', named: threads.has(`${p.pid}:${p.tid}`), n: p.n,
      text: `${threads.get(`${p.pid}:${p.tid}`) || 'a thread'}: ${top.slice(0, stacks).map(([s, k]) => `${Math.round(100 * k / p.n)}% ${s}`).join('  |  ')}` });
  }
  out.sort((a, b) => b.main - a.main || b.n - a.n);
  return [...out.some((x) => x.main || !x.named) ? [] : ['CrRendererMain: no script was seen running: inside a browser call, or asleep'], ...out.slice(0, 4).map((x) => x.text)];
}

const LOOK_CATEGORIES = ['toplevel', 'gpu', 'gpu.dawn', 'gpu.service', 'devtools.timeline', 'v8', 'disabled-by-default-v8.cpu_profiler'];
let names; // the engine's function names: some megabytes, read once and not at every look
/** A trace of all of this Chrome for `ms`; an array of lines. One that is running already (a measuring scenario's) is left alone. */
async function traceLines(browser, ms, endMs, symbols, startMs) {
  const events = [];
  let over;
  const done = new Promise((r) => { over = r; }), off = [browser.on('Tracing.dataCollected', (p) => { for (const e of p.value ?? []) events.push(e); }), browser.on('Tracing.tracingComplete', () => over(true))];
  try {
    const start = browser.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordUntilFull', includedCategories: LOOK_CATEGORIES } });
    const began = await within(start, startMs);
    // Begun after all, later: ended then, or the profiler would run on. Not waited for.
    if (!began) Promise.resolve(start).then(() => browser.send('Tracing.end', {})).catch(() => {});
    if (!began || began.failed) return [`stacks: no trace (${began?.failed ?? 'no answer from the browser'})`];
    await nap(ms);
    const by = Date.now() + endMs, ended = await within(browser.send('Tracing.end', {}), endMs);
    if (ended?.failed) return [`stacks: the trace did not end (${ended.failed})`];
    const whole = await within(done, Math.max(1, by - Date.now()));
    const gpu = traceThreads(events, { top: 3, minBusyMs: ms / 10 }).threads.filter((t) => /gpu/i.test(t.process)).slice(0, 2)
      .map((t) => `${t.thread} busy ${Math.round(t.busyMs)} of ${ms} ms: ${t.topSelf.map((s) => `${s.name} ${Math.round(s.ms)}`).join(', ')}`);
    return [...(whole ? [] : ['stacks: the trace was not handed over whole']), ...stackLines(events, symbols), ...gpu];
  } finally { for (const f of off) try { f(); } catch { /* gone */ } }
}

/** What the file worker says, asked on its own thread: it answers while the page stands still. */
async function workerLine(browser, ms) {
  const all = await within(browser.send('Target.getTargets', {}), ms);
  if (!all || all.failed) return `file worker: ${all?.failed ?? 'the browser did not answer'}`;
  const asked = (all.targetInfos ?? []).filter((t) => t.type === 'worker' && /^blob:/.test(t.url ?? '')).slice(0, 8);
  const said = await Promise.all(asked.map(async (t) => {
    const s = await within(browser.send('Target.attachToTarget', { targetId: t.targetId, flatten: true }), ms);
    if (!s?.sessionId) return undefined;
    const r = await within(browser.send('Runtime.evaluate', { expression: WORKER_EXPR, returnByValue: true }, s.sessionId), ms);
    Promise.resolve(browser.send('Target.detachFromTarget', { sessionId: s.sessionId })).catch(() => {});
    return !r || r.failed ? undefined : r.result?.value ?? null;
  }));
  const mute = said.filter((x) => x === undefined).length;
  return `file worker: ${said.find((x) => typeof x === 'string') ?? (mute ? `${mute} of ${asked.length} page workers did not answer for ${ms} ms: stopped, or waiting for the disk` : `not found among ${asked.length} page workers`)}`;
}

/** What can be told without the page: it is not touched. An array of lines, never throws, 12 s at most.
 *  `browser`: { send(method, params, sessionId), on(event, fn) -> off } on the browser itself; without it only the kernel is asked. */
export async function stallLook({ chromePid, browser = null, sampleMs = 1_000, traceMs = 1_500, startMs = 3_000, traceEndMs = 7_000, workerMs = 1_500, snapshot = chromeCpuSnapshot, symbols = undefined, status = undefined }) {
  const kernel = (async () => {
    try {
      const a = snapshot(chromePid);
      await nap(sampleMs);
      const b = snapshot(chromePid);
      return [cpuLine(cpuUsage(a, b)), ...(b?.procs ? [memoryLine(b, status)] : [])];
    } catch (e) { return [`threads: ${e?.message ?? e}`]; }
  })();
  const ask = async (f) => { try { return await f(); } catch (e) { return `not asked: ${e?.message ?? e}`; } };
  const [k, t, w] = await Promise.all([kernel,
    browser ? ask(() => traceLines(browser, traceMs, traceEndMs, symbols === undefined ? names ??= loadSymbols() : symbols, startMs)) : [], browser ? ask(() => workerLine(browser, workerMs)) : []]);
  return [k, t, w].flat();
}

/** Resolves the report's text and never throws. `send(method, params)`: a CDP call on this page. Ends the page's script. */
export async function stallEvidence({ send, answerMs = 5_000, ...look }) {
  const lines = await stallLook(look);
  try {
    Promise.resolve(send('Runtime.terminateExecution', {})).catch(() => {});
    const said = await within(send('Runtime.evaluate', { expression: PAGE_EXPR, returnByValue: true }), answerMs);
    if (said === undefined) lines.push(`the page did not answer for ${answerMs} ms after its script was ended either: it is inside a browser call, not in a script`);
    else if (said.failed) lines.push(`the page could not be asked: ${said.failed}`);
    else lines.push(`its script was ended and it answered: ${said.result?.value ?? JSON.stringify(said).slice(0, 400)}`);
  } catch (e) { lines.push(`the page could not be asked: ${e?.message ?? e}`); }
  return lines.join('\n');
}

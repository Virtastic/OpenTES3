// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHAT A LONG FRAME WAITED FOR (OT3-3548): a file, the engine's own work, the browser's collector, whatever else held the page, the browser's
// graphics process or the card. s2093 plays it with S2093_WHY=1, in Chrome and in Firefox alike. _hitch.mjs says that a frame was long and calls
// most of them "unattributed"; this looks at the same frames from the other side. Pure but for gcLog(); server/test/longframes.test.ts.
//
// Everything is kept as a stretch on performance.now() and laid over the gap between two frames. A record per frame would be wrong: the page
// runs the engine's frame in a message AFTER its requestAnimationFrame (scheduleNext in play/index.html), and the browser may hand out the next
// frame meanwhile, whose time is then long before its callback runs.
import { readFileSync } from 'node:fs';

/** Before the page's own scripts. Costs a frame one timer beat in 5 ms and two questions, both sent right behind the engine's frame:
 *  - an empty error scope. The browser's graphics process answers it after it has TAKEN everything sent before: how far that process is behind.
 *    Firefox makes a pipeline, also an "async" one, on the thread that takes the frames (gfx/wgpu_bindings/src/server.rs, 162): the answer waits;
 *  - onSubmittedWorkDone: when the card has FINISHED it.
 *  f [ts, loading] a frame; e [from, to, pipelines on the spot, shaders, async, textures, KB] an engine frame; h [from, to] the page was held
 *  (15 ms and more); p, q [from, ms] the two answers; n [t] an async pipeline landed; l the engine's parts of its longest frame, once a second. */
export const WHY = `(function(){ if (window.__omwWhy) return;
  var W = window.__omwWhy = { f: [], e: [], h: [], p: [], q: [], n: [], l: [] }, now = function(){ return performance.now(); }, r = function(x){ return Math.round(x * 10) / 10; };
  var c = [0, 0, 0, 0, 0], last = now(), dev = null, out = 0, long = null, H = null;
  function beat(){ var t = now(); if (t - last >= 15) W.h.push([r(last), r(t)]); last = t; }
  setInterval(beat, 5);
  function wrap(C, name, f){ var P = window[C] && window[C].prototype, was = P && P[name]; if (was) P[name] = function(){ f.call(this, arguments); return was.apply(this, arguments); }; }
  wrap('GPUDevice', 'createRenderPipeline', function(){ dev = this; c[0]++; });
  wrap('GPUDevice', 'createShaderModule', function(){ dev = this; c[1]++; });
  wrap('GPUQueue', 'writeTexture', function(a){ c[3]++; c[4] += ((a[2] && a[2].bytesPerRow) || 0) * ((a[2] && a[2].rowsPerImage) || 1) / 1024; });
  var P = window.GPUDevice && window.GPUDevice.prototype, was = P && P.createRenderPipelineAsync;
  if (was) P.createRenderPipelineAsync = function(){ dev = this; c[2]++; var a = was.apply(this, arguments), n = function(){ W.n.push(r(now())); }; a.then(n, n); return a; };
  function ask(){
    if (!dev || out > 7) return; // a few at a time: the frame that stalls comes behind one that is not answered yet
    var t = now(), answer = function(to){ out++; var d = function(){ out--; to.push([r(t), r(now() - t)]); }; return d; }, d;
    try { dev.pushErrorScope('validation'); var s = dev.popErrorScope(); d = answer(W.p); s.then(d, d); s = dev.queue.onSubmittedWorkDone(); d = answer(W.q); s.then(d, d); } catch (e) {}
  }
  function tick(ts){
    requestAnimationFrame(tick);
    beat();
    if (!H && window.__omwHeld) { H = window.__omwHeld; var was = H.engine; H.engine = function(ms){
      var t = now(); beat();
      W.e.push([r(t - ms), r(t), c[0], c[1], c[2], c[3], Math.round(c[4])]); c = [0, 0, 0, 0, 0];
      ask();
      return was.apply(this, arguments); }; }
    var L = globalThis.__omwLong; if (L && L !== long) { long = L; W.l.push([r(now()), L.t, L.ms]); }
    var f = window.__omwHitch && window.__omwHitch.f;
    W.f.push([r(ts), f && f.length ? f[f.length - 1] : 0]);
  }
  requestAnimationFrame(tick); })()`;

/** Everything since the last take; the newest frame is kept, and what reaches past it, so that the next first gap is whole. */
export const TAKE_WHY = `JSON.stringify((function(){ var W = window.__omwWhy, f = W.f, end = f.length ? f[f.length - 1][0] : 0;
  var out = { f: f, e: W.e, h: W.h, p: W.p, q: W.q, n: W.n, l: W.l, origin: performance.timeOrigin, miss: window.StreamFS && StreamFS.missLog ? StreamFS.missLog(f.length ? f[0][0] : 0) : [] };
  var past = function(x){ return x[1] > end; }, still = function(x){ return x[0] + x[1] > end; };
  W.f = f.slice(-1); W.e = W.e.filter(past); W.h = W.h.filter(past); W.p = W.p.filter(still); W.q = W.q.filter(still); W.n = []; W.l = []; return out; })())`;

/** The slices of Firefox's collector in its own log, for a run in the harness's container (a sandboxed page process may not open the file and ends)
 *  (JS_GC_PROFILE, JS_GC_PROFILE_FILE; js/src/gc/Statistics.cpp of 162): slices [{ pid, s, ms, why, mallocMB }], `s` seconds from the start of that
 *  process's collector to the end of the slice. `bad`: lines that look like a slice and were not understood. A wrong pattern must not read as "no collection". */
export function parseGc(text) {
  const slices = [], bad = [], raw = [];
  for (const l of String(text).split('\n')) {
    if (!/^MajorGC:\s+\d/.test(l) || l.includes('TOTALS:')) continue; // the head line, the sum at the end
    raw.push(l);
    // The flags (4 wide) and the budget (6 wide) can be blank: a collection that is not done in slices, the kind that holds a page longest, has no budget.
    const m = /^MajorGC:\s+(\d+)\s+\S+\s+([\d.]+)\s+(\S+)\s+\d+ -> \d+ [ FSNR]{4}\s+(\d+)\s+(\d+)\s+\d+\s+\d+\s+\d+ .{6}\s+([\d.]+)/.exec(l);
    if (m) slices.push({ pid: +m[1], s: +m[2], ms: +m[6], why: m[3], mallocMB: Math.round(+m[5] / 1024) }); else bad.push(l);
  }
  return { slices, bad, raw };
}
/** The same on the page's clock and of web pages' processes only (every process of the browser writes into the file): `at` = the end of the slice,
 *  some hundred ms early (the collector starts a little after its process). null: no log (Chrome). */
export function gcLog(file, origin, { now = Date.now(), read = (f) => readFileSync(f, 'utf8') } = {}) {
  let all; try { all = parseGc(read(file)); } catch { return null; }
  const up = parseFloat(read('/proc/uptime')), procs = new Map();
  for (const { pid } of all.slices) if (!procs.has(pid)) {
    try { procs.set(pid, { name: read(`/proc/${pid}/comm`).trim(), start: now - up * 1000 + +read(`/proc/${pid}/stat`).replace(/^.*\)/s, '').trim().split(/\s+/)[19] * 10 }); } catch { procs.set(pid, { name: 'gone', start: NaN }); }
  }
  const slices = [], others = {};
  for (const g of all.slices) {
    const { name, start } = procs.get(g.pid);
    if (/^(Isolated Web|Web Content|WebCOOP)/.test(name)) slices.push({ ...g, at: Math.round(start + g.s * 1000 - origin) }); else others[name] = (others[name] ?? 0) + 1;
  }
  return { slices, others, bad: all.bad.length, raw: [...new Set([...all.raw.slice(0, 3), ...all.bad.slice(0, 1)])] };
}

const over = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
export const CAUSES = { file: 'a file', engine: "the engine's own work", collector: "the browser's collector", held: "held outside the engine's frame: page scripts or the browser",
  graphics: "the browser's graphics process", card: 'the graphics card', nothing: 'nothing seen' };

/** Each slice to the one held stretch it lies in, once, the longest slice first. The clocks of the log and the page are one fixed distance apart,
 *  only not known: first every slice goes to the stretch within `late` ms whose length fits it best, the median distance of those is the clocks',
 *  and then every slice, moved by it, goes to the stretch it lies in or misses least; one that misses all by more than `near` ms stays out.
 *  fits [[stretch, slice, ms it lies outside]], clock (null without a slice), left: slices of the time of `h` that fit nowhere. */
export function fitSlices(h, slices, { late = 1500, near = 250 } = {}) {
  const long = [...slices].sort((x, y) => y.ms - x.ms);
  const place = (cost) => {
    const free = h.map((x) => x[1] - x[0]), out = [];
    for (const g of long) {
      let best = -1, low = Infinity;
      h.forEach((x, i) => { const c = free[i] < g.ms - 5 ? Infinity : cost(x, g, free[i]); if (c < low) { low = c; best = i; } });
      if (best >= 0) { free[best] -= g.ms; out.push([h[best], g, Math.round(low)]); }
    }
    return out;
  };
  const apart = place((x, g, free) => (Math.abs(x[1] - g.at) > late ? Infinity : Math.abs(free - g.ms) + Math.abs(x[1] - g.at) / 1e6)).map(([x, g]) => x[1] - g.at).sort((x, y) => x - y);
  if (!apart.length) return { fits: [], clock: null, left: 0 };
  const clock = Math.round(apart[Math.floor(apart.length / 2)]);
  const fits = place((x, g) => { const off = Math.max(0, g.at + clock - x[1], x[0] - (g.at + clock - g.ms)); return off > near ? Infinity : off; });
  const mine = long.filter((g) => g.at + clock >= h[0][0] && g.at + clock <= h[h.length - 1][1] + near);
  return { fits, clock, left: mine.filter((g) => !fits.some((x) => x[1] === g)).length };
}

/** Every frame over `ms` outside a loading screen, the longest first, each with the first thing in this order that filled at least half of it: a file,
 *  the collector, the engine, anything else that held the page, the graphics process, the card. */
export function whyLong({ f, e = [], h = [], p = [], q = [], n = [], l = [], miss = [] }, gc = null, { ms = 100 } = {}) {
  const out = [], { fits } = fitSlices(h, gc?.slices ?? []);
  for (let i = 1; i < f.length; i++) {
    const a = f[i - 1][0], b = f[i][0], gap = b - a, half = gap / 2;
    if (gap <= ms || f[i][1] || f[i - 1][1]) continue;
    const sum = (list) => list.reduce((s, x) => s + over(a, b, x[0], x[1]), 0), most = (list) => list.reduce((s, x) => Math.max(s, over(a, b, x[0], x[0] + x[1])), 0);
    const file = miss.reduce((s, m) => s + over(a, b, m[0], m[0] + m[1]), 0), eng = sum(e), held = sum(h), wait = most(p), card = most(q);
    const mine = fits.filter(([x]) => over(a, b, x[0], x[1]) > 0), coll = mine.reduce((s, [x, g]) => s + Math.min(g.ms, over(a, b, x[0], x[1])), 0);
    const cause = file >= half ? 'file' : coll >= half ? 'collector' : eng >= half ? 'engine' : held >= half ? 'held' : wait >= half ? 'graphics' : card >= half ? 'card' : 'nothing';
    const there = e.filter((x) => over(a, b, x[0], x[1]) > 0), top = there.reduce((s, x) => Math.max(s, x[1] - x[0]), 0), made = (k) => there.reduce((s, x) => s + x[k], 0);
    // The engine names the parts of its longest frame once a second.
    const part = cause === 'engine' ? l.find((x) => x[0] >= a && x[0] < b + 2500 && Math.abs(x[1] - top) <= 0.15 * top + 5) : null;
    out.push({ at: Math.round(b - f[0][0]), ms: Math.round(gap), cause, file: Math.round(file), eng: Math.round(eng), held: Math.round(held), wait: Math.round(wait), card: Math.round(card),
      gc: mine.map(([, g, d]) => `slice of ${g.ms} ms ${g.why}, ${g.mallocMB} MB, ${d} ms off`).join('; ') || null,
      part: part ? Object.entries(part[2]).filter(([, v]) => v >= 5).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ') : null,
      made: { sync: made(2), mods: made(3), async: made(4), landed: n.filter((t) => t > a && t <= b).length, texN: made(5), texKB: made(6) } });
  }
  return out.sort((x, y) => y.ms - x.ms);
}

/** The lines of a stretch: the count by cause, then every long frame. `step`: the display's own step; a frame is always a whole number of them,
 *  so "over 100 ms" begins at 117 ms with 16.7 and at 101 with 25.2 (Firefox's test display before OT3-3548). */
export function whyLines(what, taken, gc = null) {
  const { f, e = [], n = [] } = taken, gaps = f.slice(1).map((r, i) => r[0] - f[i][0]).sort((x, y) => x - y), long = whyLong(taken, gc);
  const step = gaps.length ? gaps[Math.floor(gaps.length * 0.1)] : 0, by = {}, fit = fitSlices(taken.h ?? [], gc?.slices ?? []), sum = (i) => e.reduce((s, r) => s + r[i], 0);
  for (const x of long) by[x.cause] = (by[x.cause] ?? 0) + 1;
  const lines = [`WHY ${what}: ${long.length} over 100 ms, ${whyLong(taken, gc, { ms: 75 }).length} over 75: ${Object.entries(by).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${CAUSES[k]} ${v}`).join(', ') || 'none'}`
    + ` | display step ${step.toFixed(1)} ms | pipelines on the spot ${sum(2)}, async ${sum(4)}, landed ${n.length}, shaders ${sum(3)}, textures ${sum(5)} (${Math.round(sum(6) / 1024)} MB)`
    + ` | collector ${gc ? `${gc.slices.length} slices of 20 ms and more so far, longest ${Math.max(0, ...gc.slices.map((g) => g.ms))} ms; not understood ${gc.bad}; other processes ${JSON.stringify(gc.others)}; clocks ${fit.clock ?? '?'} ms apart in ${fit.fits.length} of them, at most ${Math.max(0, ...fit.fits.map((x) => x[2]))} ms off, ${fit.left} fit nowhere: the collector's count holds only while the clocks are the same in every stretch and little is off` : 'not logged'}`];
  for (const x of long.slice(0, 20)) lines.push(`  ${x.ms} ms at ${(x.at / 1000).toFixed(1)} s: ${CAUSES[x.cause]}${x.part ? ` (${x.part})` : ''}${x.gc ? ` (${x.gc})` : ''} | file ${x.file}, engine ${x.eng}, page held ${x.held}, graphics process ${x.wait}, card ${x.card}`
    + ` | on the spot ${x.made.sync}, async ${x.made.async}, landed ${x.made.landed}, shaders ${x.made.mods}, textures ${x.made.texN} (${x.made.texKB} KB)`);
  return lines;
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-648: the frame-hitch recorder and its analysis, for s850 (library, not a scenario). The page
// side records every requestAnimationFrame timestamp (the engine's main loop rides rAF, so a rAF
// gap IS a frame the player waited for: s177's sampler), whether the loading overlay showed, every
// change of the cell mirror, the puppet counts (NPCs puppeted, player puppets) when they change, and
// the scenario's own marks (door, teleport, crowd). streamfs keeps its own log of every read that
// missed the in-memory LRU (StreamFS.missLog, same clock: performance.now()). analyse() turns one
// segment into frame-time percentiles and the list of hitches, each tagged with what was happening
// in it. Pure functions below RECORDER/TAKE: server/test/hitch-analysis.test.ts runs them.

/** Installs window.__omwHitch in the page. 'installed' | 'already'. */
export const RECORDER = `(function(){ if (window.__omwHitch) return 'already';
  var H = window.__omwHitch = { f: [], ev: [] };
  var cell = null, pup = null, pl = null;
  function st(){ return (window.omw && window.omw.state) || {}; }
  function loading(){ var el = document.getElementById('loading'); return !!(el && !el.classList.contains('hide') && el.style.display !== 'none'); }
  function tick(ts){
    var c = String(st().cell || '');
    if (c !== cell) { H.ev.push([ts, 'cell', cell, c]); cell = H.cell = c; }
    H.f.push(ts, loading() ? 1 : 0);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  setInterval(function(){
    var s = st(), a = Number(s.puppetedActors || 0), p = 0;
    try { p = Object.keys(JSON.parse(s.puppets || '{}')).length; } catch (e) {}
    if (a !== pup || p !== pl) { H.ev.push([performance.now(), 'pup', a, p]); pup = H.pup = a; pl = H.pl = p; }
  }, 200);
  H.mark = function(kind, what){ H.ev.push([performance.now(), 'mark', String(kind), String(what || '')]); return true; };
  return 'installed'; })()`;

/** A mark on the page clock: kind 'door' | 'teleport' | 'crowd' | anything. */
export const markExpr = (kind, what = '') => `window.__omwHitch.mark(${JSON.stringify(kind)}, ${JSON.stringify(what)})`;

/** Takes what was recorded since the last take (the newest frame is kept, so the next segment's
 *  first gap is continuous; the cell and puppet counts seed the next one's events) with the streamfs misses of the same span and the streamfs counters. */
export const TAKE = `JSON.stringify((function(){
  var H = window.__omwHitch, f = H.f, since = f.length ? f[0] : 0;
  var out = { f: f, ev: H.ev, now: performance.now(),
    miss: (window.StreamFS && window.StreamFS.missLog) ? window.StreamFS.missLog(since) : null,
    sfs: (window.StreamFS && window.StreamFS.stats) ? window.StreamFS.stats() : null };
  // The next segment starts knowing where it is: the cell and the puppet counts, as seeds.
  H.f = f.length ? f.slice(-2) : []; H.ev = [[out.now, 'cell', null, H.cell || ''], [out.now, 'pup', H.pup || 0, H.pl || 0]];
  return out; })())`;

const EXTERIOR = /^-?\d+,-?\d+$/;
const q = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] : 0);
const r1 = (x) => Math.round(x * 10) / 10;

/** Frame-time summary of a list of gaps (ms). */
export function frameStats(gaps) {
  const s = [...gaps].sort((a, b) => a - b);
  return { frames: s.length, p50: r1(q(s, 0.5)), p95: r1(q(s, 0.95)), p99: r1(q(s, 0.99)), max: r1(s.length ? s[s.length - 1] : 0),
    over100: s.filter((g) => g > 100).length, over250: s.filter((g) => g > 250).length, over500: s.filter((g) => g > 500).length };
}

/**
 * One recorded segment -> { all, play, hitches[], doors[], marks[] }.
 *  all: frame times over every frame; play: the frames with no loading overlay (what the player
 *  moves through); hitches: every gap over hitchMs with its causes, worst first; doors: each
 *  'door' mark's load, from the mark to the first frame drawn in the new cell without the overlay.
 * Causes (several may hold): 'asset-fetch' (a streamed read missed the LRU inside the gap: its
 * URL, offset, bytes and ms), 'cell-crossing' (the exterior cell changed within it), 'door-load'
 * (an interior was entered or left within it, or it lies inside a door mark's load), 'teleport'
 * (inside a teleport mark's load), 'actor-spawn' (spawnBurst or more NPCs or players appeared
 * within it), 'loading-screen' (the overlay showed), else 'unattributed'.
 */
export function analyse(seg, { hitchMs = 100, spawnBurst = 3, keep = 200 } = {}) {
  const t = [], ld = [];
  for (let i = 0; i + 1 < seg.f.length; i += 2) { t.push(seg.f[i]); ld.push(seg.f[i + 1]); }
  const gaps = [];
  for (let i = 1; i < t.length; i++) gaps.push({ a: t[i - 1], b: t[i], ms: t[i] - t[i - 1], loading: !!(ld[i] || ld[i - 1]) });
  const ev = seg.ev || [];
  const cells = ev.filter((e) => e[1] === 'cell' && e[2] !== null && e[2] !== e[3]);
  const marks = ev.filter((e) => e[1] === 'mark').map((e) => ({ t: e[0], kind: e[2], what: e[3] }));
  const pups = [];
  let prev = null;
  for (const e of ev.filter((x) => x[1] === 'pup')) {
    if (prev) pups.push({ t: e[0], actors: e[2] - prev[2], players: e[3] - prev[3] });
    prev = e;
  }
  const misses = (seg.miss || []).map((m) => ({ t: m[0], ms: m[1], url: m[2], off: m[3], bytes: m[4], named: !!m[5] }));
  const t0 = t.length ? t[0] : 0;

  // Each door/teleport mark's load: to the first overlay-free frame after the cell changed.
  const loads = [];
  for (const m of marks.filter((x) => x.kind === 'door' || x.kind === 'teleport')) {
    const cellAt = (x) => { let c = ''; for (const e of ev) if (e[1] === 'cell' && e[0] <= x) c = e[3]; return c; };
    const from = cellAt(m.t);
    const arrive = cells.find((e) => e[0] >= m.t && e[3] !== from);
    const next = marks.find((x) => x.t > m.t && (x.kind === 'door' || x.kind === 'teleport'));
    let first = null;
    if (arrive && (!next || arrive[0] < next.t)) {
      for (let i = 0; i < t.length; i++) if (t[i] >= arrive[0] && !ld[i]) { first = t[i]; break; }
    }
    const end = first ?? (next ? next.t : (t.length ? t[t.length - 1] : m.t));
    const inside = gaps.filter((g) => g.b > m.t && g.a < end + 1000).map((g) => g.ms);
    loads.push({ kind: m.kind, what: m.what, at: Math.round(m.t - t0), from, to: arrive && first !== null ? arrive[3] : null,
      seconds: first !== null ? r1((first - m.t) / 1000) : null, worstMs: Math.round(inside.length ? Math.max(...inside) : 0), t: m.t, end });
  }

  const hitches = [];
  for (const g of gaps) {
    if (g.ms <= hitchMs) continue;
    const causes = [];
    const fetch = misses.filter((m) => m.t < g.b && m.t + m.ms > g.a);
    if (fetch.length) causes.push('asset-fetch');
    const near = cells.filter((e) => e[0] > g.a - 50 && e[0] <= g.b + 600);
    if (near.some((e) => EXTERIOR.test(e[2]) && EXTERIOR.test(e[3]))) causes.push('cell-crossing');
    const inLoad = (kind) => loads.some((l) => l.kind === kind && g.b > l.t && g.a < l.end + 1000);
    if (near.some((e) => !EXTERIOR.test(e[2]) || !EXTERIOR.test(e[3])) || inLoad('door')) causes.push('door-load');
    if (inLoad('teleport')) causes.push('teleport');
    const spawn = pups.filter((p) => p.t > g.a - 300 && p.t <= g.b + 600 && (p.actors >= spawnBurst || p.players >= spawnBurst));
    if (spawn.length) causes.push('actor-spawn');
    if (g.loading) causes.push('loading-screen');
    if (!causes.length) causes.push('unattributed');
    const cellNow = (() => { let c = ''; for (const e of ev) if (e[1] === 'cell' && e[0] <= g.b) c = e[3]; return c; })();
    hitches.push({ at: Math.round(g.b - t0), ms: Math.round(g.ms), causes, cell: cellNow,
      fetch: fetch.sort((x, y) => y.ms - x.ms).slice(0, 5).map((m) => ({ url: m.url, off: m.off, bytes: m.bytes, ms: m.ms, named: m.named })),
      fetchStallMs: Math.round(fetch.reduce((n, m) => n + Math.min(m.t + m.ms, g.b) - Math.max(m.t, g.a), 0)),
      ...(spawn.length ? { spawned: { actors: spawn.reduce((n, p) => n + Math.max(0, p.actors), 0), players: spawn.reduce((n, p) => n + Math.max(0, p.players), 0) } } : {}) });
  }
  hitches.sort((x, y) => y.ms - x.ms);
  const byCause = {};
  for (const h of hitches) for (const c of h.causes) byCause[c] = (byCause[c] ?? 0) + 1;
  return {
    seconds: t.length > 1 ? r1((t[t.length - 1] - t0) / 1000) : 0,
    all: frameStats(gaps.map((g) => g.ms)),
    play: frameStats(gaps.filter((g) => !g.loading).map((g) => g.ms)),
    hitchCount: hitches.length, byCause,
    hitches: hitches.slice(0, keep),
    doors: loads.map(({ t: _t, end: _e, ...l }) => l),
    reads: { misses: misses.length, overHitch: misses.filter((m) => m.ms > hitchMs).length, bytes: misses.reduce((n, m) => n + m.bytes, 0),
      stallMs: Math.round(misses.reduce((n, m) => n + m.ms, 0)) },
  };
}

/** Several segments' gaps folded into one summary (the pass as a whole). */
export function combine(segs) {
  const gaps = [], play = [];
  for (const seg of segs) {
    const t = [], ld = [];
    for (let i = 0; i + 1 < seg.f.length; i += 2) { t.push(seg.f[i]); ld.push(seg.f[i + 1]); }
    for (let i = 1; i < t.length; i++) { const g = t[i] - t[i - 1]; gaps.push(g); if (!ld[i] && !ld[i - 1]) play.push(g); }
  }
  return { all: frameStats(gaps), play: frameStats(play) };
}

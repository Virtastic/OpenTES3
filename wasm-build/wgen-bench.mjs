// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The half of s2581 (the WebGPU engine's baseline, OT3-2581) that needs no browser: what a sample says, the gate of
// step 1 over whole runs (docs/webgpu-engine/GATE-STEP1.md, OT3-2582: the numbers here are that page's), and the
// comparison of two pictures pixel by pixel. Pinned by server/test/wgenbench.test.ts.
//   node wasm-build/wgen-bench.mjs <measure-wgen-low-*.json> <measure-wgen-mid-*.json> ...    prints the gate
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { abPlan, frameSummary, quantile } from './renderer-ab.mjs';

export const GATE = { place: 'Balmora/street', tiers: ['low', 'mid'], pairs: 4, less: 0.25, pairLess: 0.15, gone: 0.8,
  slower: 0.03, slowerMs: 0.3, gpuMore: 0.05, noise: 0.05 };
export const PICTURE = { near: 2, far: 16, equal: 0.999, patch: 16, masked: 0.2 };

const onTheSpot = (place, x, y) => ({ ...place, views: place.views.map((v) => ({ ...v, x, y })) });
/** What a run looks at, in this order (the room last: nobody has to find the way out). The first view of a place is also turned on; `walk`: from it, over a cell border. */
export const PLACES = [
  { ...abPlan(['Balmora'], ['street'])[0], walk: { border: { axis: 'x', at: -16384 } } },
  abPlan(['Balmora'], ['river', 'east-bank', 'rooftops'])[0],
  abPlan(['Seyda Neen'], ['street', 'coast'])[0],
  onTheSpot(abPlan(['Vivec'], ['canton', 'bridge'])[0], 45106, -77855), // the plan's own spot is a rock: one slides 45 u off it, and no pose was reached (26 December)
  abPlan(['Balmora Mages Guild'], ['face', 'lanterns'])[0],
];

const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const summary = (xs) => ({ n: xs.length, p50: r2(quantile(xs, 0.5)), p95: r2(quantile(xs, 0.95)), mean: r2(mean(xs)) });

/** The page-side sampler: every engine frame's own cull and draw (window.__omwPhase is a new object each frame,
 *  ?perfstats=1), the new path's work outside both, the time since the engine's frame before (the page may be called
 *  more often than the engine draws, without a frame limit), and the engine's running totals by phase
 *  (__omwPhases, published about once a second) between the first and the last publication inside the window. */
export function sampleExpr(ms) {
  return `new Promise(function(r){var last=null,ph=null,acc=0,p0=null,p1=null,f=[],raf=[],eng=[],t0=performance.now(),end=t0+${Math.max(1, Math.round(ms))},
  M=window.Module,g=M&&M._omw_webgpu_frames?function(){return Number(M._omw_webgpu_frames());}:null,g0=g?g():0,ph0=0,seen=globalThis.__omwPhases||null;
  requestAnimationFrame(function s(t){var dt=last===null?null:t-last;last=t;if(dt!==null){raf.push(dt);acc+=dt;}
    var p=globalThis.__omwPhase,w=globalThis.__omwWgen;
    if(p&&p!==ph){ph=p;f.push([+p.cull,+p.draw,w&&w.on?(+w.cullMs||0)+(+w.encodeMs||0):0,ph0?acc:null,Math.round(performance.now()-t0),w&&w.on?+w.draws||0:0]);ph0=1;acc=0;}
    var q=globalThis.__omwPhases;if(q&&q!==seen){seen=q;if(!p0)p0=q;p1=q;}
    var e=+window.__frameMs;if(e>0&&e!==eng[eng.length-1])eng.push(e);
    if(performance.now()<end)requestAnimationFrame(s);else r(JSON.stringify({f:f,raf:raf,eng:eng,p0:p0,p1:p1,presented:g?g()-g0:null}));});})`;
}

/** sampleExpr's answer -> one view's numbers, ms. */
export function readSample(s) {
  const f = (s?.f ?? []).filter((x) => Number.isFinite(x[0]) && Number.isFinite(x[1]));
  const phases = {};
  if (s?.p0 && s?.p1 && s.p1.n > s.p0.n) for (const k of Object.keys(s.p1.ms)) phases[k] = r2((s.p1.ms[k] - (s.p0.ms[k] ?? 0)) / (s.p1.n - s.p0.n));
  const worst = f.reduce((a, x) => (x[3] !== null && (a === null || x[3] > a[3]) ? x : a), null);
  return { judged: summary(f.map((x) => x[0] + x[1] + x[2])), cull: summary(f.map((x) => x[0])), draw: summary(f.map((x) => x[1])),
    extra: summary(f.map((x) => x[2])), engine: r2(mean(s?.eng ?? [])), phases, frame: frameSummary(f.map((x) => x[3])), rafs: (s?.raf ?? []).length, presented: s?.presented ?? null,
    newDraws: r2(mean(f.map((x) => x[5]))), newAlways: f.length > 0 && f.every((x) => x[5] > 0),
    // The longest frame and what it held: a turn or a walk brings in what the old path has to draw first.
    longest: worst ? { ms: r2(worst[3]), at: worst[4], cull: r2(worst[0]), draw: r2(worst[1]), extra: r2(worst[2]) } : null };
}

/**
 * s2581's rows [ms since the door, groups drawn, claimed, skipped, missing, recording ms] once the player is outside a house: when that was, when
 * the new path drew its first group, when nine tenths of the most it ever drew, frames it had to skip and shapes that were missing.
 */
export function backOnTheStreet(steps) {
  const most = Math.max(0, ...steps.map((x) => x[1])), at = (n) => (most > 0 ? steps.find((x) => x[1] >= n)?.[0] ?? null : null);
  return { outsideMs: steps[0]?.[0] ?? null, most, firstMs: at(1), mostMs: at(0.9 * most), skipped: steps.length ? steps.at(-1)[3] - steps[0][3] : 0,
    missing: Math.max(0, ...steps.map((x) => x[4])), recordMs: r2(Math.max(0, ...steps.map((x) => x[5]))) };
}

/**
 * After a load, still draws are refused and recorded again for 10 to 15 s, and the draw is too long meanwhile (finding
 * 1321). `windows`: keepRecords a frame, one number per 5 s window of the perf line. Settled when the last two agree:
 * a window that rises or falls is still in it.
 */
export function recordsSettled(windows) {
  const [a, b] = windows.slice(-2);
  return windows.length >= 2 && Number.isFinite(a) && Number.isFinite(b) && Math.abs(b - a) <= Math.max(1, 0.1 * Math.max(a, b));
}

/**
 * What the ceiling boot of s2581 says, from its rows "Balmora/street, <what>": ms of cull + draw each kind costs.
 * { all, apart, statics, staticsAndShadows, actors, world, share, fault }: `all` is the mean of the two rows with
 * everything, `apart` how far those two are from each other (a saving no larger than that says nothing), `share` the
 * statics of `all`; null = this engine could not hide it. `fault`: hiding statics left as many draws as before.
 */
export function ceilingOf(rows) {
  const of = (what) => rows.find((r) => r.name.endsWith(`, ${what}`)), r2 = (x) => Math.round(x * 100) / 100;
  const [a, b] = [of('everything'), of('everything again')].map((r) => r?.judged?.p50);
  const all = (a + b) / 2, less = (what) => { const ms = of(what)?.judged?.p50; return Number.isFinite(ms) ? r2(all - ms) : null; };
  const statics = less('no statics'), hidden = of('no statics');
  return { all: r2(all), apart: r2(Math.abs(a - b)), statics, staticsAndShadows: less('no statics or their shadows'), actors: less('no actors'), world: less('no world'),
    share: statics === null ? null : r2(statics / all), fault: hidden && !(hidden.draws < of('everything').draws) ? `the statics were not hidden: ${of('everything').draws} draws with them, ${hidden.draws} without` : null };
}

/**
 * Can step 1 reach the gate at all (GATE-STEP1.md, "Before more is built")? From ceilingOf and the count of the same view: the ms
 * the statics cost, scaled by the solid share of their draws (an estimate). { main, both, verdict, say }: shares of cull + draw that
 * go at most, from the main view, and with the sun's maps; verdict 'can', 'with shadows', 'cannot', or 'again' when what decides is
 * nearer to the limit than the two rows with everything are to each other. The new path's own work is not in it: it saves less.
 */
export function ceilingVerdict(ceiling, count) {
  const still = (count?.rows ?? []).filter((r) => /^(paged|liveStatic)/.test(r.kind));
  const solid = (pass) => { const rows = still.filter((r) => pass.test(r.pass)), all = rows.reduce((a, r) => a + r.leaves, 0);
    return all > 0 ? rows.filter((r) => r.surface === 'solid').reduce((a, r) => a + r.leaves, 0) / all : 0; };
  if (!(ceiling?.all > 0) || ceiling.statics === null || ceiling.staticsAndShadows === null || !still.length) return { main: null, both: null, verdict: null, say: 'nothing decided: it needs the ceiling and the count of the same view, from an engine with both hooks' };
  const inMain = ceiling.statics * solid(/^scene$/), inMaps = Math.max(0, ceiling.staticsAndShadows - ceiling.statics) * solid(/^shadow/);
  const main = inMain / ceiling.all, both = (inMain + inMaps) / ceiling.all, doubt = ceiling.apart / ceiling.all, near = (x) => Math.abs(x - GATE.less) <= doubt;
  const verdict = near(main) || (main < GATE.less && near(both)) ? 'again' : main >= GATE.less ? 'can' : both >= GATE.less ? 'with shadows' : 'cannot';
  const pc = (x) => `${(100 * x).toFixed(1)}%`;
  return { main: r2(main), both: r2(both), verdict, say: `solid statics are at most ${pc(main)} of cull + draw in the main view (${r2(inMain)} of ${ceiling.all} ms), ${pc(both)} with the sun's maps; the gate asks ${pc(GATE.less)}: ${
    { can: 'step 1 can reach it as planned', 'with shadows': 'only if step 1 takes the static casters of the sun\'s maps too', cannot: 'step 1 CANNOT reach it, with or without the casters', again: `too near to say, the rows are ${pc(doubt)} apart: run it again` }[verdict]}` };
}

/**
 * What step 1 can take of a counted frame (?wgcount=1): solid merged statics and solid live objects, per pass, beside
 * all of the frame's leaves. { total, passes: [{ pass, width, paged, live, all }], main, shadows }: main and shadows are
 * shares of the total. Live objects that move are in `live`: the engine does not say which do. `full`: solid statics that
 * were drawn in full although they stand still, which is a fault of today's renderer.
 */
export function stepOneShare(count) {
  const rows = count?.rows ?? [], sum = (f) => rows.filter(f).reduce((a, r) => a + r.leaves, 0), r1 = (x) => Math.round(x * 10) / 10;
  const total = sum(() => true), names = ['scene', 'shadow0', 'shadow1', 'shadow2', 'shadow3'].filter((p) => p === 'scene' || rows.some((r) => r.pass === p));
  const passes = names.map((pass) => ({ pass, width: pass === 'scene' ? null : count.shadowWidths?.[Number(pass.slice(6))] ?? null,
    paged: r1(sum((r) => r.pass === pass && r.surface === 'solid' && /^paged/.test(r.kind))),
    live: r1(sum((r) => r.pass === pass && r.surface === 'solid' && /^live/.test(r.kind))),
    full: r1(rows.filter((r) => r.pass === pass && r.surface === 'solid' && /^(paged|liveStatic)/.test(r.kind)).reduce((a, r) => a + r.leaves - (r.kept ?? 0), 0)), all: r1(sum((r) => r.pass === pass)) }));
  const share = (ps) => (total > 0 ? ps.reduce((a, p) => a + p.paged + p.live, 0) / total : NaN);
  return { total: r1(total), passes, main: share(passes.slice(0, 1)), shadows: share(passes.slice(1)) };
}

/**
 * The same view counted without ?wgen=1 (`old`) and with it (`now`), in triangles: a leaf is not a draw of the new path (gen/wg_count.hpp).
 * { old, now, fresh, apart: [{ row: 'scene pagedNear solid', old, now }] }: the sums, the new path's part of `now`, and the rows that are more
 * than `share` of their size and 50 triangles apart, the widest first. A row is a pass, a kind and a surface; a map of the sun goes by the
 * world it covers, for its number is only the order in which the window met it.
 */
export function countsApart(old, now, share = 0.01) {
  const table = (c) => {
    const out = new Map(), widths = c?.shadowWidths ?? [], rank = [...widths].sort((a, b) => a - b);
    for (const r of c?.rows ?? []) {
      const m = /^shadow(\d)$/.exec(r.pass), pass = m && widths[m[1]] !== undefined ? `sun${rank.indexOf(widths[m[1]])}` : r.pass, row = `${pass} ${r.kind} ${r.surface}`;
      out.set(row, (out.get(row) ?? 0) + r.triangles + (r.freshTriangles ?? 0));
    }
    return out;
  };
  const a = table(old), b = table(now), sum = (t) => Math.round([...t.values()].reduce((x, y) => x + y, 0));
  const apart = [...new Set([...a.keys(), ...b.keys()])].map((row) => ({ row, old: Math.round(a.get(row) ?? 0), now: Math.round(b.get(row) ?? 0) }))
    .filter((d) => Math.abs(d.old - d.now) > Math.max(50, share * Math.max(d.old, d.now))).sort((x, y) => Math.abs(y.old - y.now) - Math.abs(x.old - x.now));
  return { old: sum(a), now: sum(b), fresh: Math.round((now?.rows ?? []).reduce((x, r) => x + (r.freshTriangles ?? 0), 0)), apart };
}

/** Did the walk cross the border? `from` and `to` are poses. */
export const crossed = (border, from, to) => !!from && !!to && (from[border.axis] - border.at) * (to[border.axis] - border.at) < 0;

/** A boot is no measurement when a view of it failed, or an "on" one was drawn by the old path. */
export function bootFaults(boot, hasNew) {
  if (boot.error) return [`${boot.side}: ${boot.error}`];
  const out = [];
  for (const v of boot.views ?? []) {
    if (v.error || v.dead) out.push(`${boot.side} ${v.name}: ${v.error || v.dead}`);
    else if (!(v.judged?.n > 0)) out.push(`${boot.side} ${v.name}: no cull and draw times (?perfstats=1)`);
    else if (boot.side !== 'off' && hasNew && v.walkedOut && !(v.door?.most > 0)) out.push(`${boot.side} ${v.name}: the new path never drew the street again`);
    else if (boot.side !== 'off' && hasNew && !v.newAlways && !v.walkedOut) out.push(`${boot.side} ${v.name}: frames without a draw of the new path (${boot.why || 'no reason given'})`);
    else if (boot.parts?.includes('shadow') && v.name === GATE.place && !(v.wgen?.sun?.maps > 0)) out.push(`${boot.side} ${v.name}: today's path cast every shadow (${JSON.stringify(v.wgen?.sun ?? null)})`);
  }
  if (!boot.views?.length) out.push(`${boot.side}: no view`);
  return out;
}

const viewOf = (boot, name) => (boot.views ?? []).find((v) => v.name === name);
/** The i-th "off" boot of a run with its i-th "on" boot, or "more" boot where there is no "on" (or it is asked for). */
export function pairsOf(run, side = run.boots.some((b) => b.side === 'on') ? 'on' : 'more') {
  const off = run.boots.filter((b) => b.side === 'off'), on = run.boots.filter((b) => b.side === side);
  return off.slice(0, on.length).map((b, i) => ({ off: b, on: on[i] }));
}
/** How far the "off" boots of a run are apart at the place that decides, as a share. */
export function noiseOf(run, place = GATE.place) {
  const xs = run.boots.filter((b) => b.side === 'off').map((b) => viewOf(b, place)?.judged?.p50).filter((x) => x > 0);
  return xs.length < 2 ? NaN : (Math.max(...xs) - Math.min(...xs)) / Math.min(...xs);
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const pc = (x) => `${(100 * x).toFixed(1)}%`;

/**
 * Is this run one of the gate's, when it is judged with these parts (S2581_PARTS) on mid? Not: the ceiling, the check, a run that holds "on" and "more"
 * side by side (what a part brings, on one street), and pictures of other parts than were measured. Low has no parts: no shadow maps are made there.
 */
export function ofTheGate(run, midParts = '') {
  const sides = new Set(run.boots.map((b) => b.side));
  if (!sides.has('off') && !sides.has('pictures')) return false;
  if (sides.has('on') && sides.has('more')) return false;
  return (run.parts ?? []).join() === (run.tier === 'mid' ? midParts : '');
}

/**
 * The gate of step 1 over the runs of s2581 (their JSON files). { pass, failures, lines }. `pictures`: whether every
 * run's pictures passed is part of it. Nothing is a pass by being absent.
 */
export function gateVerdict(runs, G = GATE) {
  const failures = [], lines = [];
  const valid = [], looked = []; // looked: runs of S2581_SIDES=pictures alone; they hold no pair, only what was compared
  for (const run of runs) {
    const noise = noiseOf(run);
    if (run.boots.length && run.boots.every((b) => b.side === 'pictures')) {
      if (run.faults?.length) failures.push(`${run.file ?? run.tier}: ${run.faults.join('; ')}`);
      looked.push(run);
      continue;
    }
    if (!run.hasNew) failures.push(`${run.file ?? run.tier}: the engine has no new path (off against off)`);
    else if (run.faults?.length) failures.push(`${run.file ?? run.tier}: ${run.faults.join('; ')}`);
    else if (!(noise <= G.noise)) failures.push(`${run.file ?? run.tier}: does not count, its off boots are ${pc(noise)} apart at ${G.place}`);
    else if (run.boots.some((b) => viewOf(b, G.place)?.recordsSettled === false)) failures.push(`${run.file ?? run.tier}: does not count, ${G.place} was measured while draws were still being recorded again`);
    else valid.push(run);
  }
  for (const tier of new Set([...G.tiers, ...valid.map((r) => r.tier)])) {
    const pairs = valid.filter((r) => r.tier === tier).flatMap((r) => pairsOf(r));
    if (pairs.length < G.pairs) { failures.push(`${tier}: ${pairs.length} pairs that count, ${G.pairs} are needed`); if (!pairs.length) continue; }
    const at = pairs.map((p) => ({ off: viewOf(p.off, G.place), on: viewOf(p.on, G.place) })).filter((p) => p.off && p.on);
    const less = at.map((p) => 1 - p.on.judged.p50 / p.off.judged.p50);
    lines.push(`${tier} ${G.place}: cull + draw ${at.map((p) => `${p.off.judged.p50} -> ${p.on.judged.p50}`).join(', ')} ms: ${pc(median(less))} less (worst pair ${pc(Math.min(...less))})`);
    // Settled is not low: an engine that records 300 draws every frame, for good, is settled too. The reader has to see it.
    lines.push(`${tier} ${G.place}: draws recorded again a frame, off ${at.map((p) => p.off.keepRecords ?? 'not said').join(', ')}; on ${at.map((p) => p.on.keepRecords ?? 'not said').join(', ')}`);
    if (G.tiers.includes(tier)) {
      if (!(median(less) >= G.less)) failures.push(`${tier}: ${pc(median(less))} less, ${pc(G.less)} is asked`);
      if (!(Math.min(...less) >= G.pairLess)) failures.push(`${tier}: a pair with ${pc(Math.min(...less))} less, ${pc(G.pairLess)} is asked of each`);
      const saved = median(at.map((p) => p.off.judged.mean - p.on.judged.mean));
      for (const [what, of] of [['rend', (v) => v.phases?.rend], ['the engine frame', (v) => v.engine]]) {
        const gone = median(at.map((p) => of(p.off) - of(p.on)));
        lines.push(`${tier} ${G.place}: ${what} ${r2(gone)} ms less for ${r2(saved)} ms of cull + draw`);
        if (!(gone >= G.gone * saved)) failures.push(`${tier}: moved, not gone: ${what} fell by ${r2(gone)} of ${r2(saved)} ms`);
      }
    }
    for (const name of new Set(pairs.flatMap((p) => p.off.views.map((v) => v.name)))) {
      const vs = pairs.map((p) => ({ off: viewOf(p.off, name), on: viewOf(p.on, name) })).filter((p) => p.off && p.on);
      if (vs.length < pairs.length) { failures.push(`${tier} ${name}: missing in a boot`); continue; }
      if (vs[0].off.walk) { lines.push(`${tier} ${name}: longest frame ${vs.map((p) => `${p.off.longest?.ms} -> ${p.on.longest?.ms}`).join(', ')} ms (not judged)`); continue; }
      for (const q of ['p50', 'p95']) {
        const was = median(vs.map((p) => p.off.frame[q])), is = median(vs.map((p) => p.on.frame[q]));
        if (!(is - was <= Math.max(G.slower * was, G.slowerMs))) failures.push(`${tier} ${name}: frame ${q} ${r2(was)} -> ${r2(is)} ms`);
      }
      if (tier === 'low') {
        const was = median(vs.map((p) => p.off.gpuMs ?? NaN)), is = median(vs.map((p) => p.on.gpuMs ?? NaN));
        if (!(is <= was * (1 + G.gpuMore))) failures.push(`low ${name}: GPU ${r2(was)} -> ${r2(is)} ms`);
      }
    }
  }
  const pictures = [...valid, ...looked].flatMap((r) => r.pictures ?? []);
  if (!pictures.length) failures.push('no pictures were compared');
  for (const p of pictures) if (!p.pass) failures.push(`picture ${p.name}: ${p.why}`);
  return { pass: !failures.length, failures, lines };
}

/** The largest difference of a channel, per pixel. Images: { width, height, data: RGBA }. */
function apart(a, b) {
  if (a.width !== b.width || a.height !== b.height) throw new Error(`size differs: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  const n = a.width * a.height, out = new Uint8Array(n);
  for (let i = 0, o = 0; i < n; i++, o += 4) out[i] = Math.max(Math.abs(a.data[o] - b.data[o]), Math.abs(a.data[o + 1] - b.data[o + 1]), Math.abs(a.data[o + 2] - b.data[o + 2]));
  return out;
}

/**
 * The same picture? old1, new1, new2, old2 in the order they were taken. What moves between the two old ones is
 * masked with its neighbours; the rest has to be equal in both new ones, and no patch may stand out.
 * { pass, why, masked, equal, patches: [{ x, y, w, h, pixels, frame }] } (patches: the largest first, at most 40).
 */
export function pictureVerdict([old1, new1, new2, old2], P = PICTURE) {
  const { width: W, height: H } = old1, n = W * H;
  const moving = apart(old1, old2), mask = new Uint8Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (moving[y * W + x] <= P.near) continue;
    for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++) mask[v * W + u] = 1;
  }
  let masked = 0;
  for (let i = 0; i < n; i++) masked += mask[i];
  const seen = n - masked;
  let equal = 1;
  const patches = [];
  for (const [frame, img, ref] of [[1, new1, old1], [2, new2, old2]]) {
    const d = apart(img, ref);
    let off = 0;
    for (let i = 0; i < n; i++) if (!mask[i] && d[i] > P.near) off++;
    equal = Math.min(equal, seen ? 1 - off / seen : 0);
    const far = new Uint8Array(n);
    for (let i = 0; i < n; i++) far[i] = !mask[i] && d[i] > P.far ? 1 : 0;
    for (let i = 0; i < n; i++) {
      if (!far[i]) continue;
      const stack = [i];
      far[i] = 0;
      let pixels = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
      while (stack.length) {
        const j = stack.pop(), x = j % W, y = (j - x) / W;
        pixels++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++) if (far[v * W + u]) { far[v * W + u] = 0; stack.push(v * W + u); }
      }
      if (pixels >= P.patch) patches.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, pixels, frame });
    }
  }
  patches.sort((a, b) => b.pixels - a.pixels);
  const why = [];
  if (masked / n > P.masked) why.push(`${pc(masked / n)} of it moves, not compared`);
  if (equal < P.equal) why.push(`${pc(equal)} equal, ${pc(P.equal)} is asked`);
  if (patches.length) why.push(`${patches.length} patches, the largest ${patches[0].pixels} pixels at ${patches[0].x},${patches[0].y}`);
  return { pass: !why.length, why: why.join('; '), masked: Number((masked / n).toFixed(4)), equal: Number(equal.toFixed(5)), patches: patches.slice(0, 40) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // --mid-parts=shadow: the runs on mid that count are those with the sun's casters (wgen-evening.sh). Runs that are not the gate's are left out and named.
  const files = process.argv.slice(2).filter((a) => !a.startsWith('--')), parts = process.argv.find((a) => a.startsWith('--mid-parts='))?.slice(12) ?? '';
  const runs = files.map((file) => ({ ...JSON.parse(readFileSync(file, 'utf8')), file })), v = gateVerdict(runs.filter((r) => ofTheGate(r, parts)));
  for (const r of runs) if (!ofTheGate(r, parts)) console.log(`not the gate's: ${r.file}`);
  for (const l of v.lines) console.log(l);
  for (const f of v.failures) console.log(`FAIL ${f}`);
  console.log(v.pass ? 'GATE OF STEP 1: go' : 'GATE OF STEP 1: not met');
  process.exitCode = v.pass ? 0 : 1;
}

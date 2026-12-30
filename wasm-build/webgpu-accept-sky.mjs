// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The pure half of the WebGPU module acceptance scenarios: s1000 (OT3-249, WG7 sky and weather),
// s1001 (OT3-250, WG8 water) and s1002 (OT3-251, WG9 shadows). Each runs once per renderer pass
// (HARNESS_RENDERER=both on one OMW_WEBGPU=1 bake), as s992 does; the browser half they share is
// mp-scenarios/_webgpuab.mjs. Kept out of the scenarios so server/test/webgpu-accept-sky.test.ts can
// pin the plans, the log patterns (against the lines the C++ really prints) and the verdicts
// without a browser.
//
// Shared: whether play/ holds a WebGPU bake at all, the frame sampler, the pairing of the two
// passes' manifests (never a stale set from another engine), the log-line census, a cropped
// band's stats and the contact sheet. Then one section per ticket.

import { pairVerdict } from './webgpu-walk.mjs';

/** A WebGPU bake preloads the WG5 modules at /resources/shaders/wgsl (link-openmw.sh, OMW_WEBGPU=1);
 *  the default bake's openmw.js names no such path. null when the loader text is unknown. */
export function isWebgpuBake(openmwJs) {
  if (typeof openmwJs !== 'string' || !openmwJs.length) return null;
  return /\/resources\/shaders\/wgsl\//.test(openmwJs);
}

/**
 * The page expression that samples `ms` of displayed frames (rAF deltas) and, on a WebGPU engine,
 * the frames it presented over the same window and the device state at the end (s992's SAMPLE:
 * the input of webgpu-walk.mjs dropVerdict). Resolves to a JSON string { d, presented, state, engineMs }.
 */
export function sampleExpr(ms) {
  const n = Math.max(1, Math.round(Number(ms) || 0));
  return `new Promise(function(r){var d=[],last=null,end=performance.now()+${n};`
    + 'var M=window.Module,g=(M&&M._omw_webgpu_frames)?function(){return Number(M._omw_webgpu_frames());}:null,f0=g?g():null;'
    + 'function f(t){if(last!==null)d.push(+(t-last).toFixed(3));last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify({d:d,'
    + 'presented:g?g()-f0:null,state:(M&&M._omw_webgpu_state)?Number(M._omw_webgpu_state()):null,engineMs:Number(window.__frameMs||0)}));}'
    + 'requestAnimationFrame(f);})';
}

/**
 * The shots both renderer passes took on the same engine, ready to diff: two manifests
 * (<renderer>.json: { renderer, engine, views: [{ name, file }] }) pair only when both exist and
 * name the same engine stamp. `names` orders the pairs (default: the webgl2 manifest's order).
 * Returns { pairs: [{ view, webgl2, webgpu }], reason }.
 */
export function pairPasses(gl, gpu, names = null) {
  if (!gl || !gpu) return { pairs: [], reason: `no ${!gl ? 'webgl2' : 'webgpu'} pass on record yet` };
  if (gl.renderer !== 'webgl2' || gpu.renderer !== 'webgpu') return { pairs: [], reason: `the manifests name ${gl.renderer} and ${gpu.renderer}` };
  if (!gl.engine || gl.engine !== gpu.engine) return { pairs: [], reason: `different engines (webgl2 ${gl.engine}, webgpu ${gpu.engine}): run both passes on one bake (HARNESS_RENDERER=both)` };
  const order = names ?? (gl.views ?? []).map((v) => v.name);
  const pairs = [];
  for (const name of order) {
    const a = (gl.views ?? []).find((x) => x.name === name && x.file);
    const b = (gpu.views ?? []).find((x) => x.name === name && x.file);
    if (a && b) pairs.push({ view: name, webgl2: a.file, webgpu: b.file });
  }
  return { pairs, reason: pairs.length ? null : 'no view was shot on both renderers' };
}

/**
 * OT3-1013: IS A PAIR THE SAME PICTURE? The dynamic view distance (viewdistctl.lua) follows each
 * client's own frame time: on webgpu-b7c6786 the WebGPU pass sat at the floor (8192 on high, land
 * fog 6144-8192) and the WebGL2 one near the ceiling (OT3-1008), so a free pair differs by fog and
 * lost hills, not by renderer. Both passes pin the tier's ceiling (_webgpuab.mjs pinViewDist,
 * 'vdpin:max') and every shot records the distance it was taken at (`viewDist`) and the sky the
 * engine drew (`sky`, the skyWeather mirror; null indoors). `a` and `b` are the webgl2 and webgpu
 * shot records. Not the same picture, and so a failure of the pass that pairs them: two view
 * distances, or a shot with no distance on record (a pass run before the pin, or a silent mirror:
 * nothing says the two are alike); two skies when both shots were settled (an unsettled shot,
 * s1000's '-turning', is taken mid-transition on purpose). webgpu-walk.mjs pairVerdict, s992's.
 * Returns { comparable, ok, reasons }.
 */
export function acceptPairVerdict(a, b) {
  const reasons = [];
  for (const [r, s] of [['webgl2', a], ['webgpu', b]]) {
    if (!Number.isFinite(s?.viewDist)) reasons.push(`the ${r} shot has no view distance on record (a pass shot unpinned, or no mirror): not known to be the same picture`);
  }
  const skyOf = (s) => (s?.settled ? s.sky ?? null : null);
  const pv = pairVerdict({ viewDist: a?.viewDist, sky: skyOf(a) }, { viewDist: b?.viewDist, sky: skyOf(b) });
  reasons.push(...pv.reasons);
  return { comparable: reasons.length === 0, ok: reasons.length === 0, reasons };
}

/** OT3-1193: how alike a pair has to be that was held still on both renderers (views without rain or waves reach 0.976 to 0.998). */
export const STILL_SSIM = 0.97;

/**
 * OT3-1193: rain, waves and rings are not the same twice, so such a pair reached 0.80 to 0.87 with nothing wrong, and a
 * fault of one renderer passed too. A shot taken with `still` (_webgpuab.mjs holdStill, omw_debug_still) shows the same
 * drops and rings in every run, so this pair can be judged. `a` and `b` are the shot records, `ssim` theirs (none: not
 * compared). Returns the reasons it fails: [] for a pair nobody asked to hold. A hold that did not take fails too.
 */
export function stillPairVerdict(a, b, ssim) {
  if (!a?.still && !b?.still) return [];
  const loose = [['webgl2', a], ['webgpu', b]].filter(([, s]) => !s?.still?.held).map(([r, s]) => `the ${r} shot was not held still (${s?.still?.reason ?? 'nobody asked'})`);
  if (loose.length) return loose;
  if (!Number.isFinite(ssim)) return ['held still on both, but not compared'];
  return ssim >= STILL_SSIM ? [] : [`held still on both, and yet ssim ${ssim} is under ${STILL_SSIM}: the renderers draw it differently`];
}

// OT3-1029 (round 7): the maintainer's bar (2026-11-30) is WebGPU at most WebGL2's frame time, and
// round 7's target 0.9x of it on the same views. Every comparable pair of a pass (same engine, same
// pinned view distance, same sky: acceptPairVerdict) has a frame p50 on each renderer: the ratio
// webgpu / webgl2 per pair, their median and the worst, and whether every pair is at or under the
// target. A measurement, logged for the ticket: it does not fail a pass (s992 and s989 are the gate).
export const SPEED_TARGET = 0.9;
export function speedSummary(rows, target = SPEED_TARGET) {
  const ratios = [];
  for (const r of rows ?? []) {
    const gl = Number(r?.gl?.p50), gpu = Number(r?.gpu?.p50);
    if (!(gl > 0) || !(gpu > 0) || (r.reasons && r.reasons.length)) continue; // not comparable
    ratios.push({ view: r.view, ratio: Math.round((gpu / gl) * 1000) / 1000, gl, gpu });
  }
  if (!ratios.length) return { pairs: 0, ratios, median: null, worst: null, met: false, line: 'speed: no comparable pair with a frame p50 on both renderers' };
  const sorted = ratios.map((x) => x.ratio).sort((a, b) => a - b);
  const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : Math.round(((sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) * 1000) / 1000;
  const worst = ratios.reduce((w, x) => (x.ratio > w.ratio ? x : w));
  const met = ratios.every((x) => x.ratio <= target);
  const line = `speed (OT3-1029): frame p50 webgpu/webgl2 over ${ratios.length} pair(s): median ${median}, worst ${worst.ratio} (${worst.view}); `
    + `target <= ${target}: ${met ? 'met on every pair' : `missed on ${ratios.filter((x) => x.ratio > target).map((x) => `${x.view} ${x.ratio}`).join(', ')}`}`;
  return { pairs: ratios.length, ratios, median, worst: worst.ratio, met, line };
}

/** The sky the engine draws, from the skyWeather mirror's text ({ current, next, transition }), or
 *  null (indoors, no mirror, unreadable). */
export function skyOf(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  try {
    const s = JSON.parse(String(raw));
    return s && Number.isFinite(s.current) ? s : null;
  } catch { return null; }
}

/**
 * The log-line census: for each spec { name, re }, the distinct matching lines of `lines`
 * (trimmed). Returns { found: { name: [lines] }, missing: [names with none] }.
 */
export function lineCensus(lines, specs) {
  const found = {}, missing = [];
  for (const s of specs) {
    const m = [...new Set((lines ?? []).filter((l) => s.re.test(String(l))).map((l) => String(l).trim()))];
    found[s.name] = m;
    if (!m.length) missing.push(s.name);
  }
  return { found, missing };
}

/** A region (fractions of the frame, { x0, x1, y0, y1 }) cut out of a decoded RGBA image. */
export function cropImage(img, region) {
  const x0 = Math.max(0, Math.floor(region.x0 * img.width)), x1 = Math.min(img.width, Math.ceil(region.x1 * img.width));
  const y0 = Math.max(0, Math.floor(region.y0 * img.height)), y1 = Math.min(img.height, Math.ceil(region.y1 * img.height));
  if (x1 <= x0 || y1 <= y0) throw new Error('an empty region');
  const w = x1 - x0, h = y1 - y0;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * img.width + x0) * 4;
    data.set(img.data.subarray(from, from + w * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

/**
 * The stats of a band of sky (a cropped region): { meanLum, dominant, colours, drawn }. A sky band
 * is allowed few colours (a clear gradient); it is drawn when neither black, white nor one flat
 * fill (a frame the engine never drew is the page's clear colour: one value everywhere).
 */
export function bandStats(img) {
  const counts = new Map();
  let lum = 0;
  const n = img.width * img.height;
  for (let i = 0; i < n; i++) {
    const o = i * 4, r = img.data[o], g = img.data[o + 1], b = img.data[o + 2];
    const k = (r >> 3) << 10 | (g >> 3) << 5 | (b >> 3);
    counts.set(k, (counts.get(k) || 0) + 1);
    lum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  let top = 0;
  for (const c of counts.values()) if (c > top) top = c;
  const meanLum = Number((lum / n).toFixed(1)), dominant = Number((top / n).toFixed(4));
  return { meanLum, dominant, colours: counts.size, drawn: meanLum > 4 && meanLum < 250 && dominant < 0.97 && counts.size >= 4 };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 1000) / 10}%` : '-');
const ms = (x) => (Number.isFinite(x) ? `${x} ms` : '-');

/**
 * The contact sheet: one row per shot, WebGL2 | WebGPU | the heat map, with the ssim, the share
 * of differing pixels, each side's frame time and the notes each pass wrote for the shot. NOT a
 * verdict on the pictures (s989's provisional thresholds, ssim >= 0.80 and <= 10 % differ, are
 * printed for orientation). rows: [{ view, what, webgl2, webgpu, diff, ssim, diffShare, gl, gpu,
 * notes: [strings], viewDist: { webgl2, webgpu }, reasons, error }]. `reasons` (acceptPairVerdict:
 * two view distances or skies) are printed in bold: those ARE failures of the pass (OT3-1013).
 */
export function acceptSheet(rows, { title, intro = '', engine = '', when = '' } = {}) {
  const body = rows.map((r) => `<tr><th>${esc(r.view)}<div class="w">${esc(r.what ?? '')}</div>`
    + `<div class="n">${r.error ? esc(r.error) : `ssim ${r.ssim} · ${pct(r.diffShare)} differ${r.ssim >= 0.8 && r.diffShare <= 0.1 ? '' : ' · <b>outside s989\'s provisional thresholds</b>'}`}</div>`
    + `${r.reasons?.length ? `<div class="n"><b>${r.reasons.map(esc).join('; ')}</b></div>` : ''}`
    + `<div class="n">WebGL2 p50 ${ms(r.gl?.p50)} p95 ${ms(r.gl?.p95)} · WebGPU p50 ${ms(r.gpu?.p50)} p95 ${ms(r.gpu?.p95)}</div>`
    + `<div class="n">view distance WebGL2 ${esc(r.viewDist?.webgl2 ?? '-')} · WebGPU ${esc(r.viewDist?.webgpu ?? '-')}</div>`
    + (r.notes ?? []).map((n) => `<div class="n">${esc(n)}</div>`).join('') + '</th>'
    + `<td><img src="${esc(r.webgl2)}" alt="webgl2 ${esc(r.view)}"></td><td><img src="${esc(r.webgpu)}" alt="webgpu ${esc(r.view)}"></td>`
    + `<td>${r.diff ? `<img src="${esc(r.diff)}" alt="diff ${esc(r.view)}">` : '-'}</td></tr>`).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{font:14px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}
table{border-collapse:collapse}th,td{border:1px solid #8884;padding:6px;vertical-align:top}th{text-align:left;width:18em}
img{width:420px;max-width:30vw;height:auto;display:block}.w{font-weight:normal;opacity:.8;margin:4px 0}.n{font-weight:normal;font-size:12px}</style>
<h1>${esc(title)}: WebGL2 | WebGPU | difference</h1>
<p>${esc(intro)} Engine ${esc(engine)}${when ? `, ${esc(when)}` : ''}. Judge by eye; the numbers are orientation, not a verdict.</p>
<table><tr><th>shot</th><th>WebGL2</th><th>WebGPU</th><th>difference (heat map)</th></tr>
${body}
</table>
`;
}

// ---- OT3-249 (WG7): s1000, sky and weather ---------------------------------------------------

/** Weather indices on the wire (look-ab.mjs WEATHER, core.weather.records order). */
export const SKY_WEATHER = { clear: 0, cloudy: 1, foggy: 2, overcast: 3, rain: 4, thunder: 5, ash: 6, blight: 7, snow: 8, blizzard: 9 };

/** The regions the sky is forced in: the Seyda Neen start is Bitter Coast (look-ab.mjs REGIONS). */
export const SKY_REGIONS = ['Bitter Coast Region', 'Ascadian Isles Region'];

/** Where the sky views stand: the ?start=Seyda Neen spot (look-ab.mjs SPOTS.spawn), snapped onGround. */
export const SKY_SPOT = { x: -12288, y: -69632, z: 120 };

/**
 * The sky views (degrees, the engine's convention: yaw 0 = north (+y), 90 = east; pitch > 0 looks
 * down). The up view keeps the horizon and some land in the frame (pitch -15 with a 60 degree
 * vertical fov), so a dark sky still reads as a rendered scene. OT3-249: there is no south-up any
 * more: from the spawn, south is the porch beside it (webgpu-b7c6786: a post, a stone wall and the
 * porch roof's underside filled the frame, the sky only in its corners); east is the open sky over
 * the street (the same run's dawn-east-up: half the frame sky, clouds, the tree line).
 */
export const SKY_VIEWS = {
  'east-up': { yaw: 90, pitch: -15, what: 'east over the street into the sky: the sun rising, clouds, the moons at night' },
  street: { yaw: 78.7, pitch: 3.7, what: 'east down the street (s990): the horizon, fog colour, rain/ash particles against the buildings' },
};

/**
 * The sky states, in the order the pass reaches them (the clock only moves forward: rest:).
 * hour: game hour; weather: a SKY_WEATHER name forced in SKY_REGIONS; views: SKY_VIEWS names;
 * particles: precipitation is on screen (the WebGPU pass judges the weather particle modules and
 * the vertex ring there); capture: the ?shaderlog=1 keys are read after the state (the inferred
 * weather keys, OT3-249; weatherKey: the defines its weather particles' keys carry: the rain is
 * built in code without a soft effect, the NIF effects have one); transition: a shot of that view TRANSITION_S after the weather was
 * forced (mid-transition, by eye only); flashes: a series of quick shots for lightning (reported).
 * dim (OT3-249): the shots are judged as dim views (webgpu-walk.mjs isScene's night rule: one
 * colour at 5 bits, not 4): dawn and the storms are dark and grey on both renderers by design
 * (webgpu-b7c6786: dawn 190-193 colours at 4 bits with 47-58% in one bucket, the storms 190-197,
 * every one of them 13-30% at 5 bits), and a frame the engine never drew stays above 90% there.
 * still (OT3-1193): the settled shots are taken with rain and lightning held, and their pairs judged (stillPairVerdict).
 * Not the ash: its storm is a NIF effect, which draws its chances elsewhere.
 */
export const SKY_STATES = [
  { name: 'dawn', hour: 6, weather: 'clear', views: ['east-up', 'street'], dim: true },
  { name: 'noon', hour: 12, weather: 'clear', views: ['east-up', 'street'] },
  { name: 'night', hour: 23, weather: 'clear', views: ['east-up', 'street'], night: true },
  { name: 'rain', hour: 12, weather: 'rain', views: ['street', 'east-up'], particles: true, capture: true, transition: 'street', dim: true, still: true, weatherKey: { softParticles: '0' } },
  { name: 'thunder', hour: 12, weather: 'thunder', views: ['street'], particles: true, flashes: 'east-up', dim: true, still: true },
  { name: 'ash', hour: 12, weather: 'ash', views: ['street', 'east-up'], particles: true, capture: true, transition: 'street', dim: true, weatherKey: { softParticles: '1' } },
];

/**
 * OT3-249: has the sky this engine draws reached weather index `want`? `raw` is the page mirror
 * window.omw.state.skyWeather (world.lua mirror: JSON { current, next, transition } in wire
 * indices; '' indoors). A ChangeWeather while a transition runs is QUEUED behind it
 * (WeatherManager::addWeatherTransition), and webgpu-b7c6786's s1001 shot its "Clear" bay in the
 * rain the region was turning to, so a fixed wait proves nothing. Returns { mirror: false } on an
 * engine without the mirror (undefined/null), else { mirror: true, arrived, sky, reason }.
 */
export function skyArrived(raw, want) {
  if (raw === undefined || raw === null) return { mirror: false, arrived: false, sky: null, reason: 'no skyWeather mirror (an engine baked before OT3-249: rebake)' };
  let sky = null;
  try { sky = raw === '' ? null : JSON.parse(String(raw)); } catch { sky = null; }
  if (!sky || !Number.isFinite(sky.current)) return { mirror: true, arrived: false, sky, reason: raw === '' ? 'no sky here (indoors)' : `an unreadable sky mirror: ${String(raw).slice(0, 80)}` };
  const name = (i) => Object.keys(SKY_WEATHER).find((k) => SKY_WEATHER[k] === i) ?? String(i);
  const turning = Number.isFinite(sky.next) && sky.next !== sky.current;
  const arrived = sky.current === want && !turning;
  const reason = arrived ? null
    : `the engine draws ${name(sky.current)}${turning ? `, turning to ${name(sky.next)} (transition ${sky.transition ?? '?'})` : ''}, not ${name(want)}`;
  return { mirror: true, arrived, sky, reason };
}

/** How long a forced weather may take to arrive (s): a transition already running (Rain, Clear:
 *  Transition_Delta .015, 67 s) and the queued one after it, with a margin. */
export const SKY_ARRIVE_S = 180;

/** The chargen leg: a new character off the prison ship (the hatch, chargen_shipdoor's DODT
 *  -8482,-73627,320 on the deck in -2,-9, Morrowind.esm), the sky over the bay, then with the
 *  race window open (ui:ChargenRace). Multiplayer never pauses the world for a menu (player.lua
 *  disableMenuPause), so this is chargen's sky behind its window, not a paused simulation. */
export const CHARGEN = {
  ship: 'Imperial Prison Ship',
  // OT3-249: the page's cell mirror is shared.cellKeyOf: an interior's name LOWER-CASED
  // ("imperial prison ship"). webgpu-b7c6786's chargen leg waited 300 s for "Imperial Prison Ship"
  // on a client that had been on the ship since its join.
  shipKey: 'imperial prison ship', deck: { x: -8482, y: -73627, z: 320 }, deckCell: '-2,-9',
  view: { yaw: 180, pitch: -12, what: 'chargen: off the prison ship, south over the bay into the sky' },
  raceMode: 'ChargenRace',
  // The race window is centred (640x433 GUI px at 1280x720): the sky above it is what is judged.
  skyBand: { x0: 0.04, x1: 0.96, y0: 0.07, y1: 0.19 },
};

/** The name of a sky shot: <state>-<view> (and chargen-deck, chargen-race). */
export const skyShot = (state, view) => `${state}-${view}`;

/** The states a selection keeps (S1000_STATES, names; empty = all), in plan order. */
export function skyPlan(only = []) {
  const keep = (only ?? []).map((s) => String(s).trim()).filter(Boolean);
  for (const k of keep) if (!SKY_STATES.some((s) => s.name === k)) throw new Error(`unknown sky state "${k}" (s1000 knows ${SKY_STATES.map((s) => s.name).join(', ')})`);
  const states = SKY_STATES.filter((s) => !keep.length || keep.includes(s.name));
  for (const s of states) for (const v of [...s.views, s.transition, s.flashes].filter(Boolean)) if (!SKY_VIEWS[v]) throw new Error(`${s.name}: unknown view ${v}`);
  return states;
}

/** Every shot name of a plan, in the order taken (chargen last when `chargen`). */
export function skyShots(states, { chargen = true } = {}) {
  const out = [];
  for (const s of states) {
    if (s.transition) out.push(skyShot(s.name, `${s.transition}-turning`));
    for (const v of s.views) out.push(skyShot(s.name, v));
  }
  if (chargen) out.push('chargen-deck', 'chargen-race');
  return out;
}

// A permutation key as ShaderManager records it (globalThis.__omwShaderKeys, shadermanager.cpp:
// the template, then |define=value in the material's own define map's order).
function keyParts(key) {
  const [t, ...kv] = String(key).split('|');
  const d = {};
  for (const x of kv) { const i = x.indexOf('='); if (i > 0) d[x.slice(0, i)] = x.slice(i + 1); }
  return { template: t.replace(/^compatibility\//, ''), defines: d };
}

/**
 * A weather particle's permutation: sky.cpp gives every precipitation system simpleLighting
 * (the rain, createRain; the NIF snow/ash/blight effects), and they are particles; no other
 * system has both (permutations.mjs OBJECT_MATERIALS 'weather particle*').
 */
export function isWeatherKey(key) {
  const { template, defines } = keyParts(key);
  return /^objects\.(vert|frag)$/.test(template) && defines.particle === '1' && defines.simpleLighting === '1';
}

/**
 * The inferred weather keys against a capture: `captured` the keys the engine recorded during a
 * weather state (new since it began), `known` every key the WG5 corpus expands
 * (permutations.mjs permutations() + wgsl/captured-keys.txt, at head). Returns { weather: the
 * captured weather keys, earlier, missing: those the corpus lacks, ok } — ok when at least one
 * weather key was captured and none is missing (no weather key at all: the particles never drew a
 * material).
 * OT3-1029 (round 10): ShaderManager records a key once a page, when the permutation is first
 * compiled. s1000's WebGL2 pass on 0b1ef2a7 booted under the Bitter Coast's own weather (Clear
 * took 90 s to arrive for dawn) and compiled the rain's program then: the rain state recorded
 * nothing new ("no weather particle permutation while it fell") with the rain's two keys in the
 * page's list all along. So when the state recorded no weather key of its own, the weather keys
 * the page recorded `earlier` count (earlier: how many). `want` ({ define: value }, the state's
 * weatherKey) keeps only the keys of this state's particles (the rain's softParticles=0, the NIF
 * effects' 1), so an earlier state's particles never stand in for this one's.
 */
export function weatherKeyCheck(captured, known, { earlier = [], want = null } = {}) {
  const have = new Set(known ?? []);
  const ours = (k) => isWeatherKey(k) && (!want || Object.entries(want).every(([n, v]) => keyParts(k).defines[n] === String(v)));
  const fresh = [...new Set((captured ?? []).filter(ours))];
  const before = fresh.length ? [] : [...new Set((earlier ?? []).filter(ours))];
  const weather = fresh.length ? fresh : before;
  const missing = weather.filter((k) => !have.has(k));
  return { weather, earlier: before.length, missing, ok: weather.length > 0 && missing.length === 0 };
}

// What the WebGPU console says about the sky's particles (wgpu_scene.cpp):
//   "[gpu] wgsl miss: <template> <hash16>"   a module the bake does not have (the draw is skipped);
//   "[gpu] vertex ring full: chained buffer <i> (... bytes, ... in all) mid-frame[ after warm-up]"
//                                            a buffer created mid-frame (syncRing);
//   "[gpu] vertex ring grown to <n> bytes (one buffer)[ after warm-up]"  the consolidation after it.
export const WGSL_MISS_RE = /\[gpu\] wgsl (?:miss|fallback(?=.*\(nearest; )): (\S+) (\S+)/; // the second: finding 1354
export const RING_CHAIN_RE = /\[gpu\] vertex ring full: chained buffer/;
export const RING_GROWN_RE = /\[gpu\] vertex ring grown to/;

/**
 * The particle verdict of one weather state on the WebGPU pass, from the [gpu] lines logged while
 * it was on screen (`lines`, after the weather settled): no particle module missing (an objects
 * miss: rain, ash and the NIF effects are objects permutations), and no vertex-ring buffer created
 * while it held (the particles stream through the one reused ring: "no per-frame buffer creation").
 * Returns { ok, misses: [lines], chains: n, problems: [] }.
 */
export function particleVerdict(lines) {
  const ls = (lines ?? []).map(String);
  const misses = [...new Set(ls.filter((l) => WGSL_MISS_RE.test(l) && /objects\.(vert|frag)/.test(l)).map((l) => l.trim()))];
  const chains = ls.filter((l) => RING_CHAIN_RE.test(l)).length;
  const problems = [];
  if (misses.length) problems.push(`${misses.length} objects module(s) missing while it rained: ${misses.slice(0, 3).join(' | ')}`);
  if (chains) problems.push(`the vertex ring created ${chains} buffer(s) while the particles were steady (a buffer per frame?)`);
  return { ok: problems.length === 0, misses, chains, problems };
}

/** The lightning watch: the mean luminance of quick shots in a thunderstorm -> { n, min, max, spread }. */
export function flashSeries(lums) {
  const v = (lums ?? []).map(Number).filter(Number.isFinite);
  if (!v.length) return { n: 0, min: null, max: null, spread: null };
  const min = Math.min(...v), max = Math.max(...v);
  return { n: v.length, min, max, spread: Number((max - min).toFixed(1)) };
}

// ---- OT3-250 (WG8): s1001, water ------------------------------------------------------------

/** The bearing (degrees, yaw 0 = north (+y), 90 = east) from `from` to `to` (webgpu-walk.mjs yawTo). */
const bearing = (from, to) => Math.round(((Math.atan2(to.x - from.x, to.y - from.y) * 180) / Math.PI) * 100) / 100;

/**
 * Where the water views stand (Morrowind.esm): the ?start=Seyda Neen spot (look-ab.mjs
 * SPOTS.spawn), and knee-deep beside the Seyda Neen docks in -2,-9 (LAND VHGT: the seabed at -32
 * under the water at 0, at -9856,-73216; the dock pilings stand at -9827,-72706 and the prison
 * ship's deck hatch, chargen_shipdoor's DODT, at -8482,-73627). snapto: lands onGround: the seabed.
 */
export const WATER_SPOTS = {
  spawn: { x: -12288, y: -69632, z: 120 },
  wade: { x: -9856, y: -73216, z: 120 },
};
export const WATER_SHIP = { x: -8482, y: -73627 };

/**
 * The interior with water: Shunned Shipwreck, Cabin (Morrowind.esm CELL: interior, has water,
 * water height 50; no actor or levelled creature in it). Reached by PositionCell (a quest's way,
 * _trib.mjs jump) at the spot its own door leads to (the exterior door's DODT 4078,4263,55.5, rot
 * 1.6 rad: facing east into the cabin, the cabin mesh's origin at 4310,4125). The cabin is flooded
 * to 50: its table (-5), stool (-22) and chest (-15) stand under the water, so the player arrives
 * at the surface.
 */
export const WATER_INTERIOR = { cell: 'Shunned Shipwreck, Cabin', at: { x: 4078, y: 4263, z: 56 }, waterLevel: 50, via: 'fargoth' };

/**
 * OT3-1029 (round 10): what the cabin views look at. The cabin's furniture, from Morrowind.esm's
 * CELL refs: furn_de_ex_table_02 4055,4050,-5; furn_de_ex_stool_02 4099,4019,-22;
 * com_chest_02_l_weap_01 4238,4101,-15; barrel_shoes 4141,4113,-7; misc_com_bottle_06 4015,4087,-24;
 * the lantern (light_com_lantern_01) hangs at 4020,4181,125, between the door and them. Their
 * middle, ~190 u SOUTH of the arrival (bearing ~170). The old views faced east (yaw 92, the
 * door's own rotation) into the hull wall a few feet away: 137-138 colours, lum 19, on both
 * renderers on 0b1ef2a7 (below the dim rule's 150: "not a rendered scene"); the body sinks to the
 * cabin floor (z ~2.5 under the water at 50), the eye ~100 u above it.
 */
export const WATER_CABIN_LOOK = { x: 4110, y: 4074 };
const toCabin = bearing(WATER_INTERIOR.at, WATER_CABIN_LOOK);

const toShip = bearing(WATER_SPOTS.wade, WATER_SHIP);

/**
 * The water views, in the order the pass reaches them (degrees, pitch > 0 looks down). dim
 * (OT3-250): judged as a dim view (isScene's 5-bit rule), as s1000's dawn and storms: the ripples
 * look straight down at one water surface (webgpu-b7c6786 WebGL2: 51% of the frame in one 4-bit
 * bucket, 18% at 5 bits) and the flooded cabin is a dark interior over dark water (166-171
 * colours, 50-86% at 4 bits, 21-42% at 5 bits), on both renderers; a void stays above 90%.
 * still (OT3-1193): waves and rings held, the pair judged (stillPairVerdict). Not the cabin: its lantern flickers by chance.
 */
export const WATER_VIEWS = [
  { name: 'bay', spot: 'spawn', still: true, yaw: -161.6, pitch: 4.1, what: 'Seyda Neen, south down onto the bay (s990): the waterline and what the water reflects' },
  { name: 'shore', spot: 'spawn', still: true, yaw: 116.6, pitch: 2.1, what: 'Seyda Neen, east along the shoreline (s990): the docks and the shore across the water' },
  { name: 'dock', spot: 'wade', still: true, yaw: toShip, pitch: 10, what: 'knee-deep beside the docks, towards the prison ship: its reflection, the pilings through the water' },
  { name: 'ripples', spot: 'wade', still: true, yaw: toShip, pitch: 40, ripples: true, dim: true, what: 'down at the water round the feet, a wake going round them: the ripples' },
  { name: 'cabin', interior: true, yaw: toCabin, pitch: 10, dim: true, what: 'inside the flooded Shunned Shipwreck cabin, towards its furniture under the lantern: interior water, its reflection of the cabin' },
  { name: 'cabin-down', interior: true, yaw: toCabin, pitch: 25, dim: true, what: 'down into the flooded cabin: the table, stool, chest and barrel under the water (refraction)' },
];

// What the WebGPU console says about the water (the engine's own printf lines):
//   omw_webgpu.cpp            "[gpu] features: have=<a,b,..> missing=<c,..>" (the adapter's optional
//                             features the device was created with, kFeatures);
//   wgpu_scene.cpp            "[gpu] water clip plane: clip-distances|discard" (once per mode, the
//                             first water RTT pass with a clipPlane; scene_logic clipModeName);
//   osg_wgpu_bridge.cpp       "[gpu] ripples: compute" (once, the first RipplesSurface dispatch).
export const FEATURES_RE = /\[gpu\] features: have=(\S+) missing=(\S+)/;
export const CLIP_RE = /\[gpu\] water clip plane: (clip-distances|discard|none)/;
export const RIPPLES_RE = /\[gpu\] ripples: compute/;

/** The device's features from the last "[gpu] features:" line: { have: [], missing: [] }, or null. */
export function parseFeatures(lines) {
  let m = null;
  for (const l of lines ?? []) { const x = FEATURES_RE.exec(String(l)); if (x) m = x; }
  if (!m) return null;
  const list = (s) => (s === 'none' ? [] : s.split(',').filter(Boolean));
  return { have: list(m[1]), missing: list(m[2]) };
}

/**
 * The clip plane on WebGPU (OT3-250 acceptance: clip-distances used when the adapter has it, the
 * uniform-discard fallback kept otherwise): from the WebGPU client's [gpu] lines. With the
 * feature, a "clip-distances" line must appear (a "discard" line beside it is a vertex module
 * without its .clip variant: noted, not failed); without it, "discard" and never "clip-distances".
 * No clip line at all: the reflection/refraction cameras never drew. Returns { modes,
 * clipDistances (the feature: true/false/null when no features line), ok, reason, note }.
 */
export function clipVerdict(lines) {
  const modes = [...new Set((lines ?? []).map((l) => CLIP_RE.exec(String(l))?.[1]).filter(Boolean))];
  const f = parseFeatures(lines);
  const clipDistances = f ? f.have.includes('clip-distances') : null;
  const out = { modes, clipDistances, ok: false, reason: null, note: null };
  if (!modes.length) { out.reason = 'no "[gpu] water clip plane:" line: no water reflection/refraction pass drew on WebGPU'; return out; }
  if (clipDistances === true) {
    out.ok = modes.includes('clip-distances');
    if (!out.ok) out.reason = `the device has clip-distances but the water passes clipped by ${modes.join(', ')} (no .clip vertex variant in the bake?)`;
    else if (modes.includes('discard')) out.note = 'some vertex modules have no .clip variant and discard instead';
  } else if (clipDistances === false) {
    out.ok = modes.includes('discard') && !modes.includes('clip-distances');
    if (!out.ok) out.reason = `the device lacks clip-distances, yet the water passes logged ${modes.join(', ')}`;
  } else {
    out.ok = true;
    out.note = 'no "[gpu] features:" line: the mode is not checked against the adapter';
  }
  return out;
}

/** Ripples on the compute path (OT3-250): the "[gpu] ripples: compute" line. { ok, line, reason }. */
export function ripplesVerdict(lines) {
  const line = (lines ?? []).map(String).find((l) => RIPPLES_RE.test(l)) ?? null;
  return { ok: !!line, line: line ? line.trim() : null, reason: line ? null : 'no "[gpu] ripples: compute" line: the ripple simulation never ran on the compute path' };
}

// ---- OT3-251 (WG9): s1002, shadows ----------------------------------------------------------

/** Where the shadow views stand (look-ab.mjs SPOTS): the Seyda Neen start, and the hilltop one
 *  cell north-east of it, the highest land near Seyda Neen (cell -1,-8): the shadow casters
 *  nearest the light's near plane are up there. */
export const SHADOW_SPOTS = {
  spawn: { x: -12288, y: -69632, z: 120 },
  hill: { x: -7737, y: -59620, z: 6000 },
};

/**
 * The shadow views, in the order the pass reaches them (the clock only moves on: noon, then the
 * late afternoon). `turn`: the shimmer leg runs there (a still control, then a slow yaw out and
 * back with strip frames, then the pose again), so it is shot three times: <name> (before),
 * <name>-still and <name>-turn.
 */
export const SHADOW_VIEWS = [
  { name: 'ground', spot: 'spawn', hour: 12, yaw: 36.9, pitch: 20.1, turn: true, what: 'the ground among the Seyda Neen buildings at noon, where their shadows fall (s990/s993): the shimmer leg' },
  { name: 'street', spot: 'spawn', hour: 12, yaw: 78.7, pitch: 3.7, what: 'east down the street at noon: buildings, NPCs and their shadows at distance' },
  { name: 'hill-slope', spot: 'hill', hour: 12, yaw: -132.9, pitch: 22, what: 'from the hilltop down the lit slope at noon: acne on terrain close to the light\'s near plane' },
  // OT3-1600: `dim` -- the frame is one terrain texture filling the screen, so it has few colours by
  // design: hbada13b8 (and 91d737a5) drew it correctly on both renderers at 199 colours, 24 % in one
  // 4-bit bucket, 10 % at 5 bits, lum 49, and the day rule's > 200 colours failed it every run. The
  // dim rule (5-bit bucket, lum > 4) still fails a black, flat or white frame.
  { name: 'hill-ground', spot: 'hill', hour: 12, yaw: -132.9, pitch: 55, dim: true, what: 'the ground at the feet on the hilltop at noon: self-shadowing on the highest land' },
  { name: 'ground-low', spot: 'spawn', hour: 17, yaw: 36.9, pitch: 20.1, what: 'the same ground in the late afternoon: long shadows, grazing light (acne, peter-panning)' },
  { name: 'street-low', spot: 'spawn', hour: 17, yaw: 78.7, pitch: 3.7, what: 'down the street in the late afternoon: long shadows across it' },
];

/** The shimmer leg: s993's slow yaw (shadow-swim.mjs turnSchedule: 60 deg out and back at
 *  10 deg/s in 5 deg steps, a half-size strip frame at each). */
export const SHIMMER_TURN = { awayDeg: 60, stepDeg: 5, rateDegS: 10 };

/** Every shot name of the plan, in the order taken. */
export function shadowShots(views = SHADOW_VIEWS) {
  return views.flatMap((v) => (v.turn ? [v.name, `${v.name}-still`, `${v.name}-turn`] : [v.name]));
}

/** The numbers the two renderers' shimmer is read by (shadow-swim.mjs viewSummary fields). */
export const SHIMMER_METRICS = ['turnStepP50', 'turnStepP95', 'turnPathMax', 'turnReturn'];
/** How much more (absolute share of the ground mask) WebGPU may change than WebGL2 and still not shimmer more. */
export const SHIMMER_TOL = 0.01;

/**
 * WebGPU's shimmer against WebGL2's on the same view and camera turn (each a viewSummary: the
 * turn steps with the yaw removed, the same yaw out and back, the return to the pose): "not
 * worse" when every metric is within `tol` of WebGL2's (OT3-251: the stabilisation still holds).
 * `still` is the control (standing): reported beside, never judged. Returns { ok (null when a
 * metric is missing on either side), worse: [], missing: [], delta: {}, stillDelta }.
 */
export function shimmerVerdict(gl, gpu, tol = SHIMMER_TOL) {
  const delta = {}, worse = [], missing = [];
  for (const m of SHIMMER_METRICS) {
    const x = gpu?.[m], y = gl?.[m];
    if (!Number.isFinite(x) || !Number.isFinite(y)) { delta[m] = null; missing.push(m); continue; }
    delta[m] = Number((x - y).toFixed(4));
    if (x - y > tol) worse.push(`${m} ${x} vs WebGL2 ${y}`);
  }
  const stillDelta = Number.isFinite(gpu?.still) && Number.isFinite(gl?.still) ? Number((gpu.still - gl.still).toFixed(4)) : null;
  return { ok: missing.length ? null : worse.length === 0, worse, missing, delta, stillDelta };
}

// What the WebGPU console says about the shadow maps (the engine's own printf lines):
//   wg_shadows.cpp createShadowMap  "[gpu] shadow map <label>: <R>x<R> x<L> depth32float (<B> bytes)"
//                                   (each cascade array created; label omw-shadow-array-<group>);
//   wgpu_scene.cpp logShadowMemory  "[gpu] shadow maps: <A> arrays, <C> cascades, <B> bytes (WebGL2,
//                                   same cascades: <W> bytes)" (on every change);
//   wg_glquiet.cpp                  "[gpu] hidden GL quiet: on (frame N): ..." (OT3-920: the hidden
//                                   WebGL2 context keeps 1x1 RTTs, so it holds no second copy).
export const SHADOW_ARRAY_RE = /\[gpu\] shadow map (\S+): (\d+)x(\d+) x(\d+) depth32float \((\d+) bytes\)/;
export const SHADOW_SUM_RE = /\[gpu\] shadow maps: (\d+) arrays, (\d+) cascades, (\d+) bytes \(WebGL2, same cascades: (\d+) bytes\)/;
export const GL_QUIET_RE = /\[gpu\] hidden GL quiet: on/;

/** The shadow-map lines of a console: { arrays: [{ label, res, layers, bytes }], summaries: [{ arrays, cascades, webgpuBytes, webgl2Bytes }], quiet }. */
export function parseShadowLines(lines) {
  const arrays = [], summaries = [];
  let quiet = false;
  for (const l of (lines ?? []).map(String)) {
    const a = SHADOW_ARRAY_RE.exec(l);
    if (a) arrays.push({ label: a[1], res: Number(a[2]), height: Number(a[3]), layers: Number(a[4]), bytes: Number(a[5]) });
    const s = SHADOW_SUM_RE.exec(l);
    if (s) summaries.push({ arrays: Number(s[1]), cascades: Number(s[2]), webgpuBytes: Number(s[3]), webgl2Bytes: Number(s[4]) });
    if (GL_QUIET_RE.test(l)) quiet = true;
  }
  return { arrays, summaries, quiet };
}

/**
 * Shadow-map memory on WebGPU against WebGL2 at the same setting (OT3-251 acceptance: measured,
 * and no larger): both lines logged, every array RxR x L depth32float of 4 bytes a texel at the
 * page's [Shadows] shadow map resolution (`resolution`, from /settings.cfg; unchecked when
 * unknown), the last summary's WebGPU bytes no more than its WebGL2 bytes, and the hidden GL
 * context quiet (else it holds the cascades a second time, OT3-920). Returns { ok, problems: [],
 * arrays, last, quiet, mib: { webgpu, webgl2 } }.
 */
export function shadowMemoryVerdict(lines, { resolution = null } = {}) {
  const { arrays, summaries, quiet } = parseShadowLines(lines);
  const problems = [];
  const last = summaries.at(-1) ?? null;
  if (!arrays.length) problems.push('no "[gpu] shadow map omw-shadow-array-N: ..." line: no cascade array was created (no cascade pass drew?)');
  for (const a of arrays) {
    if (a.res !== a.height) problems.push(`${a.label}: not square (${a.res}x${a.height})`);
    if (a.bytes !== a.res * a.height * a.layers * 4) problems.push(`${a.label}: ${a.bytes} bytes is not ${a.res}x${a.height} x${a.layers} x 4`);
    if (Number.isFinite(resolution) && resolution > 0 && a.res !== resolution) problems.push(`${a.label}: ${a.res}x${a.res}, but the page set shadow map resolution ${resolution}`);
  }
  if (!last) problems.push('no "[gpu] shadow maps: ... (WebGL2, same cascades: ...)" line: the memory was never measured');
  else if (last.webgpuBytes > last.webgl2Bytes) problems.push(`the shadow maps take ${last.webgpuBytes} bytes on WebGPU, more than WebGL2's ${last.webgl2Bytes} at the same cascades`);
  if (!quiet) problems.push('no "[gpu] hidden GL quiet: on" line: the hidden WebGL2 context may hold every cascade a second time (OT3-920)');
  const mib = (b) => (Number.isFinite(b) ? Math.round((b / 1048576) * 10) / 10 : null);
  return { ok: problems.length === 0, problems, arrays, last, quiet, mib: { webgpu: mib(last?.webgpuBytes), webgl2: mib(last?.webgl2Bytes) } };
}

/**
 * Speckle in a region (fractions of the frame): the mean absolute 4-neighbour Laplacian of the
 * luminance, 0..255. Shadow acne is a fine light/dark pattern on lit surfaces, so it raises this
 * against the same view on the other renderer; texture detail raises it too, so it is reported
 * beside the picture, never a verdict on its own.
 */
export function speckle(img, region) {
  const x0 = Math.max(1, Math.floor(region.x0 * img.width)), x1 = Math.min(img.width - 1, Math.ceil(region.x1 * img.width));
  const y0 = Math.max(1, Math.floor(region.y0 * img.height)), y1 = Math.min(img.height - 1, Math.ceil(region.y1 * img.height));
  const L = (x, y) => { const o = (y * img.width + x) * 4; return 0.299 * img.data[o] + 0.587 * img.data[o + 1] + 0.114 * img.data[o + 2]; };
  let sum = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { sum += Math.abs(4 * L(x, y) - L(x - 1, y) - L(x + 1, y) - L(x, y - 1) - L(x, y + 1)); n++; }
  return n ? Number((sum / n).toFixed(3)) : null;
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-985: the pure half of s993 (object-shadow swim while the camera TURNS and WALKS), kept out
// of the scenario so server/test/shadowswim.test.ts can pin the plan, the turn and walk legs, the
// ground mask and the diff maths without a browser.
//
// The question (OT3-956's call, DECISIONS-V2 2026-11-28): with ?objshadow=1 every object casts,
// and the single 16384 cascade's frustum fit changes as casters enter and leave the view, so the
// shadows on the ground may swim while the camera moves. s990's 1 s still pair cannot show that.
// s993 measures it on high and mid, base against ?objshadow=1, at s990's street and ground views
// (look-ab.mjs VIEWS: absolute first-person poses, read back), in three legs per view, each
// between two settled shots of the SAME pose:
//   still  the control: stand for as long as the turn takes, then shoot again (NPCs, grass, the
//          noise floor of a pair this far apart);
//   turn   yaw away slowly (awayDeg at rateDegS, in stepDeg steps, a frame at every step) and
//          back to the exact pose; the frames of the strip are kept for a person to look at;
//   walk   walk walkM along the street (the street view's yaw) and back, snap the last
//          centimetres, turn back to the pose; a frame after every walk chunk.
// Per leg: the share of changed pixels in the GROUND MASK (the lower half, the HUD and the
// crosshair excluded) between the shot before the leg and the shot after it, once at once on
// return ("now") and once settled. A shadow fit that is a function of the pose alone gives the
// control's share on both; anything a path leaves behind shows above it.
// And during the turn, the swim itself: consecutive strip frames differ by a pure yaw about the
// eye, which is a homography (no depth needed), so frame k-1 is reprojected into frame k
// (rotationWarp) and what still differs on the ground is what moved on the ground -- the shadows
// (plus NPCs and the eye's small offset from the yaw axis, the same for both variants). The
// frames at the same yaw on the way out and on the way back are compared too (the same pose
// reached by two paths). objshadow against base on the same tier is the reading; the call (on
// for high/mid if the swim is not worse than base, else keep off) is the coordinator's.

import { MAX_YIQ, diffImage, downscale, yiqDelta } from './image-diff.mjs';
import { VIEWS, angleDiff, queryOf } from './look-ab.mjs';

/** Base (object shadows off: ?objshadow=0, since OT3-985 made them the mid/high default) and ?objshadow=1
 *  on high and mid; each objshadow variant is read against its tier's base. */
export const VARIANTS = [
  { name: 'high-base', tier: 'high', params: { objshadow: 0 } },
  { name: 'high-objshadow', tier: 'high', params: { objshadow: 1 }, against: 'high-base' },
  { name: 'mid-base', tier: 'mid', params: { objshadow: 0 } },
  { name: 'mid-objshadow', tier: 'mid', params: { objshadow: 1 }, against: 'mid-base' },
];
export const SWIM_VIEWS = ['street', 'ground'];
export const LEGS = ['still', 'turn', 'walk'];
/** Constants::UnitsPerMeter (components/misc/constants.hpp). */
export const UNITS_PER_M = 69.99125109;
export const SWIM_DEFAULTS = {
  awayDeg: 60, rateDegS: 10, stepDeg: 5, // the ticket's slow yaw: 10 deg/s for 6 s, a frame every 0.5 s
  walkM: 6, walkChunkMs: 500, walkMaxChunks: 20, walkYaw: VIEWS.street.yaw,
  stripScale: 0.5, // strip frames are captured at half the viewport (Page.captureScreenshot clip.scale)
  compareScale: 2, threshold: 0.1, fovY: 60, // [Camera] field of view: OpenMW's vertical fov
};
/**
 * The ground mask, as fractions of the frame: the lower half below the crosshair, without the
 * HUD strip along the bottom (the health/magicka/fatigue bars and the weapon/spell boxes on the
 * left, the minimap on the right: the bottom ~20 % at 1280x720) and a margin at the sides. The
 * compass and the net indicator are at the top, outside it.
 */
export const GROUND_MASK = { x0: 0.04, x1: 0.96, y0: 0.55, y1: 0.78 };
/** How much more (absolute share) the objshadow variant may change than its base and still read "not worse". */
export const NOT_WORSE_TOL = 0.005;

const r4 = (x) => (Number.isFinite(x) ? Number(x.toFixed(4)) : null);
/** Folded into (-180, 180]. */
export const foldDeg = (d) => Math.round(angleDiff(d, 0) * 1e6) / 1e6;

/** The variants a selection keeps (empty = all); an objshadow variant pulls its base in. */
export function selectVariants(names = []) {
  const sel = names.map(String).filter(Boolean);
  for (const s of sel) if (!VARIANTS.some((v) => v.name === s)) throw new Error(`unknown variant "${s}" (s993 knows ${VARIANTS.map((v) => v.name).join(', ')})`);
  const keep = new Set(sel.length ? sel : VARIANTS.map((v) => v.name));
  for (const v of VARIANTS) if (keep.has(v.name) && v.against) keep.add(v.against);
  return VARIANTS.filter((v) => keep.has(v.name));
}

/**
 * The turn leg from a pose's yaw: frame 0 is the pose itself (the shot before), then one frame
 * per step out to +awayDeg and one per step back to 0. tMs is when a step is due at rateDegS.
 * Returns { frames: [{ k, leg: 'start'|'out'|'back', offset, tMs }], consecutive: [[k-1, k]],
 * samePose: [[outK, backK, offset]] (the same yaw on the way out and back, the apex excluded,
 * the start against the last frame included), durationMs }.
 */
export function turnSchedule({ awayDeg = SWIM_DEFAULTS.awayDeg, stepDeg = SWIM_DEFAULTS.stepDeg, rateDegS = SWIM_DEFAULTS.rateDegS } = {}) {
  if (!(stepDeg > 0) || !(rateDegS > 0)) throw new Error('turn step and rate must be positive');
  const n = Math.round(Math.abs(awayDeg) / stepDeg);
  if (n < 1 || Math.abs(n * stepDeg - Math.abs(awayDeg)) > 1e-6) throw new Error(`the turn (${awayDeg} deg) is not a whole number of ${stepDeg} deg steps`);
  const sign = awayDeg < 0 ? -1 : 1;
  const frames = [{ k: 0, leg: 'start', offset: 0, tMs: 0 }];
  for (let i = 1; i <= 2 * n; i++) {
    const out = i <= n;
    const steps = out ? i : 2 * n - i;
    frames.push({ k: i, leg: out ? 'out' : 'back', offset: sign * steps * stepDeg + 0, tMs: Math.round((i * stepDeg * 1000) / rateDegS) });
  }
  const consecutive = frames.slice(1).map((f) => [f.k - 1, f.k]);
  const samePose = [];
  for (const f of frames) {
    if (f.leg === 'back') {
      const o = frames.find((g) => (g.leg === 'out' || g.leg === 'start') && g.offset === f.offset);
      if (o) samePose.push([o.k, f.k, f.offset]);
    }
  }
  return { frames, consecutive, samePose, durationMs: frames[frames.length - 1].tMs };
}

/** The walk leg: out along `walkYaw` until walkM is covered (or walkMaxChunks), back the other way. */
export function walkPlan({ walkM = SWIM_DEFAULTS.walkM, walkYaw = SWIM_DEFAULTS.walkYaw, walkChunkMs = SWIM_DEFAULTS.walkChunkMs, walkMaxChunks = SWIM_DEFAULTS.walkMaxChunks } = {}) {
  return { outYaw: foldDeg(walkYaw), backYaw: foldDeg(walkYaw + 180), targetU: Math.round(walkM * UNITS_PER_M), chunkMs: walkChunkMs, maxChunks: walkMaxChunks };
}

/** Is a walk leg over? out: covered the target; back: as far back as it went out (within a chunk's reach). */
export function walkDone({ leg, walkedU, chunks, outU = 0 }, plan) {
  if (chunks >= plan.maxChunks) return true;
  return leg === 'out' ? walkedU >= plan.targetU : walkedU >= outU - 30;
}

/** File names under harness-out/shadow-swim/. */
export const shotName = (variant, view, what) => `${variant}-${view}-${what}.png`;
export const stripName = (variant, view, leg, k) => `strips/${variant}-${view}-${leg}-${String(k).padStart(2, '0')}.png`;

/**
 * The plan: one boot per variant (no two share a query), each shooting every view's three legs.
 * Returns { variants, views, runs: [{ name, variant, tier, params, query, views }], pairs:
 * [{ tier, base, variant }], turn: turnSchedule, walk: walkPlan, shots: [{ variant, view, what, file }] }.
 * what: before, still, turn-now, turn, walk-now, walk (each leg's "after" is the next leg's "before").
 */
export function buildSwimPlan({ variants, views, ...opts } = {}) {
  const vs = selectVariants(variants ?? []);
  const vw = (views ?? []).map(String).filter(Boolean);
  const viewList = vw.length ? vw : SWIM_VIEWS;
  for (const v of viewList) if (!VIEWS[v]) throw new Error(`unknown view "${v}"`);
  const o = { ...SWIM_DEFAULTS, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) };
  const runs = vs.map((v, i) => ({ name: `swim${String(i + 1).padStart(2, '0')}-${v.tier}`, variant: v.name, tier: v.tier, params: { ...v.params }, query: queryOf(v.tier, v.params), views: [...viewList] }));
  const qs = runs.map((r) => r.query);
  if (new Set(qs).size !== qs.length) throw new Error('two variants boot alike');
  const pairs = vs.filter((v) => v.against).map((v) => ({ tier: v.tier, base: v.against, variant: v.name }));
  const shots = [];
  for (const r of runs) for (const view of viewList) for (const what of ['before', 'still', 'turn-now', 'turn', 'walk-now', 'walk']) shots.push({ variant: r.variant, view, what, file: shotName(r.variant, view, what) });
  return { variants: vs.map((v) => v.name), views: viewList, runs, pairs, turn: turnSchedule(o), walk: walkPlan(o), opts: o, shots };
}

/**
 * The legs' diffs of one view: [{ leg, a, b, settled }] -- each leg against the settled shot
 * taken right before it (still: before -> still; turn: still -> turn-now and turn; walk: turn -> walk-now and walk).
 */
export function legPairs(variant, view) {
  const f = (w) => shotName(variant, view, w);
  return [
    { leg: 'still', a: f('before'), b: f('still'), settled: true },
    { leg: 'turn', a: f('still'), b: f('turn-now'), settled: false },
    { leg: 'turn', a: f('still'), b: f('turn'), settled: true },
    { leg: 'walk', a: f('turn'), b: f('walk-now'), settled: false },
    { leg: 'walk', a: f('turn'), b: f('walk'), settled: true },
  ];
}

/** A region (fractions) in pixels of a w x h image: { x0, y0, x1, y1 } (x1/y1 exclusive). */
export function regionRect(w, h, region = GROUND_MASK) {
  const x0 = Math.max(0, Math.floor(region.x0 * w)), y0 = Math.max(0, Math.floor(region.y0 * h));
  const x1 = Math.min(w, Math.ceil(region.x1 * w)), y1 = Math.min(h, Math.ceil(region.y1 * h));
  if (x1 <= x0 || y1 <= y0) throw new Error('an empty region');
  return { x0, y0, x1, y1 };
}

/** The share of compareImages' mask (its downscaled pixels, 255 = differs) inside the region. */
export function maskedShare(cmp, region = GROUND_MASK) {
  const { x0, y0, x1, y1 } = regionRect(cmp.width, cmp.height, region);
  let n = 0, d = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; if (cmp.mask[y * cmp.width + x]) d++; }
  return { share: r4(d / n), n, changed: d };
}

/** Draws the region's outline (2 px, green) on an RGBA image in place; returns the image. */
export function outline(img, region = GROUND_MASK, rgba = [0, 255, 0, 255]) {
  const { x0, y0, x1, y1 } = regionRect(img.width, img.height, region);
  const put = (x, y) => { if (x < 0 || y < 0 || x >= img.width || y >= img.height) return; img.data.set(rgba, (y * img.width + x) * 4); };
  for (let t = 0; t < 2; t++) {
    for (let x = x0; x < x1; x++) { put(x, y0 + t); put(x, y1 - 1 - t); }
    for (let y = y0; y < y1; y++) { put(x0 + t, y); put(x1 - 1 - t, y); }
  }
  return img;
}

/** compareImages' heat map with the ground mask outlined: the diff PNG a person reads. */
export const maskedDiffImage = (base, cmp, region = GROUND_MASK) => outline(diffImage(base, cmp), region);

const RAD = Math.PI / 180;
/** The camera's world axes for yaw/pitch in degrees (yaw 0 = +y north, 90 = east; pitch > 0 looks down). */
export function cameraBasis(yawDeg, pitchDeg) {
  const y = yawDeg * RAD, p = pitchDeg * RAD;
  return {
    f: [Math.cos(p) * Math.sin(y), Math.cos(p) * Math.cos(y), -Math.sin(p)],
    r: [Math.cos(y), -Math.sin(y), 0],
    u: [Math.sin(p) * Math.sin(y), Math.sin(p) * Math.cos(y), Math.cos(p)],
  };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The world direction through pixel (px, py) (centre convention) of a w x h frame, fovY vertical. */
export function rayOf(px, py, w, h, basis, fovY) {
  const ty = Math.tan((fovY * RAD) / 2), tx = (ty * w) / h;
  const nx = (2 * (px + 0.5)) / w - 1, ny = 1 - (2 * (py + 0.5)) / h;
  const { f, r, u } = basis;
  return [f[0] + nx * tx * r[0] + ny * ty * u[0], f[1] + nx * tx * r[1] + ny * ty * u[1], f[2] + nx * tx * r[2] + ny * ty * u[2]];
}

/** Where a world direction lands in a w x h frame (fractional pixel, centre convention), or null behind the eye. */
export function projectTo(d, w, h, basis, fovY) {
  const z = dot(d, basis.f);
  if (z <= 1e-9) return null;
  const ty = Math.tan((fovY * RAD) / 2), tx = (ty * w) / h;
  const nx = dot(d, basis.r) / (z * tx), ny = dot(d, basis.u) / (z * ty);
  return [((nx + 1) * w) / 2 - 0.5, ((1 - ny) * h) / 2 - 0.5];
}

/**
 * The swim between two frames that differ by a pure rotation about the eye (poses { yaw, pitch }
 * in degrees, the camera's read back): each pixel of B in the region is traced to its world
 * direction, projected into A, and compared with A there (bilinear), after both are
 * box-downscaled by `scale`. A pixel whose direction falls outside A's region (out of frame, the
 * HUD) is not compared. Returns { share, n, outside, meanDelta, width, height, mask } (mask over
 * B's downscaled pixels: 255 changed, 0 same, 64 not compared).
 */
export function rotationWarp(a, b, poseA, poseB, { fovY = SWIM_DEFAULTS.fovY, scale = SWIM_DEFAULTS.compareScale, threshold = SWIM_DEFAULTS.threshold, region = GROUND_MASK } = {}) {
  if (a.width !== b.width || a.height !== b.height) throw new Error(`size differs: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  const A = downscale(a, scale), B = downscale(b, scale);
  const w = A.width, h = A.height, limit = MAX_YIQ * threshold * threshold;
  const ba = cameraBasis(poseA.yaw, poseA.pitch), bb = cameraBasis(poseB.yaw, poseB.pitch);
  const R = regionRect(w, h, region);
  const mask = new Uint8Array(w * h);
  let n = 0, outside = 0, changed = 0, sum = 0;
  for (let y = R.y0; y < R.y1; y++) {
    for (let x = R.x0; x < R.x1; x++) {
      const at = projectTo(rayOf(x, y, w, h, bb, fovY), w, h, ba, fovY);
      // Bilinear needs the four neighbours inside A's region too.
      if (!at || at[0] < R.x0 || at[1] < R.y0 || at[0] > R.x1 - 1 || at[1] > R.y1 - 1) { outside++; mask[y * w + x] = 64; continue; }
      const x0 = Math.min(Math.floor(at[0]), R.x1 - 2), y0 = Math.min(Math.floor(at[1]), R.y1 - 2);
      const fx = at[0] - x0, fy = at[1] - y0;
      const c = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const p = (yy, xx) => A.rgb[(yy * w + xx) * 3 + k];
        c[k] = p(y0, x0) * (1 - fx) * (1 - fy) + p(y0, x0 + 1) * fx * (1 - fy) + p(y0 + 1, x0) * (1 - fx) * fy + p(y0 + 1, x0 + 1) * fx * fy;
      }
      const o = (y * w + x) * 3;
      const d = yiqDelta(c[0], c[1], c[2], B.rgb[o], B.rgb[o + 1], B.rgb[o + 2]);
      n++;
      sum += Math.sqrt(Math.min(1, d / MAX_YIQ));
      if (d > limit) { changed++; mask[y * w + x] = 255; }
    }
  }
  return { share: n ? r4(changed / n) : null, n, outside, meanDelta: n ? r4(sum / n) : null, width: w, height: h, mask };
}

/** rotationWarp's mask over a dimmed copy of B (downscaled): magenta = changed, dark blue = not compared. */
export function warpDiffImage(b, warp) {
  const B = downscale(b, Math.round(b.width / warp.width) || 1);
  const { width, height, mask } = warp;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const l = (0.299 * B.rgb[i * 3] + 0.587 * B.rgb[i * 3 + 1] + 0.114 * B.rgb[i * 3 + 2]) * 0.35;
    const m = mask[i];
    data[i * 4] = m === 255 ? 255 : l; data[i * 4 + 1] = m === 255 ? 0 : l; data[i * 4 + 2] = m === 255 ? 255 : m === 64 ? 90 : l; data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

/** [Camera] field of view out of a settings.cfg text (a later line wins); `dflt` when absent. */
export function fovOf(text, dflt = SWIM_DEFAULTS.fovY) {
  let sec = '', v = null;
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1]; continue; }
    const eq = line.indexOf('=');
    if (sec === 'Camera' && eq > 0 && line.slice(0, eq).trim() === 'field of view') v = Number(line.slice(eq + 1).trim());
  }
  return Number.isFinite(v) && v > 0 ? v : dflt;
}

/** Nearest-rank quantile; null when empty. */
export function quantile(xs, q) {
  const s = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!s.length) return null;
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}
/** { n, mean, p50, p95, max } of a list of shares. */
export function shareStats(xs) {
  const v = xs.filter(Number.isFinite);
  if (!v.length) return { n: 0, mean: null, p50: null, p95: null, max: null };
  return { n: v.length, mean: r4(v.reduce((s, x) => s + x, 0) / v.length), p50: quantile(v, 0.5), p95: quantile(v, 0.95), max: v.reduce((a, b) => (b > a ? b : a)) };
}

/** The numbers each variant x view is read by (null where a leg is missing). */
export const METRICS = ['turnStepP50', 'turnStepP95', 'turnPathMax', 'turnReturn', 'walkReturn'];

/**
 * One view of one variant, from its leg diffs ({ leg, settled, share }) and the turn's strip
 * comparisons (steps: rotationWarp shares; path: same-yaw out/back shares): { still, turnNow,
 * turnReturn, walkNow, walkReturn, turnSteps: shareStats, turnPath: shareStats, turnStepP50,
 * turnStepP95, turnPathMax }.
 */
export function viewSummary({ legs = [], steps = [], path = [] }) {
  const pick = (leg, settled) => legs.find((l) => l.leg === leg && l.settled === settled)?.share ?? null;
  const ts = shareStats(steps), tp = shareStats(path);
  return { still: pick('still', true), turnNow: pick('turn', false), turnReturn: pick('turn', true), walkNow: pick('walk', false), walkReturn: pick('walk', true),
    turnSteps: ts, turnPath: tp, turnStepP50: ts.p50, turnStepP95: ts.p95, turnPathMax: tp.max };
}

/**
 * objshadow against base, per tier and view: the difference of each metric (variant - base) and
 * the reading "not worse" (every metric within NOT_WORSE_TOL of base, a missing one = no
 * reading). summaries: { [variant]: { [view]: viewSummary } }. Not the call: the strip is looked at too.
 */
export function compareSwim(pairs, summaries, tol = NOT_WORSE_TOL) {
  const out = [];
  for (const p of pairs) {
    const views = new Set([...Object.keys(summaries[p.base] ?? {}), ...Object.keys(summaries[p.variant] ?? {})]);
    for (const view of views) {
      const b = summaries[p.base]?.[view], v = summaries[p.variant]?.[view];
      const delta = {}, worse = [], missing = [];
      for (const m of METRICS) {
        const x = v?.[m], y = b?.[m];
        if (!Number.isFinite(x) || !Number.isFinite(y)) { delta[m] = null; missing.push(m); continue; }
        delta[m] = r4(x - y);
        if (x - y > tol) worse.push(`${m} ${x} vs ${y}`);
      }
      out.push({ tier: p.tier, view, base: p.base, variant: p.variant, delta, worse, missing,
        notWorse: missing.length ? null : worse.length === 0,
        stillDelta: Number.isFinite(v?.still) && Number.isFinite(b?.still) ? r4(v.still - b.still) : null });
    }
  }
  return out;
}

/** Minutes the plan takes, generously (boot, rest, weather; per view the poses, settles, the legs). */
export function swimMinutes(plan, { bootMin = 6, settleS = 15, weatherS = 90, poseS = 30, capS = 90, stepS = 1.2, chunkS = 1.5 } = {}) {
  const turnSteps = plan.turn.frames.length - 1;
  let s = 0;
  for (const r of plan.runs) {
    s += bootMin * 60 + settleS + weatherS + 120 + capS;
    s += r.views.length * (4 * poseS + plan.turn.durationMs / 1000 + turnSteps * stepS + 2 * plan.walk.maxChunks * chunkS + 30);
  }
  return Math.ceil(s / 60) + 15;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 1000) / 10}%` : '-');

/**
 * A contact sheet: per view, a row per variant with the before shot, each leg's settled shot and
 * its diff (the ground mask outlined), the numbers, and the turn and walk strips; then the
 * objshadow-vs-base readings. index: s993's index.json.
 */
export function swimSheet(index) {
  let h = '<!doctype html><meta charset="utf-8"><title>s993 shadow swim</title>'
    + '<style>body{font:13px system-ui,sans-serif;background:#111;color:#ddd;margin:16px}table{border-collapse:collapse;margin-bottom:24px}'
    + 'td,th{border:1px solid #333;padding:4px;vertical-align:top}img{width:320px;display:block}.s img{width:160px;display:inline-block;margin:1px}a{color:#9cf}.e{color:#f88}.ok{color:#8f8}</style>'
    + '<h1>s993 object-shadow swim (OT3-985)</h1><p>Ground mask (green in the diffs): the lower half below the crosshair, without the HUD strip. '
    + 'Shares are of the mask\'s pixels that changed. Step = consecutive turn frames, the yaw removed (rotationWarp); path = the same yaw out and back.</p>';
  for (const view of index.views ?? []) {
    h += `<h2>${esc(view)}: ${esc(VIEWS[view]?.what ?? '')}</h2><table><tr><th>variant</th><th>before</th><th>still (control)</th><th>after the turn</th><th>after the walk</th><th>numbers</th></tr>`;
    for (const v of index.variants ?? []) {
      const r = index.results?.[v]?.[view];
      if (!r || r.error) { h += `<tr><th>${esc(v)}</th><td colspan="5" class="e">${esc(r?.error ?? 'not shot')}</td></tr>`; continue; }
      const cell = (what, diff) => `<td><a href="${esc(shotName(v, view, what))}"><img src="${esc(shotName(v, view, what))}" loading="lazy"></a>${diff ? `<a href="${esc(diff)}"><img src="${esc(diff)}" loading="lazy"></a>` : ''}</td>`;
      const s = r.summary ?? {};
      h += `<tr><th>${esc(v)}</th>${cell('before')}${cell('still', r.diffs?.still)}${cell('turn', r.diffs?.turn)}${cell('walk', r.diffs?.walk)}`
        + `<td>still ${pct(s.still)}<br>turn: on return ${pct(s.turnNow)}, settled ${pct(s.turnReturn)}<br>walk: on return ${pct(s.walkNow)}, settled ${pct(s.walkReturn)}`
        + `<br>turn steps p50 ${pct(s.turnStepP50)} p95 ${pct(s.turnStepP95)} max ${pct(s.turnSteps?.max)}<br>same yaw out/back max ${pct(s.turnPathMax)}`
        + `${r.walked ? `<br>walked ${r.walked.outU} u out, ${r.walked.backU} u back` : ''}</td></tr>`;
      for (const leg of ['turn', 'walk']) {
        const strip = r.strips?.[leg] ?? [];
        if (strip.length) h += `<tr><th>${esc(v)} ${leg} strip</th><td colspan="5" class="s">${strip.map((f) => `<a href="${esc(f.file)}" title="${esc(f.title ?? '')}"><img src="${esc(f.file)}" loading="lazy"></a>`).join('')}</td></tr>`;
      }
    }
    h += '</table>';
  }
  if (index.readings?.length) {
    h += '<h2>objshadow against base</h2><table><tr><th>tier</th><th>view</th>' + METRICS.map((m) => `<th>${m}</th>`).join('') + '<th>reading</th></tr>';
    for (const c of index.readings) {
      h += `<tr><td>${esc(c.tier)}</td><td>${esc(c.view)}</td>${METRICS.map((m) => `<td>${c.delta[m] === null ? '-' : `${c.delta[m] > 0 ? '+' : ''}${pct(c.delta[m])}`}</td>`).join('')}`
        + `<td class="${c.notWorse ? 'ok' : 'e'}">${c.notWorse === null ? `no reading (${esc(c.missing.join(', '))})` : c.notWorse ? 'not worse' : `worse: ${esc(c.worse.join('; '))}`}</td></tr>`;
    }
    h += '</table>';
  }
  return h + '\n';
}

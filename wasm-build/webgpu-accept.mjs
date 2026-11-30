// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The pure half of the WebGPU acceptance scenarios s1010-s1013: what each one shoots, on which
// renderer, what the pair of pictures and the WebGPU client's console must say. Kept out of the
// scenarios so server/test/webgpu-accept.test.ts can pin the plans, the verdicts and the log
// patterns (against the lines the C++ prints) without a browser. The browser half is
// mp-scenarios/_abrun.mjs.
//
// Every scenario here runs BOTH renderers on ONE engine in ONE harness run, one client after the
// other (s989's way, launchClient opts.renderer: a WebGL2 client on angle-gpu and a WebGPU client
// on webgpu-gpu, the same GPU), so it needs HARNESS_RENDERER=webgpu (the WEBGPU=1 harness image)
// and an engine baked with OMW_WEBGPU=1 TEST_HOOKS=1. A webgl2-only container skips them.

import { poseOf as lookPose } from './look-ab.mjs';

/** The pair thresholds (s989's provisional ones: ssim >= 0.80, <= 10 % of pixels differ). */
export const PAIR = { minSsim: 0.8, maxDiffShare: 0.1 };

/** Seyda Neen at noon in Clear, as s989/s990 shoot it. */
export const HOUR = 12;
export const CLEAR = 0;
export const SEYDA_REGIONS = ['Bitter Coast Region'];

/**
 * The fixed exterior views (absolute poses: look-ab.mjs SPOTS/VIEWS, yaw 0 = north, pitch > 0
 * looks down), the same on both renderers.
 *   inland  the horizon: half sky, half land (bloomlinear's sky test, the debug depth view)
 *   street  east down the Seyda Neen street: buildings, NPCs, sky
 */
export const VIEWS = {
  inland: { ...lookPose('inland'), what: 'inland to the horizon from the Seyda Neen start: sky over distant land' },
  street: { ...lookPose('street'), what: 'east down the Seyda Neen street: buildings, their shadows, the sky' },
};

/** A view by name, or throws (the plans name only views that exist). */
export function viewOf(name) {
  const v = VIEWS[name];
  if (!v) throw new Error(`no view "${name}" (webgpu-accept.mjs VIEWS has ${Object.keys(VIEWS).join(', ')})`);
  return v;
}

// ---------------------------------------------------------------------------------------------
// OT3-252 (WG10): post-processing. s1010.

/**
 * The shipped omwfx techniques (fsroot/resources/vfs/shaders/*.omwfx). internal_distortion is
 * internal: always first in the chain, never in the user's chain (getChain hides it), so the
 * chain `none` is it alone.
 */
export const TECHNIQUES = ['adjustments', 'bloomlinear', 'debug', 'internal_distortion'];

/** The chains s1010 draws, live, one after the other (pptoggle.lua through `pp:`). */
export const CHAINS = {
  adjustments: ['adjustments'], // the page default (play/index.html [Post Processing] chain)
  bloom: ['bloomlinear', 'adjustments'],
  debug: ['debug'], // uDisplayDepth defaults on: linear depth / far, sky white
  none: [], // internal_distortion alone (an identity without a distortion bin)
};

/**
 * s1010's plan. Boot `live` on the default page (chain adjustments) and walks the chain through
 * TOGGLES at each view, no reload, back to where it started: `back` must be the picture `start`
 * was (the toggle undoes itself), every step must change the picture (the toggle drew), and each
 * chain's pair must match across the renderers. Boot `msaa`: ?aa=4 with bloom from the URL, MSAA
 * and post on together (WebGPU: `[gpu] post targets WxH samples=4`; WebGL2 keeps its rule:
 * single-sample under post, the dropdown drives SSAA).
 */
export const POST_PLAN = {
  views: ['inland', 'street'],
  live: { name: 'live', query: '', start: 'adjustments',
    steps: [
      { shot: 'adjustments', chain: 'adjustments', what: 'the default chain (adjustments: gamma, contrast)' },
      { shot: 'bloom', chain: 'bloom', what: 'bloomlinear switched on in front of adjustments' },
      { shot: 'debug', chain: 'debug', what: 'debug alone: the depth view' },
      { shot: 'none', chain: 'none', what: 'every user technique off: internal_distortion alone' },
      { shot: 'back', chain: 'adjustments', what: 'adjustments switched on again: the first picture', same: 'adjustments' },
    ] },
  msaa: { name: 'msaa', query: '&aa=4&ppchain=bloomlinear,adjustments', start: 'bloom', samples: 4,
    steps: [{ shot: 'msaa-bloom', chain: 'bloom', what: 'MSAA 4x with bloomlinear and adjustments from the URL' }] },
};

/** The `pp:` commands that take the chain `from` to `to` (names), in order: every technique of
 *  `from` not in `to` off, then each of `to` on at its index (enableTechnique re-inserts one that
 *  is on already, so a reorder is the same commands). */
export function chainCommands(from, to) {
  const f = (from ?? []).map((x) => String(x).toLowerCase()), t = (to ?? []).map((x) => String(x).toLowerCase());
  for (const n of t) if (!TECHNIQUES.includes(n) || n === 'internal_distortion') throw new Error(`"${n}" is not a user technique (${TECHNIQUES.join(', ')})`);
  const same = f.length === t.length && f.every((x, i) => x === t[i]);
  if (same) return [];
  return [...f.filter((n) => !t.includes(n)).map((n) => `pp:off:${n}`), ...t.map((n, i) => `pp:on:${n}:${i}`)];
}

/** The ppChain mirror ("bloomlinear,adjustments") as a list; [] for empty or missing. */
export const chainOfMirror = (m) => String(m ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
/** The mirror says the chain is `want` (names, in order). */
export const chainIs = (m, want) => {
  const got = chainOfMirror(m);
  return got.length === want.length && got.every((x, i) => x === String(want[i]).toLowerCase());
};

/** A toggle drew: the picture after a chain change is not the picture before it. Static scene,
 *  frozen clock: a technique switched on or off that leaves ssim >= CHANGED.maxSsim and under
 *  CHANGED.minDiffShare of the pixels changed did not reach the frame. Provisional. */
export const CHANGED = { maxSsim: 0.995, minDiffShare: 0.002 };
/** The toggle undid itself: back on the first chain, the first picture (ssim >= 0.97, <= 2 %). */
export const SAME = { minSsim: 0.97, maxDiffShare: 0.02 };

/** { changed, reason } for two shots of one view on one renderer before and after a toggle. */
export function toggleChanged(cmp) {
  if (!cmp || !Number.isFinite(cmp.ssim)) return { changed: false, reason: 'not compared' };
  const changed = cmp.ssim < CHANGED.maxSsim || cmp.diffShare >= CHANGED.minDiffShare;
  return { changed, reason: changed ? null : `ssim ${cmp.ssim}, ${pct(cmp.diffShare)} differ: the picture did not change` };
}

/** { same, reason } for the shot back on the first chain against the first shot. */
export function toggleSame(cmp) {
  if (!cmp || !Number.isFinite(cmp.ssim)) return { same: false, reason: 'not compared' };
  const same = cmp.ssim >= SAME.minSsim && cmp.diffShare <= SAME.maxDiffShare;
  return { same, reason: same ? null : `ssim ${cmp.ssim}, ${pct(cmp.diffShare)} differ from the first picture` };
}

// The WebGPU post lines (wasm-build/webgpu): wg_post.cpp createPostTargets
//   "[gpu] post targets %dx%d samples=%u normals=%d depthResolve=%d"
// and the copy fallback the bridge takes when an omwfx pass has no WGSL module (the frame is the
// plain scene, so a technique that "matches" there matched nothing):
//   osg_wgpu_bridge.cpp "[gpu] post: an omwfx pass has no WGSL module".
export const POST_TARGETS_RE = /\[gpu\] post targets (\d+)x(\d+) samples=(\d+) normals=(\d) depthResolve=(\d+)/;
export const POST_NO_MODULE_RE = /\[gpu\] post: an omwfx pass has no WGSL module/;
export const POST_SCENE_RE = /\[gpu\] post: the scene renders into the post targets/;

/** The sample count of the newest post-targets line ({ w, h, samples, depthResolve }), or null. */
export function postTargets(lines) {
  let last = null;
  for (const l of lines ?? []) { const m = POST_TARGETS_RE.exec(l); if (m) last = { w: +m[1], h: +m[2], samples: +m[3], normals: +m[4], depthResolve: +m[5] }; }
  return last;
}

/** What a WebGPU client's post lines must say for a boot asking `samples`: [] or the problems. */
export function postProblems(lines, { samples = 1 } = {}) {
  const out = [];
  const t = postTargets(lines);
  if (!(lines ?? []).some((l) => POST_SCENE_RE.test(l))) out.push('no "[gpu] post: the scene renders into the post targets" line: the chain was never recorded');
  if (!t) out.push('no "[gpu] post targets" line');
  else if (t.samples !== samples) out.push(`post targets ${t.w}x${t.h} samples=${t.samples}, wanted samples=${samples}`);
  const miss = (lines ?? []).filter((l) => POST_NO_MODULE_RE.test(l));
  if (miss.length) out.push(`${miss.length} "[gpu] post: an omwfx pass has no WGSL module" line(s): the chain fell back to a copy (bake the omwfx WGSL)`);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Shared: the pair of pictures and the contact sheet.

const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 1000) / 10}%` : '-');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** The file of one shot: <renderer>-<boot>-<shot>-<view>.png. */
export const shotFile = (renderer, boot, shot, view) => `${renderer}-${boot}-${shot}${view ? `-${view}` : ''}.png`;

/** One pair's verdict: { pass, reasons } against `t` (PAIR), with `error` and the poses apart. */
export function pairVerdict(cmp, { t = PAIR, poseApart = null, maxApart = 64 } = {}) {
  if (!cmp || cmp.error) return { pass: false, reasons: [`not compared: ${cmp?.error ?? 'a screenshot is missing'}`] };
  const reasons = [];
  if (Number.isFinite(poseApart) && poseApart > maxApart) reasons.push(`the two clients stood ${Math.round(poseApart)} u apart (max ${maxApart}): not the same view`);
  if (!(cmp.ssim >= t.minSsim)) reasons.push(`ssim ${cmp.ssim} < ${t.minSsim}`);
  if (!(cmp.diffShare <= t.maxDiffShare)) reasons.push(`${pct(cmp.diffShare)} of pixels differ > ${pct(t.maxDiffShare)}`);
  return { pass: reasons.length === 0, reasons };
}

/**
 * The contact sheet: one row per pair, WebGL2 | WebGPU | the heat map, the numbers and the
 * verdict beside it, for a person to judge by eye too. rows: [{ name, what, webgl2, webgpu,
 * diff, ssim, diffShare, pass, reasons, notes }].
 */
export function acceptSheet(title, intro, rows) {
  const body = rows.map((r) => `<tr><th>${esc(r.name)}<div class="w">${esc(r.what)}</div>`
    + `<div class="n">${Number.isFinite(r.ssim) ? `ssim ${r.ssim} · ${pct(r.diffShare)} differ` : 'not compared'}`
    + ` · <b class="${r.pass ? 'ok' : 'bad'}">${r.pass ? 'pass' : esc((r.reasons ?? []).join('; ') || 'fail')}</b></div>`
    + `${(r.notes ?? []).map((n) => `<div class="n">${esc(n)}</div>`).join('')}</th>`
    + `<td>${r.webgl2 ? `<img src="${esc(r.webgl2)}" alt="webgl2 ${esc(r.name)}">` : '-'}</td>`
    + `<td>${r.webgpu ? `<img src="${esc(r.webgpu)}" alt="webgpu ${esc(r.name)}">` : '-'}</td>`
    + `<td>${r.diff ? `<img src="${esc(r.diff)}" alt="diff ${esc(r.name)}">` : '-'}</td></tr>`).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{font:14px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}
table{border-collapse:collapse}th,td{border:1px solid #8884;padding:6px;vertical-align:top}th{text-align:left;width:18em}
img{width:420px;max-width:30vw;height:auto;display:block}.w{font-weight:normal;opacity:.8;margin:4px 0}.n{font-weight:normal;font-size:12px}
.ok{color:#2a2}.bad{color:#d33}</style>
<h1>${esc(title)}: WebGL2 | WebGPU | difference</h1>
<p>${esc(intro)}</p>
<table><tr><th>pair</th><th>WebGL2</th><th>WebGPU</th><th>difference (heat map)</th></tr>
${body}
</table>
`;
}

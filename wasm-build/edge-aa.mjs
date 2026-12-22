// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1068: the pure half of s1068 (the edge anti-aliasing A/B). Which views, which tiers, the
// live toggle's commands, and how a pair of frames (the pass on against off) is read: the hard
// luma steps a jagged edge makes, where the pass changed pixels (on edges, not on flat texture),
// whether the HUD stayed pixel-exact, the zoomed crop a person judges, and the frame cost. Kept
// out of the scenario so server/test/edgeaa.test.ts pins it without a browser.
//
// The pass is shaders/edgeaa.omwfx, appended after the user chain by PostProcessor::loadChain
// while [Post Processing] edge antialiasing is on (the default). s1068 boots the default page (on)
// and toggles it LIVE with the pp: hook (pptoggle.lua: openmw.postprocessing load('edgeaa') then
// disable / enable, the calls the post-processor HUD makes), so the off and on frames of a view are
// the same world a few seconds apart (no second boot: NPCs, clouds and the streamed land stay).

import { AB_HOUR, AB_SCENES, frameSummary, quantile } from './renderer-ab.mjs';
import { placeNamed } from './drawup.mjs';

/** The live toggle (pptoggle.lua) of the technique the engine said it loaded: edgeaa, or smaa on the high tier (OT3-2069). */
export const PASS_LINE_RE = /\[pp\] anti-aliasing pass (edgeaa|smaa)\b/;
export const techniqueOf = (lines) => (lines ?? []).map((l) => PASS_LINE_RE.exec(String(l))?.[1]).filter(Boolean).pop() ?? 'edgeaa';
export const ppToggle = (technique) => ({ off: `pp:off:${technique}`, on: `pp:on:${technique}` });

/** The engine's line at every chain load (postprocessor.cpp loadChain, web only). */
export const BOOT_LINE_RE = /\[pp\] edge antialiasing (on|off) \((\d+) techniques\)/;

/** What the last chain load said ('on' | 'off'), or null on an engine without OT3-1068. */
export function bootState(lines) {
  let st = null;
  for (const l of lines ?? []) {
    const m = BOOT_LINE_RE.exec(String(l));
    if (m) st = m[1];
  }
  return st;
}

/**
 * The views: fixed absolute poses already on record as rendered scenes (renderer-ab.mjs
 * AB_SCENES, s989), the ones whose edges alias worst. `look` says what to judge in the zoom.
 */
export const EDGE_VIEWS = [
  { scene: 'Seyda Neen', name: 'street', look: 'roof edges and the eaves of the shacks against the sky, the fence and lamp posts down the street' },
  // OT3-1295 (AA3): the views that are mostly water and sky. Their frames are real but carry few
  // colours (182-197 at 4 bits, 8-21% one colour on release 5), so they are judged on the sparse rule
  // (webgpu-walk.mjs isScene sparse), and their "back on" frame is judged by hard steps: the water
  // moves in 20 s, so SSIM against the first picture fails a toggle that undid itself.
  { scene: 'Seyda Neen', name: 'shore', sparse: true, look: 'the dock posts and planks against the water, the far shore line' },
  // OT3-1300 (AA4): the zoom is the tree line, not the change map's maximum (open water).
  // zoom: the box's top-left as fractions of the frame (fx, fy) and its size in pixels (w, h).
  { scene: 'Seyda Neen', name: 'coast', sparse: true, zoom: { fx: 0.73, fy: 0.24, w: 220, h: 180 }, look: 'the Bitter Coast tree line against the sky, trunks and branches' },
  { scene: 'Balmora', name: 'rooftops', look: 'the long near-horizontal roof lines below the strider port, the canal walls' },
  { scene: 'Balmora', name: 'east-bank', look: 'the rows of roofs on the east bank, their silhouettes on the hills' },
  { scene: 'Balmora', name: 'street', sparse: true, look: 'walls, stair rails and roof overhangs down the street' },
  // OT3-1300 (AA4): what the noon exteriors do not cover (the skin note's K2, the night-sky note's
  // N3, the fire note's FL2). `extra` views run on EXTRA_TIERS only. Order matters: the noon
  // close-up first (it moves the player next to Fargoth), then the night ones (the clock is rested to
  // `hour` once, for every view after it).
  // npc: the PLAYER is moved to 150 units (1.5 m) from the NPC, along the view yaw (a SetPos run in
  // the NPC's script context: the peer owns NPCs, so the client cannot move one). `base` is the
  // AB_SCENES view whose pose the view starts from; `free` skips the pose re-check (the pose is the
  // one the move or the door gave).
  { scene: 'Seyda Neen', name: 'npc-close', base: 'coast', extra: true, free: true, npc: { rec: 'fargoth', distance: 150 }, zoom: { fx: 0.415, fy: 0.2, w: 220, h: 180 },
    look: "Fargoth's head at 1.5 m: hair strands and the ear against the background (K2)" },
  { scene: 'Seyda Neen', name: 'street-night', base: 'street', extra: true, hour: 23, night: true, look: 'stars over the roofs: point lights that crawl and flicker without AA (N3)' },
  { scene: 'Balmora', name: 'mages-night', extra: true, hour: 23, night: true, free: true, interior: 'balmora-mages', look: 'far candles in the Mages Guild: single-pixel lights (FL2)' },
];
/** The tiers that take the extra views (OT3-1300: "on mid and high"). */
export const EXTRA_TIERS = ['high', 'mid'];

/** The tiers whose cost is measured (?tier=); the first takes every view and the HUD check. */
export const TIERS = ['high', 'mid', 'low'];
/** The views the other tiers take (their frame cost; the look is the first tier's). */
export const COST_VIEWS = ['seyda-street', 'balmora-rooftops'];

export const viewKey = (v) => `${v.scene === 'Balmora' ? 'balmora' : 'seyda'}-${v.name}`;
/** A shot's name in the pass manifest (paired across the renderers by name). */
export const shotName = (tier, key, state) => `${tier}-${key}-${state}`;

/**
 * The plan: one boot per tier, each with its views as absolute poses ({ key, scene, name, spot,
 * x, y, z, yaw, pitch, what, look, ref, regions }), contiguous per spot so a run snaps once per
 * spot. `views` / `costViews` keep the named view keys ('seyda-street', ...).
 */
export function edgeAaPlan({ tiers = TIERS, views = [], costViews = COST_VIEWS } = {}) {
  const all = EDGE_VIEWS.map((v) => {
    const common = { key: viewKey(v), scene: v.scene, name: v.name, hour: v.hour ?? AB_HOUR, night: !!v.night, dim: !!v.interior, sparse: !!v.sparse,
      free: !!v.free, extra: !!v.extra, zoom: v.zoom ?? null, npc: v.npc ?? null, look: v.look };
    const sc = AB_SCENES.find((s) => s.scene === v.scene);
    if (!sc) throw new Error(`no AB_SCENES entry for ${v.scene}`);
    if (v.interior) {
      // An interior: entered through its own door (_journey.mjs enterDoor); x/y/z are the spot outside it.
      const place = placeNamed(v.interior);
      if (!place?.interior) throw new Error(`no interior place ${v.interior} in drawup.mjs PLACES`);
      const o = place.interior.outside;
      return { ...common, spot: `${v.scene}/${v.interior}`, interior: place.interior, x: o.x, y: o.y, z: o.z, yaw: place.yaw, pitch: place.pitch,
        what: place.what, ref: sc.ref, regions: [...sc.regions] };
    }
    const asked = v.base ?? v.name;
    const ab = sc.views.find((x) => x.name === asked);
    if (!ab) throw new Error(`${v.scene} has no view ${asked} in AB_SCENES`);
    const at = sc.spots[ab.spot];
    return { ...common, interior: null, spot: `${v.scene}/${ab.spot}`, x: at.x, y: at.y, z: at.z, yaw: ab.yaw, pitch: ab.pitch,
      what: v.npc ? `${ab.what}; ${v.npc.rec} 1.5 m in front` : ab.what, ref: sc.ref, regions: [...sc.regions] };
  });
  const pick = (keys) => {
    const k = (keys ?? []).map((x) => String(x).trim()).filter(Boolean);
    if (!k.length) return all;
    const bad = k.filter((x) => !all.some((v) => v.key === x));
    if (bad.length) throw new Error(`unknown view(s) ${bad.join(', ')} (have ${all.map((v) => v.key).join(', ')})`);
    return all.filter((v) => k.includes(v.key));
  };
  const ts = (tiers ?? []).map((t) => String(t).trim()).filter(Boolean);
  if (!ts.length) throw new Error('no tier');
  for (const t of ts) if (!/^(low|mid|high)$/.test(t)) throw new Error(`not a tier: ${t}`);
  if (new Set(ts).size !== ts.length) throw new Error(`a tier twice: ${ts.join(',')}`);
  const named = (views ?? []).map((x) => String(x).trim()).filter(Boolean);
  const extraKeys = all.filter((v) => v.extra).map((v) => v.key);
  const runs = ts.map((tier, i) => {
    const extras = EXTRA_TIERS.includes(tier);
    const vs = i === 0
      ? (named.length ? pick(named) : all.filter((v) => !v.extra || extras))
      : pick([...(costViews ?? []), ...(extras ? extraKeys : [])]);
    return { tier, hudCheck: i === 0, views: vs };
  });
  const regions = [...new Set(all.flatMap((v) => v.regions))];
  return { runs, regions, views: all.map((v) => v.key) };
}

/** Budget of one run in minutes: the boot and the world (~9), then per view the settle and three windows. */
export function runMinutes(run, { sampleS = 8, toggleS = 2, skyS = 180 } = {}) {
  const spots = new Set(run.views.map((v) => v.spot)).size;
  return 9 + skyS / 60 + spots * 1.5 + run.views.length * (30 + 3 * (sampleS + toggleS + 6)) / 60 + (run.hudCheck ? 2 : 0) + run.views.filter((v) => v.hour !== AB_HOUR).length * 0.5 + (run.views.some((v) => v.hour !== AB_HOUR) ? 2 : 0) + run.views.filter((v) => v.interior).length * 2;
}

// ---- reading the frames ---------------------------------------------------------------------

const lumaAt = (d, o) => 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2];

/** Per-pixel luma (0..255) of an RGBA image ({ width, height, data }). */
export function lumaOf(img) {
  const n = img.width * img.height;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = lumaAt(img.data, i * 4);
  return out;
}

/** A box in pixels from fractions ({ fx, fy, fw, fh }), clipped, at least 2 px inside the frame. */
export function boxPx(img, { fx = 0, fy = 0, fw = 1, fh = 1 } = {}) {
  const x0 = Math.max(2, Math.floor(fx * img.width)), y0 = Math.max(2, Math.floor(fy * img.height));
  const x1 = Math.min(img.width - 2, Math.ceil((fx + fw) * img.width)), y1 = Math.min(img.height - 2, Math.ceil((fy + fh) * img.height));
  return { x0, y0, x1, y1 };
}

/** How a step counts as hard: a luma jump of at least HARD.step (0..255) that is also at least
 *  HARD.share of the luma range of the 3x3 around it (the whole edge crossed in one pixel). */
export const HARD = { step: 40, share: 0.75 };

/**
 * The hard steps of a frame: horizontally and vertically adjacent pixel pairs whose luma jumps the
 * whole local contrast at once. An aliased edge crosses in one pixel at every column (and at every
 * riser of its stairs); an anti-aliased one spreads the crossing over two pixels by coverage, so
 * most of its jumps are partial and the risers soften to small steps: fewer hard steps.
 * Returns { steps, pixels, perKpx (steps per 1000 pixels) }.
 */
export function hardSteps(img, { step = HARD.step, share = HARD.share, box = {} } = {}) {
  const L = lumaOf(img);
  const { x0, y0, x1, y1 } = boxPx(img, box);
  const w = img.width;
  let steps = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const dx = Math.abs(L[i] - L[i + 1]), dy = Math.abs(L[i] - L[i + w]);
      if (dx < step && dy < step) continue;
      let lo = 255, hi = 0;
      for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) { const v = L[i + yy * w + xx]; if (v < lo) lo = v; if (v > hi) hi = v; }
      const need = Math.max(step, share * (hi - lo));
      if (dx >= need) steps++;
      if (dy >= need) steps++;
    }
  }
  const pixels = (x1 - x0) * (y1 - y0);
  return { steps, pixels, perKpx: pixels ? Math.round((steps / pixels) * 1e4) / 10 : 0 };
}

/** Thresholds of the change map: a pixel changed by at least `changed` (0..255, any channel);
 *  it lies on an edge when the OFF frame's luma gradient there reaches `edge`. */
export const CHANGE = { changed: 6, edge: 24 };

/**
 * OT3-1283 (AA1): a flat pixel that differs by this much (any channel, 0..255) between the "on"
 * frame and the "back" frame (the same pass, 10-20 s later) MOVED (water, NPCs, trees in wind), so
 * it says nothing about what the pass did to texture. Release 5: the off and on frames are 10 s
 * apart and 4-27% of the flat pixels moved in Seyda Neen.
 */
export const STILL_MAX = 3;

/**
 * Where the pass changed the picture, off -> on: { changedShare (of all pixels), onEdges (share of
 * the changed pixels that lie on an edge of the off frame), flatShare (share of the flat pixels that
 * changed: texture detail softened), meanFlatDelta (their mean change), edgePx, flatPx, movedFlatPx }.
 * With `back` (the frame after toggling the pass on again) the flat figures count STILL pixels only:
 * a flat pixel that differs between `on` and `back` by `still` or more moved, and is left out of
 * flatPx and flatShare (OT3-1283). Without it every flat pixel counts, motion included.
 */
export function edgeChange(off, on, { changed = CHANGE.changed, edge = CHANGE.edge, box = {}, back = null, still = STILL_MAX } = {}) {
  if (off.width !== on.width || off.height !== on.height) throw new Error('the frames differ in size');
  if (back && (back.width !== on.width || back.height !== on.height)) throw new Error('the frames differ in size');
  const L = lumaOf(off);
  const { x0, y0, x1, y1 } = boxPx(off, box);
  const w = off.width, a = off.data, b = on.data, k = back?.data;
  let total = 0, ch = 0, chEdge = 0, flat = 0, chFlat = 0, flatDelta = 0, edgePx = 0, moved = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x, o = i * 4;
      const g = Math.max(Math.abs(L[i + 1] - L[i - 1]), Math.abs(L[i + w] - L[i - w]));
      const d = Math.max(Math.abs(a[o] - b[o]), Math.abs(a[o + 1] - b[o + 1]), Math.abs(a[o + 2] - b[o + 2]));
      const isEdge = g >= edge;
      total++;
      if (isEdge) edgePx++;
      else if (k && Math.max(Math.abs(b[o] - k[o]), Math.abs(b[o + 1] - k[o + 1]), Math.abs(b[o + 2] - k[o + 2])) >= still) { moved++; continue; }
      else flat++;
      if (d >= changed) {
        ch++;
        if (isEdge) chEdge++;
        else { chFlat++; flatDelta += d; }
      }
    }
  }
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  return { changedShare: total ? r4(ch / total) : 0, onEdges: ch ? r4(chEdge / ch) : 0, flatShare: flat ? r4(chFlat / flat) : 0,
    meanFlatDelta: chFlat ? Math.round((flatDelta / chFlat) * 10) / 10 : 0, edgePx, flatPx: flat, movedFlatPx: moved, stillOnly: !!back };
}

/**
 * The HUD stays pixel-exact. Frames of one pose: the HUD shown with the pass on and off, the HUD
 * hidden (ToggleMenus) with the pass on and off, and (OT3-1289, AA2) a SECOND shown/hidden pair with
 * the pass off, a couple of seconds after the first (`hudOff2`, `bareOff2`).
 * The mask is the STATIC widgets only: a pixel where showing the HUD changed the frame strongly
 * (|hudOff - bareOff| >= `hud`) in BOTH pairs, and the two shown frames agree (|hudOff - hudOff2| <=
 * `still`). A pixel where the scene moved between the shown and the hidden frame (an NPC, the water)
 * differs shown-against-hidden once but not in the same way twice, so it is not a widget; release 5
 * counted 890 such pixels as "HUD" and failed a GUI that was pixel-exact. Of the mask, the pixels
 * whose scene did not change with the pass (|bareOn - bareOff| <= `still`) must not change between
 * hudOn and hudOff either (<= `still`): a change there is the pass reaching the GUI.
 * `maxShare` is 2%: the widgets' translucent borders over moving water change 1-2% on their own.
 * Without the second pair the mask is the old one (moving scene included). Returns { maskPx,
 * changedPx, share, ok, reason }.
 */
export const HUD_CHECK = { hud: 24, still: 2, maxShare: 0.02, minMask: 500 };
export function hudCheck({ hudOn, hudOff, bareOn, bareOff, hudOff2 = null, bareOff2 = null }, t = HUD_CHECK) {
  const imgs = [hudOn, hudOff, bareOn, bareOff];
  if (imgs.some((x) => !x)) return { ok: false, reason: 'a frame is missing', maskPx: 0, changedPx: 0, share: null };
  const second = hudOff2 && bareOff2 ? [hudOff2, bareOff2] : [];
  if ([...imgs, ...second].some((x) => x.width !== hudOn.width || x.height !== hudOn.height)) return { ok: false, reason: 'the frames differ in size', maskPx: 0, changedPx: 0, share: null };
  const n = hudOn.width * hudOn.height;
  const dmax = (p, q, o) => Math.max(Math.abs(p[o] - q[o]), Math.abs(p[o + 1] - q[o + 1]), Math.abs(p[o + 2] - q[o + 2]));
  let mask = 0, changed = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (dmax(hudOff.data, bareOff.data, o) < t.hud) continue; // not the HUD
    if (second.length) {
      if (dmax(hudOff2.data, bareOff2.data, o) < t.hud) continue; // not the HUD the second time: the scene moved
      if (dmax(hudOff.data, hudOff2.data, o) > t.still) continue; // the shown frames differ: not a static widget
    }
    if (dmax(bareOn.data, bareOff.data, o) > t.still) continue; // the scene under it moved with the pass
    mask++;
    if (dmax(hudOn.data, hudOff.data, o) > t.still) changed++;
  }
  const share = mask ? Math.round((changed / mask) * 1e5) / 1e5 : null;
  if (mask < t.minMask) return { ok: false, maskPx: mask, changedPx: changed, share, reason: `only ${mask} HUD pixels found (the HUD did not show, or did not hide)` };
  const ok = share <= t.maxShare;
  return { ok, maskPx: mask, changedPx: changed, share, reason: ok ? null : `${changed} of ${mask} HUD pixels changed with the pass (${Math.round(share * 1000) / 10}%): the GUI is anti-aliased` };
}

/**
 * OT3-1295 (AA3): "back on" on a view with water or sky: the water moved in 20 s (ssim 0.886, 0.7%
 * differ on release 5's seyda-coast), so the picture cannot be compared to the first one. The pass
 * undid itself when the hard steps of the back frame are within `tol` of the on frame's (the off
 * frame's differ by 30-50%). Returns { same, reason }.
 */
export const BACK_STEPS_TOL = 0.05;
export function backSame(on, back, tol = BACK_STEPS_TOL) {
  if (!on || !back || !Number.isFinite(on.steps) || !Number.isFinite(back.steps)) return { same: false, reason: 'not compared' };
  const rel = Math.abs(back.steps - on.steps) / Math.max(1, on.steps);
  const same = rel <= tol;
  return { same, reason: same ? null : `hard steps ${on.steps} on, ${back.steps} back on (${Math.round(rel * 1000) / 10}% apart, want <= ${Math.round(tol * 100)}%)` };
}

/** OT3-1300 (AA4): a fixed crop: `zoom` { fx, fy, w, h } (top-left as fractions of the frame, size in px), clamped inside `img`. */
export function fixedZoomBox(img, { fx, fy, w = 220, h = 180 }) {
  const cw = Math.min(w, img.width), chh = Math.min(h, img.height);
  const x = Math.max(0, Math.min(img.width - cw, Math.round(fx * img.width)));
  const y = Math.max(0, Math.min(img.height - chh, Math.round(fy * img.height)));
  return { x, y, w: cw, h: chh };
}

/** The window of `w` x `h` px (a grid of steps) where the pass changed the most edge pixels: { x, y, w, h }. */
export function zoomBox(off, on, { w = 160, h = 90, changed = CHANGE.changed } = {}) {
  const W = off.width, H = off.height;
  const cw = Math.min(w, W), chh = Math.min(h, H);
  let best = { x: Math.floor((W - cw) / 2), y: Math.floor((H - chh) / 2), score: -1 };
  const stepX = Math.max(8, Math.floor(cw / 4)), stepY = Math.max(8, Math.floor(chh / 4));
  // A column-summed change map: count per pixel, then window sums by brute force on the grid.
  const cnt = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    const d = Math.max(Math.abs(off.data[o] - on.data[o]), Math.abs(off.data[o + 1] - on.data[o + 1]), Math.abs(off.data[o + 2] - on.data[o + 2]));
    cnt[i] = d >= changed ? 1 : 0;
  }
  for (let y = 0; y + chh <= H; y += stepY) {
    for (let x = 0; x + cw <= W; x += stepX) {
      let s = 0;
      for (let yy = y; yy < y + chh; yy += 2) for (let xx = x; xx < x + cw; xx += 2) s += cnt[yy * W + xx];
      if (s > best.score) best = { x, y, score: s };
    }
  }
  return { x: best.x, y: best.y, w: cw, h: chh };
}

/** `off` | `on` cropped to `box`, side by side, each scaled `scale` x (nearest: the pixels as they are), a 4 px gap. */
export function sideBySide(off, on, box, scale = 4) {
  const gap = 4;
  const W = box.w * scale * 2 + gap, H = box.h * scale;
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = 128; data[i * 4 + 1] = 128; data[i * 4 + 2] = 128; data[i * 4 + 3] = 255; }
  [off, on].forEach((img, k) => {
    const ox = k * (box.w * scale + gap);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < box.w * scale; x++) {
        const sx = box.x + Math.floor(x / scale), sy = box.y + Math.floor(y / scale);
        const s = (sy * img.width + sx) * 4, d = (y * W + ox + x) * 4;
        data[d] = img.data[s]; data[d + 1] = img.data[s + 1]; data[d + 2] = img.data[s + 2]; data[d + 3] = 255;
      }
    }
  });
  return { width: W, height: H, data };
}

/**
 * One view, off against on: { ok, reasons, gate }. ok fails only on what no threshold decides:
 * the pass did not reach the frame (nothing changed), or it ADDED hard steps. The rest is for a
 * person, and EDGEAA_GATE=1 makes it a failure (`gate`): the hard steps must drop by at least
 * `minDrop`, and no more than `maxFlat` of the flat pixels may change (texture detail kept).
 * Provisional: the first run on the Arc sets them.
 */
/**
 * OT3-1283 (AA1), a LOOK CALL: maxFlat is the share of STILL flat pixels (edgeChange with `back`)
 * the pass may change before texture counts as softened. The note's recommendation
 * (docs/graphics-overhaul/archive/aa-release-5-measured.md, AA1) is 0.04, up from 0.03: the pass
 * touches 1.6-3.7% of the still flat pixels by about 10 levels of 255 (the sub-pixel term acting on
 * Morrowind's 256 px texels, not a blur). The maintainer may change the line; AA6 tunes the shader.
 */
export const FLAT_CHANGE_MAX = 0.04;
export const EDGE = { minChanged: 0.001, minDrop: 0.15, maxFlat: FLAT_CHANGE_MAX };
export function viewVerdict({ off, on, change }, t = EDGE) {
  const reasons = [], gate = [];
  if (!change || !(change.changedShare >= t.minChanged)) reasons.push(`the pass did not change the frame (${change ? `${Math.round(change.changedShare * 10000) / 100}% of pixels` : 'no change map'}): toggle not applied, or no edge AA in this engine`);
  if (off && on && on.steps > off.steps) reasons.push(`more hard steps with the pass on (${on.steps}) than off (${off.steps})`);
  const drop = off && on && off.steps ? 1 - on.steps / off.steps : null;
  if (drop !== null && drop < t.minDrop) gate.push(`hard steps dropped ${Math.round(drop * 100)}% (want >= ${Math.round(t.minDrop * 100)}%)`);
  if (change && change.flatShare > t.maxFlat) gate.push(`${Math.round(change.flatShare * 1000) / 10}% of the still flat pixels changed (want <= ${Math.round(t.maxFlat * 1000) / 10}%): texture detail softened`);
  return { ok: reasons.length === 0, reasons, gate, drop: drop === null ? null : Math.round(drop * 1000) / 1000 };
}

/**
 * The cost of the pass at one view: the frames sampled with it on (before and after the off window,
 * so a scene still settling does not land on one side) against off. `gpuBusy` is the render
 * engine's busy share over each window (gpu-memory.mjs cpuUsage), where the box reports it.
 * Returns { onP50, offP50, dP50, dP95, gpuBusyOn, gpuBusyOff, dGpuMs } (ms; dGpuMs: the busy share's
 * rise times the mean frame time, an estimate of the pass's GPU time per frame).
 */
export function viewCost({ on1, off, on2 }) {
  const on = [...(on1?.raf ?? []), ...(on2?.raf ?? [])];
  const fOn = frameSummary(on), fOff = frameSummary(off?.raf ?? []);
  const busyOf = (w) => {
    const b = w?.gpuBusy;
    if (!b) return null;
    const v = Object.entries(b).filter(([k]) => /render|rcs|gfx|ccs|compute/i.test(k)).map(([, x]) => x);
    const all = v.length ? v : Object.values(b);
    return all.length ? Math.max(...all) : null;
  };
  const bOn = [busyOf(on1), busyOf(on2)].filter((x) => x !== null);
  const busyOn = bOn.length ? bOn.reduce((a, b) => a + b, 0) / bOn.length : null;
  const busyOff = busyOf(off);
  const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
  const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);
  return { onP50: fOn.p50, offP50: fOff.p50, onP95: fOn.p95, offP95: fOff.p95, dP50: r2(fOn.p50 - fOff.p50), dP95: r2(fOn.p95 - fOff.p95),
    gpuBusyOn: r3(busyOn), gpuBusyOff: r3(busyOff),
    dGpuMs: busyOn !== null && busyOff !== null && fOn.mean ? r2((busyOn - busyOff) * fOn.mean) : null, frames: { on: fOn.frames, off: fOff.frames } };
}

/** Per tier, the median cost over its views: { tier, views, dP50, dP95, dGpuMs, onP50, offP50 }. */
export function costSummary(rows) {
  const out = [];
  const med = (xs) => { const v = xs.filter((x) => Number.isFinite(x)); return v.length ? Math.round(quantile(v, 0.5) * 100) / 100 : null; };
  for (const tier of [...new Set(rows.map((r) => r.tier))]) {
    const rs = rows.filter((r) => r.tier === tier && r.cost);
    out.push({ tier, views: rs.length, dP50: med(rs.map((r) => r.cost.dP50)), dP95: med(rs.map((r) => r.cost.dP95)), dGpuMs: med(rs.map((r) => r.cost.dGpuMs)),
      onP50: med(rs.map((r) => r.cost.onP50)), offP50: med(rs.map((r) => r.cost.offP50)) });
  }
  return out;
}

// ---- the sheet ------------------------------------------------------------------------------

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 1000) / 10}%` : '-');
const ms = (x) => (Number.isFinite(x) ? `${x} ms` : '-');

/** One renderer's sheet: per view the off and on frames, the zoom (off | on), the numbers; the cost per tier; the HUD check. */
export function edgeAaSheet({ renderer, engine = '', at = '', rows = [], costs = [], hud = null, notes = [] }) {
  const body = rows.map((r) => `<tr><th>${esc(r.tier)} ${esc(r.key)}<div class="w">${esc(r.what)}</div><div class="w">look at: ${esc(r.look)}</div>`
    + (r.error ? `<div class="n"><b>${esc(r.error)}</b></div>` : `<div class="n">hard steps off ${r.off?.steps ?? '-'} on ${r.on?.steps ?? '-'} (${r.verdict?.drop === null || r.verdict?.drop === undefined ? '-' : `${Math.round(r.verdict.drop * 100)}% fewer`})</div>`
      + `<div class="n">changed ${pct(r.change?.changedShare)}, ${pct(r.change?.onEdges)} of it on edges; flat pixels changed ${pct(r.change?.flatShare)}</div>`
      + `<div class="n">frame p50 on ${ms(r.cost?.onP50)} off ${ms(r.cost?.offP50)} (${ms(r.cost?.dP50)}); GPU busy on ${r.cost?.gpuBusyOn ?? '-'} off ${r.cost?.gpuBusyOff ?? '-'} (~${ms(r.cost?.dGpuMs)})</div>`
      + [...(r.verdict?.reasons ?? []), ...(r.verdict?.gate ?? [])].map((x) => `<div class="n"><b>${esc(x)}</b></div>`).join(''))
    + '</th>'
    + `<td>${r.offFile ? `<img src="${esc(r.offFile)}" alt="off">` : '-'}</td><td>${r.onFile ? `<img src="${esc(r.onFile)}" alt="on">` : '-'}</td>`
    + `<td>${r.zoomFile ? `<img class="z" src="${esc(r.zoomFile)}" alt="zoom off | on">` : '-'}</td></tr>`).join('\n');
  const cost = costs.map((c) => `<tr><td>${esc(c.tier)}</td><td>${c.views}</td><td>${ms(c.offP50)}</td><td>${ms(c.onP50)}</td><td>${ms(c.dP50)}</td><td>${ms(c.dP95)}</td><td>${ms(c.dGpuMs)}</td></tr>`).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>s1068 edge AA ${esc(renderer)}</title>
<style>:root{color-scheme:light dark}body{font:14px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}
table{border-collapse:collapse;margin-bottom:16px}th,td{border:1px solid #8884;padding:6px;vertical-align:top}th{text-align:left;width:18em}
img{width:420px;max-width:28vw;height:auto;display:block}img.z{width:640px;max-width:40vw;image-rendering:pixelated}.w{font-weight:normal;opacity:.8;margin:4px 0}.n{font-weight:normal;font-size:12px}</style>
<h1>s1068 edge anti-aliasing on ${esc(renderer)}: off | on | zoom (off left, on right)</h1>
<p>OT3-1068. Engine ${esc(engine)}${at ? `, ${esc(at)}` : ''}. The same pose and world; the pass toggled live (pp:off/on:edgeaa). Judge the zoom by eye: the stair steps on roof lines, posts and trunks should be softened, the textures and the HUD unchanged.</p>
${notes.map((n) => `<p>${esc(n)}</p>`).join('\n')}
<h2>Cost per tier (median over the tier's views)</h2>
<table><tr><th>tier</th><th>views</th><th>p50 off</th><th>p50 on</th><th>p50 delta</th><th>p95 delta</th><th>GPU ms (busy-share estimate)</th></tr>
${cost}
</table>
<h2>HUD</h2>
<p>${hud ? esc(hud.ok ? `pixel-exact: ${hud.changedPx} of ${hud.maskPx} HUD pixels changed with the pass` : `NOT: ${hud.reason}`) : 'not checked'}</p>
<h2>Views</h2>
<table><tr><th>view</th><th>off</th><th>on</th><th>zoom: off | on</th></tr>
${body}
</table>
`;
}

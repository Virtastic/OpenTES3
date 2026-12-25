// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2480: the mesh faults of the retail game, found where a player stands.
import { writeFileSync } from 'node:fs';
import { openWorld, SOLID, ANY, DRAWN } from './mesh-scene.mjs';

export { shippedEditor } from './mesh-fixlist.mjs';

/** Points a person walks over: the path grid, spread out, at eye height (the camera is about 120 u up). */
export function viewpoints(pts, max, eye = 118) {
  if (!pts?.length) return [];
  const out = [pts[0]], d = pts.map((p) => Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1], p[2] - pts[0][2]));
  while (out.length < Math.min(max, pts.length)) {
    let b = 0; for (let i = 1; i < d.length; i++) if (d[i] > d[b]) b = i;
    if (d[b] < 64) break;
    out.push(pts[b]); pts.forEach((p, i) => { d[i] = Math.min(d[i], Math.hypot(p[0] - pts[b][0], p[1] - pts[b][1], p[2] - pts[b][2])); });
  }
  return out.map((p) => [p[0], p[1], p[2] + eye]);
}

const G = Math.PI * (3 - Math.sqrt(5));
export function sphere(n, turn = 0) { return Array.from({ length: n }, (_, i) => { const z = 1 - (2 * i + 1) / n, r = Math.sqrt(1 - z * z), a = G * i + turn; return [r * Math.cos(a), r * Math.sin(a), z]; }); }

/** The unit normal of triangle k of a placed model, in the world. */
function worldNormal(inst, k) {
  const q = 9 * k, P = inst.model.pos, m = inst.m, a = [0, 1, 2].map((i) => P[q + 3 + i] - P[q + i]), b = [0, 1, 2].map((i) => P[q + 6 + i] - P[q + i]);
  const l = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], L = Math.hypot(...l) || 1;
  return [0, 1, 2].map((i) => (m[3 * i] * l[0] + m[3 * i + 1] * l[1] + m[3 * i + 2] * l[2]) / L);
}

/**
 * What a person at `eye` sees wrong: rays that meet the back of a one-sided face with nothing drawn
 * right behind it (the engine draws nothing there: a missing or reversed face), and rays that leave
 * an interior without meeting anything (a gap).
 */
export function lookAround(scene, eye, dirs, { interior, far = 6000 }) {
  const backs = [], voids = [], layers = [], seen = [];
  let n = 0;
  for (const d of dirs) {
    n++;
    const h = scene.trace(eye, d, SOLID, 1, far);
    if (!h) { if (interior && !scene.trace(eye, d, ANY, 1)) voids.push(d); continue; }
    if (!h.back) {
      const inst = h.inst, k = h.tri, t = h.t;
      seen.push([inst, k]);
      // A second drawn face in the same plane: which of the two a pixel shows is decided by rounding.
      const e = scene.trace(eye, d, DRAWN, t + 1e-6, t + 4);
      if (e) {
        const w = worldNormal(inst, k), v = worldNormal(e.inst, e.tri);
        const gap = (e.t - t) * Math.abs(w[0] * d[0] + w[1] * d[1] + w[2] * d[2]);
        if (gap < 0.06 && Math.abs(w[0] * v[0] + w[1] * v[1] + w[2] * v[2]) > 0.9999) layers.push({ a: inst, ta: k, b: e.inst, tb: e.tri, gap, t });
      }
      continue;
    }
    const inst = h.inst, tri = h.tri, t = h.t;
    const b = scene.trace(eye, d, DRAWN, 1, Infinity);
    if (b && b.t - t < 3) continue;
    backs.push({ inst, tri, t, behind: b ? b.t - t : Infinity });
  }
  return { backs, voids, layers, seen, n };
}

/** A small fixed part of the first hours (some 350 meshes), to try a change of this tool on. */
export const SAMPLE = ['-2,-9', 'seyda neen, census and excise office', "seyda neen, arrille's tradehouse", 'addamasartus', 'balmora, guild of mages', 'balmora, caius cosades\' house'];

/** Where the first ten hours are played: the road from Seyda Neen to Balmora, Caldera and Ald-ruhn, Pelagiad, Suran, Vivec, and what lies beside it. */
const EARLY = /^(seyda neen|balmora|pelagiad|caldera|hla oad|gnaar mok|vivec|ald-ruhn|suran|moonmoth|fort (moonmoth|pelagiad|buckmoth)|addamasartus|arkngthand|andrano|samarys|punabi|mamaea|ilunibi|adanumuran|shulk|abaesen|aharasaplit|zainsipilu|nimawia|vassir|dren plantation|ebonheart|odai)/;
export const isEarly = (c) => (c.interior ? EARLY.test(c.key) : c.x >= -5 && c.x <= 6 && c.y >= -13 && c.y <= 7);

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const [part, parts] = opt('--part', '0/1').split('/').map(Number), rays = Number(opt('--rays', 1500));
  const W = openWorld(opt('--data-dir'));
  const only = opt('--cells');
  let keys = [...W.world.cells.keys()].filter((k) => W.world.cells.get(k).refs.length);
  if (args.includes('--sample')) keys = SAMPLE; else if (only) keys = only.split(';').map((s) => s.toLowerCase()); else keys = keys.filter((_, i) => i % parts === part);
  const tri = new Map(), lay = new Map(), seen = new Map(), voids = [], inside = [];
  let views = 0, earlyViews = 0, t0 = Date.now();
  for (const key of keys) {
    const c = W.world.cells.get(key), pts = viewpoints(W.world.grids.get(key), c.interior ? 20 : 12);
    if (!pts.length) continue;
    const S = W.scene(key), first = isEarly(c) ? 1 / rays : 0;
    if (first) earlyViews += pts.length;
    pts.forEach((eye, vi) => {
      const dirs = sphere(rays, vi * 0.7), r = lookAround(S, eye, dirs, { interior: c.interior });
      if (r.backs.length > 0.05 * rays) { inside.push([key, eye.map(Math.round), r.backs.length / rays]); return; }
      views++;
      for (const b of r.backs) {
        if (!b.inst.ref) continue;
        const k = `${b.inst.ref.path}|${b.tri}`; let e = tri.get(k); if (!e) tri.set(k, e = { w: 0, early: 0, views: new Set(), refs: new Set(), best: null });
        e.w += 1 / rays; e.early += first; e.views.add(`${key}#${vi}`); e.refs.add(b.inst.ref.key);
        if (!e.best || b.t < e.best.t) e.best = { t: Math.round(b.t), behind: Math.round(b.behind), cell: key, eye: eye.map(Math.round), id: b.inst.ref.id };
      }
      for (const [inst, k] of r.seen) if (inst.ref) { let a = seen.get(inst.ref.path); if (!a) seen.set(inst.ref.path, a = new Float64Array(inst.model.n)); a[k] += 1 / rays; }
      for (const l of r.layers) {
        const name = (i, k) => (i.ref ? `${i.ref.path}|${k}` : `(land)|0`), pair = [name(l.a, l.ta), name(l.b, l.tb)].sort().join('|') + (l.a === l.b ? '|same' : '|other');
        let e = lay.get(pair); if (!e) lay.set(pair, e = { w: 0, early: 0, views: new Set(), gap: 0, t: Infinity, best: null });
        e.w += 1 / rays; e.early += first; e.views.add(`${key}#${vi}`); e.gap = Math.max(e.gap, l.gap);
        if (l.t < e.t) { e.t = l.t; e.best = { t: Math.round(l.t), cell: key, eye: eye.map(Math.round), a: l.a.ref?.key, b: l.b.ref?.key }; }
      }
      if (r.voids.length) voids.push({ cell: key, eye: eye.map(Math.round), share: r.voids.length / rays, dirs: r.voids.slice(0, 12).map((d) => d.map((x) => +x.toFixed(4))) });
    });
  }
  writeFileSync(opt('--json'), JSON.stringify({ views, earlyViews, inside, voids, seen: Object.fromEntries([...seen].map(([k, a]) => [k, [...a].map((x) => +x.toFixed(5))])), layers: [...lay].map(([k, e]) => ({ k, w: e.w, early: e.early, views: e.views.size, gap: e.gap, best: e.best })), tri: [...tri].map(([k, e]) => ({ k, w: e.w, early: e.early, views: e.views.size, refs: e.refs.size, cells: [...new Set([...e.views].map((v) => v.split('#')[0]))].slice(0, 40), best: e.best })) }));
  console.error(`${keys.length} cells, ${views} views, ${tri.size} faces, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  W.close();
}

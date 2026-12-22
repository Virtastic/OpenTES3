// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2480: smeared textures. A face whose texture coordinates run along one line (or nearly) shows
// a single row of texels pulled out into streaks. Found here from the numbers, and laid out again
// with `uv` entries of the mesh fix list: nothing moves, so what people walk on is not touched.

import { trianglesOf } from './mesh-scene.mjs';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(...a), scaled = (a, k) => a.map((x) => x * k);

/** Texture units per game unit across and along a face: { min, max, dir: the direction in the face `max` runs in, uv: the unit UV step of it, det, area, n }. */
export function stretch(p, uv) {
  const e1 = sub(p[1], p[0]), e2 = sub(p[2], p[0]), g = cross(e1, e2), nl = len(g), l1 = len(e1);
  if (!(nl > 0)) return null;
  const n = scaled(g, 1 / nl), x = scaled(e1, 1 / l1), y = cross(n, x), x2 = dot(e2, x), y2 = dot(e2, y);
  const d1 = [uv[1][0] - uv[0][0], uv[1][1] - uv[0][1]], d2 = [uv[2][0] - uv[0][0], uv[2][1] - uv[0][1]];
  const ux = d1[0] / l1, vx = d1[1] / l1, uy = (d2[0] - ux * x2) / y2, vy = (d2[1] - vx * x2) / y2;
  const a = ux * ux + vx * vx, b = ux * uy + vx * vy, c = uy * uy + vy * vy, r = Math.hypot((a - c) / 2, b);
  const max = Math.sqrt((a + c) / 2 + r), min = Math.sqrt(Math.max(0, (a + c) / 2 - r)), ang = Math.atan2(2 * b, a - c) / 2, ca = Math.cos(ang), sa = Math.sin(ang);
  const step = [ux * ca + uy * sa, vx * ca + vy * sa], sl = Math.hypot(...step) || 1;
  return { min, max, dir: [0, 1, 2].map((k) => ca * x[k] + sa * y[k]), uv: [step[0] / sl, step[1] / sl], det: ux * vy - uy * vx, area: nl / 2, n };
}

/**
 * How much a texture changes along a UV direction, in the mean over the image, per texel stepped.
 * A trim strip is even along its length: a face may stretch it that way and nothing shows.
 */
export function roughness(T, d) {
  let s = 0, n = 0; const l = Math.max(Math.abs(d[0] * T.w), Math.abs(d[1] * T.h)) || 1, sx = (d[0] * T.w * 3) / l, sy = (d[1] * T.h * 3) / l;
  for (let y = 1; y < T.h; y += Math.max(1, T.h >> 5)) for (let x = 1; x < T.w; x += Math.max(1, T.w >> 5)) {
    const a = 4 * (y * T.w + x), b = 4 * (((Math.round(y + sy) % T.h + T.h) % T.h) * T.w + (Math.round(x + sx) % T.w + T.w) % T.w);
    s += Math.abs(T.rgba[a] - T.rgba[b]) + Math.abs(T.rgba[a + 1] - T.rgba[b + 1]) + Math.abs(T.rgba[a + 2] - T.rgba[b + 2]); n++;
  }
  return s / n;
}

const THIN = 1 / 20; // one direction gets less than a twentieth of the texels of the other
const FEW = 0.25; // more of a shape than this drawn so is meant (a border, a blade of grass, a trim)

/**
 * The smeared faces of one drawn shape (mesh-scene's drawnShapes) and what lays them out again:
 * { smeared: [{ tri, area }], steps: a patch for the mesh fix list, fixed: [tri] }. Faces the texture is
 * meant to run along (borders, blades, planks: it does not change that way, or most of the shape is
 * drawn so) are left alone.
 */
export function smearPlan(s, texture, { minArea = 24, split = true } = {}) {
  const none = { smeared: [], steps: [], fixed: [] };
  const U = s.d.uvs, V = s.d.verts, nv = s.d.nv;
  if (!U || !texture || s.type !== 'NiTriShape' || s.uvSet !== 0 || U.length < 2 * nv) return none;
  const P = (i) => [V[3 * i], V[3 * i + 1], V[3 * i + 2]], uvOf = (i) => [U[2 * i], U[2 * i + 1]];
  const T = trianglesOf(s.d).filter((t) => t[0] < nv && t[1] < nv && t[2] < nv).map(([a, b, c, tri]) => ({ v: [a, b, c], tri, q: stretch([P(a), P(b), P(c)], [uvOf(a), uvOf(b), uvOf(c)]) })).filter((t) => t.q);
  const scale = Math.cbrt(Math.abs(dot(cross(s.m.slice(0, 3), s.m.slice(3, 6)), s.m.slice(6, 9)))) || 1, big = minArea / (scale * scale);
  const thin = (q) => !(q.min >= q.max * THIN);
  const shows = (q) => { const along = roughness(texture, q.max > 0 ? [-q.uv[1], q.uv[0]] : [1, 0]), across = q.max > 0 ? roughness(texture, q.uv) : along; return along > 12 && along > 0.45 * across; };
  const bad = T.filter((t) => t.q.area > 0 && thin(t.q) && shows(t.q)), sound = T.filter((t) => !thin(t.q));
  const smeared = bad.filter((t) => t.q.area >= big);
  if (!smeared.length) return none;
  if (smeared.reduce((a, t) => a + t.q.area, 0) > FEW * T.reduce((a, t) => a + t.q.area, 0)) return none;
  // The scale the rest of the shape is drawn at.
  const sorted = sound.map((t) => [Math.sqrt(t.q.min * t.q.max), t.q.area]).sort((a, b) => a[0] - b[0]);
  let ref = 0, half = sorted.reduce((a, x) => a + x[1], 0) / 2; for (const [d, a] of sorted) { half -= a; if (half <= 0) { ref = d; break; } }
  if (!ref) return { smeared: smeared.map((t) => ({ tri: t.tri, area: t.q.area * scale * scale })), steps: [], fixed: [] };
  const badSet = new Set(bad), held = new Set(T.filter((t) => !badSet.has(t)).flatMap((t) => t.v));
  const unit = T.every((t) => t.v.every((i) => uvOf(i).every((x) => x >= 0 && x <= 1)));
  // Patches: smeared faces that share a vertex the plan may move.
  const patchOf = new Map(), patches = [];
  for (const t of bad) {
    const near = [...new Set(t.v.filter((i) => !held.has(i)).map((i) => patchOf.get(i)).filter(Boolean))], p = near[0] ?? { tris: [] };
    if (!near.length) patches.push(p);
    for (const o of near.slice(1)) { p.tris.push(...o.tris); for (const x of o.tris) for (const i of x.v) if (patchOf.get(i) === o) patchOf.set(i, p); o.tris = []; }
    p.tris.push(t); for (const i of t.v) if (!held.has(i)) patchOf.set(i, p);
  }
  // Two ways to lay a patch out: move only the vertices no sound face uses, or give the patch its own
  // copies of the others too (`split`: needs drawn_only entries; the texture then has a seam there).
  const uvs = [], copied = [], tris2 = [], fixed = []; let copies = nv;
  for (const { tris } of patches) {
    if (!tris.some((t) => t.q.area >= big)) continue;
    const all = [...new Set(tris.flatMap((t) => t.v))];
    const n = tris.reduce((a, t) => a.map((x, k) => x + t.q.n[k] * t.q.area), [0, 0, 0]), nn = scaled(n, 1 / (len(n) || 1));
    if (tris.some((t) => t.q.area >= big / 4 && dot(t.q.n, nn) < 0.6)) continue;
    const lead = tris.reduce((a, t) => (t.q.area > a.q.area ? t : a));
    // The direction that is sound stays as it is; across it the texture gets the same scale.
    let x = sub(lead.q.dir, scaled(nn, dot(lead.q.dir, nn))); x = len(x) > 0.1 ? scaled(x, 1 / len(x)) : null;
    const good = x && lead.q.max > ref / 3 && lead.q.max < ref * 3;
    if (!good) { const e = sub(P(lead.v[1]), P(lead.v[0])); x = sub(e, scaled(nn, dot(e, nn))); x = scaled(x, 1 / (len(x) || 1)); }
    const y = cross(nn, x), k = good ? lead.q.max : ref, du = good ? lead.q.uv : [1, 0];
    const lay = (kept, free) => {
      const maps = [];
      for (const side of [1, -1]) for (const at of kept.length ? kept : [lead.v[0]]) maps.push((i) => { const e = sub(P(i), P(at)), a = k * dot(e, x), b = side * k * dot(e, y), u = uvOf(at); return [u[0] + a * du[0] - b * du[1], u[1] + a * du[1] + b * du[0]]; });
      // Two kept vertices give the turn and the scale themselves.
      for (let a = 0; a < kept.length && a < 12; a++) for (let b = a + 1; b < kept.length && b < 12; b++) for (const side of [1, -1]) {
        const pa = P(kept[a]), ua = uvOf(kept[a]), e = sub(P(kept[b]), pa), q = [dot(e, x), side * dot(e, y)], ub = uvOf(kept[b]), w = [ub[0] - ua[0], ub[1] - ua[1]], m = q[0] * q[0] + q[1] * q[1];
        if (!(m > 1e-6)) continue;
        const re = (w[0] * q[0] + w[1] * q[1]) / m, im = (w[1] * q[0] - w[0] * q[1]) / m;
        maps.push((i) => { const f = sub(P(i), pa), r = [dot(f, x), side * dot(f, y)]; return [ua[0] + re * r[0] - im * r[1], ua[1] + im * r[0] + re * r[1]]; });
      }
      let best = null;
      for (const map of maps) {
        const to = new Map(free.map((i) => [i, map(i)])), at = (i) => to.get(i) ?? uvOf(i);
        // A shape that stays inside the texture keeps doing so: the engine packs such shapes together.
        if (unit) {
          const whole = free.length === all.length;
          if (!whole) { if ([...to.values()].some((u) => u.some((z) => z < 0 || z > 1))) continue; }
          else { let ok = true; for (const c of [0, 1]) { const z = [...to.values()].map((u) => u[c]), lo = Math.min(...z), hi = Math.max(...z); if (hi - lo > 1) { ok = false; break; } const d = lo < 0 ? -lo : hi > 1 ? 1 - hi : 0; for (const u of to.values()) u[c] = Math.min(1, Math.max(0, u[c] + d)); } if (!ok) continue; }
        }
        let cost = 0, seam = 0;
        for (const t of tris) { if (t.q.area < big / 4) continue; const q = stretch(t.v.map(P), t.v.map(at)); if (q) cost = Math.max(cost, Math.log((q.max + 1e-9) / (q.min + 1e-9)) + Math.abs(Math.log((Math.sqrt(q.min * q.max) + 1e-9) / ref))); }
        for (const [i, u] of to) if (held.has(i)) { const o = uvOf(i); if (Math.hypot(u[0] - o[0], u[1] - o[1]) > 1e-3) seam++; }
        if (!best || cost + 0.1 * seam < best.cost + 0.1 * best.seam - 1e-9) best = { cost, seam, to };
      }
      return best && best.cost <= 2 ? best : null; // about: no direction more than four times the other at nearly the shape's scale
    };
    const free = all.filter((i) => !held.has(i));
    const plain = free.length ? lay(all.filter((i) => held.has(i)), free) : null;
    const best = plain && plain.cost < 1.2 ? plain : split ? lay(all, all) ?? plain : plain;
    if (!best) continue;
    const r = (u) => u.map((z) => Math.fround(Math.round(z * 1e4) / 1e4)), copy = new Map();
    for (const [i, u] of best.to) {
      if (!held.has(i)) uvs.push(['uv', i, ...r(u)]);
      else if (Math.hypot(u[0] - uvOf(i)[0], u[1] - uvOf(i)[1]) > 1e-3) { copy.set(i, copies++); copied.push(['copy', i, ...r(u)]); }
    }
    if (copy.size) for (const t of tris) if (t.v.some((i) => copy.has(i))) tris2.push(['tri', t.tri, ...t.v.map((i) => copy.get(i) ?? i)]);
    fixed.push(...tris.map((t) => t.tri));
  }
  return { smeared: smeared.map((t) => ({ tri: t.tri, area: t.q.area * scale * scale })), steps: [...uvs, ...copied, ...tris2], fixed };
}

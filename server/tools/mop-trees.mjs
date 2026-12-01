// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1131 part 2 (our rebuild of the Morrowind Optimization Patch, "new and more accurate collision
// for most trees"): how well each vanilla tree's collision fits its trunk. Read only.
//
// For every placed tree model (a flora_* / terrain_* model whose name says tree, or a parasol) the
// collision geometry (the RootCollisionNode subtree, or, without one, every drawn shape: the engine
// collides with the render mesh then) is compared with the trunk (the drawn shapes with no alpha
// property in effect, i.e. not the leaf cards), all in the model's own space (each shape's transform
// composed up to the root as NifBullet composes it):
//   - stray: how far collision reaches where there is no trunk: per collision vertex and triangle
//     centre, the distance to the nearest trunk triangle; the 95th percentile and the maximum. A box
//     pushed into the canopy, or out past the bark, stops the player in mid-air.
//   - bare: the share of the lower trunk (the trunk vertices in the bottom 40% of its height) farther
//     than BARE_DIST from any collision triangle: bark the player walks into.
// Outliers: stray p95 over STRAY_LIMIT u, or a bare share over BARE_LIMIT.
//
//   node tools/mesh-cost.mjs --data-dir <Data Files> --tree-collision [--top 40]

import { join } from 'node:path';
import { countPlacements, openArchives, parseNif } from './mesh-cost.mjs';
import { multMatrix, toMatrix } from './mop-merge.mjs';

export const STRAY_LIMIT = 32; // u: half a step; past this the collision visibly floats
export const BARE_DIST = 24; // u
export const BARE_LIMIT = 0.5;

/** A tree by its file name: flora/terrain models with "tree" in the name, the ash trees, the parasols. */
export const isTree = (path) => { const b = path.slice(path.lastIndexOf('\\') + 1); return /^(flora|terrain)_/.test(b) && /tree|parasol/.test(b); };

const apply = (M, v) => [0, 1, 2].map((c) => v[0] * M[0][c] + v[1] * M[1][c] + v[2] * M[2][c] + M[3][c]);

/** Every shape's triangles in model space: { collision: [[a,b,c]...], trunk: [...], leaves: [...], hasRcn }. */
export function treeGeometry(nif) {
  const B = nif.blocks, at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  const out = { collision: [], trunk: [], leaves: [], hasRcn: false };
  const walk = (i, M, ctx, depth) => {
    const o = at(i);
    if (!o || depth > 64) return;
    const m = multMatrix(toMatrix(o), M);
    let alpha = ctx.alpha;
    for (const q of o.props ?? []) { const pb = at(q); if (pb?.type === 'NiAlphaProperty') alpha = (pb.flags & 0x201) !== 0; }
    const c = { inRcn: ctx.inRcn || o.type === 'RootCollisionNode', hidden: ctx.hidden || !!(o.flags & 1), alpha };
    if (o.type === 'RootCollisionNode') out.hasRcn = true;
    if (o.kind === 'node') { for (const ch of o.children) walk(ch, m, c, depth + 1); return; }
    if (o.kind !== 'shape' || o.particles || o.skin >= 0) return;
    const d = at(o.data);
    if (!d || d.kind !== 'tridata' || !d.verts) return;
    const tris = [];
    const list = d.strips ? d.stripList.flatMap((st) => st.slice(2).map((_, k) => [st[k], st[k + 1], st[k + 2]])) : Array.from({ length: d.tris.length / 3 }, (_, t) => [d.tris[3 * t], d.tris[3 * t + 1], d.tris[3 * t + 2]]);
    for (const [a, b, e] of list) {
      if (a === b || b === e || a === e || Math.max(a, b, e) >= d.nv) continue;
      tris.push([a, b, e].map((v) => apply(m, [d.verts[3 * v], d.verts[3 * v + 1], d.verts[3 * v + 2]])));
    }
    if (c.inRcn) out.collision.push(...tris);
    else if (!c.hidden) (c.alpha ? out.leaves : out.trunk).push(...tris);
  };
  for (const r of nif.roots) walk(r, [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], { inRcn: false, hidden: false, alpha: false }, 0);
  if (!out.hasRcn) out.collision = [...out.trunk, ...out.leaves];
  return out;
}

/** The distance from point p to triangle [a, b, c] (Ericson, Real-Time Collision Detection 5.1.5). */
export function pointTriangleDistance(p, [a, b, c]) {
  const sub = (x, y) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  let q;
  if (d1 <= 0 && d2 <= 0) q = a;
  else {
    const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
    if (d3 >= 0 && d4 <= d3) q = b;
    else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); q = [a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]; }
      else {
        const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
        if (d6 >= 0 && d5 <= d6) q = c;
        else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); q = [a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]; }
          else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); q = [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])]; }
            else { const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; q = [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]; }
          }
        }
      }
    }
  }
  const dd = sub(p, q);
  return Math.sqrt(dot(dd, dd));
}

const nearest = (p, tris) => { let best = Infinity; for (const t of tris) { const d = pointTriangleDistance(p, t); if (d < best) best = d; } return best; };
const pct = (xs, q) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

/** The fit of one tree: { collisionTris, trunkTris, leafTris, hasRcn, strayP95, strayMax, bare, outlier, why }. */
export function treeFit(geo) {
  const r = { collisionTris: geo.collision.length, trunkTris: geo.trunk.length, leafTris: geo.leaves.length, hasRcn: geo.hasRcn, strayP95: 0, strayMax: 0, bare: 0, outlier: false, why: [] };
  if (!geo.trunk.length || !geo.collision.length) { r.why.push(!geo.trunk.length ? 'no opaque trunk' : 'no collision'); r.outlier = !geo.collision.length && !!geo.trunk.length; return r; }
  const samples = [];
  for (const t of geo.collision) { samples.push(...t, [0, 1, 2].map((k) => (t[0][k] + t[1][k] + t[2][k]) / 3)); }
  const stray = samples.map((p) => nearest(p, geo.trunk));
  r.strayP95 = Math.round(pct(stray, 0.95) * 10) / 10;
  r.strayMax = Math.round(Math.max(...stray) * 10) / 10;
  const verts = geo.trunk.flat();
  const zs = verts.map((v) => v[2]), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const low = verts.filter((v) => v[2] <= z0 + 0.4 * (z1 - z0));
  const bareN = low.filter((v) => nearest(v, geo.collision) > BARE_DIST).length;
  r.bare = low.length ? Math.round((bareN / low.length) * 100) / 100 : 0;
  if (r.strayP95 > STRAY_LIMIT) r.why.push(`collision up to ${r.strayP95} u (p95; max ${r.strayMax}) from any trunk`);
  if (r.bare > BARE_LIMIT) r.why.push(`${Math.round(r.bare * 100)}% of the lower trunk over ${BARE_DIST} u from any collision`);
  r.outlier = r.why.length > 0;
  return r;
}

/** The report over the retail data: every placed tree model, most placed first. */
export function treeCollisionReport({ dataDir, recordsOf }) {
  const vfs = openArchives(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(dataDir, n)));
  try {
    const placements = countPlacements(recordsOf());
    const rows = [];
    for (const [path, pl] of placements) {
      if (!isTree(path) || !vfs.files.has(path) || pl.types.has('CREA')) continue;
      const nif = parseNif(vfs.read(path));
      if (nif.error) continue;
      rows.push({ path, count: pl.count, ...treeFit(treeGeometry(nif)) });
    }
    rows.sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));
    return rows;
  } finally { vfs.close(); }
}

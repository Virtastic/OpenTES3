// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1131 part 2 (our rebuild of the Morrowind Optimization Patch, "custom vertex normals on most
// trees and flora"): the JS twin of Nif::foliageNormals (components/nif/cleanup.cpp) and its survey.
// A leaf shape of a flora model gets foliage normals (each vertex's normal points from the centre of
// the shape's bounding box through the vertex) when it has three cards or more and they form one
// clump. The generic rule holds on the retail trees: every one of their leaf shapes is a single clump
// (single linkage at 1.5 median card diagonals), so the per-shape centre is the canopy's.
//
//   node tools/mesh-cost.mjs --data-dir <Data Files> --foliage-survey

import { join } from 'node:path';
import { countPlacements, openArchives, parseNif } from './mesh-cost.mjs';
import { hasOutsidePointers } from './mop-merge.mjs';

/**
 * [{ block, name, cards, normals: Float32Array (3 per vertex) }] for the shapes Nif::foliageNormals
 * changes in a parsed NIF at `path` (the same selection: a flora_* file with no outside pointers; a
 * drawn NiTriShape, not in a RootCollisionNode, with an alpha property in effect, no skin, its data
 * its own; at least three cards in one clump).
 */
export function foliagePlan(nif, path) {
  const base = path.slice(Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1).toLowerCase();
  if (!base.startsWith('flora_') || nif.error || nif.stoppedAt || hasOutsidePointers(nif)) return [];
  const B = nif.blocks, at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  const dataUses = new Map();
  for (const b of B) if (b.kind === 'shape' && b.data >= 0) dataUses.set(b.data, (dataUses.get(b.data) ?? 0) + 1);
  const roles = new Map();
  const walk = (i, inColl, alpha, path2, depth) => {
    const o = at(i);
    if (!o) return;
    for (const q of o.props ?? []) { const pb = at(q); if (pb?.type === 'NiAlphaProperty') alpha = (pb.flags & 0x201) !== 0; }
    if (o.type === 'NiTriShape') {
      const r = roles.get(i) ?? { drawn: false, inCollision: false, alpha: false, times: 0 };
      r.times++; if (inColl) r.inCollision = true; else r.drawn = true; r.alpha = r.alpha || alpha;
      roles.set(i, r);
      return;
    }
    if (o.kind !== 'node' || depth > 64 || path2.has(i)) return;
    path2.add(i);
    for (const c of o.children) walk(c, inColl || o.type === 'RootCollisionNode', alpha, path2, depth + 1);
    path2.delete(i);
  };
  for (const r of nif.roots) walk(r, false, false, new Set(), 0);
  const out = [];
  B.forEach((o, i) => {
    if (o.type !== 'NiTriShape') return;
    const r = roles.get(i), d = at(o.data);
    if (!r || !r.drawn || r.inCollision || !r.alpha || r.times !== 1 || o.skin >= 0 || !d || d.type !== 'NiTriShapeData' || dataUses.get(o.data) !== 1) return;
    const nv = d.nv, V = d.verts;
    if (!d.normals || !nv) return;
    const parent = Array.from({ length: nv }, (_, k) => k);
    const find = (v) => { while (parent[v] !== v) v = parent[v] = parent[parent[v]]; return v; };
    const used = new Uint8Array(nv);
    for (let k = 0; k + 2 < d.tris.length; k += 3) {
      const [a, b, c] = [d.tris[k], d.tris[k + 1], d.tris[k + 2]];
      if (a >= nv || b >= nv || c >= nv) continue;
      const ra = find(a); parent[find(b)] = ra; parent[find(c)] = find(ra);
      used[a] = used[b] = used[c] = 1;
    }
    const cards = new Map();
    const lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30];
    for (let v = 0; v < nv; v++) {
      if (!used[v]) continue;
      const p = [V[3 * v], V[3 * v + 1], V[3 * v + 2]];
      const root = find(v);
      const c = cards.get(root) ?? { sum: [0, 0, 0], n: 0, lo: [1e30, 1e30, 1e30], hi: [-1e30, -1e30, -1e30] };
      for (let k = 0; k < 3; k++) { c.sum[k] += p[k]; c.lo[k] = Math.min(c.lo[k], p[k]); c.hi[k] = Math.max(c.hi[k], p[k]); lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
      c.n++;
      cards.set(root, c);
    }
    if (cards.size < 3) return;
    // std::map order (by root index), as the C++ iterates.
    const list = [...cards].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
    const centres = list.map((c) => c.sum.map((x) => x / c.n));
    const sizes = list.map((c) => Math.sqrt(c.hi.reduce((a, h, k) => a + (h - c.lo[k]) ** 2, 0)));
    const reach = 1.5 * [...sizes].sort((a, b) => a - b)[Math.floor(sizes.length / 2)];
    const clump = centres.map((_, k) => k);
    const findC = (v) => { while (clump[v] !== v) v = clump[v] = clump[clump[v]]; return v; };
    for (let a = 0; a < centres.length; a++) for (let b = a + 1; b < centres.length; b++) {
      const dd = Math.sqrt(centres[a].reduce((s, x, k) => s + (x - centres[b][k]) ** 2, 0));
      if (dd < reach) clump[findC(b)] = findC(a);
    }
    if (!centres.every((_, k) => findC(k) === findC(0))) return;
    const centre = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
    const normals = Float32Array.from(d.normals);
    for (let v = 0; v < nv; v++) {
      const rr = [V[3 * v] - centre[0], V[3 * v + 1] - centre[1], V[3 * v + 2] - centre[2]];
      const l = Math.sqrt(rr[0] * rr[0] + rr[1] * rr[1] + rr[2] * rr[2]);
      if (l < 1e-6) continue;
      for (let k = 0; k < 3; k++) normals[3 * v + k] = rr[k] / l;
    }
    out.push({ block: i, name: o.name ?? '', cards: cards.size, normals });
  });
  return out;
}

/** Over the retail data: the placed models foliageNormals changes, most placed first. */
export function foliageSurvey({ dataDir, recordsOf }) {
  const vfs = openArchives(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(dataDir, n)));
  try {
    const placements = countPlacements(recordsOf());
    const rows = [];
    for (const [path, pl] of placements) {
      if (!vfs.files.has(path) || pl.types.has('CREA')) continue;
      const plan = foliagePlan(parseNif(vfs.read(path)), path);
      if (plan.length) rows.push({ path, count: pl.count, shapes: plan.length, cards: plan.reduce((a, s) => a + s.cards, 0) });
    }
    rows.sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));
    return { models: rows.length, placements: rows.reduce((a, r) => a + r.count, 0), shapes: rows.reduce((a, r) => a + r.shapes, 0), rows };
  } finally { vfs.close(); }
}

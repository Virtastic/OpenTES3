// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1131 part 2 (our rebuild of the Morrowind Optimization Patch): find broken vanilla meshes
// ourselves. MOP's readme names the meshes it rebuilt; that list could not be fetched, so this tool
// detects the classes of defect it fixes, over every NIF of the retail BSAs:
//
//   sliver      a triangle with three distinct corners on (or within 1e-6 of) one line: zero area,
//               nothing drawn, but a shading and collision hazard (a normal of nothing)
//   badNormal   a vertex normal that is NaN/inf, zero, far from unit length, or points away from
//               every face that uses the vertex (an inverted normal: the face shades black)
//   seam        two boundary vertices of one shape closer than 0.01 u but not at the same point:
//               a crack that lets the background through (the hand-fix list welds the flat ones)
//   alphaOpaque blending on a texture with no transparent texel (DXT1 without a punch-through
//               block, or a format with no alpha), no vertex, material or animated alpha: sorted
//               and never merged for nothing
//   alphaTestOpaque an alpha test on such a texture: every texel passes, the test does nothing
//   missingTexture a texture name no BSA holds (remapped by OT3-1075's block of the fix list)
//
//   node tools/mesh-cost.mjs --data-dir <Data Files> --broken-survey [--top 30]
//
// Read only: mesh names and counts out, no mesh data.

import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { applyHandFixes, cleanDegenerate, countPlacements, dropRepeated, nifHashHex, openArchives, parseHandBlock, parseNif, partialAlpha, resolveTexture, textureInfo } from './mesh-cost.mjs';
import { hasOutsidePointers } from './mop-merge.mjs';

export const SLIVER_REL = 1e-6; // |cross| <= this x longest edge^2: on one line
export const SEAM_EPS = 0.01; // u: closer than this, not equal, is a crack
const SHIPPED_FIXES = fileURLToPath(new URL('../../openmw/files/data/meshfixes/meshfixes.yaml', import.meta.url));

/** Whether a DXT1 file (with header) has any transparent texel in its top mip: a punch-through block using index 3. */
export function dxt1HasTransparency(buf, info) {
  const bw = Math.max(1, Math.ceil(info.w / 4)), bh = Math.max(1, Math.ceil(info.h / 4));
  if (!buf || buf.length < 128 + bw * bh * 8) return undefined;
  for (let b = 0; b < bw * bh; b++) {
    const o = 128 + 8 * b;
    const c0 = buf.readUInt16LE(o), c1 = buf.readUInt16LE(o + 2);
    if (c0 > c1) continue;
    const idx = buf.readUInt32LE(o + 4);
    for (let t = 0; t < 16; t++) if (((idx >>> (2 * t)) & 3) === 3) return true;
  }
  return false;
}

const trisOf = (d) => {
  const out = [];
  if (d.strips) for (const st of d.stripList) for (let i = 2; i < st.length; i++) {
    const a = st[i - 2], b = st[i - 1], c = st[i];
    if (a === b || b === c || a === c) continue;
    out.push(i % 2 ? [a, c, b] : [a, b, c]);
  }
  else for (let i = 0; i + 2 < d.tris.length; i += 3) out.push([d.tris[i], d.tris[i + 1], d.tris[i + 2]]);
  return out;
};

/** The triangles the rules judge (Nif::repairGeometry validTriangles): in range, three distinct indices at three distinct positions. */
export function validTriangles(d, list = null) {
  const V = d.verts, nv = d.nv, out = [];
  const same = (a, b) => V[3 * a] === V[3 * b] && V[3 * a + 1] === V[3 * b + 1] && V[3 * a + 2] === V[3 * b + 2];
  const tris = list ? Array.from({ length: Math.floor(list.length / 3) }, (_, t) => [list[3 * t], list[3 * t + 1], list[3 * t + 2]]) : trisOf(d);
  tris.forEach(([a, b, c], index) => {
    if (a >= nv || b >= nv || c >= nv || a === b || b === c || a === c || same(a, b) || same(b, c) || same(a, c)) return;
    out.push({ a, b, c, index });
  });
  return out;
}

const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossD = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len2 = (a) => a[0] * a[0] + a[1] * a[1] + a[2] * a[2];

/**
 * The JS twin of the C++ rules of Nif::repairGeometry on one data block (same expressions, in
 * double, same order): { tris, slivers: [triangle index], normals: [[vertex, [x, y, z] as float]],
 * welds: [[vertex, onto vertex]], badNormals: { nan, zero, length } }. The caller decides which
 * apply (normals: no alpha in effect; slivers and welds: render-only shapes).
 */
export function geometryRepair(d, list = null) {
  const out = { tris: 0, slivers: [], normals: [], welds: [], badNormals: { nan: 0, zero: 0, length: 0 } };
  if (!d || d.kind !== 'tridata' || !d.verts) return out;
  const V = d.verts, N = d.normals, nv = d.nv;
  const p = (i) => [V[3 * i], V[3 * i + 1], V[3 * i + 2]];
  const tris = validTriangles(d, list);
  out.tris = tris.length;
  const solid = [];
  for (const t of tris) {
    const e1 = minus(p(t.b), p(t.a)), e2 = minus(p(t.c), p(t.a)), e3 = minus(p(t.c), p(t.b));
    const longest = Math.max(len2(e1), len2(e2), len2(e3));
    if (Math.sqrt(len2(crossD(e1, e2))) <= SLIVER_REL * longest) out.slivers.push(t.index); else solid.push(t);
  }
  if (N) {
    for (let i = 0; i < nv; i++) {
      const n = [N[3 * i], N[3 * i + 1], N[3 * i + 2]];
      if (!n.every(Number.isFinite)) out.badNormals.nan++;
      else if (Math.sqrt(len2(n)) < 0.01) out.badNormals.zero++;
      else if (Math.abs(Math.sqrt(len2(n)) - 1) > 0.1) out.badNormals.length++;
    }
    const sum = new Float64Array(3 * nv), used = new Uint8Array(nv);
    for (const t of solid) {
      const n = crossD(minus(p(t.b), p(t.a)), minus(p(t.c), p(t.a)));
      const l = Math.sqrt(len2(n));
      for (const v of [t.a, t.b, t.c]) { sum[3 * v] += n[0] / l; sum[3 * v + 1] += n[1] / l; sum[3 * v + 2] += n[2] / l; used[v] = 1; }
    }
    for (let i = 0; i < nv; i++) {
      if (!used[i]) continue;
      const n = [N[3 * i], N[3 * i + 1], N[3 * i + 2]];
      if (!n.every(Number.isFinite)) continue;
      const l = Math.sqrt(len2(n));
      if (l < 0.01) continue;
      const f = [sum[3 * i], sum[3 * i + 1], sum[3 * i + 2]];
      const fl = Math.sqrt(len2(f));
      if (fl > 0.5 && (n[0] * f[0] + n[1] * f[1] + n[2] * f[2]) / (l * fl) < -0.5) out.normals.push([i, f.map((x) => Math.fround(x / fl))]);
    }
  }
  // Seams: boundary edges (used by one solid triangle) whose ends nearly meet another's.
  const uses = new Map();
  for (const t of solid) for (const [x, y] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
    const k = Math.min(x, y) * 65536 + Math.max(x, y);
    uses.set(k, (uses.get(k) ?? 0) + 1);
  }
  const boundary = [...uses].filter(([, n]) => n === 1).map(([k]) => [Math.floor(k / 65536), k % 65536]).sort((e, f) => e[0] - f[0] || e[1] - f[1]);
  if (boundary.length < 2) return out;
  const dist = (u, w) => Math.sqrt(len2(minus(p(u), p(w))));
  const parent = Array.from({ length: nv }, (_, i) => i);
  const find = (v) => { while (parent[v] !== v) v = parent[v] = parent[parent[v]]; return v; };
  const unite = (u, w) => { u = find(u); w = find(w); if (u !== w) parent[Math.max(u, w)] = Math.min(u, w); };
  const cellOf = (x) => Math.floor(x / SEAM_EPS);
  const grid = new Map();
  boundary.forEach(([x], i) => { const k = `${cellOf(V[3 * x])},${cellOf(V[3 * x + 1])},${cellOf(V[3 * x + 2])}`; (grid.get(k) ?? grid.set(k, []).get(k)).push(i); });
  let any = false;
  boundary.forEach(([a, b], i) => {
    for (const end of [a, b]) {
      const c = [cellOf(V[3 * end]), cellOf(V[3 * end + 1]), cellOf(V[3 * end + 2])];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        for (const j of grid.get(`${c[0] + dx},${c[1] + dy},${c[2] + dz}`) ?? []) {
          if (j === i) continue;
          const [u, w] = boundary[j];
          for (const [x, y] of [[u, w], [w, u]]) {
            const d1 = dist(a, x), d2 = dist(b, y);
            if (d1 < SEAM_EPS && d2 < SEAM_EPS && (d1 > 0 || d2 > 0)) { unite(a, x); unite(b, y); any = true; break; }
          }
        }
      }
    }
  });
  if (!any) return out;
  for (let v = 0; v < nv; v++) {
    const r = find(v);
    if (r !== v && !(V[3 * v] === V[3 * r] && V[3 * v + 1] === V[3 * r + 1] && V[3 * v + 2] === V[3 * r + 2])) out.welds.push([v, r]);
  }
  return out;
}

/**
 * The JS twin of Nif::repairGeometry over a parsed NIF: [{ block, name, normals, slivers, welds }]
 * for the shapes it changes (the same shape selection and roles as the C++). It judges each shape's
 * triangles as the engine has them by then: the OT3-210 degenerate rule and the OT3-1015 repeated
 * rule already applied (and the fix list's hand entries, which the caller applies to the parse).
 * Sliver indices are into that list.
 */
export function repairPlan(nif) {
  const B = nif.blocks, at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  if (nif.error || nif.stoppedAt || hasOutsidePointers(nif)) return [];
  const dataUses = new Map();
  for (const b of B) if (b.kind === 'shape' && b.data >= 0) dataUses.set(b.data, (dataUses.get(b.data) ?? 0) + 1);
  const renderOnly = nif.roots.some((r) => at(r)?.kind === 'node' && at(r).children.some((c) => at(c)?.type === 'RootCollisionNode' && at(c).children.length > 0));
  const roles = new Map();
  const walk = (i, inColl, alpha, path, depth) => {
    const o = at(i);
    if (!o) return;
    for (const q of o.props ?? []) { const pb = at(q); if (pb?.type === 'NiAlphaProperty') alpha = (pb.flags & 0x201) !== 0; }
    if (o.type === 'NiTriShape') {
      const r = roles.get(i) ?? { drawn: false, inCollision: false, alpha: false, times: 0 };
      r.times++; if (inColl) r.inCollision = true; else r.drawn = true; r.alpha = r.alpha || alpha;
      roles.set(i, r);
      return;
    }
    if (o.kind !== 'node' || depth > 64 || path.has(i)) return;
    path.add(i);
    for (const c of o.children) walk(c, inColl || o.type === 'RootCollisionNode', alpha, path, depth + 1);
    path.delete(i);
  };
  for (const r of nif.roots) walk(r, false, false, new Set(), 0);
  const out = [];
  B.forEach((o, i) => {
    if (o.type !== 'NiTriShape') return;
    const r = roles.get(i);
    const d = at(o.data);
    if (!r || !r.drawn || r.times !== 1 || o.skin >= 0 || !d || d.type !== 'NiTriShapeData' || dataUses.get(o.data) !== 1) return;
    const g = geometryRepair(d, dropRepeated(d, cleanDegenerate(d), o.ctrl >= 0).tris);
    const positions = renderOnly && !r.inCollision;
    const fix = { block: i, name: o.name ?? '', normals: r.alpha ? [] : g.normals, slivers: positions ? g.slivers : [], welds: positions ? g.welds : [] };
    if (fix.normals.length || fix.slivers.length || fix.welds.length) out.push(fix);
  });
  return out;
}

/**
 * Every finding of one parsed NIF, detected on every drawn or colliding shape (skinned, strips and
 * shared data included), and what Nif::repairGeometry fixes of it (repairPlan): per class the count
 * found and the count fixed. `tex(file)` resolves a texture to { path, info } (info.opaque: no
 * transparent texel) or null.
 */
export function brokenFindings(nif, tex, asLoaded = nif) {
  const B = nif.blocks, at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  const f = {
    found: { sliver: 0, normalInverted: 0, normalNaN: 0, normalZero: 0, normalLength: 0, seamVertex: 0, alphaOpaque: 0, alphaTestOpaque: 0, alphaBadMode: 0, missingTexture: 0 },
    fixed: { sliver: 0, normalInverted: 0, seamVertex: 0 },
    shapes: [], missingTextures: [],
  };
  const done = new Set();
  const walk = (o, ctx, depth) => {
    if (!o || depth > 64 || ctx.path.has(o)) return;
    const props = new Map(ctx.props);
    for (const q of o.props ?? []) { const pb = at(q); if (pb) props.set(pb.type, q); }
    const c = { props, path: new Set(ctx.path).add(o), inRcn: ctx.inRcn || o.type === 'RootCollisionNode', animated: ctx.animated || o.ctrl >= 0 };
    if (o.kind === 'node') { for (const ch of o.children) walk(at(ch), c, depth + 1); return; }
    if (o.kind !== 'shape' || o.particles) return;
    if (!done.has(o.data)) {
      done.add(o.data);
      const g = geometryRepair(at(o.data));
      f.found.sliver += g.slivers.length; f.found.normalInverted += g.normals.length; f.found.seamVertex += g.welds.length;
      f.found.normalNaN += g.badNormals.nan; f.found.normalZero += g.badNormals.zero; f.found.normalLength += g.badNormals.length;
      if (g.slivers.length || g.normals.length || g.welds.length) f.shapes.push({ name: o.name ?? '', slivers: g.slivers.length, normals: g.normals.length, welds: g.welds.length });
    }
    if (c.inRcn) return;
    const tp = at(props.get('NiTexturingProperty'));
    for (const sl of tp?.slots ?? []) { const t = at(sl.src); if (t?.external && t.file && !tex(t.file)) f.missingTextures.push(t.file.toLowerCase()); }
    const ap = at(props.get('NiAlphaProperty'));
    if (!ap) return;
    if ((ap.flags & 1) && (((ap.flags >> 1) & 15) > 10 || ((ap.flags >> 5) & 15) > 10)) f.found.alphaBadMode++;
    const base = tp?.slots.find((sl) => sl.slot === 0);
    const src = base ? at(base.src) : null;
    const info = src?.external && src.file ? tex(src.file)?.info : null;
    if (!info || info.opaque !== true) return;
    const mat = at(props.get('NiMaterialProperty'));
    const d = at(o.data);
    let vertexAlpha = false;
    if (d?.colors) for (let i = 3; i < d.colors.length; i += 4) if (d.colors[i] < 1) { vertexAlpha = true; break; }
    if (ap.ctrl >= 0 || (mat && (mat.alpha < 1 || mat.ctrl >= 0)) || vertexAlpha || c.animated || tp.ctrl >= 0) return;
    if (ap.flags & 1) f.found.alphaOpaque++;
    else if (ap.flags & 0x200) f.found.alphaTestOpaque++;
  };
  for (const r of nif.roots) walk(at(r), { props: new Map(), path: new Set(), inRcn: false, animated: false }, 0);
  f.missingTextures = [...new Set(f.missingTextures)];
  f.found.missingTexture = f.missingTextures.length;
  for (const x of repairPlan(asLoaded)) { f.fixed.sliver += x.slivers.length; f.fixed.normalInverted += x.normals.length; f.fixed.seamVertex += x.welds.length; }
  return f;
}

/** The survey over the retail BSAs: per class, found and fixed, over every NIF and over the placed ones. */
export function brokenSurvey({ dataDir, recordsOf, fixList = SHIPPED_FIXES }) {
  const bsas = ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(dataDir, n));
  const vfs = openArchives(bsas);
  try {
    const texCache = new Map();
    const tex = (file) => {
      const p = resolveTexture(file, (n) => vfs.files.has(n)); if (!p) return null;
      if (!texCache.has(p)) {
        const full = vfs.read(p);
        const info = textureInfo(full ?? Buffer.alloc(0), p) ?? { w: 0, h: 0, format: '?', alpha: false };
        if (info.format === 'DXT1') info.opaque = dxt1HasTransparency(full, info) === false;
        else if (info.format === 'DXT3' || info.format === 'DXT5') info.opaque = partialAlpha(full, info) === 0 && false; // alpha channel present: judged by the alpha pass, not here
        else info.opaque = !info.alpha;
        texCache.set(p, info);
      }
      return { path: p, info: texCache.get(p) };
    };
    const placements = recordsOf ? countPlacements(recordsOf()) : new Map();
    // The fix list's hand entries (OT3-214) run before the cleanup pass: the repair sees their result.
    const list = existsSync(fixList) ? readFileSync(fixList, 'utf8') : '';
    const hand = new Map(parseHandBlock(list).map((e) => [e.mesh.toLowerCase().replace(/\//g, '\\'), e]));
    const meshes = [];
    for (const name of [...vfs.files.keys()].sort()) {
      if (!name.endsWith('.nif')) continue;
      const buf = vfs.read(name);
      const nif = parseNif(buf);
      if (nif.error) continue;
      const pl = placements.get(name);
      let loaded = nif;
      const e = hand.get(name);
      if (e && nifHashHex(buf) === e.hash) { loaded = parseNif(buf); applyHandFixes(loaded, e.fixes); }
      meshes.push({ path: name, count: pl?.count ?? 0, types: pl?.types ?? new Set(), f: brokenFindings(nif, tex, loaded) });
    }
    const classes = Object.keys(meshes[0]?.f.found ?? {});
    const totals = {};
    for (const k of classes) {
      const has = meshes.filter((m) => m.f.found[k]);
      const fixedMs = meshes.filter((m) => m.f.fixed[k]);
      totals[k] = {
        meshes: has.length, items: has.reduce((a, m) => a + m.f.found[k], 0),
        placedMeshes: has.filter((m) => m.count).length, placements: has.reduce((a, m) => a + m.count, 0),
        ...(k in (meshes[0]?.f.fixed ?? {}) ? { fixedMeshes: fixedMs.length, fixedItems: fixedMs.reduce((a, m) => a + m.f.fixed[k], 0), fixedPlacements: fixedMs.reduce((a, m) => a + m.count, 0) } : {}),
      };
    }
    return { totals, meshes };
  } finally { vfs.close(); }
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Stays GPL-3.0-or-later: it follows OpenMW's loader rules (nifloader.cpp), like mesh-cost.mjs.
//
// OT3-2480: the retail world as a ray tracer sees it, for the mesh fault tools (mesh-faults.mjs) and
// for a look at one mesh or one place without a browser (mesh-look.mjs). Read only: it reads the
// player's own BSAs and masters and writes nothing.
//
//  - drawnModel(nif): the triangles of one NIF the loader draws, in model space, each with the shape
//    and triangle index it has in the file, the winding the engine culls by (GL_BACK, counter-
//    clockwise unless a NiStencilProperty says otherwise) and whether an alpha property is in effect;
//  - loadWorld(): every CELL reference of the masters with its position (edits replace, DELE
//    removes, MVRF moves), the path grids (where people walk) and the LAND heights;
//  - Scene: a two-level bounding volume tree over the placed models, asked for the first surface
//    along a ray, seen from either side or only as the engine draws it.

import { join, basename } from 'node:path';
import { existsSync } from 'node:fs';
import { readRecords, sub, zstr } from './esm-reader.mjs';
import { openArchives, parseNif } from './mesh-cost.mjs';

export const TWO_SIDED = 1, ALPHA = 2;
const CELL = 8192;

// ------------------------------------------------------------------------------------ one mesh

const mul = (p, c) => { const m = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[3 * i + j] = p[3 * i] * c[j] + p[3 * i + 1] * c[3 + j] + p[3 * i + 2] * c[6 + j]; return m; };
const app = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];

/** The triangle list of a NiTriShapeData / NiTriStripsData block: [a, b, c, index in the file (-1 for strips)]. */
export function trianglesOf(d) {
  const out = [];
  if (d.strips) for (const st of d.stripList) for (let i = 2; i < st.length; i++) {
    const a = st[i - 2], b = st[i - 1], c = st[i];
    if (a !== b && b !== c && a !== c) out.push(i % 2 ? [a, c, b, -1] : [a, b, c, -1]);
  }
  else for (let i = 0; i + 2 < d.tris.length; i += 3) out.push([d.tris[i], d.tris[i + 1], d.tris[i + 2], i / 3]);
  return out;
}

/** NiStencilProperty's draw mode (the property's last word): 0/1 counter-clockwise, 2 clockwise, 3 both sides. */
const drawMode = (p) => (p ? Buffer.from(p.sig.slice(-8), 'hex').readUInt32LE(0) : 0);

/**
 * The shapes of a parsed NIF the loader draws: [{ block, name, data, m, t, flags, clockwise, tex, clamp,
 * uvSet, renderOnly, animated, alphaFlags, threshold }], x' = m x + t into model space. `renderOnly`: the collision builder reads another
 * part of the file (the root holds a RootCollisionNode with children), so moving this shape's vertices
 * leaves what people walk on alone. Skinned shapes and particles are left out.
 */
export function drawnShapes(nif) {
  const B = nif.blocks, at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  const strings = (o) => { const out = []; for (let e = at(o.extra), g = 0; e && g < 64; e = at(e.next ?? -1), g++) if (e.kind === 'extra') out.push(e.string); return out; };
  const roots = nif.roots.map(at).filter(Boolean);
  const out = [];
  for (const root of roots) {
    const extra = strings(root);
    const markers = extra.includes('MRK');
    const find = (o, deep) => { for (const c of o.children ?? []) { const x = at(c); if (x?.type === 'RootCollisionNode') return x; } if (deep) for (const c of o.children ?? []) { const x = at(c); const f = x?.kind === 'node' && find(x, deep); if (f) return f; } return undefined; };
    const rcn = root.kind === 'node' ? (root.type === 'RootCollisionNode' ? root : find(root, extra.includes('RCN'))) : undefined;
    const renderOnly = !!rcn && rcn.children.length > 0;
    const visCtrl = (o) => { for (let c = at(o.ctrl), g = 0; c && g < 32; c = at(c.next), g++) if (c.type === 'NiVisController') return true; return false; };
    const walk = (o, m, t, props, animated, depth) => {
      if (!o || depth > 64 || o === rcn || ((o.flags & 1) && !visCtrl(o)) || (o.kind !== 'node' && o.kind !== 'shape')) return;
      if (depth > 0 && (o.name ?? '').toLowerCase() === 'bounding box') return;
      const p = new Map(props);
      for (const q of o.props ?? []) { const pb = at(q); if (pb) p.set(pb.type, pb); }
      // NiNode::read drops the transform of record 0 (all but "Bip01").
      const bare = o.kind === 'node' && o === B[0] && (o.name ?? '').toLowerCase() !== 'bip01';
      const v = app(m, o.trans), tt = bare ? t : [v[0] + t[0], v[1] + t[1], v[2] + t[2]], mm = bare ? m : mul(m, [...o.rot].map((x) => x * o.scale));
      const an = animated || o.ctrl >= 0;
      if (o.kind === 'node') { for (const c of o.children) walk(at(c), mm, tt, p, an, depth + 1); return; }
      const name = (o.name ?? '').toLowerCase();
      if (o.particles || o.skin >= 0 || o.scale === 0 || name.startsWith('shadow') || name.startsWith('tri shadow') || (markers && name.startsWith('tri editormarker'))) return;
      const d = at(o.data);
      if (!d || d.kind !== 'tridata' || !d.verts) return;
      const ap = p.get('NiAlphaProperty'), mode = drawMode(p.get('NiStencilProperty'));
      const tp = p.get('NiTexturingProperty'), base = tp?.slots?.find((s) => s.slot === 0), src = base ? at(base.src) : null;
      out.push({ block: B.indexOf(o), name: o.name ?? '', type: o.type, data: o.data, d, m: mm, t: tt, clockwise: mode === 2, animated: an,
        flags: (mode === 3 ? TWO_SIDED : 0) | (ap && (ap.flags & 0x201) ? ALPHA : 0), alphaFlags: ap?.flags ?? 0, threshold: ap?.threshold ?? 0,
        tex: src?.external ? src.file : null, clamp: base?.clamp ?? 3, uvSet: base?.uvSet ?? 0, renderOnly });
    };
    walk(root, [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0], new Map(), false, 0);
  }
  return out;
}

/** The drawn triangles of a NIF in model space with their tree, ready to trace: { shapes, n, pos, shape, tri, flag, bvh }. */
export function drawnModel(nif) {
  const shapes = drawnShapes(nif);
  const pos = [], shape = [], tri = [], flag = [];
  shapes.forEach((s, si) => {
    const V = s.d.verts, w = [];
    for (let i = 0; i < s.d.nv; i++) { const p = app(s.m, [V[3 * i], V[3 * i + 1], V[3 * i + 2]]); w.push([p[0] + s.t[0], p[1] + s.t[1], p[2] + s.t[2]]); }
    const m = s.m, mirrored = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]) < 0;
    for (const [a, b, c, ti] of trianglesOf(s.d)) {
      if (a >= w.length || b >= w.length || c >= w.length) continue;
      const [x, y, z] = s.clockwise !== mirrored ? [a, c, b] : [a, b, c];
      pos.push(...w[x], ...w[y], ...w[z]); shape.push(si); tri.push(ti); flag.push(s.flags);
    }
  });
  return traceable(Float64Array.from(pos), Int32Array.from(shape), Int32Array.from(tri), Uint8Array.from(flag), shapes);
}

export function traceable(pos, shape, tri, flag, shapes = []) {
  const n = shape.length, box = new Float64Array(6 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const a = pos[9 * i + k], b = pos[9 * i + 3 + k], c = pos[9 * i + 6 + k];
    box[6 * i + k] = Math.min(a, b, c); box[6 * i + 3 + k] = Math.max(a, b, c);
  }
  return { shapes, n, pos, shape, tri, flag, bvh: buildTree(box, n) };
}

// ----------------------------------------------------------------------------- bounding volumes

/** A binary tree over n boxes: { box (6 a node), left (first child, or -1 - first item), count, items }. */
export function buildTree(box, n) {
  const items = Int32Array.from({ length: n }, (_, i) => i);
  const nb = [], left = [], count = [];
  const make = () => { nb.push(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity); left.push(0); count.push(0); return left.length - 1; };
  const split = (node, lo, hi) => {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], c = [...b];
    for (let i = lo; i < hi; i++) { const o = 6 * items[i]; for (let k = 0; k < 3; k++) {
      if (box[o + k] < b[k]) b[k] = box[o + k]; if (box[o + 3 + k] > b[3 + k]) b[3 + k] = box[o + 3 + k];
      const m = (box[o + k] + box[o + 3 + k]) / 2; if (m < c[k]) c[k] = m; if (m > c[3 + k]) c[3 + k] = m; } }
    for (let k = 0; k < 6; k++) nb[6 * node + k] = b[k];
    let ax = 0; for (let k = 1; k < 3; k++) if (c[3 + k] - c[k] > c[3 + ax] - c[ax]) ax = k;
    if (hi - lo <= 4 || !(c[3 + ax] > c[ax])) { left[node] = -1 - lo; count[node] = hi - lo; return; }
    const key = (i) => box[6 * i + ax] + box[6 * i + 3 + ax];
    const part = items.subarray(lo, hi); part.sort((p, q) => key(p) - key(q));
    const mid = (lo + hi) >> 1, l = make(); make();
    left[node] = l; split(l, lo, mid); split(l + 1, mid, hi);
  };
  if (n) split(make(), 0, n);
  return { box: Float64Array.from(nb), left: Int32Array.from(left), count: Int32Array.from(count), items };
}

const enter = (b, o, ox, oy, oz, ix, iy, iz, far) => {
  let t0 = (b[o] - ox) * ix, t1 = (b[o + 3] - ox) * ix, lo = Math.min(t0, t1), hi = Math.max(t0, t1);
  t0 = (b[o + 1] - oy) * iy; t1 = (b[o + 4] - oy) * iy; lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
  t0 = (b[o + 2] - oz) * iz; t1 = (b[o + 5] - oz) * iz; lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
  return hi >= Math.max(lo, 0) - 1e-9 && lo <= far ? lo : Infinity;
};

/** Which surfaces a ray stops at: every opaque one from either side, everything, or only what the engine draws. */
export const SOLID = 0, ANY = 1, DRAWN = 2;

export class Scene {
  constructor(instances) {
    // instances: [{ model (drawnModel), m (3x3 rotation), p, s, ref }]
    this.list = instances.filter((i) => i.model.n > 0);
    const box = new Float64Array(6 * this.list.length);
    this.list.forEach((it, i) => {
      const b = it.model.bvh.box; const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let c = 0; c < 8; c++) { const v = app(it.m, [b[c & 1 ? 3 : 0] * it.s, b[c & 2 ? 4 : 1] * it.s, b[c & 4 ? 5 : 2] * it.s]); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k] + it.p[k]); hi[k] = Math.max(hi[k], v[k] + it.p[k]); } }
      for (let k = 0; k < 3; k++) { box[6 * i + k] = lo[k]; box[6 * i + 3 + k] = hi[k]; }
    });
    this.box = box; this.tree = buildTree(box, this.list.length);
    this.hit = { t: Infinity, inst: null, tri: -1, back: false, u: 0, v: 0 };
    this.st1 = new Int32Array(256); this.st2 = new Int32Array(256);
  }

  /** The nearest surface past `near` along o + t d (d of length 1), or null. `accept(inst, tri, u, v)` may let the ray through. */
  trace(o, d, mode, near = 1e-3, far = Infinity, accept = null) {
    const h = this.hit; h.t = far; h.inst = null;
    if (!this.list.length) return null;
    const T = this.tree, st = this.st1, ix = 1 / d[0], iy = 1 / d[1], iz = 1 / d[2];
    let sp = 0; st[sp++] = 0;
    while (sp) {
      const n = st[--sp];
      if (enter(T.box, 6 * n, o[0], o[1], o[2], ix, iy, iz, h.t) === Infinity) continue;
      const l = T.left[n];
      if (l >= 0) { st[sp++] = l; st[sp++] = l + 1; continue; }
      for (let i = -1 - l, e = i + T.count[n]; i < e; i++) this.traceModel(this.list[T.items[i]], o, d, mode, near, accept);
    }
    return h.inst ? h : null;
  }

  traceModel(it, o, d, mode, near, accept) {
    const h = this.hit, m = it.m, is = 1 / it.s, M = it.model;
    const px = o[0] - it.p[0], py = o[1] - it.p[1], pz = o[2] - it.p[2];
    const ox = (m[0] * px + m[3] * py + m[6] * pz) * is, oy = (m[1] * px + m[4] * py + m[7] * pz) * is, oz = (m[2] * px + m[5] * py + m[8] * pz) * is;
    const dx = (m[0] * d[0] + m[3] * d[1] + m[6] * d[2]) * is, dy = (m[1] * d[0] + m[4] * d[1] + m[7] * d[2]) * is, dz = (m[2] * d[0] + m[5] * d[1] + m[8] * d[2]) * is;
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz, T = M.bvh, st = this.st2, P = M.pos;
    let sp = 0; st[sp++] = 0;
    while (sp) {
      const n = st[--sp];
      if (enter(T.box, 6 * n, ox, oy, oz, ix, iy, iz, h.t) === Infinity) continue;
      const l = T.left[n];
      if (l >= 0) { st[sp++] = l; st[sp++] = l + 1; continue; }
      for (let i = -1 - l, e = i + T.count[n]; i < e; i++) {
        const k = T.items[i], f = M.flag[k];
        if (mode === SOLID && (f & ALPHA)) continue;
        const q = 9 * k, ax = P[q], ay = P[q + 1], az = P[q + 2];
        const e1x = P[q + 3] - ax, e1y = P[q + 4] - ay, e1z = P[q + 5] - az, e2x = P[q + 6] - ax, e2y = P[q + 7] - ay, e2z = P[q + 8] - az;
        const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
        const det = e1x * hx + e1y * hy + e1z * hz; // > 0: the ray meets the counter-clockwise side
        if (det === 0 || (mode === DRAWN && det < 0 && !(f & TWO_SIDED))) continue;
        const inv = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * hx + sy * hy + sz * hz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (t <= near || t >= h.t || (accept && !accept(it, k, u, v))) continue;
        h.t = t; h.inst = it; h.tri = k; h.back = det < 0 && !(f & TWO_SIDED); h.u = u; h.v = v;
      }
    }
  }
}

// ---------------------------------------------------------------------------------- the world

/** MWRender's rotation of a placed object: osg::Quat(z, -Z) * Quat(y, -Y) * Quat(x, -X), i.e. z first, as a row-major matrix. */
export function placedRotation([x, y, z]) {
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  return mul(mul([1, 0, 0, 0, cx, sx, 0, -sx, cx], [cy, 0, -sy, 0, 1, 0, sy, 0, cy]), [cz, sz, 0, -sz, cz, 0, 0, 0, 1]);
}

const MODEL_TYPES = new Set(['ACTI', 'ALCH', 'APPA', 'ARMO', 'BOOK', 'CLOT', 'CONT', 'DOOR', 'INGR', 'LIGH', 'LOCK', 'MISC', 'PROB', 'REPA', 'STAT', 'WEAP']);
export const gridKey = (x, y) => `${x},${y}`;

/** Every placed reference with a mesh, by cell: { cells: Map(key -> { key, name, interior, x, y, refs }), grids, land, objects }. */
export function readWorld(records) {
  const objects = new Map(), refs = new Map(), cells = new Map(), rawGrids = [], land = new Map();
  let fileName = '', masters = [];
  const cellOf = (interior, name, x, y) => {
    const key = interior ? name.toLowerCase() : gridKey(x, y);
    let c = cells.get(key); if (!c) cells.set(key, c = { key, name, interior, x, y, refs: [] });
    if (name && !c.name) c.name = name;
    return c;
  };
  for (const rec of records) {
    if (rec.type === 'TES3') { fileName = (rec.fileName ?? '').toLowerCase(); masters = rec.subs.filter(([k]) => k === 'MAST').map(([, d]) => zstr(d).toLowerCase()); continue; }
    if (MODEL_TYPES.has(rec.type)) {
      const id = zstr(sub(rec, 'NAME')).toLowerCase(), modl = zstr(sub(rec, 'MODL'));
      if (id && modl) objects.set(id, { path: 'meshes\\' + modl.toLowerCase().replace(/\//g, '\\').replace(/^meshes\\/, ''), type: rec.type, script: zstr(sub(rec, 'SCRI')) });
    } else if (rec.type === 'LAND') {
      const at = sub(rec, 'INTV'), h = sub(rec, 'VHGT');
      if (at && h) land.set(gridKey(at.readInt32LE(0), at.readInt32LE(4)), h);
    } else if (rec.type === 'PGRD') {
      const d = sub(rec, 'DATA'), p = sub(rec, 'PGRP');
      if (d && p) { const pts = []; for (let o = 0; o + 16 <= p.length; o += 16) pts.push([p.readInt32LE(o), p.readInt32LE(o + 4), p.readInt32LE(o + 8)]);
        const links = sub(rec, 'PGRC'), edges = []; // [from, to] of the ways between the points
        if (links) for (let i = 0, o = 0; i < pts.length; i++) for (let c = p[16 * i + 13]; c > 0 && o + 4 <= links.length; c--, o += 4) { const j = links.readInt32LE(o); if (pts[j]) edges.push([i, j]); }
        rawGrids.push({ name: zstr(sub(rec, 'NAME')), x: d.readInt32LE(0), y: d.readInt32LE(4), pts, edges }); }
    } else if (rec.type === 'CELL') {
      const data = sub(rec, 'DATA'); if (!data || data.length < 12) continue;
      const here = cellOf(!!(data.readUInt32LE(0) & 1), zstr(sub(rec, 'NAME')), data.readInt32LE(4), data.readInt32LE(8));
      let cur = null, moved = null;
      const flush = () => { if (cur) { if (cur.deleted) refs.delete(cur.key); else if (cur.id) refs.set(cur.key, cur); } cur = null; };
      for (const [k, d] of rec.subs) {
        if (k === 'MVRF') { flush(); moved = here; }
        else if (k === 'CNDT' && moved) moved = cellOf(false, '', d.readInt32LE(0), d.readInt32LE(4));
        else if (k === 'CNAM' && moved && !cur) moved = cellOf(true, zstr(d), 0, 0);
        else if (k === 'FRMR') {
          flush();
          const v = d.readUInt32LE(0), local = v >>> 24;
          cur = { key: `${local === 0 ? fileName : (masters[local - 1] ?? fileName)}:${v & 0xffffff}`, id: '', cell: moved ?? here, s: 1, p: null, r: null, deleted: false }; moved = null;
        } else if (cur && k === 'NAME' && !cur.id) cur.id = zstr(d).toLowerCase();
        else if (cur && k === 'XSCL') cur.s = d.readFloatLE(0);
        else if (cur && k === 'DELE') cur.deleted = true;
        else if (cur && k === 'DATA' && d.length >= 24) { cur.p = [0, 4, 8].map((o) => d.readFloatLE(o)); cur.r = [12, 16, 20].map((o) => d.readFloatLE(o)); }
      }
      flush();
    }
  }
  for (const r of refs.values()) { const o = objects.get(r.id); if (o && r.p) { r.path = o.path; r.type = o.type; r.cell.refs.push(r); } }
  const grids = new Map(), ways = new Map();
  for (const g of rawGrids) {
    const c = cells.get(g.name.toLowerCase());
    const inside = c?.interior && g.x === 0 && g.y === 0, pts = inside ? g.pts : g.pts.map(([x, y, z]) => [x + CELL * g.x, y + CELL * g.y, z]);
    grids.set(inside ? c.key : gridKey(g.x, g.y), pts); ways.set(pts, g.edges);
  }
  return { cells, grids, ways, land, objects };
}

/** The 65 x 65 heights of a LAND record's VHGT, in units. */
export function landHeights(vhgt) {
  const H = new Float64Array(65 * 65); let row = vhgt.readFloatLE(0);
  for (let y = 0; y < 65; y++) {
    row += vhgt.readInt8(4 + 65 * y); let h = row; H[65 * y] = 8 * h;
    for (let x = 1; x < 65; x++) { h += vhgt.readInt8(4 + 65 * y + x); H[65 * y + x] = 8 * h; }
  }
  return H;
}

function landModel(vhgt) {
  const H = landHeights(vhgt), pos = [], n = 64 * 64 * 2, P = (x, y) => [128 * x, 128 * y, H[65 * y + x]];
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    if ((x + y) & 1) pos.push(...P(x, y), ...P(x + 1, y), ...P(x, y + 1), ...P(x + 1, y), ...P(x + 1, y + 1), ...P(x, y + 1));
    else pos.push(...P(x, y), ...P(x + 1, y), ...P(x + 1, y + 1), ...P(x, y), ...P(x + 1, y + 1), ...P(x, y + 1));
  }
  return traceable(Float64Array.from(pos), new Int32Array(n), Int32Array.from({ length: n }, (_, i) => i), new Uint8Array(n), [{ name: '(land)', land: true, flags: 0, tex: null }]);
}

/** The retail data open for tracing: { vfs, world, model(path), scene(cellKey), close() }. `edit(path, nif)` may repair a mesh first. */
export function openWorld(dataDir, { edit = null } = {}) {
  const have = (names) => names.map((n) => join(dataDir, n)).filter(existsSync);
  const vfs = openArchives(have(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa']));
  const world = readWorld((function* () { for (const p of have(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'])) for (const rec of readRecords(p)) yield rec.type === 'TES3' ? { ...rec, fileName: basename(p) } : rec; })());
  const models = new Map(), lands = new Map();
  const model = (path) => {
    if (!models.has(path)) {
      const buf = vfs.read(path), nif = buf ? parseNif(buf) : null;
      if (nif && edit) edit(path, nif, buf);
      models.set(path, nif ? drawnModel(nif) : drawnModel({ blocks: [], roots: [] }));
    }
    return models.get(path);
  };
  const instance = (r) => ({ model: model(r.path), m: r.m ??= placedRotation(r.r), p: r.p, s: r.s || 1, ref: r });
  const scene = (key) => {
    const c = world.cells.get(key); if (!c) return null;
    if (c.interior) return new Scene(c.refs.map(instance));
    const list = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const k = gridKey(c.x + dx, c.y + dy), h = world.land.get(k);
      for (const r of world.cells.get(k)?.refs ?? []) list.push(instance(r));
      if (h) { if (!lands.has(k)) lands.set(k, landModel(h)); list.push({ model: lands.get(k), m: [1, 0, 0, 0, 1, 0, 0, 0, 1], p: [CELL * (c.x + dx), CELL * (c.y + dy), 0], s: 1, ref: null }); }
    }
    if (lands.size > 400) lands.clear();
    return new Scene(list);
  };
  return { vfs, world, model, scene, forget: () => models.clear(), close: () => vfs.close() };
}

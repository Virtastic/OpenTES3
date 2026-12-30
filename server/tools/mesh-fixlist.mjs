// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2480: the geometry entries of the mesh fix list (openmw/files/data/meshfixes/meshfixes.yaml) in
// JavaScript: read, applied to a parsed NIF as components/nif/meshfixes.cpp applies them, and
// written. The tools use it to look at a repaired mesh and to scan the world with the list applied;
// a wrong entry throws here, where the engine only warns.

import { f32str, nifHashHex } from './mesh-cost.mjs';

const unq = (s) => (s.startsWith('"') ? JSON.parse(s) : s);
const quoted = (s) => (/^[A-Za-z][\w ]*[\w]$/.test(s) ? s : JSON.stringify(s));
const WORDS = { uv: [1], copy: [1], back: [1], tri: [4], add: [3], drop: [1] };

/** "uv 3 0.5 0.25; copy 7" -> [['uv', 3, 0.5, 0.25], ['copy', 7]]; throws on anything the engine refuses. */
export function parsePatch(text) {
  return text.split(';').map((s) => {
    const [w, ...rest] = s.trim().split(/ +/), n = rest.map(Number), [idx] = WORDS[w] ?? [];
    if (!idx || rest.some((x) => x === '') || n.some((x) => !Number.isFinite(x)) || n.slice(0, idx).some((x) => !(Number.isInteger(x) && x >= 0 && x < 65536))
      || !(w === 'uv' ? n.length === 3 : w === 'copy' ? n.length === 1 || n.length === 3 : n.length === idx)) throw new Error(`patch step "${s}"`);
    return [w, ...n];
  });
}
export const patchText = (steps) => steps.map(([w, ...n]) => [w, ...n.map((x, i) => (i < WORDS[w][0] ? x : f32str(x)))].join(' ')).join('; ');

/** [{ mesh, hash, drawnOnly, line, fixes }] of every entry with vertex, triangle or patch fixes; the one-line form only. */
export function parseGeometryFixes(text) {
  const out = []; let e = null;
  text.split('\n').forEach((line, i) => {
    let m;
    if ((m = /^  - mesh: (.+?)\s*$/.exec(line))) out.push(e = { mesh: m[1].toLowerCase(), hash: '', drawnOnly: false, line: i + 1, fixes: [] });
    else if (e && (m = /^    hash: ([0-9a-f]+)/.exec(line))) e.hash = m[1];
    else if (e && /^    drawn_only: true/.test(line)) e.drawnOnly = true;
    else if (e && (m = /^      - \{shape: ("(?:[^"\\]|\\.)*"|[^,]+), (.*)\}\s*$/.exec(line))) {
      const f = { shape: unq(m[1]) }; let p;
      if ((p = /^patch: "([^"]*)"$/.exec(m[2]))) f.patch = parsePatch(p[1]);
      else for (const [, k, list, one] of m[2].matchAll(/(\w+): (?:\[([^\]]*)\]|([^,\]]+))/g)) f[k] = list !== undefined ? list.split(',').map(Number) : Number.isNaN(Number(one)) ? one : Number(one);
      if (f.patch && !e.drawnOnly && f.patch.some(([w]) => w !== 'uv')) throw new Error(`${e.mesh}: ${f.shape}: needs drawn_only: true`);
      if (f.patch || f.vertex !== undefined || f.drop_triangle !== undefined) e.fixes.push(f);
    }
  });
  return out.filter((x) => x.fixes.length);
}

function copyVertex(d, v, back) {
  const n = d.nv, grow = (a, k) => {
    if (!a?.length) return a;
    const per = k * n, out = new Float32Array(a.length + (a.length / per) * k);
    for (let o = 0, w = 0; o < a.length; o += per, w += per + k) { out.set(a.subarray(o, o + per), w); out.set(a.subarray(o + k * v, o + k * v + k), w + per); }
    return out;
  };
  d.verts = grow(d.verts, 3); d.normals = grow(d.normals, 3); d.colors = grow(d.colors, 4); d.uvs = grow(d.uvs, 2); d.nv = n + 1;
  if (back && d.normals?.length) for (let k = 0; k < 3; k++) d.normals[3 * n + k] *= -1;
}

/** Apply one entry's geometry fixes to a parsed NIF, in the engine's order. Throws when one does not match. */
export function applyGeometryFixes(nif, fixes) {
  const order = [...fixes].sort((a, b) => (b.drop_triangle ?? 0) - (a.drop_triangle ?? 0));
  for (const f of order) {
    const s = nif.blocks.find((b) => b.type === 'NiTriShape' && (b.name ?? '').toLowerCase() === f.shape.toLowerCase());
    const d = s && nif.blocks[s.data], no = (why) => { throw new Error(`${f.shape}: ${why}`); };
    if (!d?.verts || !d.tris) no('no such shape');
    let T = [...d.tris];
    const tri = (t) => (3 * t + 3 <= T.length ? 3 * t : no(`no triangle ${t}`)), vert = (v) => (v < d.nv ? v : no(`no vertex ${v}`));
    const uv = (v, set, x) => { if (!(d.uvs?.length >= 2 * d.nv * (set + 1))) no('no such UV set'); d.uvs.set(x, 2 * (set * d.nv + v)); };
    for (const [w, a, ...r] of f.patch ?? []) {
      if (w === 'uv') uv(vert(a), 0, r);
      else if (w === 'copy' || w === 'back') { copyVertex(d, vert(a), w === 'back'); if (r.length) uv(d.nv - 1, 0, r); }
      else if (w === 'tri') T.splice(tri(a), 3, ...r.map(vert));
      else if (w === 'add') T.push(...[a, ...r].map(vert));
      else T.splice(tri(a), 3);
    }
    if (f.drop_triangle !== undefined) T.splice(tri(f.drop_triangle), 3);
    if (f.vertex !== undefined) {
      const v = vert(f.vertex);
      if (f.position) d.verts.set(f.position, 3 * v);
      if (f.normal) { if (!d.normals?.length) no('no normals'); d.normals.set(f.normal, 3 * v); }
      if (f.uv) uv(v, f.uvset ?? 0, f.uv);
    }
    d.tris = Uint16Array.from(T);
  }
}

/** An `edit` for mesh-scene's openWorld: every entry of the list whose hash is the file's. */
export function shippedEditor(text) {
  const by = new Map(); for (const e of parseGeometryFixes(text)) { const k = e.mesh.replace(/\//g, '\\'); (by.get(k) ?? by.set(k, []).get(k)).push(e); }
  return (path, nif, buf) => { const l = by.get(path); if (!l) return; const h = nifHashHex(buf); for (const e of l) if (!e.hash || e.hash === h) applyGeometryFixes(nif, e.fixes); };
}

/** The lines of one entry of patches: { path, hash, why: [comment], patches: [{ shape, steps }] }. */
export function entryLines({ path, hash, why = [], patches }) {
  const drawn = patches.some((p) => p.steps.some(([w]) => w !== 'uv'));
  return [`  - mesh: ${path.replace(/\\/g, '/')}`, `    hash: ${hash}`, ...(drawn ? ['    drawn_only: true'] : []), ...why.map((w) => `    # ${w}`), '    fixes:', ...patches.map((p) => `      - {shape: ${quoted(p.shape)}, patch: "${patchText(p.steps)}"}`)];
}

#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Solid surfaces that lie on each other: which of two wins there depends on the order of drawing, so a new renderer may
// show the other one (docs/webgpu-engine/GATE-STEP1.md, "Surfaces that lie on each other"). COMPUTED from the retail
// files; nothing here has run in the engine. Prints names and numbers only.
//
//   ci/capped.sh 6 -- node wasm-build/webgpu/gen/tools/close-surfaces.mjs --data-dir play/mwdata --at "name,x,y" [--at ...]
//     [--radius 4000] [--gap 0.5] [--area 16] [--json F]
//
// A pair: two shapes of different objects, or of one object with different materials, with triangles that face the same way
// (within 1 degree), at most `gap` apart along the normal and overlapping by `area` square units in all. Left out: the
// ground, people, blended and alpha-tested shapes, what a script has disabled.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openArchives, parseNif, nifHashHex } from '../../../../server/tools/mesh-cost.mjs';
import { alphaFixes } from '../../tools/nif-scan.mjs';
import { readWorld, template } from './scene-count.mjs';

const CELL = 8192, SKIP = new Set(['NPC_', 'CREA', 'LEVC']);
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mul = (a, b) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j]; return o; };

/** objectpaging.cpp nodeAttitude: z first, then y, then x, each about the negative axis. Rows, for columns of coordinates. */
export function attitude([x, y, z]) {
  const c = Math.cos, s = Math.sin;
  const rx = [1, 0, 0, 0, c(x), s(x), 0, -s(x), c(x)], ry = [c(y), 0, -s(y), 0, 1, 0, s(y), 0, c(y)], rz = [c(z), s(z), 0, -s(z), c(z), 0, 0, 0, 1];
  return mul(rx, mul(ry, rz));
}

/** The area two triangles share, seen along `n`. */
export function sharedArea(a, b, n) {
  const k = [0, 1, 2].reduce((m, i) => (Math.abs(n[i]) > Math.abs(n[m]) ? i : m), 0), u = (k + 1) % 3, v = (k + 2) % 3;
  let poly = a.map((p) => [p[u], p[v]]);
  const q = b.map((p) => [p[u], p[v]]);
  if ((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]) < 0) q.reverse();
  for (let e = 0; e < 3 && poly.length; e++) {
    const [p, r] = [q[e], q[(e + 1) % 3]], d = poly.map((w) => (r[0] - p[0]) * (w[1] - p[1]) - (r[1] - p[1]) * (w[0] - p[0])), out = [];
    for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length;
      if (d[i] >= 0) out.push(poly[i]);
      if ((d[i] >= 0) !== (d[j] >= 0)) { const t = d[i] / (d[i] - d[j]); out.push([poly[i][0] + t * (poly[j][0] - poly[i][0]), poly[i][1] + t * (poly[j][1] - poly[i][1])]); }
    }
    poly = out;
  }
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const j = (i + 1) % poly.length; area += poly[i][0] * poly[j][1] - poly[j][0] * poly[i][1]; }
  return Math.abs(area) / 2 / Math.abs(n[k]);
}

/** tris: [{ p: [a, b, c], n, part }] in world space. Pairs of parts with their shared area and smallest gap. */
export function closePairs(tris, gap, minArea) {
  for (const t of tris) { t.lo = [0, 1, 2].map((k) => Math.min(t.p[0][k], t.p[1][k], t.p[2][k])); t.hi = [0, 1, 2].map((k) => Math.max(t.p[0][k], t.p[1][k], t.p[2][k])); }
  tris.sort((a, b) => a.lo[0] - b.lo[0]);
  const pairs = new Map(); let open = [];
  for (const t of tris) {
    open = open.filter((o) => o.hi[0] + gap >= t.lo[0]);
    for (const o of open) {
      if (o.part === t.part || o.lo[1] > t.hi[1] + gap || t.lo[1] > o.hi[1] + gap || o.lo[2] > t.hi[2] + gap || t.lo[2] > o.hi[2] + gap) continue;
      if (dot(o.n, t.n) < 0.99985) continue;
      const d = Math.abs(dot(t.n, sub3(o.p[0], t.p[0])));
      if (d > gap) continue;
      const area = sharedArea(o.p, t.p, t.n);
      if (area < 0.01) continue;
      const [a, b] = o.part < t.part ? [o.part, t.part] : [t.part, o.part], key = a * 2 ** 26 + b;
      const e = pairs.get(key) ?? { a, b, area: 0, gap: Infinity, at: null, most: 0 };
      e.area += area; e.gap = Math.min(e.gap, d);
      if (area > e.most) { e.most = area; e.at = [0, 1, 2].map((k) => Math.round((Math.max(o.lo[k], t.lo[k]) + Math.min(o.hi[k], t.hi[k])) / 2)); }
      pairs.set(key, e);
    }
    open.push(t);
  }
  return [...pairs.values()].filter((e) => e.area >= minArea).sort((x, y) => y.area - x.area);
}

function main() {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
  const dir = arg('--data-dir'), radius = +arg('--radius', 4000), gap = +arg('--gap', 0.5), minArea = +arg('--area', 16);
  const bsa = openArchives(['Morrowind', 'Tribunal', 'Bloodmoon'].map((n) => join(dir, `${n}.bsa`))), world = readWorld(dir), fixes = alphaFixes(), cache = new Map(), report = [];
  const tpl = (m) => {
    const p = 'meshes\\' + m.replace(/^meshes\\/, '');
    if (!cache.has(p)) { const buf = bsa.read(p), h = buf && nifHashHex(buf); cache.set(p, buf ? template(parseNif(buf), fixes.has(h) ? fixes.get(h) : fixes.get(p.replaceAll('\\', '/')), true) : null); }
    return cache.get(p);
  };
  for (const point of process.argv.flatMap((a, i) => (a === '--at' ? [process.argv[i + 1]] : []))) {
    const [name, x, y] = point.split(',').map((v, i) => (i ? +v : v)), tris = [], parts = [];
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const r of world.ext.get(`${i},${j}`)?.values() ?? []) {
      const b = world.base.get(r.id); if (!b?.model || SKIP.has(b.type)) continue;
      const t = tpl(b.model); if (!t || Math.hypot(r.pos[0] - x, r.pos[1] - y) > radius + 2 * t.radius * r.scale) continue;
      const m = attitude(r.rot).map((v) => v * r.scale), ids = new Map();
      for (const s of t.shapes) {
        if (!s.ok || !s.data.verts) continue;
        if (!ids.has(s.key)) { ids.set(s.key, parts.length); parts.push({ mesh: b.model, texture: s.texture, ref: r.key }); }
        const d = s.data, part = ids.get(s.key), M = mul(m, s.rot), T = [0, 1, 2].map((k) => m[3 * k] * s.tr[0] + m[3 * k + 1] * s.tr[1] + m[3 * k + 2] * s.tr[2] + r.pos[k]);
        const v = (n) => [0, 1, 2].map((k) => M[3 * k] * d.verts[3 * n] + M[3 * k + 1] * d.verts[3 * n + 1] + M[3 * k + 2] * d.verts[3 * n + 2] + T[k]);
        const add = (a, c, e) => {
          if (a === c || c === e || a === e || Math.max(a, c, e) >= d.nv) return;
          const p = [v(a), v(c), v(e)], n = cross(sub3(p[1], p[0]), sub3(p[2], p[0])), l = Math.hypot(...n);
          if (l < 0.02 || !p.some((q) => Math.hypot(q[0] - x, q[1] - y) < radius)) return;
          tris.push({ p, n: n.map((c2) => c2 / l), part });
        };
        if (d.strips) for (const st of d.stripList) for (let k = 2; k < st.length; k++) k & 1 ? add(st[k - 1], st[k - 2], st[k]) : add(st[k - 2], st[k - 1], st[k]);
        else for (let k = 0; k + 2 < d.tris.length; k += 3) add(d.tris[k], d.tris[k + 1], d.tris[k + 2]);
      }
    }
    const n = tris.length, pairs = closePairs(tris, gap, minArea).map((e) => ({ area: Math.round(e.area), gap: +e.gap.toFixed(3), at: e.at, away: Math.round(Math.hypot(e.at[0] - x, e.at[1] - y)), sameObject: parts[e.a].ref === parts[e.b].ref, a: parts[e.a], b: parts[e.b] }));
    report.push({ name, x, y, radius, tris: n, pairs });
    console.log(`${name}: ${n} solid triangles within ${radius}, ${pairs.length} pairs (${pairs.filter((p) => p.sameObject).length} inside one object), ${pairs.reduce((s, p) => s + p.area, 0)} square units`);
    for (const p of pairs.slice(0, 12)) console.log(`  ${p.area} sq, gap ${p.gap}, at ${p.at} (${p.away} away): ${p.a.mesh} [${p.a.texture}] / ${p.b.mesh} [${p.b.texture}]`);
  }
  if (arg('--json')) writeFileSync(arg('--json'), JSON.stringify(report, null, 1));
}
if (process.argv[1]?.endsWith('close-surfaces.mjs')) main();

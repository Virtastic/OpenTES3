// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2480: a look at a retail mesh or place on the host, no browser and no GPU: a ray traced picture
// that culls faces as the engine does, with textures, so a fault and its repair can be compared.
//
//   node tools/mesh-look.mjs --data-dir <Data Files> --out <png> --mesh meshes/x/ex_example.nif [--from az,el] [--dist k]
//   node tools/mesh-look.mjs --data-dir <Data Files> --out <png> --cell "Balmora, Guild of Mages" | --cell 2,-13 --eye x,y,z --at x,y,z
//        [--fixes openmw/files/data/meshfixes/meshfixes.yaml | --fixes none] [--fov 70] [--size 640x480] [--backs]
//
// --backs paints a face seen from behind magenta where the engine draws nothing. The picture shows
// retail art: keep it out of the repo.

import { writeFileSync, readFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { openWorld, DRAWN, SOLID, ALPHA, Scene } from './mesh-scene.mjs';
import { resolveTexture } from './mesh-cost.mjs';

/** The top mip of a DDS (DXT1/3/5 or 24/32-bit), TGA or BMP as { w, h, rgba }, or null. */
export function decodeTexture(buf) {
  if (buf.length >= 128 && buf.toString('latin1', 0, 4) === 'DDS ') {
    const h = buf.readUInt32LE(12), w = buf.readUInt32LE(16), four = buf.readUInt32LE(80) & 4 ? buf.toString('latin1', 84, 88) : '';
    const out = new Uint8Array(4 * w * h);
    if (!four) {
      const n = buf.readUInt32LE(88) / 8; if (n < 3) return null;
      for (let i = 0; i < w * h; i++) { const o = 128 + n * i; out[4 * i] = buf[o + 2]; out[4 * i + 1] = buf[o + 1]; out[4 * i + 2] = buf[o]; out[4 * i + 3] = n > 3 ? buf[o + 3] : 255; }
      return { w, h, rgba: out };
    }
    const step = four === 'DXT1' ? 8 : 16; let o = 128;
    for (let by = 0; by < h; by += 4) for (let bx = 0; bx < w; bx += 4, o += step) {
      if (o + step > buf.length) return { w, h, rgba: out };
      const c = o + step - 8, c0 = buf.readUInt16LE(c), c1 = buf.readUInt16LE(c + 2), bits = buf.readUInt32LE(c + 4);
      const rgb = (v) => [((v >> 11) & 31) * 255 / 31, ((v >> 5) & 63) * 255 / 63, (v & 31) * 255 / 31];
      const A = rgb(c0), B = rgb(c1), mix = (p, q) => A.map((x, k) => (p * x + q * B[k]) / (p + q));
      const four4 = c0 > c1 || step === 16, pal = [A, B, four4 ? mix(2, 1) : mix(1, 1), four4 ? mix(1, 2) : [0, 0, 0]];
      const al = [buf[o], buf[o + 1]];
      if (four === 'DXT5') { if (al[0] > al[1]) for (let i = 1; i < 7; i++) al.push(((7 - i) * al[0] + i * al[1]) / 7); else { for (let i = 1; i < 5; i++) al.push(((5 - i) * al[0] + i * al[1]) / 5); al.push(0, 255); } }
      for (let t = 0; t < 16; t++) {
        const x = bx + (t & 3), y = by + (t >> 2); if (x >= w || y >= h) continue;
        const i = (bits >>> (2 * t)) & 3, d = 4 * (y * w + x);
        out[d] = pal[i][0]; out[d + 1] = pal[i][1]; out[d + 2] = pal[i][2];
        out[d + 3] = four === 'DXT1' ? (!four4 && i === 3 ? 0 : 255) : four === 'DXT3' ? ((buf[o + (t >> 1)] >> (t & 1 ? 4 : 0)) & 15) * 17
          : al[((buf.readUIntLE(o + 2 + 3 * (t >> 3), 3) >> (3 * (t & 7))) & 7)];
      }
    }
    return { w, h, rgba: out };
  }
  if (buf.length > 18 && buf[2] === 2) {
    const w = buf.readUInt16LE(12), h = buf.readUInt16LE(14), n = buf[16] / 8, up = !(buf[17] & 32), out = new Uint8Array(4 * w * h);
    if (n < 3) return null;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = 18 + buf[0] + n * (y * w + x), d = 4 * ((up ? h - 1 - y : y) * w + x); out[d] = buf[o + 2]; out[d + 1] = buf[o + 1]; out[d + 2] = buf[o]; out[d + 3] = n > 3 ? buf[o + 3] : 255; }
    return { w, h, rgba: out };
  }
  return null;
}

export function png(w, h, rgb) {
  const raw = Buffer.alloc((3 * w + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + 3 * w * y, 3 * w).copy(raw, (3 * w + 1) * y + 1);
  const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type, 'latin1'), data]), o = Buffer.alloc(8 + b.length); o.writeUInt32BE(data.length, 0); b.copy(o, 4); o.writeUInt32BE(crc32(b) >>> 0, 4 + b.length); return o; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A picture of a Scene: rgb bytes w x h. `texture(name)` gives a decoded texture or null; `mark` paints faces seen from behind. */
export function look(scene, { eye, at, fov = 70, w = 640, h = 480, texture = () => null, mark = false, highlight = null }) {
  const f = norm(at.map((x, k) => x - eye[k])), r = norm(cross(f, Math.abs(f[2]) > 0.99 ? [0, 1, 0] : [0, 0, 1])), u = cross(r, f);
  const tan = Math.tan((fov * Math.PI) / 360), out = new Uint8Array(3 * w * h);
  const sample = (it, k, a, b) => {
    const M = it.model, s = M.shapes[M.shape[k]]; const T = s.tex ? texture(s.tex) : null;
    if (!T || !s.d?.uvs) return [170, 170, 170, 255];
    const [ia, ib, ic] = corner(s, M.tri[k]), U = s.d.uvs, o = 2 * s.uvSet * s.d.nv, c = 1 - a - b;
    const uu = c * U[o + 2 * ia] + a * U[o + 2 * ib] + b * U[o + 2 * ic], vv = c * U[o + 2 * ia + 1] + a * U[o + 2 * ib + 1] + b * U[o + 2 * ic + 1];
    if (!Number.isFinite(uu + vv)) return [255, 0, 0, 255];
    const x = Math.floor((uu - Math.floor(uu)) * T.w) % T.w, y = Math.floor((vv - Math.floor(vv)) * T.h) % T.h, d = 4 * (y * T.w + x);
    return [T.rgba[d], T.rgba[d + 1], T.rgba[d + 2], T.rgba[d + 3]];
  };
  const corner = (s, t) => { const T = s.d.tris, m = s.m, mir = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]) < 0; return t < 0 ? [0, 0, 0] : s.clockwise !== mir ? [T[3 * t], T[3 * t + 2], T[3 * t + 1]] : [T[3 * t], T[3 * t + 1], T[3 * t + 2]]; };
  const accept = (it, k, a, b) => !(it.model.flag[k] & ALPHA) || sample(it, k, a, b)[3] > 100;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = ((2 * (x + 0.5)) / w - 1) * tan, sy = (1 - (2 * (y + 0.5)) / h) * tan * (h / w);
    const d = norm([0, 1, 2].map((k) => f[k] + sx * r[k] + sy * u[k]));
    let c = [40, 60, 110];
    const solid = mark ? scene.trace(eye, d, SOLID) : null, st = solid?.back ? solid.t : Infinity;
    const hit = scene.trace(eye, d, DRAWN, 1e-3, Infinity, accept);
    if (st < (hit ? hit.t - 0.5 : Infinity)) c = [255, 0, 255];
    else if (hit) {
      const M = hit.inst.model, s = M.shapes[M.shape[hit.tri]], q = 9 * hit.tri, P = M.pos;
      let n = norm(cross([0, 1, 2].map((k) => P[q + 3 + k] - P[q + k]), [0, 1, 2].map((k) => P[q + 6 + k] - P[q + k])));
      const N = s.d?.normals;
      if (N && M.tri[hit.tri] >= 0) { const [ia, ib, ic] = corner(s, M.tri[hit.tri]), e = 1 - hit.u - hit.v; const v = [0, 1, 2].map((k) => e * N[3 * ia + k] + hit.u * N[3 * ib + k] + hit.v * N[3 * ic + k]); n = norm([0, 1, 2].map((k) => s.m[3 * k] * v[0] + s.m[3 * k + 1] * v[1] + s.m[3 * k + 2] * v[2])); }
      const m = hit.inst.m; n = [0, 1, 2].map((k) => m[3 * k] * n[0] + m[3 * k + 1] * n[1] + m[3 * k + 2] * n[2]);
      const lit = 0.45 + 0.35 * Math.max(0, -(n[0] * d[0] + n[1] * d[1] + n[2] * d[2])) + 0.3 * Math.max(0, n[0] * 0.4 + n[1] * 0.3 + n[2] * 0.866);
      const t = sample(hit.inst, hit.tri, hit.u, hit.v); c = s.land ? [90, 110, 70] : t.slice(0, 3);
      if (highlight?.(hit.inst, hit.tri)) c = [255, 160, 0];
      c = c.map((z) => Math.min(255, z * lit * 1.25));
    }
    out.set(c, 3 * (y * w + x));
  }
  return out;
}

export const textureReader = (vfs) => { const cache = new Map(); return (name) => { if (!cache.has(name)) { const p = resolveTexture(name, (n) => vfs.files.has(n)); cache.set(name, p ? decodeTexture(vfs.read(p)) : null); } return cache.get(name); }; };

/** One mesh by itself, seen from azimuth/elevation (degrees) at `dist` times its size. */
export function meshScene(model) { return new Scene([{ model, m: [1, 0, 0, 0, 1, 0, 0, 0, 1], p: [0, 0, 0], s: 1, ref: null }]); }
export function orbit(model, az, el, dist = 1.3) {
  const b = model.bvh.box, c = [0, 1, 2].map((k) => (b[k] + b[3 + k]) / 2), r = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) * dist * 0.8, a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
  return { at: c, eye: [c[0] + r * Math.cos(e) * Math.cos(a), c[1] + r * Math.cos(e) * Math.sin(a), c[2] + r * Math.sin(e)] };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; }, nums = (s) => s.split(',').map(Number);
  const { shippedEditor } = await import('./mesh-faults.mjs');
  const fixes = opt('--fixes') ?? 'none';
  const W = openWorld(opt('--data-dir'), { edit: fixes === 'none' ? null : shippedEditor(readFileSync(fixes, 'utf8')) });
  const [w, h] = (opt('--size') ?? '640x480').split('x').map(Number), fov = Number(opt('--fov') ?? 70);
  let scene, view;
  if (opt('--mesh')) { const m = W.model(opt('--mesh').toLowerCase().replace(/\//g, '\\')); scene = meshScene(m); const [az, el] = nums(opt('--from') ?? '45,25'); view = orbit(m, az, el, Number(opt('--dist') ?? 1.3)); if (opt('--at')) view.at = nums(opt('--at')); if (opt('--eye')) view.eye = nums(opt('--eye')); }
  else { scene = W.scene(opt('--cell').toLowerCase()); view = { eye: nums(opt('--eye')), at: nums(opt('--at')) }; }
  writeFileSync(opt('--out'), png(w, h, look(scene, { ...view, fov, w, h, texture: textureReader(W.vfs), mark: args.includes('--backs') })));
  W.close();
}

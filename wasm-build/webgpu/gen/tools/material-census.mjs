#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The numbers behind docs/webgpu-engine/material.md: the retail textures by size, format and mip chain, and what the
// objects placed around a town need of them (textures, materials, draw buckets, GPU memory). Counts only: no name,
// pixel or mesh is written. Offline; reads the retail files in place; never part of a build.
//
//   ci/capped.sh 4 -- node wasm-build/webgpu/gen/tools/material-census.mjs --data-dir <Data Files> [--json F]

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openArchives, parseNif, resolveTexture } from '../../../../server/tools/mesh-cost.mjs';
import { readRecords, sub, zstr } from '../../../../server/tools/esm-reader.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const MiB = 1048576, CELL = 8192;
export const mipCount = (w, h) => 1 + Math.floor(Math.log2(Math.max(w, h)));

// { w, h, fmt, mips } as stored. fmt: bc1 | bc2 | bc3 | rgba (anything uncompressed, 4 bytes a texel on the GPU).
export function texHeader(b, name) {
  if (b.length >= 128 && b.toString('latin1', 0, 4) === 'DDS ') {
    const h = b.readUInt32LE(12), w = b.readUInt32LE(16), pf = b.readUInt32LE(80), four = b.toString('latin1', 84, 88);
    const stored = b.readUInt32LE(8) & 0x20000 ? Math.max(1, b.readUInt32LE(28)) : 1;
    const fmt = pf & 4 ? ({ DXT1: 'bc1', DXT3: 'bc2', DXT5: 'bc3' })[four] ?? four : 'rgba';
    return { w, h, fmt, mips: stored, alphaFlag: !!(pf & 1), src: pf & 4 ? four : `RGB${b.readUInt32LE(88)}` };
  }
  if (/\.tga$/i.test(name)) return { w: b.readUInt16LE(12), h: b.readUInt16LE(14), fmt: 'rgba', mips: 1, src: `TGA${b[16]}` };
  if (b.toString('latin1', 0, 2) === 'BM') return { w: b.readInt32LE(18), h: Math.abs(b.readInt32LE(22)), fmt: 'rgba', mips: 1, src: `BMP${b.readUInt16LE(28)}` };
  return null;
}
export function gpuBytes(fmt, w, h, mips) {
  let n = 0;
  for (let i = 0; i < mips; i++) {
    const lw = Math.max(1, w >> i), lh = Math.max(1, h >> i);
    n += fmt === 'rgba' ? lw * lh * 4 : fmt === 'rg8' ? lw * lh * 2 : Math.ceil(lw / 4) * Math.ceil(lh / 4) * (fmt === 'bc1' ? 8 : 16);
  }
  return n;
}
// Does any texel of any stored level select BC1's fourth, transparent entry (three-colour block)?
export function bc1PunchThrough(b, t) {
  let p = 128;
  for (let i = 0; i < t.mips; i++) {
    const n = Math.ceil(Math.max(1, t.w >> i) / 4) * Math.ceil(Math.max(1, t.h >> i) / 4);
    for (let k = 0; k < n && p + 8 <= b.length; k++, p += 8) {
      if (b.readUInt16LE(p) > b.readUInt16LE(p + 2)) continue;
      const bits = b.readUInt32LE(p + 4);
      if (bits & (bits >>> 1) & 0x55555555) return true;
    }
  }
  return false;
}

const TEST = ['always', 'less', 'equal', 'lequal', 'greater', 'notequal', 'gequal', 'never'];
const ctrlsOf = (at, o) => { const l = []; for (let c = at(o.ctrl), g = 0; c && g < 32; c = at(c.next), g++) if (c.flags & 8) l.push(c); return l; };

// Every drawable of a NIF with the state that decides its material and its bucket (nifosg/nifloader.cpp's order: root to
// shape, the lower property wins; nif-scan.mjs has the same walk for the shader keys).
export function drawablesOf(nif) {
  const B = nif.blocks, at = (i) => (i >= 0 && i < B.length ? B[i] : undefined), out = [], seen = new Set();
  const walk = (o, c, d) => {
    if (!o || seen.has(o) || d > 64 || o.type === 'RootCollisionNode') return;
    seen.add(o);
    c = { ...c };
    if ((o.flags & 1) || /^(tri )?shadow/i.test(o.name ?? '')) c.hidden = true;
    for (const p of o.props ?? []) {
      const b = at(p);
      if (!b) continue;
      const anim = ctrlsOf(at, b).map((x) => x.type);
      if (b.type === 'NiTexturingProperty') { c.tex = b; c.texAnim = anim; } else if (b.type === 'NiAlphaProperty') c.alpha = b;
      else if (b.type === 'NiMaterialProperty') { c.mat = b; c.matAnim = anim; } else if (b.type === 'NiVertexColorProperty') c.vc = b;
      else if (b.type === 'NiStencilProperty') c.stencil = b; else if (b.type === 'NiZBufferProperty') c.z = b;
      else if (b.type === 'NiWireframeProperty') c.wire = b;
    }
    if (o.kind === 'node') {
      if (o.effects.map(at).some((e) => e?.type === 'NiTextureEffect')) c.env = true;
      if (ctrlsOf(at, o).length) c.moves = true;
      if (/^(NiBSAnimationNode|NiBSParticleNode|NiBillboardNode)$/.test(o.type)) c.moves = true;
      for (const k of o.children) walk(at(k), c, d + 1);
      return;
    }
    if (o.kind !== 'shape' || c.hidden) return;
    const f = c.alpha?.flags ?? 0, slots = (c.tex?.slots ?? []).map((s) => ({ slot: s.slot, clamp: s.clamp, uv: s.uvSet, file: at(s.src)?.file ?? '', internal: !!at(s.src) && !at(s.src).external }));
    const anims = [...ctrlsOf(at, o).map((x) => x.type), ...(c.texAnim ?? []), ...(c.matAnim ?? [])];
    out.push({
      slots, env: !!c.env, blend: !!(f & 1), src: (f >> 1) & 15, dst: (f >> 5) & 15,
      func: f & 0x200 ? TEST[(f >> 10) & 7] : 'always', threshold: f & 0x200 ? c.alpha.threshold : 0,
      mat: c.mat?.sig ?? '', vc: c.vc?.sig ?? '', colors: !!at(o.data)?.colors, stencil: c.stencil?.sig ?? '', z: c.z?.sig ?? '', wire: c.wire?.sig ?? '',
      particle: !!o.particles, skin: o.skin >= 0, moves: !!c.moves || ctrlsOf(at, o).some((x) => /Keyframe|Vis|Path|Roll|LookAt/.test(x.type)),
      morph: anims.includes('NiGeomMorpherController'), uvAnim: anims.includes('NiUVController'), flip: anims.includes('NiFlipController'),
      colorAnim: anims.some((a) => /NiAlphaController|NiMaterialColorController/.test(a)), tris: at(o.data)?.numTris ?? 0,
    });
  };
  for (const r of nif.roots) walk(at(r), {}, 0);
  return out;
}

const MODELS = new Set(['STAT', 'ACTI', 'DOOR', 'CONT', 'LIGH', 'MISC', 'BOOK', 'ALCH', 'INGR', 'APPA', 'LOCK', 'PROB', 'REPA', 'WEAP', 'ARMO', 'CLOT']);
// Map(cell key -> [model path]); exterior key 'x,y' by where the object stands, interior key the cell's name.
export function placements(files) {
  const model = new Map(), refs = new Map();
  files.forEach(([name, recs]) => {
    let masters = [];
    for (const r of recs) {
      if (r.type === 'TES3') masters = r.subs.filter(([k]) => k === 'MAST').map(([, d]) => zstr(d).toLowerCase());
      if (MODELS.has(r.type)) { const id = zstr(sub(r, 'NAME')).toLowerCase(), m = zstr(sub(r, 'MODL')).toLowerCase(); if (m) model.set(id, 'meshes\\' + m.replace(/\//g, '\\')); continue; }
      if (r.type !== 'CELL') continue;
      const inside = !!(sub(r, 'DATA').readUInt32LE(0) & 1), cell = zstr(sub(r, 'NAME'));
      let cur = null;
      const flush = () => {
        if (cur?.dead) refs.delete(cur.key);
        else if (cur?.id && cur.pos) refs.set(cur.key, [inside ? cell : `${Math.floor(cur.pos.readFloatLE(0) / CELL)},${Math.floor(cur.pos.readFloatLE(4) / CELL)}`, cur.id]);
        cur = null;
      };
      for (const [k, d] of r.subs) {
        if (k === 'FRMR') { flush(); const v = d.readUInt32LE(0), l = v >>> 24; cur = { key: `${l ? masters[l - 1] : name}:${v & 0xffffff}` }; }
        else if (cur && k === 'NAME' && !cur.id) cur.id = zstr(d).toLowerCase();
        else if (cur && k === 'DATA') cur.pos = d; else if (cur && k === 'DELE') cur.dead = true;
      }
      flush();
    }
  });
  const cells = new Map();
  for (const [cell, id] of refs.values()) { const m = model.get(id); if (m) (cells.get(cell) ?? cells.set(cell, []).get(cell)).push(m); }
  return cells;
}

const tally = (m, k, n = 1) => m.set(k, (m.get(k) ?? 0) + n);
const top = (m, n = 99) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);

function main() {
  const dir = arg('--data-dir'), names = ['Morrowind', 'Tribunal', 'Bloodmoon'];
  const bsa = openArchives(names.map((n) => join(dir, `${n}.bsa`))), has = (p) => bsa.files.has(p);
  const tex = new Map();
  for (const n of bsa.files.keys()) if (n.startsWith('textures\\')) {
    const b = bsa.read(n), t = texHeader(b, n);
    if (!t) continue;
    t.punch = t.fmt === 'bc1' && !t.alphaFlag && bc1PunchThrough(b, t);
    t.full = mipCount(t.w, t.h); tex.set(n, t);
  }
  const nifs = new Map();
  const drawables = (p) => {
    if (!nifs.has(p)) { const b = has(p) ? bsa.read(p) : null; nifs.set(p, b ? drawablesOf(parseNif(b)) : []); }
    return nifs.get(p);
  };
  const used = new Set();
  for (const n of bsa.files.keys()) if (n.endsWith('.nif')) for (const d of drawables(n)) for (const s of d.slots) { const r = s.file && resolveTexture(s.file, has); if (r) used.add(r); }
  // What the class of a texture would be: BC kept; a BC texture without its small levels, or not a multiple of 4, is decoded today.
  const cls = (t) => {
    const four = t.w % 4 === 0 && t.h % 4 === 0, decoded = t.fmt !== 'rgba' && ((t.mips === 1 && t.full > 1) || !four);
    const fmt = decoded ? 'rgba' : t.fmt, mips = fmt === 'rgba' ? t.full : Math.min(t.mips, t.full);
    return { fmt, mips, decoded, key: `${fmt} ${t.w}x${t.h} m${mips}`, bytes: gpuBytes(fmt, t.w, t.h, mips) };
  };
  const survey = (list, title) => {
    const k = new Map(), by = new Map(); let bytes = 0, today = 0;
    for (const n of list) { const t = tex.get(n); if (!t) continue; const c = cls(t); tally(k, c.key); tally(by, c.key, c.bytes); bytes += c.bytes; today += t.punch ? gpuBytes('rgba', t.w, t.h, t.full) : c.bytes; }
    console.log(`\n## ${title}: ${[...k.values()].reduce((a, b) => a + b, 0)} textures, ${k.size} classes, ${(bytes / MiB).toFixed(1)} MiB (as today, with punch-through bc1 decoded: ${(today / MiB).toFixed(1)})`);
    for (const [x, n] of top(k, 40)) console.log(`  ${x.padEnd(24)} ${String(n).padStart(5)}  ${(by.get(x) / MiB).toFixed(1)} MiB`);
    return { classes: k.size, bytes };
  };
  survey(tex.keys(), 'every retail texture');
  survey(used, 'textures a mesh names');
  const u = [...used].map((n) => tex.get(n)).filter(Boolean);
  const count = (f) => u.filter(f).length;
  console.log('\nof the mesh textures:', JSON.stringify({ bc1Opaque: count((t) => t.fmt === 'bc1' && !t.alphaFlag), punchThrough: count((t) => t.punch), noMips: count((t) => t.mips === 1 && t.full > 1),
    notMultipleOf4: count((t) => t.w % 4 || t.h % 4), notPowerOf2: count((t) => (t.w & (t.w - 1)) || (t.h & (t.h - 1))), over512: count((t) => Math.max(t.w, t.h) > 512),
    shortChain: count((t) => t.mips > 1 && t.mips < t.full), longChain: count((t) => t.mips > t.full) }));
  const src = new Map(); u.forEach((t) => tally(src, t.src)); console.log('stored as:', top(src).map(([a, b]) => `${a} ${b}`).join(', '));

  const cells = placements(names.map((n) => [`${n}.esm`.toLowerCase(), [...readRecords(join(dir, `${n}.esm`))]]));
  const window = (cx, cy, r) => { const l = []; for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) l.push(...(cells.get(`${x},${y}`) ?? [])); return l; };
  const solid = (d) => !d.blend && !d.particle && !d.skin && !d.morph && !d.uvAnim && !d.flip && !d.colorAnim && !d.moves && d.func === 'always';
  const measure = (models) => {
    const s = { objects: models.length, draws: 0, tris: 0, solidDraws: 0, solidTris: 0, moving: 0, animated: 0 };
    const mats = new Set(), solidMats = new Set(), sets = new Set(), texs = new Set(), classes = new Map(), pipe = new Map(), clampOf = new Map(), extra = new Map(), naive = new Set(), slotN = new Map();
    for (const m of models) for (const d of drawables(m)) {
      s.draws++; s.tris += d.tris;
      if (d.moves) s.moving++;
      if (d.uvAnim || d.flip || d.colorAnim || d.morph) s.animated++;
      const pc = d.particle ? 'particle' : d.blend ? (d.dst === 0 ? 'additive' : `blend${d.func === 'always' ? '' : '+test'}`) : d.func !== 'always' ? 'test' : 'opaque';
      const cullKey = d.stencil ? 'stencil' : 'cull';
      tally(pipe, `${pc}/${cullKey}${d.z ? '/z' : ''}${d.wire ? '/wire' : ''}`);
      const files = d.slots.map((x) => [x.slot, x.clamp, x.uv, x.file ? resolveTexture(x.file, has) ?? 'missing' : 'none']);
      const mk = JSON.stringify([files, d.mat, d.vc, d.colors, d.func, d.threshold, d.env]);
      mats.add(mk); sets.add(files.map((f) => f[3]).join('|'));
      if (solid(d)) { s.solidDraws++; s.solidTris += d.tris; solidMats.add(mk); }
      for (const f of files) { const t = tex.get(f[3]); if (t) { texs.add(f[3]); } tally(clampOf, f[1]); tally(slotN, f[0]); }
      const base = tex.get(files.find((f) => f[0] === 0)?.[3]);
      naive.add(`${pc}/${cullKey}/${base ? cls(base).key : 'none'}`);
      if (d.env) tally(extra, 'env');
    }
    for (const t of texs) tally(classes, cls(tex.get(t)).key);
    let bytes = 0, today = 0, normalMid = 0, normalHigh = 0, gloss = 0;
    for (const n of texs) {
      const t = tex.get(n), c = cls(t); bytes += c.bytes; today += t.punch ? gpuBytes('rgba', t.w, t.h, t.full) : c.bytes;
      const g = (div) => { const w = Math.max(1, Math.min(t.w, 256 * 1) / div), h = Math.max(1, Math.min(t.h, 256) / div); return [w, h]; };
      let [w, h] = g(2); normalMid += gpuBytes('rg8', w, h, mipCount(w, h)); [w, h] = g(1); normalHigh += gpuBytes('rg8', w, h, mipCount(w, h)); [w, h] = g(2); gloss += gpuBytes('rgba', w, h, mipCount(w, h));
    }
    return { ...s, textures: texs.size, textureSets: sets.size, materials: mats.size, solidMaterials: solidMats.size, classes: classes.size, bucketsBySize: naive.size,
      MiB: +(bytes / MiB).toFixed(1), todayMiB: +(today / MiB).toFixed(1), generatedAtMostMiB: { mid: +(normalMid / MiB).toFixed(1), high: +((normalHigh + gloss) / MiB).toFixed(1) },
      pipelines: Object.fromEntries(top(pipe)), clamp: Object.fromEntries(clampOf), slots: Object.fromEntries(slotN), env: extra.get('env') ?? 0, classList: Object.fromEntries(top(classes)) };
  };
  const places = { 'Balmora': [-3, -2], 'Seyda Neen': [-2, -9], 'Vivec': [3, -11], 'Ald-ruhn': [-2, 6], 'Sadrith Mora': [17, 4] }, result = {};
  for (const [n, [x, y]] of Object.entries(places)) for (const r of [1, 2, 3]) {
    const m = measure(window(x, y, r)); result[`${n} ${2 * r + 1}x${2 * r + 1}`] = m;
    const { classList, ...show } = m; console.log(`\n### ${n} ${2 * r + 1}x${2 * r + 1}\n${JSON.stringify(show)}`);
    if (r === 1) console.log('classes', JSON.stringify(classList));
  }
  // the worst places of the world
  const grid = [...cells.keys()].filter((k) => /^-?\d+,-?\d+$/.test(k)).map((k) => k.split(',').map(Number));
  for (const r of [1, 2, 3]) {
    const worst = { textures: [0], materials: [0], classes: [0], MiB: [0], bucketsBySize: [0], solidDraws: [0] };
    for (const [x, y] of grid) { const m = measure(window(x, y, r)); for (const k in worst) if (m[k] > worst[k][0]) worst[k] = [m[k], `${x},${y}`]; }
    result[`worst exterior ${2 * r + 1}x${2 * r + 1}`] = worst; console.log(`\nworst exterior window ${2 * r + 1}x${2 * r + 1}:`, JSON.stringify(worst));
  }
  const inn = { textures: [0], materials: [0], classes: [0], MiB: [0], bucketsBySize: [0], solidDraws: [0] };
  for (const [k, l] of cells) if (!/^-?\d+,-?\d+$/.test(k)) { const m = measure(l); for (const f in inn) if (m[f] > inn[f][0]) inn[f] = [m[f], k]; }
  result['worst interior'] = inn; console.log('\nworst interior:', JSON.stringify(inn));
  const out = arg('--json'); if (out) writeFileSync(out, JSON.stringify(result, null, 1));
  bsa.close();
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

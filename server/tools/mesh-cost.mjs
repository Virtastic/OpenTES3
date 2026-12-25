// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Stays GPL-3.0-or-later, unlike the AGPL rest of server/: it carries code or tables ported from OpenMW (see NOTICE).
// OT3-214: rank the vanilla meshes by what they cost the web build, to pick the hand-fix list.
//
//   node tools/mesh-cost.mjs --data-dir <Data Files> [--out ../docs/MESH-HANDFIX.md] [--json f] [--top 100]
//                            [--alpha-fixes ../openmw/files/data/meshfixes/meshfixes.yaml]
//                            [--hand-fixes ../openmw/files/data/meshfixes/meshfixes.yaml]
//                            [--texture-fixes ../openmw/files/data/meshfixes/meshfixes.yaml]
//                            [--mop-fixes ../openmw/files/data/meshfixes/meshfixes.yaml]
//
// Read-only. It reads the three retail BSAs (directory, then each .nif and each texture's header)
// and the three masters (records with a model, plus every CELL reference), and writes a ranked
// table of mesh names and numbers. No mesh, texture or record data is written anywhere.
//
// What a mesh costs here, per drawn copy (the loader's rules, components/nifosg/nifloader.cpp):
//   - draws: the draw calls left after SceneUtil::Optimizer's MERGE_GEOMETRY: static shapes that
//     share one effective state (texturing, alpha, material, vertex colour, z-buffer, specular,
//     wireframe, stencil properties, inherited down the tree) merge into one; a skinned,
//     particle or controlled shape (or one under a controlled node) stays its own draw;
//   - tris: triangles actually drawn (degenerate ones are dropped by the OT3-210 cleanup pass, so
//     they are counted apart); shapes under the RootCollisionNode, under a hidden node without a
//     NiVisController, or named shadow / tri shadow / tri editormarker are not drawn;
//   - blended tris: triangles drawn with alpha blending (sorted, never batched, overdraw);
//   - texture MB: GPU bytes of the textures it binds (DXT as stored, anything else as RGBA8),
//     with mipmaps, split evenly between the meshes that use the same file.
// The score (one unit is about one extra draw call on WebGL2):
//   score = draws + tris/1000 + blendedTris/1000 + textureMB + wastedVerts/1000 + hiddenTris/1000
// where wastedVerts are exact duplicate vertices (same position, normal, UVs and colour) and
// hiddenTris the triangles of shapes loaded but never seen (zero scale). World cost of a placed
// model = (draws + tris/1000 + blendedTris/1000) x placements + textureMB.
//
// OT3-964: --alpha-fixes rewrites the generated block of the mesh fix list: one `alpha: test`
// entry per top-list mesh with an "alpha test instead" row (blended shapes on binary alpha), keyed
// by the retail file's content hash, less the meshes the list's `alpha-exclude:` lines name. It
// writes mesh paths, shape names and hashes, nothing else.
//
// OT3-1075: --texture-fixes rewrites the texture-remap block: every vanilla NIF that names a texture
// no BSA holds gets a `texture: {from, to}` entry per name, from TEXTURE_REMAP (a name with no
// entry there stops the tool), keyed by the retail hash.
//
// OT3-1015: --repeated lists the triangles the OT3-210 cleanup pass drops as repeats (the same
// rule as Nif::dropRepeatedTriangles, after the fix list's hand entries) over every vanilla NIF;
// --repeated-dump <file> also writes every shape it reaches for the C++ cross-check
// (wasm-build/nif-hosttest, OMW_REPEATED_TRIS_DUMP). That file holds retail vertex data: keep it
// out of the repo and delete it after.
//
// OT3-1131: --merge-survey prints the faithful optimizer model (tools/mop-merge.mjs: per osg group,
// as SceneUtil::Optimizer merges) of every placed world model, before and after the cleanup pass's
// node collapse, without and with the texture atlas, and the cells whose draws drop the most.
// --broken-survey runs tools/mop-broken.mjs: broken vanilla meshes by class (slivers, inverted or bad
// normals, hairline seams, alpha flags on opaque textures, missing textures), found and repaired.
// --tree-collision runs tools/mop-trees.mjs: every placed tree's collision against its trunk, outliers.
// --foliage-survey runs tools/mop-foliage.mjs: the flora leaf clumps the foliage normals reach.

import { closeSync, openSync, readFileSync, readSync, writeFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRecords, sub, zstr } from './esm-reader.mjs';

// ---------------------------------------------------------------------------------------- BSA

/** Parse a TES3 BSA (0x100) directory from its first 12 + hashOffset + 8*count bytes. */
export function parseBsaDirectory(head) {
  if (head.length < 12 || head.readUInt32LE(0) !== 0x100) throw new Error('not a TES3 BSA');
  const hashOffset = head.readUInt32LE(4), count = head.readUInt32LE(8);
  const dataBase = 12 + hashOffset + 8 * count;
  if (head.length < dataBase) throw new Error('BSA directory truncated');
  const nameBlock = head.subarray(12 + 12 * count, 12 + hashOffset);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    const size = head.readUInt32LE(12 + 8 * i), off = head.readUInt32LE(16 + 8 * i);
    const no = head.readUInt32LE(12 + 8 * count + 4 * i);
    const end = nameBlock.indexOf(0, no);
    const name = nameBlock.toString('latin1', no, end < 0 ? nameBlock.length : end).toLowerCase().replace(/\//g, '\\');
    files.set(name, { off: dataBase + off, size });
  }
  return { dataBase, files };
}

/** Open archives in load order; later archives win a name, as in the engine's VFS. */
export function openArchives(paths) {
  const files = new Map();
  const fds = [];
  for (const p of paths) {
    const fd = openSync(p, 'r'); fds.push(fd);
    const h = Buffer.alloc(12); readSync(fd, h, 0, 12, 0);
    if (h.readUInt32LE(0) !== 0x100) throw new Error(`${p}: not a TES3 BSA`);
    const len = 12 + h.readUInt32LE(4) + 8 * h.readUInt32LE(8);
    const head = Buffer.alloc(len); readSync(fd, head, 0, len, 0);
    for (const [n, e] of parseBsaDirectory(head).files) files.set(n, { fd, archive: basename(p), ...e });
  }
  const read = (name, max) => {
    const e = files.get(name); if (!e) return undefined;
    const n = max ? Math.min(max, e.size) : e.size;
    const b = Buffer.alloc(n); readSync(e.fd, b, 0, n, e.off); return b;
  };
  return { files, read, close: () => fds.forEach((fd) => closeSync(fd)) };
}

// --------------------------------------------------------------------------- content hash

const M64 = (1n << 64n) - 1n;
const rotl64 = (x, r) => ((x << BigInt(r)) | (x >> BigInt(64 - r))) & M64;
const fmix64 = (k) => {
  k ^= k >> 33n; k = (k * 0xff51afd7ed558ccdn) & M64;
  k ^= k >> 33n; k = (k * 0xc4ceb9fe1a85ec53n) & M64;
  return k ^ (k >> 33n);
};

/** MurmurHash3_x64_128 (openmw/extern/smhasher) of `buf` with the two-word `seed`; returns [h1, h2]. */
export function murmur3x64(buf, seed = [0n, 0n]) {
  const c1 = 0x87c37b91114253d5n, c2 = 0x4cf5ad432745937fn;
  let [h1, h2] = seed;
  const len = buf.length, nblocks = Math.floor(len / 16);
  for (let i = 0; i < nblocks; i++) {
    let k1 = buf.readBigUInt64LE(16 * i), k2 = buf.readBigUInt64LE(16 * i + 8);
    k1 = (k1 * c1) & M64; k1 = rotl64(k1, 31); k1 = (k1 * c2) & M64; h1 ^= k1;
    h1 = rotl64(h1, 27); h1 = (h1 + h2) & M64; h1 = (h1 * 5n + 0x52dce729n) & M64;
    k2 = (k2 * c2) & M64; k2 = rotl64(k2, 33); k2 = (k2 * c1) & M64; h2 ^= k2;
    h2 = rotl64(h2, 31); h2 = (h2 + h1) & M64; h2 = (h2 * 5n + 0x38495ab5n) & M64;
  }
  const tail = 16 * nblocks, rest = len & 15;
  let k1 = 0n, k2 = 0n;
  for (let i = rest - 1; i >= 8; i--) k2 ^= BigInt(buf[tail + i]) << BigInt(8 * (i - 8));
  if (rest > 8) { k2 = (k2 * c2) & M64; k2 = rotl64(k2, 33); k2 = (k2 * c1) & M64; h2 ^= k2; }
  for (let i = Math.min(rest, 8) - 1; i >= 0; i--) k1 ^= BigInt(buf[tail + i]) << BigInt(8 * i);
  if (rest > 0) { k1 = (k1 * c1) & M64; k1 = rotl64(k1, 31); k1 = (k1 * c2) & M64; h1 ^= k1; }
  h1 ^= BigInt(len); h2 ^= BigInt(len);
  h1 = (h1 + h2) & M64; h2 = (h2 + h1) & M64;
  h1 = fmix64(h1); h2 = fmix64(h2);
  h1 = (h1 + h2) & M64; h2 = (h2 + h1) & M64;
  return [h1, h2];
}

/**
 * NIFFile::mHash as the mesh fix list writes it (Nif::hashToHex): Files::getHash chains
 * MurmurHash3_x64_128 over 4096-byte blocks, each seeded with the hash so far, and the two
 * words are stored little-endian, then printed as lowercase hex.
 */
export function nifHashHex(buf) {
  let h = [0n, 0n];
  for (let o = 0; o < buf.length; o += 4096) h = murmur3x64(buf.subarray(o, Math.min(o + 4096, buf.length)), h);
  const out = Buffer.alloc(16); out.writeBigUInt64LE(h[0], 0); out.writeBigUInt64LE(h[1], 8);
  return out.toString('hex');
}

// ---------------------------------------------------------------------------------------- NIF

class Stop extends Error {}

class R {
  constructor(b) { this.b = b; this.p = 0; }
  need(n) { if (this.p + n > this.b.length) throw new RangeError('past end of file'); }
  u8() { this.need(1); return this.b[this.p++]; }
  u16() { this.need(2); const v = this.b.readUInt16LE(this.p); this.p += 2; return v; }
  u32() { this.need(4); const v = this.b.readUInt32LE(this.p); this.p += 4; return v; }
  i32() { this.need(4); const v = this.b.readInt32LE(this.p); this.p += 4; return v; }
  f32() { this.need(4); const v = this.b.readFloatLE(this.p); this.p += 4; return v; }
  skip(n) { this.need(n); this.p += n; }
  floats(n) { this.need(4 * n); const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = this.b.readFloatLE(this.p + 4 * i); this.p += 4 * n; return a; }
  shorts(n) { this.need(2 * n); const a = new Uint16Array(n); for (let i = 0; i < n; i++) a[i] = this.b.readUInt16LE(this.p + 2 * i); this.p += 2 * n; return a; }
  refs() { const n = this.u32(); this.need(4 * n); const a = []; for (let i = 0; i < n; i++) a.push(this.i32()); return a; }
  str() { const n = this.u32(); if (n > 4096) throw new RangeError('string length'); this.need(n); const s = this.b.toString('latin1', this.p, this.p + n); this.p += n; return s; }
}

const HEADER = 'NetImmerse File Format, Version 4.0.0.2';
const NODES = new Set(['NiNode', 'NiBillboardNode', 'RootCollisionNode', 'AvoidNode', 'NiBSAnimationNode', 'NiBSParticleNode']);
const SIMPLE_PROPS = { NiZBufferProperty: 0, NiSpecularProperty: 0, NiWireframeProperty: 0, NiDitherProperty: 0, NiShadeProperty: 0, NiVertexColorProperty: 8, NiStencilProperty: 29, NiFogProperty: 16 };
const PARTICLE_MODS = new Set(['NiParticleGrowFade', 'NiParticleColorModifier', 'NiGravity', 'NiParticleBomb', 'NiPlanarCollider', 'NiSphericalCollider', 'NiParticleRotation']);

/**
 * Parse a Morrowind-era NIF (4.0.0.2) into its block list and roots. Never throws: a block type
 * the walk does not know ends it (`stoppedAt`), a short or malformed file sets `error`; what was
 * read before stays usable.
 */
export function parseNif(buf) {
  const out = { blocks: [], roots: [], stoppedAt: null, error: null };
  const nl = buf.indexOf(0x0a);
  if (nl < 0 || buf.toString('latin1', 0, nl) !== HEADER) { out.error = 'not a 4.0.0.2 NIF'; return out; }
  const r = new R(buf); r.p = nl + 1;
  let last = '(header)';
  try {
    r.u32();
    const n = r.u32();
    const keys = (comp, rot) => {
      // nifkey.hpp: linear(1)/constant(5) = time+value, quadratic(2) = +2 tangents, TCB(3) = +3 floats, XYZ(4) rotations
      const count = r.u32(); if (!count) return;
      const t = r.u32();
      if (t === 4 && rot) { r.u32(); for (let i = 0; i < 3; i++) keys(1); return; }
      if (![1, 2, 3, 5].includes(t)) throw new Stop(`key type ${t}`);
      r.skip(count * (4 + 4 * comp + (t === 2 ? 8 * comp : t === 3 ? 12 : 0)));
    };
    const objnet = (o) => { o.name = r.str(); o.extra = r.i32(); o.ctrl = r.i32(); return o; };
    const avobject = (o) => {
      objnet(o);
      o.flags = r.u16(); o.trans = r.floats(3); o.rot = r.floats(9); o.scale = r.f32(); r.skip(12);
      o.props = r.refs();
      if (r.u32()) { const t = r.u32(); if (t === 0) r.skip(16); else if (t === 1) r.skip(60); else throw new Stop(`bound ${t}`); }
      return o;
    };
    const timectrl = (o) => { o.next = r.i32(); o.flags = r.u16(); r.skip(16); o.target = r.i32(); return o; };
    const geomData = (o) => {
      const nv = r.u16(); o.nv = nv;
      o.verts = r.u32() ? r.floats(3 * nv) : null;
      o.normals = r.u32() ? r.floats(3 * nv) : null;
      r.skip(16);
      o.colors = r.u32() ? r.floats(4 * nv) : null;
      const nuv = r.u16();
      o.uvSets = r.u32() ? nuv : 0;
      o.uvs = o.uvSets ? r.floats(2 * nv * o.uvSets) : null;
      return o;
    };
    for (let bi = 0; bi < n; bi++) {
      const type = r.str();
      last = type;
      const b = { type };
      if (NODES.has(type)) {
        b.kind = 'node'; avobject(b); b.children = r.refs(); b.effects = r.refs();
      } else if (type === 'NiTriShape' || type === 'NiTriStrips' || type === 'NiAutoNormalParticles' || type === 'NiRotatingParticles') {
        b.kind = 'shape'; b.particles = type.endsWith('Particles'); avobject(b); b.data = r.i32(); b.skin = r.i32();
      } else if (type === 'NiTriShapeData') {
        b.kind = 'tridata'; geomData(b);
        b.numTris = r.u16(); const ni = r.u32(); b.tris = r.shorts(ni); b.strips = false;
        const groups = r.u16(); for (let i = 0; i < groups; i++) r.skip(2 * r.u16());
      } else if (type === 'NiTriStripsData') {
        b.kind = 'tridata'; geomData(b);
        b.numTris = r.u16(); const ns = r.u16(); const lens = r.shorts(ns);
        b.stripList = []; for (const l of lens) b.stripList.push(r.shorts(l)); b.strips = true;
      } else if (type === 'NiAutoNormalParticlesData' || type === 'NiRotatingParticlesData') {
        b.kind = 'pdata'; geomData(b); b.numParticles = r.u16(); r.skip(4); r.u16();
        if (r.u32()) r.skip(4 * b.nv);
        if (type === 'NiRotatingParticlesData' && r.u32()) r.skip(16 * b.nv);
      } else if (type === 'NiTexturingProperty') {
        b.kind = 'prop'; objnet(b); b.flags = r.u16(); b.applyMode = r.u32();
        const count = r.u32(); b.slots = [];
        for (let i = 0; i < count; i++) {
          if (!r.u32()) continue;
          const src = r.i32(), clamp = r.u32(); r.u32(); const uvSet = r.u32(); r.skip(4 + 2);
          if (i === 5) r.skip(8 + 16); // bump map: luma scale+offset, 2x2 matrix
          b.slots.push({ slot: i, src, uvSet, clamp });
        }
      } else if (type === 'NiSourceTexture') {
        b.kind = 'srctex'; objnet(b); b.external = !!r.u8();
        if (b.external) b.file = r.str(); else { r.u8(); b.pixel = r.i32(); }
        r.skip(12 + 1);
      } else if (type === 'NiPixelData') {
        b.kind = 'pixel'; b.format = r.u32(); r.skip(16); b.bpp = r.u32(); r.skip(8); r.i32();
        const mips = r.u32(); r.u32(); b.mips = [];
        for (let i = 0; i < mips; i++) b.mips.push([r.u32(), r.u32(), r.u32()]);
        b.bytes = r.u32(); r.skip(b.bytes);
      } else if (type === 'NiPalette') {
        r.u8(); r.skip(4 * r.u32());
      } else if (type === 'NiAlphaProperty') {
        b.kind = 'prop'; objnet(b); const at0 = r.p; b.flags = r.u16(); b.threshold = r.u8(); b.sig = buf.toString('hex', at0, r.p);
      } else if (type === 'NiMaterialProperty') {
        b.kind = 'prop'; objnet(b); const at0 = r.p; b.flags = r.u16(); r.skip(4 * 13); b.alpha = r.f32(); b.sig = buf.toString('hex', at0, r.p);
      } else if (type in SIMPLE_PROPS) {
        b.kind = 'prop'; objnet(b); const at0 = r.p; b.flags = r.u16(); r.skip(SIMPLE_PROPS[type]); b.sig = buf.toString('hex', at0, r.p);
      } else if (type === 'NiStringExtraData') {
        b.next = r.i32(); r.u32(); b.kind = 'extra'; b.string = r.str();
      } else if (type === 'NiTextKeyExtraData') {
        b.next = r.i32(); r.u32(); const k = r.u32(); for (let i = 0; i < k; i++) { r.f32(); r.str(); }
      } else if (type === 'NiVertWeightsExtraData') {
        r.i32(); r.u32(); r.skip(4 * r.u16());
      } else if (type === 'NiSequenceStreamHelper') {
        objnet(b);
      } else if (type === 'NiKeyframeController' || type === 'NiVisController' || type === 'NiAlphaController'
        || type === 'NiRollController' || type === 'NiMaterialColorController' || type === 'NiLightColorController') {
        b.kind = 'ctrl'; timectrl(b); r.i32();
      } else if (type === 'NiGeomMorpherController') {
        b.kind = 'ctrl'; timectrl(b); r.i32(); r.u8();
      } else if (type === 'NiUVController') {
        b.kind = 'ctrl'; timectrl(b); b.uvSet = r.u16(); b.data = r.i32();
      } else if (type === 'NiLookAtController') {
        b.kind = 'ctrl'; timectrl(b); r.i32();
      } else if (type === 'NiPathController') {
        b.kind = 'ctrl'; timectrl(b); r.i32(); r.f32(); r.f32(); r.u16(); r.i32(); r.i32();
      } else if (type === 'NiFlipController') {
        b.kind = 'ctrl'; timectrl(b); r.u32(); r.f32(); r.f32(); r.refs();
      } else if (type === 'NiParticleSystemController' || type === 'NiBSPArrayController') {
        b.kind = 'ctrl'; timectrl(b);
        r.skip(6 * 4 + 12 + 16 + 3 * 4); r.u8(); r.skip(3 * 4); r.u16(); r.skip(12); r.i32();
        r.u16(); r.f32(); r.u16(); r.f32(); r.f32();
        const np = r.u16(); r.u16(); r.skip(40 * np); r.i32();
        r.i32(); r.i32(); r.u8();
      } else if (PARTICLE_MODS.has(type)) {
        r.i32(); r.i32();
        if (type === 'NiParticleGrowFade') r.skip(8);
        else if (type === 'NiParticleColorModifier') r.i32();
        else if (type === 'NiGravity') r.skip(4 + 4 + 4 + 12 + 12);
        else if (type === 'NiParticleBomb') r.skip(16 + 8 + 24);
        else if (type === 'NiPlanarCollider') r.skip(4 + 8 + 12 + 12 + 12 + 12 + 4);
        else if (type === 'NiSphericalCollider') r.skip(4 + 4 + 12);
        else if (type === 'NiParticleRotation') r.skip(1 + 12 + 4);
      } else if (type === 'NiKeyframeData') {
        keys(4, true); keys(3); keys(1);
      } else if (type === 'NiMorphData') {
        const nm = r.u32(), nvm = r.u32(); r.u8();
        for (let i = 0; i < nm; i++) {
          const c = r.u32(), t = r.u32();
          if (c && ![1, 2, 3, 5].includes(t)) throw new Stop(`morph key ${t}`);
          r.skip(c * (8 + (t === 2 ? 8 : t === 3 ? 12 : 0))); r.skip(12 * nvm);
        }
      } else if (type === 'NiUVData') {
        for (let i = 0; i < 4; i++) keys(1);
      } else if (type === 'NiFloatData') keys(1);
      else if (type === 'NiColorData') keys(4);
      else if (type === 'NiPosData') keys(3);
      else if (type === 'NiVisData') r.skip(5 * r.u32());
      else if (type === 'NiSkinInstance') {
        b.kind = 'skin'; r.i32(); r.i32(); b.bones = r.refs();
      } else if (type === 'NiSkinData') {
        r.skip(52); const nb = r.u32(); r.i32();
        for (let i = 0; i < nb; i++) { r.skip(52 + 16); r.skip(6 * r.u16()); }
      } else if (type === 'NiAmbientLight' || type === 'NiDirectionalLight' || type === 'NiPointLight' || type === 'NiSpotLight') {
        b.kind = 'effect'; avobject(b); r.skip(4 * r.u32()); r.skip(4 + 36);
        if (type === 'NiPointLight' || type === 'NiSpotLight') r.skip(12);
        if (type === 'NiSpotLight') r.skip(8);
      } else if (type === 'NiTextureEffect') {
        b.kind = 'effect'; avobject(b); r.skip(4 * r.u32());
        r.skip(36 + 12 + 4 + 4); b.textureType = r.u32(); b.coordGen = r.u32(); b.texture = r.i32(); r.u8(); r.skip(16 + 4 + 2); // clip plane flag (u8), plane, PS2 shorts, unknown
      } else if (type === 'NiCamera') {
        avobject(b); r.skip(6 * 4 + 5 * 4); r.i32(); r.skip(4);
      } else {
        throw new Stop(type);
      }
      out.blocks.push(b);
    }
    const nr = r.u32();
    for (let i = 0; i < nr; i++) out.roots.push(r.i32());
    if (r.p !== buf.length) out.error = `${buf.length - r.p} trailing bytes`;
  } catch (e) {
    if (e instanceof Stop) out.stoppedAt = e.message;
    else out.error = `${e.message} (in or after ${last})`;
  }
  return out;
}

// --------------------------------------------------------------------------------- textures

/** GPU-side facts of a texture file from its header: { w, h, format, alpha, gpuBytes }. */
export function textureInfo(head, name) {
  const withMips = (bytes) => Math.round((bytes * 4) / 3);
  if (head.length >= 128 && head.toString('latin1', 0, 4) === 'DDS ') {
    const h = head.readUInt32LE(12), w = head.readUInt32LE(16), pfFlags = head.readUInt32LE(80);
    const four = head.toString('latin1', 84, 88), bits = head.readUInt32LE(88), aMask = head.readUInt32LE(104);
    if (pfFlags & 4) {
      const bpp = four === 'DXT1' ? 0.5 : 1;
      return { w, h, format: four, alpha: four === 'DXT1' ? !!(pfFlags & 1) : true, maybeAlpha: four === 'DXT1', gpuBytes: withMips(w * h * bpp) };
    }
    return { w, h, format: `RGB${bits}`, alpha: !!(pfFlags & 1) && aMask !== 0, gpuBytes: withMips(w * h * 4) };
  }
  if (/\.tga$/i.test(name) && head.length >= 18) {
    const w = head.readUInt16LE(12), h = head.readUInt16LE(14), bpp = head[16];
    return { w, h, format: `TGA${bpp}`, alpha: bpp === 32, gpuBytes: withMips(w * h * 4) };
  }
  if (head.length >= 30 && head.toString('latin1', 0, 2) === 'BM') {
    const w = head.readInt32LE(18), h = Math.abs(head.readInt32LE(22)), bpp = head.readUInt16LE(28);
    return { w, h, format: `BMP${bpp}`, alpha: bpp === 32, gpuBytes: withMips(w * h * 4) };
  }
  return null;
}

/**
 * Share of the top mip's texels whose alpha is partial (between 10% and 90%) in a DXT3/DXT5
 * texture, or undefined when the data is short. 0 means binary alpha: an alpha test at 50%
 * draws the same pixels as blending.
 */
export function partialAlpha(buf, info) {
  if (!info || (info.format !== 'DXT3' && info.format !== 'DXT5')) return undefined;
  const bw = Math.max(1, Math.ceil(info.w / 4)), bh = Math.max(1, Math.ceil(info.h / 4));
  if (buf.length < 128 + bw * bh * 16) return undefined;
  let partial = 0;
  const lv = new Array(8);
  for (let b = 0; b < bw * bh; b++) {
    const o = 128 + 16 * b;
    if (info.format === 'DXT3') {
      for (let i = 0; i < 8; i++) { const v = buf[o + i]; for (const a of [v & 15, v >> 4]) if (a >= 2 && a <= 13) partial++; }
    } else {
      const a0 = buf[o], a1 = buf[o + 1];
      lv[0] = a0; lv[1] = a1;
      if (a0 > a1) for (let i = 1; i < 7; i++) lv[i + 1] = ((7 - i) * a0 + i * a1) / 7;
      else { for (let i = 1; i < 5; i++) lv[i + 1] = ((5 - i) * a0 + i * a1) / 5; lv[6] = 0; lv[7] = 255; }
      let bits = 0n; for (let i = 0; i < 6; i++) bits |= BigInt(buf[o + 2 + i]) << BigInt(8 * i);
      for (let t = 0; t < 16; t++) { const a = lv[Number((bits >> BigInt(3 * t)) & 7n)]; if (a > 25 && a < 230) partial++; }
    }
  }
  return partial / (bw * bh * 16);
}

/** The top mip's alpha of a DXT3/DXT5 texture, one byte a texel (row-major, w x h), or undefined. */
export function alphaMap(buf, info) {
  if (!info || (info.format !== 'DXT3' && info.format !== 'DXT5')) return undefined;
  const bw = Math.max(1, Math.ceil(info.w / 4)), bh = Math.max(1, Math.ceil(info.h / 4));
  if (buf.length < 128 + bw * bh * 16) return undefined;
  const A = new Uint8Array(info.w * info.h);
  const lv = new Array(8), vals = new Array(16);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const o = 128 + 16 * (by * bw + bx);
      if (info.format === 'DXT3') {
        for (let i = 0; i < 8; i++) { const v = buf[o + i]; vals[2 * i] = (v & 15) * 17; vals[2 * i + 1] = (v >> 4) * 17; }
      } else {
        const a0 = buf[o], a1 = buf[o + 1];
        lv[0] = a0; lv[1] = a1;
        if (a0 > a1) for (let i = 1; i < 7; i++) lv[i + 1] = ((7 - i) * a0 + i * a1) / 7;
        else { for (let i = 1; i < 5; i++) lv[i + 1] = ((5 - i) * a0 + i * a1) / 5; lv[6] = 0; lv[7] = 255; }
        let bits = 0n; for (let i = 0; i < 6; i++) bits |= BigInt(buf[o + 2 + i]) << BigInt(8 * i);
        for (let t = 0; t < 16; t++) vals[t] = Math.round(lv[Number((bits >> BigInt(3 * t)) & 7n)]);
      }
      for (let t = 0; t < 16; t++) {
        const x = bx * 4 + (t & 3), y = by * 4 + (t >> 2);
        if (x < info.w && y < info.h) A[y * info.w + x] = vals[t];
      }
    }
  }
  return A;
}

/**
 * OT3-1126: where a soft-alpha texture's soft texels are. `soft`: the share of the top mip's texels
 * whose alpha is partial (partialAlpha's rule: above 25 and under 230); `fringe`: the share of
 * those with a clear (<= 25) or solid (>= 230) texel among their eight neighbours (the texture
 * wraps), i.e. the soft one-texel rim of a card rather than a translucent area; `aboveTest`: the
 * share of the soft ones an alpha test at `threshold` keeps. A row whose soft texels are mostly
 * fringe can be alpha-tested at a low threshold without holes (the look check decides).
 * Returns { soft, fringe, aboveTest } or undefined (not DXT3/5, data short).
 */
export function alphaFringe(buf, info, threshold = 64) {
  const A = alphaMap(buf, info);
  if (!A) return undefined;
  const { w, h } = info;
  let soft = 0, fringe = 0, kept = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = A[y * w + x];
      if (a <= 25 || a >= 230) continue;
      soft++;
      if (a > threshold) kept++;
      let edge = false;
      for (let dy = -1; dy <= 1 && !edge; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const b = A[((y + dy + h) % h) * w + ((x + dx + w) % w)];
          if (b <= 25 || b >= 230) { edge = true; break; }
        }
      }
      if (edge) fringe++;
    }
  }
  return { soft: soft / (w * h), fringe: soft ? fringe / soft : 0, aboveTest: soft ? kept / soft : 0 };
}

/** Under this share of partial-alpha texels (about a one-texel soft fringe on foliage) an alpha test at 50%
 * draws nearly the same pixels as blending; with alpha-to-coverage the fringe stays soft. A visual check decides. */
export const BINARY_ALPHA = 0.1;

/** The engine's texture lookup (Misc::ResourceHelpers::correctTexturePath): textures\ prefix, .dds preferred. */
export function resolveTexture(file, has) {
  let p = file.toLowerCase().replace(/\//g, '\\').replace(/^\\+/, '');
  if (!p.startsWith('textures\\')) p = 'textures\\' + p;
  const dds = p.replace(/\.[^.\\]*$/, '') + '.dds';
  if (has(dds)) return dds;
  if (has(p)) return p;
  return null;
}

// ---------------------------------------------------------------------------------- analysis

const STATE_TYPES = new Set(['NiTexturingProperty', 'NiAlphaProperty', 'NiMaterialProperty', 'NiVertexColorProperty', 'NiZBufferProperty', 'NiSpecularProperty', 'NiWireframeProperty', 'NiStencilProperty']);

/**
 * Walk a parsed NIF the way the loader does and measure it. `tex(file)` resolves an external
 * texture to { path, info } or null (missing). Returns the per-copy numbers and findings.
 */
/** SceneManager canOptimize(): x*.nif, base_anim* and skin* models (and vfx_pattern) skip the optimizer. */
export function canOptimize(path) {
  const p = path.toLowerCase().replace(/\\/g, '/');
  const base = p.slice(p.lastIndexOf('/') + 1);
  return !(base.startsWith('x') || base.startsWith('base_anim') || base.startsWith('skin') || p.includes('vfx_pattern'));
}

/** MERGE_GEOMETRY's cap on one merged geometry (osgUtil default kept by SceneUtil::Optimizer). */
const MERGE_MAX_VERTS = 10000;

export function analyseNif(nif, tex = () => null, path = '') {
  const B = nif.blocks;
  const at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  const m = {
    shapes: 0, animated: 0, softBlend: 0, softAlpha: 0, draws: 0, tris: 0, blendedTris: 0, blendedShapes: 0, testable: 0, testableTris: 0, verts: 0, dupVerts: 0, degenerate: 0, hiddenTris: 0,
    collisionTris: 0, hasCollisionNode: false, particles: 0, skinned: 0, textures: new Map(), // path -> info
    findings: new Set(), warnings: new Set(),
    blendShapes: [], // OT3-964: every drawn sorted blended shape, { name, testable }
    shapeInfo: new Map(), // OT3-1131: shape block -> { testable, blended, dynamic, nv, layout, tris }
  };
  if (nif.error) m.warnings.add(`parse error: ${nif.error}`);
  if (nif.stoppedAt) m.warnings.add(`not walked past ${nif.stoppedAt}`);
  const dataStats = new Map(); // data block -> { tris, degenerate, dup }
  const measureData = (di) => {
    if (dataStats.has(di)) return dataStats.get(di);
    const d = at(di); let s = { tris: 0, degenerate: 0, dup: 0, nv: 0, noNormals: false, zeroNormals: 0, badFloat: false, minVertexAlpha: 1, uvSets: 0 };
    if (d && (d.kind === 'tridata' || d.kind === 'pdata')) {
      s.nv = d.nv; s.uvSets = d.uvSets;
      if (d.colors) for (let i = 3; i < d.colors.length; i += 4) s.minVertexAlpha = Math.min(s.minVertexAlpha, d.colors[i]);
      for (const a of [d.verts, d.normals, d.uvs]) if (a) for (const v of a) if (!Number.isFinite(v)) { s.badFloat = true; break; }
      if (d.kind === 'tridata') {
        s.noNormals = !d.normals;
        if (d.normals) for (let i = 0; i < d.nv; i++) { const x = d.normals[3 * i], y = d.normals[3 * i + 1], z = d.normals[3 * i + 2]; if (x * x + y * y + z * z < 0.01) s.zeroNormals++; }
        const samePos = (a, b) => d.verts && d.verts[3 * a] === d.verts[3 * b] && d.verts[3 * a + 1] === d.verts[3 * b + 1] && d.verts[3 * a + 2] === d.verts[3 * b + 2];
        const tri = (a, b, c) => { // OT3-210 cleanup's rule: repeated index, out of range, or two corners at one position
          if (a === b || b === c || a === c || a >= d.nv || b >= d.nv || c >= d.nv || samePos(a, b) || samePos(b, c) || samePos(a, c)) s.degenerate++; else s.tris++;
        };
        if (d.strips) for (const st of d.stripList) for (let i = 2; i < st.length; i++) {
          const a = st[i - 2], b = st[i - 1], c = st[i];
          if (a === b || b === c || a === c) continue; // strip stitching, not drawn
          tri(a, b, c);
        }
        else for (let i = 0; i + 2 < d.tris.length; i += 3) tri(d.tris[i], d.tris[i + 1], d.tris[i + 2]);
        const seen = new Set();
        for (let i = 0; i < d.nv; i++) {
          const parts = [];
          for (const [arr, w] of [[d.verts, 3], [d.normals, 3], [d.colors, 4]]) if (arr) for (let k = 0; k < w; k++) parts.push(arr[w * i + k]);
          if (d.uvs) for (let u = 0; u < d.uvSets; u++) parts.push(d.uvs[2 * (u * d.nv + i)], d.uvs[2 * (u * d.nv + i) + 1]);
          const key = parts.join(',');
          if (seen.has(key)) s.dup++; else seen.add(key);
        }
      } else s.tris = d.nv; // particles: a quad (two tris) each, counted as one here; they are few
    }
    dataStats.set(di, s);
    return s;
  };
  // Root-level flags, as the loader reads them on the root node's extra data list.
  const extraStrings = (o) => { const out = []; for (let e = at(o.extra), g = 0; e && g < 64; e = at(e.next ?? -1), g++) if (e.kind === 'extra') out.push(e.string); return out; };
  const roots = nif.roots.map(at).filter(Boolean);
  const markers = roots.some((r) => extraStrings(r).includes('MRK'));
  const findCollision = (o, depth = 0) => {
    if (!o || depth > 64 || o.kind !== 'node') return undefined;
    if (o.type === 'RootCollisionNode') return o;
    for (const c of o.children) { const f = findCollision(at(c), depth + 1); if (f) return f; }
    return undefined;
  };
  const collisionNode = roots.map((r) => findCollision(r)).find(Boolean);
  m.hasCollisionNode = !!collisionNode;
  const visCtrl = (o) => { for (let c = at(o.ctrl), g = 0; c && g < 32; c = at(c.next), g++) if (c.type === 'NiVisController') return true; return false; };
  const merge = canOptimize(path);
  const groups = new Map(); // effective state + vertex layout -> vertices, for the static shapes that merge
  const srcSig = (i) => { const t = at(i); return !t ? 'none' : t.external ? `f:${(t.file ?? '').toLowerCase()}` : `e:${i}`; };
  const propSig = (type, i) => {
    const pb = at(i); if (!pb) return '';
    if (type !== 'NiTexturingProperty') return `${type}=${pb.sig}`;
    return `${type}=${pb.flags}/` + pb.slots.map((sl) => `${sl.slot}:${srcSig(sl.src)}:${sl.uvSet}:${sl.clamp}`).join(',');
  };
  const texUsed = new Set();
  const visited = new Set();
  const walk = (o, ctx) => {
    if (!o || visited.has(o) || ctx.depth > 64) return; visited.add(o);
    const props = new Map(ctx.props);
    for (const p of o.props ?? []) { const pb = at(p); if (pb && STATE_TYPES.has(pb.type)) props.set(pb.type, p); }
    const c = { props, depth: ctx.depth + 1, skip: ctx.skip, inCollision: ctx.inCollision || o === collisionNode,
      animated: ctx.animated || o.ctrl >= 0, zeroScale: ctx.zeroScale || o.scale === 0 };
    if (o === collisionNode) c.skip = true;
    if (o.flags & 1 && !visCtrl(o)) c.skip = true;
    if (o.kind === 'node') { for (const ch of o.children) walk(at(ch), c); return; }
    if (o.kind !== 'shape') return;
    const s = measureData(o.data);
    const name = (o.name ?? '').toLowerCase();
    if (!o.particles && (c.inCollision || !collisionNode)) m.collisionTris += s.tris;
    if (c.skip || name.startsWith('shadow') || name.startsWith('tri shadow') || (markers && name.startsWith('tri editormarker'))) return;
    if (c.zeroScale) { m.hiddenTris += s.tris; m.findings.add('zero-scale node hides loaded geometry'); return; }
    m.shapes++; m.tris += s.tris; m.degenerate += s.degenerate; m.verts += s.nv; m.dupVerts += s.dup;
    if (s.noNormals) m.findings.add('shape without normals');
    if (s.zeroNormals) m.findings.add('zero-length normals');
    if (s.badFloat) m.findings.add('NaN/inf in vertex data');
    const dynamic = o.particles || o.skin >= 0 || c.animated;
    if (o.particles) m.particles++;
    if (o.skin >= 0) m.skinned++;
    else if (!o.particles && c.animated) m.animated++;
    const apf = at(props.get('NiAlphaProperty'))?.flags ?? 0;
    const blended = !!(apf & 1) && !(apf & 0x2000); // NoSorter keeps it out of the transparent bin
    let testable = false;
    // texturing
    const tp = at(props.get('NiTexturingProperty'));
    let baseInfo = null, baseMissing = false;
    for (const sl of tp?.slots ?? []) {
      const src = at(sl.src);
      if (sl.slot === 0 && (!src || (src.external && !src.file)) && tp.ctrl < 0) m.warnings.add('base texture slot in use but empty (loader warning)');
      if (sl.uvSet >= Math.max(1, s.uvSets) && !o.particles) m.warnings.add('texture uses an out-of-bounds UV set (loader warning)');
      if (!src) continue;
      if (src.external) {
        const t = tex(src.file);
        if (!t) { m.warnings.add(`missing texture ${src.file}`); if (sl.slot === 0) baseMissing = true; continue; }
        if (!texUsed.has(t.path)) { texUsed.add(t.path); m.textures.set(t.path, t.info); }
        if (sl.slot === 0) baseInfo = t.info;
      } else {
        const px = at(src.pixel);
        if (px && px.kind === 'pixel' && px.mips.length) {
          const k = `(embedded #${src.pixel})`;
          if (!texUsed.has(k)) { texUsed.add(k); m.textures.set(k, { w: px.mips[0][0], h: px.mips[0][1], format: 'embedded', alpha: true, gpuBytes: Math.round(px.mips[0][0] * px.mips[0][1] * 4 * 4 / 3) }); }
          m.findings.add('embedded (internal) texture');
        }
      }
    }
    // alpha
    const ap = at(props.get('NiAlphaProperty'));
    if (ap) {
      const src = (ap.flags >> 1) & 15, dst = (ap.flags >> 5) & 15;
      if ((ap.flags & 1) && (src > 10 || dst > 10)) m.warnings.add('unexpected blend mode (loader warning)');
      if (ap.flags & 1) {
        m.blendedTris += s.tris; m.blendedShapes++;
        const mat = at(props.get('NiMaterialProperty'));
        const alphaAnimated = ap.ctrl >= 0 || (mat && mat.ctrl >= 0);
        // Binary alpha (DXT1) with no material, vertex or animated alpha: an alpha test draws the
        // same pixels, without sorting, and lets the shape merge (what MOP does to flora by hand).
        const binary = baseInfo && (baseInfo.format === 'DXT1' || (baseInfo.partial !== undefined && baseInfo.partial < BINARY_ALPHA));
        if (blended && binary && !alphaAnimated && !(mat && mat.alpha < 1) && s.minVertexAlpha >= 1 && !dynamic) { testable = true; m.testable++; m.testableTris += s.tris; }
        else if (blended && !dynamic) {
          m.softBlend++;
          if (baseInfo?.partial !== undefined) m.softAlpha = Math.max(m.softAlpha, baseInfo.partial);
        }
        if (blended) m.blendShapes.push({ name: o.name ?? '', testable }); // OT3-964
        const meaningful = alphaAnimated || (mat && mat.alpha < 1) || s.minVertexAlpha < 1 || !baseInfo || baseInfo.alpha || baseInfo.maybeAlpha;
        if (!meaningful && !baseMissing && s.tris >= 100) m.findings.add(`alpha blending on an opaque ${baseInfo.format} texture (${s.tris} tris)`);
      }
    }
    // The optimizer shares state sets of equal content, then merges static geometry with one
    // state and one vertex layout (up to MERGE_MAX_VERTS); a transparent-bin (sorted, blended)
    // geometry is never merged. `tested` and `atlas` are the same count after the two fixes:
    // blending turned into an alpha test where it is binary, and one texture per mesh (OT3-211).
    const d = at(o.data);
    const layout = `#${!!d?.normals}${!!d?.colors}${d?.uvSets ?? 0}`;
    const sigs = [...props.entries()].sort();
    const keyOf = (skipTex, test) => sigs.map(([t, i]) => (t === 'NiTexturingProperty' && skipTex ? 'tex' : t === 'NiAlphaProperty' && test ? 'test' : propSig(t, i))).join('|') + layout;
    const add = (map, key) => map.set(key, (map.get(key) ?? 0) + Math.max(1, s.nv));
    // OT3-1131: what the faithful optimizer model (tools/mop-merge.mjs) needs of each drawn shape.
    m.shapeInfo.set(o, { testable, blended, dynamic, nv: s.nv, layout, tris: s.tris });
    if (dynamic || !merge) { m.draws++; fixed.tested++; fixed.atlas++; return; }
    if (blended && !testable) { m.draws++; fixed.tested++; fixed.atlas++; return; }
    if (blended) m.draws++; else add(groups, keyOf(false, false));
    add(fixed.testedGroups, keyOf(false, testable));
    add(fixed.atlasGroups, keyOf(true, testable));
  };
  const fixed = { tested: 0, atlas: 0, testedGroups: new Map(), atlasGroups: new Map() };
  for (const r of roots) walk(r, { props: new Map(), depth: 0, skip: false, inCollision: false, animated: false, zeroScale: false });
  m.mergeGroups = groups.size;
  const merged = (map) => [...map.values()].reduce((a, v) => a + Math.ceil(v / MERGE_MAX_VERTS), 0);
  m.draws += merged(groups);
  m.drawsTested = fixed.tested + merged(fixed.testedGroups);
  m.drawsAtlas = fixed.atlas + merged(fixed.atlasGroups);
  if (m.softBlend >= 4) m.findings.add(`${m.softBlend} sorted blended shapes${m.softAlpha ? ` (texture alpha ${Math.round(m.softAlpha * 100)}% soft)` : ''}: alpha test only after a visual check`);
  if (m.testable) m.findings.add(`${m.testable} sorted blended shape${m.testable > 1 ? 's' : ''} on binary alpha (${m.testableTris} tris): alpha test instead`);
  if (m.degenerate) m.findings.add(`${m.degenerate} degenerate tris (dropped by the OT3-210 cleanup)`);
  if (m.dupVerts > 50 && m.dupVerts > m.verts / 10) m.findings.add(`${m.dupVerts}/${m.verts} duplicate vertices`);
  return m;
}

const fmt = (n, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toString();

/**
 * OT3-964: the alpha fix for an analysed mesh, or null. `all` when every drawn sorted blended
 * shape is on binary alpha (the engine then tests every sorted blended shape); otherwise the
 * names of the testable shapes (the engine matches a name case-insensitively, every shape of that
 * name), leaving out a name a soft or animated blended shape also has.
 */
export function alphaFixPlan(m) {
  if (!m.testable) return null;
  if (m.blendShapes.every((b) => b.testable)) return { all: true, shapes: [] };
  const soft = new Set(m.blendShapes.filter((b) => !b.testable).map((b) => b.name.toLowerCase()));
  const names = new Map();
  for (const b of m.blendShapes) if (b.testable && !soft.has(b.name.toLowerCase()) && !names.has(b.name.toLowerCase())) names.set(b.name.toLowerCase(), b.name);
  return names.size ? { all: false, shapes: [...names.values()] } : null;
}

/** Flora (and cave plants): the first batch of the alpha block (b7bd4c06). Kept for the counts. */
export const isFlora = (path) => /^flora_|^in_cave_plant/.test(path.slice(path.lastIndexOf('\\') + 1));

/**
 * The per-entry switch of the generated block (OT3-964): a mesh named by an `alpha-exclude:`
 * comment line of the fix list, outside the block, is left out of it when the tool regenerates
 * it, so a mesh that looks wrong is reverted by one line that survives every regeneration:
 *     #   alpha-exclude: meshes/f/flora_tree_01.nif  <why>
 * Returns the excluded paths in the tool's form (meshes\\..., lower case).
 */
export function alphaExcludes(text) { return excludesOf(text, 'alpha'); }
/** The same switch for the OT3-214 hand-fix block: `#   hand-exclude: <mesh path>  <why>`. */
export function handExcludes(text) { return excludesOf(text, 'hand'); }
/** OT3-1131: the same switch for the collision block: `#   collision-exclude: <mesh path>  <why>`. */
export function collisionExcludes(text) { return excludesOf(text, 'collision'); }
function excludesOf(text, kind) {
  const out = new Set();
  const re = new RegExp(`^\\s*#\\s*${kind}-exclude:\\s*(meshes[\\\\/]\\S+)`, 'gim');
  for (const m of String(text ?? '').matchAll(re)) out.add(m[1].toLowerCase().replace(/\//g, '\\'));
  return out;
}

export const ALPHA_BEGIN = '  # BEGIN OT3-964 alpha fixes: generated by server/tools/mesh-cost.mjs --alpha-fixes, do not edit by hand';
export const ALPHA_END = '  # END OT3-964 alpha fixes';

const yamlStr = (v) => (/^[A-Za-z0-9_][A-Za-z0-9_ .\-]*$/.test(v) && !/\s$/.test(v) && !/^(null|true|false|yes|no|on|off|y|n)$/i.test(v) ? v : JSON.stringify(v));

/** The YAML lines of the generated block (between the markers) for [{ path, hash, plan, why }]. */
export function alphaFixYaml(list) {
  const L = [];
  for (const { path, hash, plan, why } of list) {
    L.push(`  - mesh: ${path.replace(/\\/g, '/')}`, `    hash: ${hash}`);
    if (why) L.push(`    # ${why}`);
    L.push('    fixes:');
    if (plan.all) L.push('      - alpha: test');
    else for (const n of plan.shapes) L.push(`      - {alpha: test, shape: ${yamlStr(n)}}`);
  }
  return L;
}

// OT3-1131 (our MOP rebuild): the same alpha rule for EVERY vanilla NIF, not only the two top-100
// tables: the Morrowind Optimization Patch turns all flora's blended leaves into alpha-tested ones,
// so we do too, from the player's own files. Its own block, so OT3-964's block stays what
// docs/MESH-HANDFIX.md lists; a mesh in that block is never repeated here.
export const MOP_ALPHA_BEGIN = '  # BEGIN OT3-1131 alpha fixes (every mesh): generated by server/tools/mesh-cost.mjs --mop-fixes, do not edit by hand';
export const MOP_ALPHA_END = '  # END OT3-1131 alpha fixes';

/** Replace the block between `begin` and `end` (both must be there, inside meshes:). */
export function replaceBlock(text, lines, begin, end, what) {
  const a = text.indexOf(begin), b = text.indexOf(end);
  if (a < 0 || b < a) throw new Error(`mesh fix list: the ${what} markers are missing`);
  return text.slice(0, a) + [begin, ...lines].join('\n') + '\n' + text.slice(b);
}

/**
 * OT3-1131: the alpha fixes of every placed, non-creature mesh `[{ path, m, count, types, world }]` with a plan, less
 * the meshes OT3-964's block already lists (`taken`) and the `alpha-exclude:` ones; most costly in
 * the world first, then by path. Returns [{ path, plan, why, r }] (hashes are added by the caller).
 */
export function mopAlphaFixes(meshes, taken = new Set(), exclude = new Set()) {
  const out = [];
  for (const r of meshes) {
    if (taken.has(r.path) || exclude.has(r.path)) continue;
    // World objects only: placed by a CELL reference and not a creature. Body parts, hair, worn
    // armour, creatures, the cursor and spell effects are seen close up or animated; MOP leaves
    // them alone too, and a visual check would have to come first.
    if (!r.count || r.types?.has('CREA')) continue;
    const plan = alphaFixPlan(r.m);
    if (!plan) continue;
    out.push({ path: r.path, plan, r, why: `${r.m.testable} sorted blended shape${r.m.testable > 1 ? 's' : ''} on binary alpha; draws ${r.m.draws} -> ${r.m.drawsTested}` });
  }
  return out.sort((a, b) => (b.r.world ?? 0) - (a.r.world ?? 0) || a.path.localeCompare(b.path));
}

// OT3-1131 (our MOP rebuild): collision. MOP gives the vanilla trees and flora "new, more accurate
// collision". The automatable part: a flora mesh with no RootCollisionNode collides with its whole
// render geometry, leaf cards included, so a fern's fronds (a quad far wider than the visible leaf)
// stop the player, and the peer's NPCs path around them, in mid-air. Its leaf cards are the shapes
// drawn with an alpha property (blended or tested); its stems and trunk are opaque. The plan takes
// the leaf cards out of the collision when the mesh keeps at least one opaque shape that still
// collides, so the object stays solid where it is visibly solid. An all-leaf mesh (heather, grass
// tufts, shrubs) is left as it is: removing all of its collision is a gameplay call (docs/mop-rebuild.md).
export const MOP_COLLISION_BEGIN = '  # BEGIN OT3-1131 collision fixes: generated by server/tools/mesh-cost.mjs --mop-fixes, do not edit by hand';
export const MOP_COLLISION_END = '  # END OT3-1131 collision fixes';

/** A placed model the collision pass looks at: a flora mesh (basename flora_*) placed as a colliding type. */
export const isCollisionFlora = (path, types) => /^flora_/.test(path.slice(path.lastIndexOf('\\') + 1))
  && [...(types ?? [])].some((t) => ['STAT', 'ACTI', 'DOOR', 'CONT', 'LIGH'].includes(t));

/**
 * OT3-1131: the collision plan of a parsed NIF, or null: { shapes: [names of the leaf cards to take
 * out], leafTris, solidTris, unnamed } when the file has no RootCollisionNode, has alpha (blended or
 * tested) tri shapes and keeps opaque ones. A name an opaque shape also has is never listed (the
 * engine matches by name); `unnamed` counts leaf shapes with no name (left colliding).
 */
export function collisionFixPlan(nif) {
  const B = nif.blocks, at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  let rcn = false;
  const leaf = [], solid = [];
  const walk = (o, alpha, depth) => {
    if (!o || depth > 64) return;
    if (o.type === 'RootCollisionNode') { rcn = true; return; }
    let a = alpha;
    for (const q of o.props ?? []) { const b = at(q); if (b?.type === 'NiAlphaProperty') a = b; }
    if (o.kind === 'node') { for (const ch of o.children) walk(at(ch), a, depth + 1); return; }
    if (o.kind !== 'shape' || o.particles) return;
    const d = at(o.data);
    const tris = d?.kind === 'tridata' ? (d.strips ? d.stripList.reduce((s, l) => s + Math.max(0, l.length - 2), 0) : d.tris.length / 3) : 0;
    const cut = !!a && ((a.flags & 1) !== 0 || (a.flags & 0x200) !== 0); // blending or testing on
    (cut ? leaf : solid).push({ name: o.name ?? '', tris });
  };
  for (const r of nif.roots) walk(at(r), null, 0);
  if (rcn || !leaf.length || !solid.some((s) => s.tris > 0)) return null;
  const solidNames = new Set(solid.map((s) => s.name.toLowerCase()));
  const names = new Map();
  let unnamed = 0;
  for (const l of leaf) {
    if (!l.name) { unnamed++; continue; }
    const k = l.name.toLowerCase();
    if (!solidNames.has(k) && !names.has(k)) names.set(k, l.name);
  }
  if (!names.size) return null;
  const listed = new Set(names.keys());
  return {
    shapes: [...names.values()],
    leafTris: leaf.filter((l) => listed.has(l.name.toLowerCase())).reduce((s, l) => s + l.tris, 0),
    solidTris: solid.reduce((s, x) => s + x.tris, 0),
    unnamed,
  };
}

/** The YAML lines of the collision block for [{ path, hash, plan, count }]. */
export function collisionFixYaml(list) {
  const L = [];
  for (const { path, hash, plan, count } of list) {
    L.push(`  - mesh: ${path.replace(/\\/g, '/')}`, `    hash: ${hash}`);
    L.push(`    # ${plan.shapes.length} leaf shape${plan.shapes.length > 1 ? 's' : ''} (${plan.leafTris} tris) out of the collision; ${plan.solidTris} opaque tris still collide; placed ${count ?? 0}`);
    L.push('    fixes:');
    for (const n of plan.shapes) L.push(`      - {collision: none, shape: ${yamlStr(n)}}`);
  }
  return L;
}

/** Replace the generated block of a mesh fix list (the markers must be there, inside meshes:). */
export function replaceAlphaBlock(text, lines) {
  const a = text.indexOf(ALPHA_BEGIN), b = text.indexOf(ALPHA_END);
  if (a < 0 || b < a) throw new Error('mesh fix list: the OT3-964 alpha markers are missing');
  return text.slice(0, a) + [ALPHA_BEGIN, ...lines].join('\n') + '\n' + text.slice(b);
}

/** Score one analysed mesh. `texShare(path)` is how many meshes bind that texture (>= 1). */
export function scoreMesh(m, texShare = () => 1) {
  let texMB = 0, texMBTotal = 0, biggest = 0, uncompressed = 0;
  for (const [p, t] of m.textures) {
    const mb = t.gpuBytes / 1048576; texMBTotal += mb; texMB += mb / Math.max(1, texShare(p));
    biggest = Math.max(biggest, t.w, t.h);
    if (!/^DXT/.test(t.format)) uncompressed++;
  }
  const frame = m.draws + m.tris / 1000 + m.blendedTris / 1000;
  const parts = { draws: m.draws, tris: m.tris / 1000, blend: m.blendedTris / 1000, texMB, waste: m.dupVerts / 1000 + m.hiddenTris / 1000 };
  const score = frame + texMB + parts.waste;
  const reasons = [];
  if (m.draws >= 8) reasons.push(`${m.draws} draw calls after merging`);
  if (m.tris >= 3000) reasons.push(`${m.tris} triangles`);
  if (m.blendedTris >= 500) reasons.push(`${m.blendedTris} blended triangles`);
  if (texMBTotal >= 2) reasons.push(`${fmt(texMBTotal)} MB of textures`);
  if (biggest >= 1024) reasons.push(`a ${biggest}px texture`);
  if (uncompressed) reasons.push(`${uncompressed} uncompressed texture${uncompressed > 1 ? 's' : ''}`);
  if (m.skinned && m.shapes > 6) reasons.push(`${m.skinned} skinned shapes`);
  if (m.animated >= 4) reasons.push(`${m.animated} controller-driven shapes (never merged)`);
  if (m.particles) reasons.push(`${m.particles} particle system${m.particles > 1 ? 's' : ''}`);
  for (const f of m.findings) reasons.push(f);
  for (const w of m.warnings) reasons.push(w);
  return { score, frame, texMB, texMBTotal, parts, reasons };
}

// ------------------------------------------------------------------------- OT3-214 hand fixes

// Geometry defects a data entry can fix, found in the retail files and checked against them:
//  - SEAM: a hairline crack across a flat surface. Two open (unshared) edges of a mesh that should
//    be one edge: the two faces beside them lie in one plane (normals within 0.999), on opposite
//    sides of the edge, and the edges' ends are 0.02 to 1 unit apart (at most 5% of the edge) --
//    the background shows through the slit. Fix: `vertex` entries that move the far edge's ends
//    onto the near edge's (every vertex of that shape at that exact position, so split normals
//    or UVs move together), welding the crack shut. A layer over a layer (the faces on the same
//    side: lava under magma, a web on a web), a lid on a box (not coplanar) is never touched.
//  - Z-FIGHT: two faces of one shape over the same three corners (within 0.01 u), facing the same
//    way, whose corners are NOT bit-identical: the depth test decides between them differently
//    pixel by pixel and frame by frame, the "flicker". Every edge at least 1 u (a marker quad or a
//    sliver fits inside 0.01 u by itself). Fix: `drop_triangle` of the later one (bit-identical
//    duplicates draw the same depth and always resolve the same way: left alone).
// Only drawn static geometry is looked at: not under a RootCollisionNode, not hidden, no skin, no
// controller on the shape or above it, a NiTriShape (strips have no triangle list to index), its
// name unique in the file (MeshFixList finds a shape by name, first match) and its data block used
// by that shape alone (a fix moves the data, and another instance would move with it).

const HF = { seamMin: 0.02, seamMax: 1.0, seamRel: 0.05, planar: 0.999, side: -0.95, zEps: 0.01, zDot: 0.99, zMinEdge: 1 };

const v3 = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]), dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) };
const unit = (a) => { const l = v3.len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** An affine transform { m: 3x3 row-major incl. scale, t }: x' = m x + t (Nif's toMatrix, column form). */
const affine = (o) => ({ m: [...o.rot].map((x) => x * o.scale), t: [...o.trans] });
const IDENT = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
function compose(p, c) {
  const m = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[3 * i + j] = p.m[3 * i] * c.m[j] + p.m[3 * i + 1] * c.m[3 + j] + p.m[3 * i + 2] * c.m[6 + j];
  return { m, t: apply(p, c.t) };
}
function apply(a, v) { return [0, 1, 2].map((i) => a.m[3 * i] * v[0] + a.m[3 * i + 1] * v[1] + a.m[3 * i + 2] * v[2] + a.t[i]); }
function invert(a) {
  const [a0, a1, a2, b0, b1, b2, c0, c1, c2] = a.m;
  const det = a0 * (b1 * c2 - b2 * c1) - a1 * (b0 * c2 - b2 * c0) + a2 * (b0 * c1 - b1 * c0);
  if (Math.abs(det) < 1e-12) return null;
  const m = [(b1 * c2 - b2 * c1) / det, (a2 * c1 - a1 * c2) / det, (a1 * b2 - a2 * b1) / det,
    (b2 * c0 - b0 * c2) / det, (a0 * c2 - a2 * c0) / det, (a2 * b0 - a0 * b2) / det,
    (b0 * c1 - b1 * c0) / det, (a1 * c0 - a0 * c1) / det, (a0 * b1 - a1 * b0) / det];
  const inv = { m, t: [0, 0, 0] };
  const t = apply(inv, a.t);
  inv.t = [-t[0], -t[1], -t[2]];
  return inv;
}

/** The drawn static NiTriShapes a hand fix may touch: [{ block, name, data, xf, tris, local, world }]. */
export function fixableShapes(nif) {
  const B = nif.blocks;
  const at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  const dataUse = new Map(), nameUse = new Map();
  for (const b of B) if (b.kind === 'shape') {
    dataUse.set(b.data, (dataUse.get(b.data) ?? 0) + 1);
    const n = b.name.toLowerCase(); if (b.type === 'NiTriShape') nameUse.set(n, (nameUse.get(n) ?? 0) + 1);
  }
  const out = [];
  const seen = new Set();
  const walk = (o, xf, depth) => {
    if (!o || seen.has(o) || depth > 64 || o.type === 'RootCollisionNode' || (o.flags & 1) || o.ctrl >= 0) return;
    seen.add(o);
    const here = compose(xf, affine(o));
    if (o.kind === 'node') { for (const c of o.children) walk(at(c), here, depth + 1); return; }
    if (o.kind !== 'shape' || o.type !== 'NiTriShape' || o.skin >= 0) return;
    const d = at(o.data);
    if (!d || d.kind !== 'tridata' || d.strips || !d.verts || dataUse.get(o.data) !== 1 || nameUse.get(o.name.toLowerCase()) !== 1) return;
    const tris = [];
    for (let i = 0; i + 2 < d.tris.length; i += 3) tris.push([d.tris[i], d.tris[i + 1], d.tris[i + 2]]);
    const local = []; for (let i = 0; i < d.nv; i++) local.push([d.verts[3 * i], d.verts[3 * i + 1], d.verts[3 * i + 2]]);
    out.push({ block: B.indexOf(o), name: o.name, data: o.data, xf: here, tris, local, world: local.map((p) => apply(here, p)) });
  };
  for (const r of nif.roots) walk(at(r), IDENT, 0);
  return out;
}

const posKey = (p) => `${p[0]},${p[1]},${p[2]}`;
/** Shortest decimal that reads back as the same float32 (what MeshFixList's YAML reader gets). */
export const f32str = (x) => { const f = Math.fround(x); for (let p = 1; p <= 9; p++) { const s = Number(f.toPrecision(p)); if (Math.fround(s) === f) return String(s); } return String(f); };

/**
 * The seams and z-fights of a parsed NIF and the entries that fix them:
 * { seams: [{ a, b, gap, len }], zfights: [{ shape, keep, drop, off }], fixes: [{ shape, vertex, position } | { shape, drop_triangle }] }.
 */
/** One round of seam welds over `shapes`: moves the far vertices in place (local and world) and returns the seams. */
function seamRound(shapes, state) {
  const seams = [];
  const { moved, targets } = state;
  // Open edges: an edge (by exact positions) used by one triangle of its shape.
  const open = [];
  shapes.forEach((s, si) => {
    const pk = s.local.map(posKey);
    const n = new Map();
    const ek = (u, v) => (pk[u] < pk[v] ? `${pk[u]}|${pk[v]}` : `${pk[v]}|${pk[u]}`);
    for (const [a, b, c] of s.tris) for (const [u, v] of [[a, b], [b, c], [c, a]]) if (pk[u] !== pk[v]) n.set(ek(u, v), (n.get(ek(u, v)) ?? 0) + 1);
    s.tris.forEach(([a, b, c], ti) => {
      if (a >= s.local.length || b >= s.local.length || c >= s.local.length) return;
      for (const [u, v, w] of [[a, b, c], [b, c, a], [c, a, b]]) if (pk[u] !== pk[v] && n.get(ek(u, v)) === 1) open.push({ si, ti, u, v, pu: s.world[u], pv: s.world[v], pw: s.world[w] });
    });
  });
  const cell = 4, grid = new Map();
  const gk = (x, y, z) => `${x},${y},${z}`;
  for (const e of open) {
    e.m = [0, 1, 2].map((i) => (e.pu[i] + e.pv[i]) / 2);
    const k = gk(...e.m.map((x) => Math.floor(x / cell)));
    if (!grid.has(k)) grid.set(k, []); grid.get(k).push(e);
  }
  const pending = [], cands = [];
  for (const e of open) {
    const [gx, gy, gz] = e.m.map((x) => Math.floor(x / cell));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const f of grid.get(gk(gx + dx, gy + dy, gz + dz)) ?? []) {
      if (f.si < e.si || (f.si === e.si && f.ti <= e.ti)) continue;
      const len = v3.dist(e.pu, e.pv);
      if (len < 1) continue;
      // Opposite sides of one edge run the other way: e.u meets f.v.
      const gap = Math.max(v3.dist(e.pu, f.pv), v3.dist(e.pv, f.pu));
      if (!(gap >= HF.seamMin && gap <= HF.seamMax && gap <= len * HF.seamRel)) continue;
      const ed = unit(v3.sub(e.pv, e.pu));
      const perp = (p) => { const q = v3.sub(p, e.pu); const t = v3.dot(q, ed); return unit(v3.sub(q, ed.map((x) => x * t))); };
      const ne = unit(v3.cross(v3.sub(e.pv, e.pu), v3.sub(e.pw, e.pu))), nf = unit(v3.cross(v3.sub(f.pv, f.pu), v3.sub(f.pw, f.pu)));
      if (!(v3.dot(perp(e.pw), perp(f.pw)) < HF.side && v3.dot(ne, nf) > HF.planar)) continue;
      cands.push({ e, f, gap, len });
    }
  }
  // Only a one-to-one pairing is a weld: an edge that faces two (shapes drawn over each other along
  // the line, three surfaces meeting) is ambiguous, and moving it would open the other slit.
  const ekey = (x) => [x.pu, x.pv].map((p) => p.map((c) => Math.round(c * 1000)).join(',')).sort().join('|');
  const uses = new Map();
  for (const c of cands) for (const k of new Set([ekey(c.e), ekey(c.f)])) uses.set(k, (uses.get(k) ?? 0) + 1);
  for (const { e, f, gap, len } of cands) {
    {
      if (uses.get(ekey(e)) !== 1 || uses.get(ekey(f)) !== 1) { state.skipped++; continue; }
      const S = shapes[e.si], F = shapes[f.si];
      const inv = f.si === e.si ? null : invert(F.xf);
      if (f.si !== e.si && !inv) continue;
      const pairs = [[f.v, e.u], [f.u, e.v]]; // far vertex -> near vertex
      let ok = true;
      const plan = [];
      for (const [fv, ev] of pairs) {
        const target = f.si === e.si ? S.local[ev] : apply(inv, S.world[ev]);
        const t32 = target.map(Math.fround);
        const from = posKey(F.local[fv]);
        for (let i = 0; i < F.local.length; i++) {
          if (posKey(F.local[i]) !== from) continue;
          const key = `${f.si}:${i}`;
          if (targets.has(key)) { ok = false; break; }
          const had = moved.get(key);
          if (had && had.some((x, k) => Math.abs(x - t32[k]) > 1e-4)) { ok = false; break; }
          plan.push([key, i, t32]);
        }
        targets.add(`${e.si}:${ev}`);
      }
      if (!ok) { state.skipped++; continue; }
      for (const [key, i, t32] of plan) { moved.set(key, t32); pending.push([f.si, i, t32]); }
      seams.push({ a: S.name, b: F.name, gap: Math.round(gap * 1000) / 1000, len: Math.round(len * 10) / 10 });
    }
  }
  for (const [si, i, t32] of pending) { shapes[si].local[i] = [...t32]; shapes[si].world[i] = apply(shapes[si].xf, t32); }
  return seams;
}

export function handFixPlan(nif) {
  const shapes = fixableShapes(nif);
  const seams = [], zfights = [], fixes = [];
  // Welding one seam can bring another pair of edges into range: weld, move the vertices, look
  // again (at most 4 rounds), so the list leaves nothing a second look would find.
  const state = { moved: new Map(), targets: new Set(), skipped: 0 };
  for (let round = 0; round < 4; round++) {
    state.skipped = 0;
    const found = seamRound(shapes, state);
    if (!found.length) break;
    seams.push(...found);
  }
  for (const [key, t32] of state.moved) {
    const [si, i] = key.split(':').map(Number);
    fixes.push({ shape: shapes[si].name, vertex: i, position: t32 });
  }
  // Z-fights: same corners within zEps, same facing, not bit-identical.
  shapes.forEach((s) => {
    const nrm = (t) => unit(v3.cross(v3.sub(s.world[t[1]], s.world[t[0]]), v3.sub(s.world[t[2]], s.world[t[0]])));
    const key = (t) => t.map((i) => s.world[i].map((x) => Math.round(x / HF.zEps)).join(',')).sort().join('#');
    const first = new Map();
    const dropped = new Set();
    s.tris.forEach((t, ti) => {
      if (t.some((i) => i >= s.local.length)) return;
      // A face smaller than a unit (a marker quad, a sliver) matches anything within zEps: not a z-fight.
      if (Math.min(v3.dist(s.world[t[0]], s.world[t[1]]), v3.dist(s.world[t[1]], s.world[t[2]]), v3.dist(s.world[t[2]], s.world[t[0]])) < HF.zMinEdge) return;
      const k = key(t);
      const prev = first.get(k);
      if (prev === undefined) { first.set(k, ti); return; }
      const p = s.tris[prev];
      if (v3.dot(nrm(p), nrm(t)) < HF.zDot) return;
      let off = 0, exact = true;
      for (const i of p) {
        let best = Infinity, bi = -1;
        for (const j of t) { const d = v3.dist(s.local[i], s.local[j]); if (d < best) { best = d; bi = j; } }
        off = Math.max(off, best);
        if (posKey(s.local[i]) !== posKey(s.local[bi])) exact = false;
      }
      if (exact || dropped.has(ti)) return;
      dropped.add(ti);
      zfights.push({ shape: s.name, keep: prev, drop: ti, off: Math.round(off * 10000) / 10000 });
      fixes.push({ shape: s.name, drop_triangle: ti });
    });
  });
  // Seams the weld could not take (a vertex that is itself another seam's target, or wanted at two
  // places): left as they are, and counted, so a second look finds exactly these.
  return { seams, zfights, fixes, seamsLeft: state.skipped };
}

/**
 * Apply vertex / drop-triangle entries to a parsed NIF the way Nif::applyMeshFixes does (the shape
 * found by name, case-insensitive, first NiTriShape; drops highest index first). Returns
 * { applied, skipped }. The retail test runs a block through it and re-plans: nothing may be left.
 */
export function applyHandFixes(nif, fixes) {
  const shapeOf = (name) => nif.blocks.find((b) => b.type === 'NiTriShape' && b.name.toLowerCase() === name.toLowerCase());
  let applied = 0, skipped = 0;
  const order = [...fixes].sort((a, b) => (b.drop_triangle ?? 0) - (a.drop_triangle ?? 0));
  for (const f of order) {
    const sh = shapeOf(f.shape), d = sh ? nif.blocks[sh.data] : null;
    if (!d || d.kind !== 'tridata' || d.strips) { skipped++; continue; }
    if (f.drop_triangle !== undefined) {
      const at = 3 * f.drop_triangle;
      if (at + 3 > d.tris.length) { skipped++; continue; }
      const t = Array.from(d.tris); t.splice(at, 3); d.tris = Uint16Array.from(t); d.numTris = t.length / 3;
    } else {
      if (!d.verts || f.vertex >= d.nv) { skipped++; continue; }
      for (let k = 0; k < 3; k++) d.verts[3 * f.vertex + k] = Math.fround(f.position[k]);
    }
    applied++;
  }
  return { applied, skipped };
}

// --------------------------------------------------------------- OT3-1015: repeated triangles

const F32 = new Float32Array(1), U32 = new Uint32Array(F32.buffer);
/** A float32's bits for exact comparison; -0 and +0 are one value (as with ==). */
const f32bits = (x) => { F32[0] = x; const u = U32[0]; return (u & 0x7fffffff) === 0 ? 0 : u; };

/** The OT3-210 degenerate-triangle rule (Nif::cleanupFile's cleanTriangles) on a tridata block. */
export function cleanDegenerate(d) {
  const t = d.tris, out = [];
  const nv = d.verts ? d.verts.length / 3 : 0;
  const same = (a, b) => d.verts[3 * a] === d.verts[3 * b] && d.verts[3 * a + 1] === d.verts[3 * b + 1] && d.verts[3 * a + 2] === d.verts[3 * b + 2];
  for (let i = 0; i + 2 < t.length; i += 3) {
    const a = t[i], b = t[i + 1], c = t[i + 2];
    if (a === b || b === c || a === c || a >= nv || b >= nv || c >= nv || same(a, b) || same(b, c) || same(a, c)) continue;
    out.push(a, b, c);
  }
  return Uint16Array.from(out);
}

/**
 * Nif::dropRepeatedTriangles, the same rule in the same order: the later copy of a triangle whose
 * corners, rotated with the winding kept, are the same vertices (same indices when
 * `sameIndicesOnly`, else equal position, normal, colour and UVs, exactly) is dropped.
 * Returns { tris (kept, in order), dropped: [triangle indices] }.
 */
export function dropRepeated(d, tris, sameIndicesOnly) {
  const nv = d.verts ? d.verts.length / 3 : 0;
  const n = Math.floor(tris.length / 3);
  if (n < 2) return { tris, dropped: [] };
  const attr = [];
  if (d.normals) attr.push([d.normals, 3, 0]);
  if (d.colors) attr.push([d.colors, 4, 0]);
  for (let u = 0; u < (d.uvs ? d.uvSets : 0); u++) attr.push([d.uvs, 2, u * 2 * nv]);
  const eq = (x, y) => f32bits(x) === f32bits(y) && x === x;
  const sameVertex = (a, b) => {
    if (a === b) return true;
    if (sameIndicesOnly) return false;
    for (let k = 0; k < 3; k++) if (!eq(d.verts[3 * a + k], d.verts[3 * b + k])) return false;
    for (const [arr, w, off] of attr) for (let k = 0; k < w; k++) if (!eq(arr[off + w * a + k], arr[off + w * b + k])) return false;
    return true;
  };
  const groups = new Map(); // corner positions (rotated, smallest first) -> [{ t, c }]
  const drop = new Set();
  for (let t = 0; t < n; t++) {
    const c = [tris[3 * t], tris[3 * t + 1], tris[3 * t + 2]];
    if (c.some((i) => i >= nv)) continue;
    const pos = c.map((i) => [0, 1, 2].map((k) => d.verts[3 * i + k]));
    if (pos.flat().some((x) => x !== x)) continue;
    const bits = pos.map((p) => p.map(f32bits));
    const cmp = (x, y) => { for (let k = 0; k < 3; k++) if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1; return 0; };
    if (!cmp(bits[0], bits[1]) || !cmp(bits[1], bits[2]) || !cmp(bits[0], bits[2])) continue;
    let first = 0;
    for (let i = 1; i < 3; i++) if (cmp(bits[i], bits[first]) < 0) first = i;
    const rc = [0, 1, 2].map((i) => c[(first + i) % 3]);
    const key = [0, 1, 2].map((i) => bits[(first + i) % 3].join(',')).join('|');
    const g = groups.get(key);
    if (!g) { groups.set(key, [rc]); continue; }
    if (g.some((o) => o.every((v, k) => sameVertex(v, rc[k])))) drop.add(t); else g.push(rc);
  }
  if (!drop.size) return { tris, dropped: [] };
  const out = [];
  for (let t = 0; t < n; t++) if (!drop.has(t)) out.push(tris[3 * t], tris[3 * t + 1], tris[3 * t + 2]);
  return { tris: Uint16Array.from(out), dropped: [...drop] };
}

/**
 * The repeated triangles Nif::cleanupFile drops from a parsed NIF (OT3-1015), after its degenerate
 * rule: [{ block, name, data, sameIndicesOnly, before (tris after the degenerate rule), tris (kept), dropped }]
 * for every shape it touches. The shapes: an NiTriShape reached once from a root, not inside a
 * RootCollisionNode, with no skin, one parent, and data no other geometry uses.
 */
export function repeatedTrianglePlan(nif, { all = false } = {}) {
  const B = nif.blocks;
  const at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  const dataUse = new Map(), parents = new Map(), reach = new Map();
  for (const b of B) {
    if (b.kind === 'shape' && b.data >= 0) dataUse.set(b.data, (dataUse.get(b.data) ?? 0) + 1);
    if (b.kind === 'node') for (const c of b.children) if (at(c)) parents.set(c, (parents.get(c) ?? 0) + 1);
  }
  const path = new Set();
  const walk = (i, inCollision, depth) => {
    const o = at(i);
    if (!o) return;
    if (o.type === 'NiTriShape') {
      const r = reach.get(i) ?? { times: 0, coll: false };
      r.times++; r.coll ||= inCollision; reach.set(i, r);
      return;
    }
    if (o.kind !== 'node' || path.has(i) || depth > 64) return;
    path.add(i);
    for (const c of o.children) walk(c, inCollision || o.type === 'RootCollisionNode', depth + 1);
    path.delete(i);
  };
  for (const r of nif.roots) walk(r, false, 0);
  const out = [];
  for (const [i, r] of [...reach].sort((a, b) => a[0] - b[0])) {
    const o = B[i], d = at(o.data);
    if (r.coll || r.times !== 1 || (parents.get(i) ?? 0) > 1 || o.skin >= 0 || !d || d.kind !== 'tridata' || d.strips || !d.verts || dataUse.get(o.data) !== 1) continue;
    const before = cleanDegenerate(d);
    const res = dropRepeated(d, before, o.ctrl >= 0);
    if (all || res.dropped.length) out.push({ block: i, name: o.name, data: o.data, sameIndicesOnly: o.ctrl >= 0, before, tris: res.tris, dropped: res.dropped });
  }
  return out;
}

/**
 * The repeated triangles of every vanilla NIF as the engine loads it: the mesh fix list's hand
 * entries applied first (on a hash match, as Nif::applyMeshFixes), then Nif::cleanupFile's rules.
 * Returns { stats, meshes: [{ path, dropped, before: dropped with no fix applied, handFixed }] }
 * and, with `dump`, writes every reached shape for the C++ cross-check (testcleanup.cpp
 * NifCleanupRetail; the file holds retail vertex data: keep it out of the repo and delete it).
 */
export function repeatedSurvey({ dataDir, fixList = '', dump = '' }) {
  const bsas = ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(dataDir, n)).filter(existsSync);
  if (!bsas.length) throw new Error(`${dataDir}: no retail BSA`);
  const hand = new Map(parseHandBlock(fixList).map((e) => [e.mesh.toLowerCase().replace(/\//g, '\\'), e]));
  const vfs = openArchives(bsas);
  const stats = { nifs: 0, shapes: 0, tris: 0, meshes: 0, dropped: 0, indexOnlyShapes: 0, handMeshes: 0, handMeshesWithRepeats: 0, handChanged: 0 };
  const meshes = [];
  const parts = [];
  const u8 = (v) => Buffer.from([v]);
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
  const fl = (a) => Buffer.from(Float32Array.from(a).buffer);
  const sh = (a) => Buffer.from(Uint16Array.from(a).buffer);
  try {
    for (const name of [...vfs.files.keys()].sort()) {
      if (!name.endsWith('.nif')) continue;
      stats.nifs++;
      const buf = vfs.read(name);
      const before = repeatedTrianglePlan(parseNif(buf));
      const nif = parseNif(buf);
      const e = hand.get(name);
      let handFixed = false;
      if (e && nifHashHex(buf) === e.hash) { applyHandFixes(nif, e.fixes); handFixed = true; stats.handMeshes++; }
      const plan = repeatedTrianglePlan(nif, { all: true });
      let dropped = 0;
      for (const p of plan) {
        stats.shapes++; stats.tris += p.before.length / 3; dropped += p.dropped.length;
        if (p.sameIndicesOnly) stats.indexOnlyShapes++;
        if (dump) {
          const d = nif.blocks[p.data], nv = d.verts.length / 3;
          parts.push(u8(p.sameIndicesOnly ? 1 : 0), u8((d.normals ? 1 : 0) | (d.colors ? 2 : 0)), u32(nv), u32(d.uvs ? d.uvSets : 0), fl(d.verts));
          if (d.normals) parts.push(fl(d.normals));
          if (d.colors) parts.push(fl(d.colors));
          if (d.uvs) parts.push(fl(d.uvs.subarray(0, 2 * nv * d.uvSets)));
          parts.push(u32(p.before.length), sh(p.before), u32(p.tris.length), sh(p.tris));
        }
      }
      const was = before.reduce((a, p) => a + p.dropped.length, 0);
      if (handFixed) { if (dropped) stats.handMeshesWithRepeats++; if (dropped !== was) stats.handChanged++; }
      if (dropped) { stats.meshes++; stats.dropped += dropped; meshes.push({ path: name, dropped, before: was, handFixed }); }
    }
  } finally { vfs.close(); }
  if (dump) writeFileSync(dump, Buffer.concat([Buffer.from('OT3RTRI1', 'latin1'), u32(stats.shapes), ...parts]));
  meshes.sort((a, b) => b.dropped - a.dropped || a.path.localeCompare(b.path));
  return { stats, meshes };
}

/** The entries of a hand-fix YAML block back as [{ mesh, hash, fixes }] (the block's own flow form). */
export function parseHandBlock(text) {
  const a = text.indexOf(HAND_BEGIN), b = text.indexOf(HAND_END);
  if (a < 0 || b < a) return [];
  const out = [];
  for (const line of text.slice(a + HAND_BEGIN.length, b).split('\n')) {
    let m;
    if ((m = /^  - mesh: (\S+)$/.exec(line))) out.push({ mesh: m[1], hash: '', fixes: [] });
    else if ((m = /^    hash: ([0-9a-f]+)$/.exec(line))) out[out.length - 1].hash = m[1];
    else if ((m = /^      - \{shape: (.+), drop_triangle: (\d+)\}$/.exec(line))) out[out.length - 1].fixes.push({ shape: unq(m[1]), drop_triangle: Number(m[2]) });
    else if ((m = /^      - \{shape: (.+), vertex: (\d+), position: \[([^\]]+)\]\}$/.exec(line))) out[out.length - 1].fixes.push({ shape: unq(m[1]), vertex: Number(m[2]), position: m[3].split(',').map(Number) });
  }
  return out;
}
const unq = (s) => (s.startsWith('"') ? JSON.parse(s) : s);

export const HAND_BEGIN = '  # BEGIN OT3-214 hand fixes: generated by server/tools/mesh-cost.mjs --hand-fixes, do not edit by hand';
export const HAND_END = '  # END OT3-214 hand fixes';

/** The YAML lines of the hand-fix block for [{ path, hash, plan, why }]. */
export function handFixYaml(list) {
  const L = [];
  for (const { path, hash, plan, why } of list) {
    L.push(`  - mesh: ${path.replace(/\\/g, '/')}`, `    hash: ${hash}`);
    for (const w of why ?? []) L.push(`    # ${w}`);
    L.push('    fixes:');
    for (const f of plan.fixes) {
      if (f.drop_triangle !== undefined) L.push(`      - {shape: ${yamlStr(f.shape)}, drop_triangle: ${f.drop_triangle}}`);
      else L.push(`      - {shape: ${yamlStr(f.shape)}, vertex: ${f.vertex}, position: [${f.position.map(f32str).join(', ')}]}`);
    }
  }
  return L;
}

/** Replace the hand-fix block of a mesh fix list (the markers must be there, inside meshes:). */
export function replaceHandBlock(text, lines) {
  const a = text.indexOf(HAND_BEGIN), b = text.indexOf(HAND_END);
  if (a < 0 || b < a) throw new Error('mesh fix list: the OT3-214 hand-fix markers are missing');
  return text.slice(0, a) + [HAND_BEGIN, ...lines].join('\n') + '\n' + text.slice(b);
}

// ------------------------------------------------------------------------- texture remaps

/**
 * OT3-1075: the vanilla texture each name the retail meshes give but no BSA holds is drawn with
 * instead of the loader's checker texture. Keyed by the name as the NIF gives it, lowercased;
 * `to` is a name the engine resolves as any other (textures\ prefix, the .dds sibling), checked
 * against the retail BSAs by server/test/meshcost.test.ts. Chosen from what the mesh's own
 * siblings draw with (the same set's other pieces), else the nearest name of the same material;
 * `why` says which. docs/MESH-FIXES.md lists the table. Names only: no texture data ships.
 */
export const TEXTURE_REMAP = new Map(Object.entries({
  'tx_a_indoril_la_mail.tga': { to: 'tx_a_indoril_ua_mail.dds', why: 'the same armour\'s upper-arm mail' },
  'tx_c_c_shirtcom03.bmp': { to: 'tx_c_c_shirtcom04.dds', why: 'common shirt 03 has no textures at all: common shirt 04\'s chest' },
  'tx_c_ua_shirtcom03.bmp': { to: 'tx_c_ua_shirtcom04.dds', why: 'common shirt 04\'s upper arm' },
  'tx_c_la_shirtcom03.bmp': { to: 'tx_c_ua_shirtcom04.dds', why: 'common shirt 04\'s wrist piece draws with its upper-arm texture' },
  'tx_metal_circles_01.tga': { to: 'tx_metal_brass_01.dds', why: 'a gong: brass' },
  'tx_cropmuck_base_01.tga': { to: 'tx_mucksponge_01.dds', why: 'the other six muckspunge meshes\' texture' },
  'tx_cropmuck_rim_01.tga': { to: 'tx_mucksponge_01.dds', why: 'the other six muckspunge meshes\' texture' },
  'tx_banner_temple_04.tga': { to: 'tx_banner_temple_03.dds', why: 'the other temple banners' },
  'tx_misc_banner_red_01.tga': { to: 'tx_rug_03.dds', why: 'furn_rug_03: the rug of its number' },
  'test skull.psd': { to: 'tx_bone_skull_01.dds', why: 'the other skull meshes\' texture' },
  'tx_bm_snowrock_01.dds': { to: 'tx_bm_snow_rock_01.dds', why: 'the same name with an underscore' },
  'tx_ma_rock01.tga': { to: 'tx_ma_rock04.dds', why: 'the Molag Amur rocks\' rock texture' },
  'tx_s_stone_edges.dds': { to: 'tx_colony_stone_edges.dds', why: 'the Raven Rock colony\'s stone edges (the oven\'s other textures are colony stone)' },
  'tx_eggmine_bannerback.tga': { to: 'tx_banner_redoran_01.dds', why: 'an Ald\'ruhn banner: Redoran' },
  'tx_eggmine_banner.tga': { to: 'tx_banner_redoran_01.dds', why: 'an Ald\'ruhn banner: Redoran' },
  'tx_lavacrust00.tga': { to: 'tx_lavacrust01.dds', why: 'the next lava crust' },
  'tx_stone_base04.dds': { to: 'tx_stone_base03.dds', why: 'the other Old Mournhold walls\' base stone' },
  'tx_border_adobe_blue_01.tga': { to: 'tx_redoran_border_01.dds', why: 'the Redoran interior set\'s border' },
  'tx_border_adobe_blue_02.tga': { to: 'tx_redoran_border_02.dds', why: 'the Redoran interior set\'s second border' },
  'tx_adobe_ltblue_01.tga': { to: 'tx_redoran_blue_01.dds', why: 'the Redoran interior set\'s blue' },
  'tx_column_blue_01.tga': { to: 'tx_redoran_column_01.dds', why: 'the Redoran interior set\'s column' },
  'tx_tile_blue_squares_01.tga': { to: 'tx_redoran_tile_03.dds', why: 'the Redoran interior set\'s tile' },
  'tx_border_adobe_brown_05.tga': { to: 'tx_border_redoran_step_01.dds', why: 'on steps and stairs: the Redoran step border' },
  'tx_border_wood_01.tga': { to: 'tx_wood_brown_posts_01.dds', why: 'the wood the same staircases and hanging lights draw with' },
  'tx_block_marble_white_01.tga': { to: 'tx_redoran_marble_white.dds', why: 'the Redoran white marble' },
  'tx_ci_azura_01.tga': { to: 'tx_ci_azura_02.dds', why: 'the next one (an editor test cavern)' },
  'tx_menu_outerbevel_default.tga': { to: 'tx_menu_8x8grad.dds', why: 'unused menu model: the gradient its own other shapes draw with' },
  'tx_menu_innerbevel_default.tga': { to: 'tx_menu_8x8black.dds', why: 'unused menu model: the black its own other shapes draw with' },
  'tx_block_metal_gold_02.tga': { to: 'tx_block_metal_gold_01.dds', why: 'the first gold block' },
  'tx_border_metal_gold_01.tga': { to: 'tx_border_metal_gold_03.dds', why: 'the gold border light_stand_01 draws with' },
  'tx_border_metal_gold_02.tga': { to: 'tx_border_metal_gold_03.dds', why: 'the gold border light_stand_01 draws with' },
  'tx_dome_metal_goldsection_01.tga': { to: 'tx_block_metal_gold_01.dds', why: 'gold metal' },
  'tx_block_metal_goldtaper_01.tga': { to: 'tx_block_metal_gold_01.dds', why: 'gold metal' },
  'tx_dome_metal_goldwedge_01.tga': { to: 'tx_block_metal_gold_01.dds', why: 'gold metal' },
  'tx_stain_brown_01.tga': { to: 'tx_stain_pueblo00.dds', why: 'the stain the Velothi ruins draw with' },
  'tx_rope_net_01.tga': { to: 'tx_rope_woven_01.dds', why: 'woven rope' },
  'poxyclouds2.tga': { to: 'tx_sky_cloudy.dds', why: 'the cloud texture the same model\'s other shape draws with' },
  'tx_moon2.tga': { to: 'tx_masser_full.dds', why: 'the large moon: Masser' },
  'tx_moon.tga': { to: 'tx_secunda_full.dds', why: 'the small moon: Secunda' },
  'tx_ashlands_01.tga': { to: 'tx_ashlands_08.dds', why: 'the land texture AL_ash_01 draws with' },
  'tx_ashlands_02.tga': { to: 'tx_ashlands_08.dds', why: 'the land texture AL_ash_01 draws with' },
  'tx_hlaalu_wall1_01.tga': { to: 'tx_hlaalu_wall2_01.dds', why: 'the Hlaalu wall the same balconies draw with' },
  'tx_hlaalu_wall1_02.tga': { to: 'tx_hlaalu_wall2_02.dds', why: 'the Hlaalu wall the same balconies draw with' },
  'tx_hlaalu_wall1_03.tga': { to: 'tx_hlaalu_wall2_03.dds', why: 'the Hlaalu wall the same balconies draw with' },
  'droplet1.bmp': { to: 'nvwater\\droplet1.dds', why: 'the same file, in textures\\nvwater' },
}));

/** External texture names of a parsed NIF that resolve to no file (`has(name)`), first spelling of each. */
export function missingTextures(nif, has) {
  const seen = new Map();
  for (const b of nif.blocks) {
    if (b?.type !== 'NiSourceTexture' || !b.external || !b.file) continue;
    const k = b.file.toLowerCase();
    if (!seen.has(k) && !resolveTexture(b.file, has)) seen.set(k, b.file);
  }
  return [...seen.values()];
}

/** The remap fixes of one NIF: { fixes: [{ from, to, why }], unmapped: [name] }. */
export function textureFixPlan(nif, has, remap = TEXTURE_REMAP) {
  const fixes = [], unmapped = [];
  for (const from of missingTextures(nif, has)) {
    const r = remap.get(from.toLowerCase());
    if (r) fixes.push({ from, to: r.to, why: r.why }); else unmapped.push(from);
  }
  return { fixes, unmapped };
}

/** Nif::applyMeshFixes's remap on a parsed NIF: every external texture named `from` (case, slashes) names `to`. */
export function applyTextureFixes(nif, fixes) {
  const norm = (s) => s.toLowerCase().replace(/\\/g, '/');
  let applied = 0, skipped = 0;
  for (const f of fixes) {
    let hit = false;
    for (const b of nif.blocks) if (b?.type === 'NiSourceTexture' && b.external && norm(b.file) === norm(f.from)) { b.file = f.to; hit = true; }
    if (hit) applied++; else skipped++;
  }
  return { applied, skipped };
}

export const TEXTURE_BEGIN = '  # BEGIN OT3-1075 texture remaps: generated by server/tools/mesh-cost.mjs --texture-fixes, do not edit by hand';
export const TEXTURE_END = '  # END OT3-1075 texture remaps';

/** The YAML lines of the texture-remap block for [{ path, hash, plan }]. */
export function textureFixYaml(list) {
  const L = [];
  for (const { path, hash, plan } of list) {
    L.push(`  - mesh: ${path.replace(/\\/g, '/')}`, `    hash: ${hash}`, '    fixes:');
    for (const f of plan.fixes) {
      L.push(`      # ${f.from} is in no BSA: ${f.why}`);
      L.push(`      - {texture: {from: ${yamlStr(f.from)}, to: ${yamlStr(f.to.replace(/\\/g, '/'))}}}`);
    }
  }
  return L;
}

/** Replace the texture-remap block of a mesh fix list (the markers must be there, inside meshes:). */
export function replaceTextureBlock(text, lines) {
  const a = text.indexOf(TEXTURE_BEGIN), b = text.indexOf(TEXTURE_END);
  if (a < 0 || b < a) throw new Error('mesh fix list: the OT3-1075 texture-remap markers are missing');
  return text.slice(0, a) + [TEXTURE_BEGIN, ...lines].join('\n') + '\n' + text.slice(b);
}

/** The entries of the texture-remap block back as [{ mesh, hash, fixes: [{ from, to }] }]. */
export function parseTextureBlock(text) {
  const a = text.indexOf(TEXTURE_BEGIN), b = text.indexOf(TEXTURE_END);
  if (a < 0 || b < a) return [];
  const out = [];
  for (const line of text.slice(a + TEXTURE_BEGIN.length, b).split('\n')) {
    let m;
    if ((m = /^  - mesh: (.+)$/.exec(line))) out.push({ mesh: m[1], hash: '', fixes: [] });
    else if ((m = /^    hash: ([0-9a-f]+)$/.exec(line))) out[out.length - 1].hash = m[1];
    else if ((m = /^      - \{texture: \{from: (.+), to: (.+)\}\}$/.exec(line))) out[out.length - 1].fixes.push({ from: unq(m[1]), to: unq(m[2]) });
  }
  return out;
}

// ------------------------------------------------------------------------------- placements

const MODEL_TYPES = new Set(['ACTI', 'ALCH', 'APPA', 'ARMO', 'BOOK', 'CLOT', 'CONT', 'CREA', 'DOOR', 'INGR', 'LIGH', 'LOCK', 'MISC', 'PROB', 'REPA', 'STAT', 'WEAP']);

/**
 * Count world placements per model from TES3 records in load order (each file's TES3 header
 * record carries `fileName`, which its dependants name in MAST): records with a MODL give
 * id -> model; every CELL reference (FRMR, keyed by its owning file and index, so a later file's
 * edit or MVRF move replaces it and DELE removes it) adds one to its object's model.
 * Returns Map(model path 'meshes\...' -> { count, types:Set, ids:Set }).
 */
export function countPlacements(records) {
  const model = new Map(); // id -> { path, type }
  const refs = new Map(); // "file:index" -> id
  let fileIdx = -1, fileName = '', masters = [];
  for (const rec of records) {
    if (rec.type === 'TES3') {
      fileIdx++; fileName = (rec.fileName ?? `#${fileIdx}`).toLowerCase();
      masters = rec.subs.filter(([k]) => k === 'MAST').map(([, d]) => zstr(d).toLowerCase());
      continue;
    }
    if (MODEL_TYPES.has(rec.type)) {
      const id = zstr(sub(rec, 'NAME')).toLowerCase(), modl = zstr(sub(rec, 'MODL'));
      if (id && modl) model.set(id, { path: 'meshes\\' + modl.toLowerCase().replace(/\//g, '\\').replace(/^meshes\\/, ''), type: rec.type });
      else if (id && rec.flags & 0x20 /* deleted */) model.delete(id);
      continue;
    }
    if (rec.type !== 'CELL') continue;
    let cur = null;
    const flush = () => {
      if (!cur) return;
      if (cur.deleted) refs.delete(cur.key); else if (cur.id) refs.set(cur.key, cur.id);
      cur = null;
    };
    for (const [k, d] of rec.subs) {
      if (k === 'FRMR') {
        flush();
        const v = d.readUInt32LE(0), local = v >>> 24;
        const owner = local === 0 ? fileName : (masters[local - 1] ?? fileName);
        cur = { key: `${owner}:${v & 0xffffff}`, id: '', deleted: false };
      } else if (cur && k === 'NAME' && !cur.id) cur.id = zstr(d).toLowerCase();
      else if (cur && k === 'DELE') cur.deleted = true;
    }
    flush();
  }
  const out = new Map();
  for (const id of refs.values()) {
    const mdl = model.get(id); if (!mdl) continue;
    let e = out.get(mdl.path); if (!e) out.set(mdl.path, e = { count: 0, types: new Set(), ids: new Set() });
    e.count++; e.types.add(mdl.type); e.ids.add(id);
  }
  return out;
}

/** Records of the given TES3 files in order; each header record carries its file name. */
function* recordsOf(paths) {
  for (const p of paths) for (const rec of readRecords(p)) yield rec.type === 'TES3' ? { ...rec, fileName: basename(p) } : rec;
}

// ------------------------------------------------------------------------------------ report

const row = (cols) => `| ${cols.join(' | ')} |`;

export function renderMarkdown({ stats, perCopy, world, top, handFixes = [] }) {
  const L = [];
  L.push('# Hand-fix list for the worst vanilla meshes, by web cost (OT3-214)', '');
  L.push('Generated by `server/tools/mesh-cost.mjs` from the retail Morrowind, Tribunal and Bloodmoon BSAs and');
  L.push('masters (read only; this file holds mesh names and numbers, no game data). Regenerate with:', '');
  L.push('    cd server && node tools/mesh-cost.mjs --data-dir ../play/mwdata --out ../docs/MESH-HANDFIX.md \\');
  L.push('        --alpha-fixes ../openmw/files/data/meshfixes/meshfixes.yaml --hand-fixes ../openmw/files/data/meshfixes/meshfixes.yaml', '');
  L.push('`docs/MESH-FIXES.md` is the companion list of *defects* (missing textures, NaN vertices) and the');
  L.push('fix-table mechanism; this list ranks what each mesh *costs* a WebGL2 frame and the download/GPU budget.', '');
  L.push('## Coverage', '');
  L.push(`${stats.nifs} \`.nif\` files; ${stats.walked} walked block by block to the exact end of file, ${stats.stopped} stopped at a block type the`);
  L.push(`tool does not read (${stats.stoppedTypes || 'none'}), ${stats.errors} unreadable. ${stats.placedModels} models are placed in the world by ${stats.refs} references`);
  L.push(`(CELL refs of the three masters after their edits, moves and deletions; NPC body parts and levelled lists not counted).`, '');
  L.push('## How the score works', '');
  L.push('Per drawn copy of a mesh, following the loader (`components/nifosg/nifloader.cpp`):', '');
  L.push('- **draws**: draw calls left after `SceneUtil::Optimizer` merges static shapes that share one effective');
  L.push('  state (texturing, alpha, material, vertex colour, z-buffer, specular, wireframe, stencil properties,');
  L.push('  inherited down the tree, compared by content as SHARE_DUPLICATE_STATE does) and one vertex layout,');
  L.push('  up to 10000 vertices each. A skinned, particle or controller-driven shape, a sorted blended shape');
  L.push('  (transparent bin) and every shape of an x*.nif / base_anim* / skin* model stays its own draw. This is');
  L.push('  a lower bound: the optimizer only merges inside one group, so properties on separate parent nodes can');
  L.push('  keep some equal shapes apart.');
  L.push('- **tris**: triangles drawn. Collision-only, hidden (no NiVisController), shadow and editor-marker shapes');
  L.push('  are not drawn; degenerate triangles are already dropped by the OT3-210 cleanup pass and are not counted.');
  L.push('- **blend**: triangles drawn with alpha blending: depth-sorted, never batched, and overdraw.');
  L.push('- **tex MB**: GPU bytes of the bound textures (DXT as stored, anything else as RGBA8, plus mipmaps),');
  L.push('  divided by the number of meshes that bind the same file, so a shared texture is not charged to each one.');
  L.push('- **waste**: exact duplicate vertices and triangles under a zero-scale node (loaded, never visible), per 1000.', '');
  L.push('`score = draws + tris/1000 + blend/1000 + texMB + waste` — one unit is roughly one extra draw call on');
  L.push('WebGL2, where per-draw CPU cost (state change and validation in the browser) dominates for these small meshes.');
  L.push('The **world** ranking multiplies the per-frame part by placements: `(draws + tris/1000 + blend/1000) x placements + texMB`.');
  L.push('Object paging merges *distant* statics into chunks, so the world cost bites near the player, in towns and interiors.', '');
  L.push('Reasons list a number when it is large (8+ draws, 3000+ tris, 500+ blended tris, 2+ MB of textures,');
  L.push('a 1024px+ texture), every uncompressed texture, and every finding and loader warning the scan saw.', '');
  const reason = (r) => r.reasons.join('; ').replace(/\|/g, '/') || '-';
  L.push(`## World cost: the ${top} placed models that cost the most across the world`, '');
  L.push('`draws` reads `now / after alpha test / after alpha test + one texture per mesh` (see "What a fix buys").', '');
  L.push(row(['#', 'mesh', 'type', 'placed', 'draws', 'tris', 'blend', 'tex MB', 'per copy', 'world', 'why']));
  L.push(row(['---:', '---', '---', '---:', '---:', '---:', '---:', '---:', '---:', '---:', '---']));
  world.slice(0, top).forEach((r, i) => L.push(row([i + 1, `\`${r.path}\``, [...r.types].sort().join('/'), r.count, `${r.m.draws} / ${r.m.drawsTested} / ${r.m.drawsAtlas}`, r.m.tris, r.m.blendedTris, fmt(r.s.texMBTotal), fmt(r.s.frame), fmt(r.world, 0), reason(r.s)])));
  L.push('', `## Per copy: the ${top} most expensive meshes to draw once`, '');
  L.push(row(['#', 'mesh', 'placed', 'draws', 'tris', 'blend', 'tex MB', 'score', 'why']));
  L.push(row(['---:', '---', '---:', '---:', '---:', '---:', '---:', '---:', '---']));
  perCopy.slice(0, top).forEach((r, i) => L.push(row([i + 1, `\`${r.path}\``, r.count || '-', r.m.draws, r.m.tris, r.m.blendedTris, fmt(r.s.texMBTotal), fmt(r.s.score), reason(r.s)])));
  L.push('', '## What a fix buys', '');
  L.push(`Counted over every placement of the top ${top} world-cost models (${stats.topDraws} draw calls if all were drawn at once):`, '');
  L.push(`- **Alpha test instead of blending** where the base texture's alpha is binary (DXT1, or DXT3/DXT5 whose top mip has`);
  L.push(`  under ${BINARY_ALPHA * 100}% partial-alpha texels) and no material, vertex or animated alpha: ${stats.testedDraws} draw calls (${fmt(100 - (100 * stats.testedDraws) / Math.max(1, stats.topDraws), 0)}% fewer). The blended leaf and frond shapes then merge, and they`);
  L.push(`  no longer need depth sorting. ${stats.testableMeshes} meshes have such shapes (${stats.testablePlaced} of them placed). This is the per-mesh fix MOP applies by hand to`);
  L.push('  vanilla flora. As data it is one fix-table entry per mesh (`alpha: test`: blend off, test on, GREATER 128; OT3-964).');
  L.push(`  **Listed:** the generated block of \`meshfixes/meshfixes.yaml\` (\`--alpha-fixes\`) holds every mesh of the two tables above with an`);
  L.push(`  "alpha test instead" row, ${stats.alphaFixMeshes ?? 0} meshes (${stats.alphaFixFlora ?? 0} flora and cave plants; tapestries, Ashlander tents, Bitter Coast shacks and the`);
  L.push(`  Dunmer ship), each keyed by its retail hash: ${stats.alphaFixPlaced ?? 0} placements, ${stats.alphaFixDraws ?? 0} -> ${stats.alphaFixDrawsAfter ?? 0} draw calls if all were drawn at once.`);
  L.push(`  A mesh with soft blended shapes as well lists only its binary shapes by name. An \`alpha-exclude:\` line in the fix list keeps a mesh out (${stats.alphaExcluded ?? 0} now).`);
  L.push('  The "only after a visual check" rows (soft texture alpha, e.g. the Bitter Coast trees) are not listed. `[Models] mesh fix alpha = false` (the page\'s `?meshalpha=0`) turns');
  L.push('  every alpha entry off at load, for the before/after (s990, OT3-964 views).');
  L.push('  Visual change: the soft one-texel fringe becomes a cut edge. Alpha-to-coverage does not soften it on the web: the scene renders single-sample under');
  L.push('  post-processing and antialiasing is supersampling, so the engine keeps the plain alpha test there (`renderingmanager.cpp`, OT3-964).');
  L.push(`- **Plus one texture per mesh** (the OT3-211 atlas, \`[Models] texture atlas\`): ${stats.atlasDraws} draw calls (${fmt(100 - (100 * stats.atlasDraws) / Math.max(1, stats.topDraws), 0)}% fewer). An engine setting, no hand fix.`);
  L.push(`- Blending on a texture with no alpha at all (alpha property that can simply go): ${stats.opaqueBlendMeshes} meshes.`);
  L.push(`- Duplicate vertices (weld): ${stats.dupVerts} across all meshes; triangles under zero-scale nodes: ${stats.hiddenTris}.`);
  L.push(`- Uncompressed textures bound by meshes: ${stats.uncompressed} files, ${fmt(stats.uncompressedMB)} MB on the GPU as RGBA8`);
  L.push(`  (${fmt(stats.uncompressedMB / 4)} to ${fmt(stats.uncompressedMB / 8)} MB as DXT5/DXT1).`);
  L.push(`- Placed models with no RootCollisionNode whose render mesh (2000+ tris) becomes the collision mesh: ${stats.noCollision}.`);
  L.push('', '## Hand fixes: seams and z-fighting (OT3-214)', '');
  L.push('Geometry defects of the placed vanilla models, found in the retail files by `handFixPlan` and fixed as data in the');
  L.push('generated hand-fix block of `meshfixes/meshfixes.yaml` (`--hand-fixes`), each entry keyed by the retail hash:', '');
  L.push('- **Seam**: a hairline crack across a flat surface. Two open edges that should be one: the faces beside them lie in one');
  L.push(`  plane and on opposite sides of the edge, and the ends are ${HF.seamMin} to ${HF.seamMax} u apart (at most ${HF.seamRel * 100}% of the edge), so the background`);
  L.push('  shows through the slit. Fixed by `vertex` entries that move the far edge\'s ends onto the near edge\'s (every vertex of that');
  L.push('  shape at that exact position), welding it. Layered surfaces (lava under magma, a web on a web) and lids are never touched.');
  L.push('- **Z-fight**: two faces of one shape over the same corners (within 0.01 u, every edge 1 u or more), facing the same way, not');
  L.push('  bit-identical, so the depth test flickers between them. Fixed by `drop_triangle` of the later face. The Imperial common');
  L.push('  interiors (`in_c_*`) share one such pair, a 5 x 5 u ceiling patch drawn twice with its texture turned.');
  L.push('', 'Only drawn static NiTriShapes are touched (no collision-only, hidden, skinned or controller-driven shape), whose name is unique in');
  L.push('the file and whose data no other shape shares. Moves are under 1 u, so collision (render mesh where there is no collision node)');
  L.push('keeps its shape; the browsers and the sim peer load the same list. A `# hand-exclude: <mesh>` line in the list keeps a mesh out.');
  L.push('The public changelogs of the Morrowind Optimization Patch and Patch for Purists were not reachable (their pages refuse automated');
  L.push('reads), so this batch comes from the retail data alone; nothing of either patch is used.', '');
  L.push(`${stats.handFixMeshes ?? 0} meshes (${stats.handPlaced ?? 0} placements), ${stats.handFixEntries ?? 0} entries: ${stats.handSeams ?? 0} seams, ${stats.handZFights ?? 0} z-fights${stats.handExcluded ? `; ${stats.handExcluded} excluded` : ''}.`, '');
  L.push(row(['mesh', 'type', 'placed', 'what was wrong', 'entries']));
  L.push(row(['---', '---', '---:', '---', '---:']));
  for (const f of handFixes) L.push(row([`\`${f.path}\``, [...f.types].sort().join('/'), f.count, f.why.join('; ').replace(/\|/g, '/'), f.plan.fixes.length]));
  L.push('', 'How to apply: entries in the load-time fix table (`Nif::MeshFixList`, `meshfixes/meshfixes.yaml`, see');
  L.push('`docs/MESH-FIXES.md`), never replacement NIFs. Draw-call merges are the atlas pass (OT3-211), not hand fixes.');
  L.push('');
  return L.join('\n');
}

// --------------------------------------------------------------------------------------- main

export function run({ dataDir, top = 100, exclude = new Set(), handExclude = new Set(), collisionExclude = new Set() }) {
  const bsas = ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(dataDir, n)).filter(existsSync);
  const esms = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((n) => join(dataDir, n)).filter(existsSync);
  if (!bsas.length) throw new Error(`${dataDir}: no retail BSA`);
  const vfs = openArchives(bsas);
  try {
    const texCache = new Map();
    const tex = (file) => {
      const p = resolveTexture(file, (n) => vfs.files.has(n)); if (!p) return null;
      if (!texCache.has(p)) {
        const info = textureInfo(vfs.read(p, 128) ?? Buffer.alloc(0), p) ?? { w: 0, h: 0, format: '?', alpha: false, gpuBytes: 0 };
        if (info.format === 'DXT3' || info.format === 'DXT5') info.partial = partialAlpha(vfs.read(p, 128 + Math.ceil(info.w / 4) * Math.ceil(info.h / 4) * 16), info);
        texCache.set(p, info);
      }
      return { path: p, info: texCache.get(p) };
    };
    const stats = { nifs: 0, walked: 0, stopped: 0, errors: 0, stoppedTypes: '' };
    const stoppedTypes = new Map();
    const meshes = [];
    const textureFixes = [];
    for (const name of [...vfs.files.keys()].sort()) {
      if (!name.endsWith('.nif')) continue;
      stats.nifs++;
      const buf = vfs.read(name);
      const nif = parseNif(buf);
      if (nif.error) stats.errors++; else if (nif.stoppedAt) { stats.stopped++; stoppedTypes.set(nif.stoppedAt, (stoppedTypes.get(nif.stoppedAt) ?? 0) + 1); } else stats.walked++;
      // OT3-1075: the texture remaps (every vanilla NIF, placed or not), before analyseNif.
      const tplan = textureFixPlan(nif, (n) => vfs.files.has(n));
      if (tplan.fixes.length || tplan.unmapped.length) textureFixes.push({ path: name, hash: nifHashHex(buf), plan: tplan });
      meshes.push({ path: name, m: analyseNif(nif, tex, name) });
    }
    stats.stoppedTypes = [...stoppedTypes].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} x${n}`).join(', ');
    const share = new Map();
    for (const { m } of meshes) for (const p of m.textures.keys()) share.set(p, (share.get(p) ?? 0) + 1);
    const placements = esms.length ? countPlacements(recordsOf(esms)) : new Map();
    stats.placedModels = 0; stats.refs = 0;
    for (const e of placements.values()) { stats.placedModels++; stats.refs += e.count; }
    for (const r of meshes) {
      r.s = scoreMesh(r.m, (p) => share.get(p) ?? 1);
      const pl = placements.get(r.path); r.count = pl?.count ?? 0; r.types = pl?.types ?? new Set();
      r.world = r.s.frame * r.count + r.s.texMB;
      // Placed objects other than actors collide with their mesh (actors use a capsule).
      r.collides = r.count > 0 && [...r.types].some((t) => ['STAT', 'ACTI', 'DOOR', 'CONT', 'LIGH'].includes(t));
      if (r.collides && !r.m.hasCollisionNode && r.m.collisionTris >= 2000) r.s.reasons.push(`no collision node: its ${r.m.collisionTris} render tris are the collision mesh`);
    }
    // x*.nif twins (the animated copy the engine loads beside the base model) fold into the base.
    const twin = (p) => { const i = p.lastIndexOf('\\') + 1; return p[i] === 'x' && vfs.files.has(p.slice(0, i) + p.slice(i + 1)); };
    const perCopy = meshes.filter((r) => !twin(r.path)).sort((a, b) => b.s.score - a.s.score || a.path.localeCompare(b.path));
    const world = meshes.filter((r) => r.count > 0 && !r.types.has('CREA')).sort((a, b) => b.world - a.world || a.path.localeCompare(b.path));
    const tw = world.slice(0, top);
    stats.topDraws = tw.reduce((a, r) => a + r.m.draws * r.count, 0);
    stats.testedDraws = tw.reduce((a, r) => a + r.m.drawsTested * r.count, 0);
    stats.atlasDraws = tw.reduce((a, r) => a + r.m.drawsAtlas * r.count, 0);
    stats.testableMeshes = meshes.filter((r) => r.m.testable).length;
    stats.testablePlaced = meshes.filter((r) => r.m.testable && r.count).length;
    stats.opaqueBlendMeshes = meshes.filter((r) => [...r.m.findings].some((f) => f.startsWith('alpha blending on an opaque'))).length;
    stats.dupVerts = meshes.reduce((a, r) => a + r.m.dupVerts, 0);
    stats.hiddenTris = meshes.reduce((a, r) => a + r.m.hiddenTris, 0);
    let unc = 0, uncB = 0;
    for (const [p, t] of texCache) if (share.has(p) && !/^DXT/.test(t.format)) { unc++; uncB += t.gpuBytes; }
    stats.uncompressed = unc; stats.uncompressedMB = uncB / 1048576;
    stats.noCollision = meshes.filter((r) => r.collides && !r.m.hasCollisionNode && r.m.collisionTris >= 2000).length;
    // OT3-964: the alpha fixes, for every mesh the two top tables give an "alpha test instead" row
    // (blended shapes on binary alpha), in world-cost order, less the excluded ones.
    const named = [...new Set([...world.slice(0, top), ...perCopy.slice(0, top)])];
    const alphaFixes = [];
    stats.alphaExcluded = 0;
    for (const r of named) {
      if (exclude.has(r.path)) { if (alphaFixPlan(r.m)) stats.alphaExcluded++; continue; }
      const plan = alphaFixPlan(r.m);
      if (plan) alphaFixes.push({ path: r.path, hash: nifHashHex(vfs.read(r.path)), plan, r, why: `${r.m.testable} sorted blended shape${r.m.testable > 1 ? 's' : ''} on binary alpha; draws ${r.m.draws} -> ${r.m.drawsTested}` });
    }
    stats.alphaFixMeshes = alphaFixes.length;
    // OT3-1131: every other mesh the same rule fixes (our MOP rebuild's flora pass).
    const mopAlpha = mopAlphaFixes(meshes, new Set(alphaFixes.map((f) => f.path)), exclude);
    for (const f of mopAlpha) f.hash = nifHashHex(vfs.read(f.path));
    stats.mopAlphaMeshes = mopAlpha.length;
    stats.mopAlphaPlaced = mopAlpha.filter((f) => f.r.count).length;
    stats.mopAlphaRefs = mopAlpha.reduce((a, f) => a + f.r.count, 0);
    stats.mopAlphaDraws = mopAlpha.reduce((a, f) => a + f.r.m.draws * f.r.count, 0);
    stats.mopAlphaDrawsAfter = mopAlpha.reduce((a, f) => a + f.r.m.drawsTested * f.r.count, 0);
    // OT3-1131: the flora collision pass, most placed first.
    const mopCollision = [];
    for (const r of meshes.filter((x) => x.count > 0 && isCollisionFlora(x.path, x.types)).sort((a, b) => b.count - a.count || a.path.localeCompare(b.path))) {
      const buf = vfs.read(r.path);
      const plan = collisionFixPlan(parseNif(buf));
      if (plan && collisionExclude.has(r.path)) { stats.mopCollisionExcluded = (stats.mopCollisionExcluded ?? 0) + 1; continue; }
      if (plan) mopCollision.push({ path: r.path, hash: nifHashHex(buf), plan, count: r.count });
    }
    stats.mopCollisionMeshes = mopCollision.length;
    stats.mopCollisionRefs = mopCollision.reduce((a, f) => a + f.count, 0);
    stats.mopCollisionTris = mopCollision.reduce((a, f) => a + f.plan.leafTris, 0);
    stats.alphaFixFlora = alphaFixes.filter((f) => isFlora(f.path)).length;
    // OT3-214: the hand fixes (seams, z-fights) of every placed model, most placed first.
    const handFixes = [];
    stats.handExcluded = 0;
    for (const r of meshes.filter((x) => x.count > 0 && !x.types.has('CREA')).sort((a, b) => b.count - a.count || a.path.localeCompare(b.path))) {
      const buf = vfs.read(r.path);
      const plan = handFixPlan(parseNif(buf));
      if (!plan.fixes.length) continue;
      if (handExclude.has(r.path)) { stats.handExcluded++; continue; }
      const why = [];
      if (plan.seams.length) {
        const names = [...new Set(plan.seams.flatMap((x) => [x.a, x.b]))];
        why.push(`${plan.seams.length} hairline seam${plan.seams.length > 1 ? 's' : ''} on a flat face, gap up to ${Math.max(...plan.seams.map((x) => x.gap))} u (${names.join(', ')}): welded`);
      }
      if (plan.zfights.length) {
        const names = [...new Set(plan.zfights.map((x) => x.shape))];
        why.push(`${plan.zfights.length} z-fighting duplicate face${plan.zfights.length > 1 ? 's' : ''} (${names.join(', ')}): the later dropped`);
      }
      handFixes.push({ path: r.path, hash: nifHashHex(buf), plan, why: why.map((w) => w.replace(/\t/g, ' ')), count: r.count, types: r.types });
    }
    stats.handFixMeshes = handFixes.length;
    stats.handFixEntries = handFixes.reduce((a, f) => a + f.plan.fixes.length, 0);
    stats.handSeams = handFixes.reduce((a, f) => a + f.plan.seams.length, 0);
    stats.handZFights = handFixes.reduce((a, f) => a + f.plan.zfights.length, 0);
    stats.handPlaced = handFixes.reduce((a, f) => a + f.count, 0);
    stats.alphaFixPlaced = alphaFixes.reduce((a, f) => a + f.r.count, 0);
    stats.alphaFixDraws = alphaFixes.reduce((a, f) => a + f.r.m.draws * f.r.count, 0);
    stats.alphaFixDrawsAfter = alphaFixes.reduce((a, f) => a + f.r.m.drawsTested * f.r.count, 0);
    stats.textureFixMeshes = textureFixes.length;
    stats.textureFixEntries = textureFixes.reduce((a, f) => a + f.plan.fixes.length, 0);
    stats.textureUnmapped = [...new Set(textureFixes.flatMap((f) => f.plan.unmapped))].join(', ');
    return { stats, perCopy, world, top, alphaFixes, handFixes, textureFixes, mopAlpha, mopCollision };
  } finally { vfs.close(); }
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const dataDir = opt('--data-dir');
  if (!dataDir) { console.error('usage: node tools/mesh-cost.mjs --data-dir <Data Files> [--out file.md] [--json file] [--top 100] [--alpha-fixes meshfixes.yaml] [--hand-fixes meshfixes.yaml] [--texture-fixes meshfixes.yaml] [--mop-fixes meshfixes.yaml]\n       node tools/mesh-cost.mjs --data-dir <Data Files> --repeated [--fix-list meshfixes.yaml] [--repeated-dump file]'); process.exit(2); }
  if (args.includes('--foliage-survey')) {
    // OT3-1131 part 2: the flora leaf clumps foliage normals reach (tools/mop-foliage.mjs).
    import('./mop-foliage.mjs').then(({ foliageSurvey }) => {
      const res = foliageSurvey({ dataDir, recordsOf: () => recordsOf(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((n) => join(dataDir, n)).filter(existsSync)) });
      console.log(`${res.models} placed flora models, ${res.placements} placements, ${res.shapes} leaf shapes`);
      for (const r of res.rows.slice(0, Number(opt('--top') ?? 40))) console.log([r.count, r.shapes, r.cards, r.path].join('\t'));
    });
  } else if (args.includes('--tree-collision')) {
    // OT3-1131 part 2: how well each placed tree's collision fits its trunk (tools/mop-trees.mjs).
    import('./mop-trees.mjs').then(({ treeCollisionReport }) => {
      const rows = treeCollisionReport({ dataDir, recordsOf: () => recordsOf(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((n) => join(dataDir, n)).filter(existsSync)) });
      console.log(`${rows.length} placed tree models, ${rows.filter((r) => r.outlier).length} outliers`);
      console.log('placed\tcollision node\tcollision tris\ttrunk tris\tleaf tris\tstray p95\tstray max\tbare\toutlier\tmesh\twhy');
      for (const r of rows) console.log([r.count, r.hasRcn ? 'yes' : 'no', r.collisionTris, r.trunkTris, r.leafTris, r.strayP95, r.strayMax, r.bare, r.outlier ? 'OUTLIER' : '', r.path, r.why.join('; ')].join('\t'));
    });
  } else if (args.includes('--broken-survey')) {
    // OT3-1131 part 2: broken vanilla meshes found and what the cleanup pass's repair fixes (tools/mop-broken.mjs).
    const top = Number(opt('--top') ?? 30);
    import('./mop-broken.mjs').then(({ brokenSurvey }) => {
      const res = brokenSurvey({ dataDir, recordsOf: () => recordsOf(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((n) => join(dataDir, n)).filter(existsSync)) });
      console.log('class\tmeshes\tfound\tplaced meshes\tplacements\tfixed meshes\tfixed\tfixed placements');
      for (const [k, v] of Object.entries(res.totals)) console.log([k, v.meshes, v.items, v.placedMeshes, v.placements, v.fixedMeshes ?? '-', v.fixedItems ?? '-', v.fixedPlacements ?? '-'].join('\t'));
      for (const k of ['normalInverted', 'seamVertex', 'sliver']) {
        console.log(`\n${k}: most placed meshes fixed`);
        for (const m of res.meshes.filter((x) => x.f.fixed[k]).sort((a, b) => b.count - a.count || a.path.localeCompare(b.path)).slice(0, top)) console.log([m.count, m.f.fixed[k], m.path].join('\t'));
      }
    });
  } else if (args.includes('--merge-survey')) {
    // OT3-1131 part 2: the faithful optimizer model before and after the node collapse
    // (tools/mop-merge.mjs, which imports this file: loaded once this module has finished).
    const top = Number(opt('--top') ?? 40);
    import('./mop-merge.mjs').then(({ mergeSurvey }) => mergeSurvey({ dataDir, top })).then((res) => {
      console.log(JSON.stringify(res.totals));
      console.log('placed\tdraws\tatlas now\tatlas after\tnodes\tmesh');
      for (const r of res.rows) console.log([r.count, r.now, r.nowAtlas, r.afterAtlas, r.collapsed, r.path].join('\t'));
      console.log('\ncell\tdraws\tatlas now\tatlas after');
      for (const c of res.cells.slice(0, top)) console.log([c.cell, c.now, c.nowAtlas, c.afterAtlas].join('\t'));
    });
  } else {
  if (args.includes('--repeated')) {
    // OT3-1015: the repeated triangles the cleanup pass drops, over every vanilla NIF.
    const list = opt('--fix-list') ?? fileURLToPath(new URL('../../openmw/files/data/meshfixes/meshfixes.yaml', import.meta.url));
    const res = repeatedSurvey({ dataDir, fixList: existsSync(list) ? readFileSync(list, 'utf8') : '', dump: opt('--repeated-dump') ?? '' });
    console.log(JSON.stringify(res.stats));
    for (const m of res.meshes) console.log(`${m.dropped}\t${m.path}${m.handFixed ? '\t(hand-fixed)' : ''}`);
    process.exit(0);
  }
  const alpha = opt('--alpha-fixes');
  const hand = opt('--hand-fixes');
  const exList = alpha ?? opt('--mop-fixes');
  const res = run({ dataDir, top: Number(opt('--top') ?? 100), exclude: exList && existsSync(exList) ? alphaExcludes(readFileSync(exList, 'utf8')) : new Set(),
    handExclude: hand && existsSync(hand) ? handExcludes(readFileSync(hand, 'utf8')) : new Set(),
    collisionExclude: opt('--mop-fixes') && existsSync(opt('--mop-fixes')) ? collisionExcludes(readFileSync(opt('--mop-fixes'), 'utf8')) : new Set() });
  const md = renderMarkdown(res);
  const out = opt('--out');
  if (out) writeFileSync(out, md); else process.stdout.write(md);
  if (alpha) writeFileSync(alpha, replaceAlphaBlock(readFileSync(alpha, 'utf8'), alphaFixYaml(res.alphaFixes)));
  if (hand) writeFileSync(hand, replaceHandBlock(readFileSync(hand, 'utf8'), handFixYaml(res.handFixes)));
  const texfix = opt('--texture-fixes');
  if (texfix) {
    if (res.stats.textureUnmapped) { console.error(`texture names with no TEXTURE_REMAP entry: ${res.stats.textureUnmapped}`); process.exit(1); }
    writeFileSync(texfix, replaceTextureBlock(readFileSync(texfix, 'utf8'), textureFixYaml(res.textureFixes)));
  }
  // OT3-1131: our MOP rebuild's blocks of the same list.
  const mop = opt('--mop-fixes');
  if (mop) {
    let text = replaceBlock(readFileSync(mop, 'utf8'), alphaFixYaml(res.mopAlpha), MOP_ALPHA_BEGIN, MOP_ALPHA_END, 'OT3-1131 alpha');
    text = replaceBlock(text, collisionFixYaml(res.mopCollision), MOP_COLLISION_BEGIN, MOP_COLLISION_END, 'OT3-1131 collision');
    writeFileSync(mop, text);
  }
  const json = opt('--json');
  if (json) writeFileSync(json, JSON.stringify({ stats: res.stats, meshes: res.perCopy.map((r) => ({ path: r.path, placed: r.count, draws: r.m.draws, tris: r.m.tris, blendedTris: r.m.blendedTris, texMB: r.s.texMBTotal, score: r.s.score, world: r.world, reasons: r.s.reasons })) }, null, 1));
  console.error(JSON.stringify(res.stats));
  }
}

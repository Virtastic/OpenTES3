// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-214: tools/mesh-cost.mjs, the tool behind docs/MESH-HANDFIX.md. Synthetic NIF 4.0.0.2 and
// BSA buffers pin the parser, the loader rules it follows (what is drawn, what merges), the
// texture facts and the placement count. One test reads the retail data and skips without it.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeBsa } from '../src/core/bsa-pack';
import {
  analyseNif, canOptimize, countPlacements, openArchives, parseBsaDirectory, parseNif, partialAlpha,
  resolveTexture, run, scoreMesh, textureInfo,
// @ts-expect-error plain ESM tool, no types
} from '../tools/mesh-cost.mjs';

// ----------------------------------------------------------------- a tiny NIF 4.0.0.2 writer
const u8 = (v: number) => Buffer.from([v]);
const u16 = (v: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; };
const u32 = (v: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; };
const i32 = (v: number) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };
const f32s = (...v: number[]) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeFloatLE(x, 4 * i)); return b; };
const str = (s: string) => Buffer.concat([u32(s.length), Buffer.from(s, 'latin1')]);
const refs = (r: number[]) => Buffer.concat([u32(r.length), ...r.map(i32)]);
const objnet = (name: string, ctrl = -1, extra = -1) => Buffer.concat([str(name), i32(extra), i32(ctrl)]);
const avobject = (name: string, props: number[], o: { flags?: number; scale?: number; ctrl?: number } = {}) => Buffer.concat([
  objnet(name, o.ctrl ?? -1), u16(o.flags ?? 0), Buffer.alloc(12), f32s(1, 0, 0, 0, 1, 0, 0, 0, 1), f32s(o.scale ?? 1), Buffer.alloc(12),
  refs(props), u32(0)]);
const node = (name: string, children: number[], props: number[] = [], o = {}, type = 'NiNode') =>
  [type, Buffer.concat([avobject(name, props, o), refs(children), refs([])])] as const;
const shape = (name: string, data: number, props: number[], o = {}) =>
  ['NiTriShape', Buffer.concat([avobject(name, props, o), i32(data), i32(-1)])] as const;
// A quad (4 vertices, 2 triangles) plus `extra` triangles given as index triples.
function triData(extraTris: number[][] = [], dupVertex = false) {
  const verts = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0];
  if (dupVertex) verts.push(0, 0, 0);
  const nv = verts.length / 3;
  const normals = Array.from({ length: nv }, () => [0, 0, 1]).flat();
  const uvs = Array.from({ length: nv }, (_, i) => [verts[3 * i]!, verts[3 * i + 1]!]).flat();
  const tris = [[0, 1, 2], [0, 2, 3], ...extraTris];
  return ['NiTriShapeData', Buffer.concat([
    u16(nv), u32(1), f32s(...verts), u32(1), f32s(...normals), Buffer.alloc(16), u32(0),
    u16(1), u32(1), f32s(...uvs), u16(tris.length), u32(3 * tris.length), ...tris.flat().map(u16), u16(0)])] as const;
}
const texProp = (src: number) => ['NiTexturingProperty', Buffer.concat([
  objnet(''), u16(0), u32(2), u32(1), u32(1), i32(src), u32(3), u32(2), u32(0), Buffer.alloc(4), Buffer.alloc(2)])] as const;
const srcTex = (file: string) => ['NiSourceTexture', Buffer.concat([objnet(''), u8(1), str(file), u32(6), u32(1), u32(3), u8(1)])] as const;
const alphaProp = (flags: number) => ['NiAlphaProperty', Buffer.concat([objnet(''), u16(flags), u8(0)])] as const;
function nif(blocks: (readonly [string, Buffer])[], roots = [0]) {
  return Buffer.concat([
    Buffer.from('NetImmerse File Format, Version 4.0.0.2\n', 'latin1'), u32(0x04000002), u32(blocks.length),
    ...blocks.map(([t, b]) => Buffer.concat([str(t), b])), refs(roots)]);
}

// A tree like the vanilla flora: two opaque shapes with equal-content (but separate) texturing
// properties, three blended leaf shapes, a hidden branch, a shadow shape and a collision node.
const BLEND = 0xed; // blending on, SRC_ALPHA / ONE_MINUS_SRC_ALPHA, sorted
function sampleTree() {
  return nif([
    node('Tree', [1, 2, 3, 4, 5, 6, 13, 15, 16]), // 0
    shape('Trunk', 7, [9]), // 1
    shape('Trunk2', 8, [11]), // 2
    shape('Leaf1', 7, [17, 19]), // 3
    shape('Leaf2', 7, [17, 20]), // 4
    shape('Leaf3', 7, [17, 21]), // 5
    shape('Tri Shadow', 7, [9]), // 6 (skipped by name)
    triData([[0, 0, 1], [0, 1, 1]], true), // 7: two degenerate tris, one duplicate vertex
    triData(), // 8
    texProp(10), // 9
    srcTex('bark.tga'), // 10
    texProp(12), // 11 same content as 9
    srcTex('Bark.tga'), // 12
    node('Hidden', [14], [], { flags: 1 }), // 13
    shape('Unseen', 8, [9]), // 14
    node('', [18], [], {}, 'RootCollisionNode'), // 15
    node('Zero', [22], [], { scale: 0 }), // 16
    texProp(23), // 17: the leaves' texture
    shape('Collision', 8, []), // 18
    alphaProp(BLEND), // 19
    alphaProp(BLEND), // 20
    alphaProp(BLEND), // 21
    shape('Ghost', 8, [9]), // 22: under a zero-scale node
    srcTex('leaves.tga'), // 23
  ]);
}
const DXT1 = { w: 256, h: 256, format: 'DXT1', alpha: false, maybeAlpha: true, gpuBytes: 43691 };
const DXT3 = (partial: number) => ({ w: 256, h: 256, format: 'DXT3', alpha: true, maybeAlpha: false, gpuBytes: 87381, partial });
const texOf = (leaves: object) => (file: string) => {
  const f = file.toLowerCase();
  if (f === 'bark.tga') return { path: 'textures\\bark.dds', info: DXT1 };
  if (f === 'leaves.tga') return { path: 'textures\\leaves.dds', info: leaves };
  return null;
};

test('parseNif walks every block of a 4.0.0.2 file to the exact end and keeps the tree', () => {
  const p = parseNif(sampleTree());
  assert.equal(p.error, null);
  assert.equal(p.stoppedAt, null);
  assert.equal(p.blocks.length, 24);
  assert.deepEqual(p.roots, [0]);
  assert.deepEqual(p.blocks[0].children, [1, 2, 3, 4, 5, 6, 13, 15, 16]);
  assert.equal(p.blocks[10].file, 'bark.tga');
  assert.equal(p.blocks[7].tris.length, 12);
  assert.equal(p.blocks[19].flags, BLEND);
});

test('parseNif stops at a block type it does not read and keeps what came before; a bad header or a cut file is an error', () => {
  const buf = nif([node('Root', [1]), ['NiMadeUpBlock', Buffer.alloc(8)]]);
  const p = parseNif(buf);
  assert.equal(p.stoppedAt, 'NiMadeUpBlock');
  assert.equal(p.blocks.length, 1);
  assert.equal(parseNif(Buffer.from('Gamebryo File Format, Version 20.0.0.5\n')).error, 'not a 4.0.0.2 NIF');
  const cut = parseNif(sampleTree().subarray(0, 300));
  assert.match(cut.error, /past end of file/);
});

test('analyseNif follows the loader: hidden, shadow, collision and zero-scale shapes are not drawn; equal states merge; sorted blending never merges', () => {
  const m = analyseNif(parseNif(sampleTree()), texOf(DXT3(0.5)), 'meshes\\f\\tree.nif');
  // Drawn: Trunk, Trunk2, Leaf1-3. Trunk and Trunk2 share one state by content -> one draw;
  // each blended leaf is its own draw (transparent bin) -> 4 draws.
  assert.equal(m.shapes, 5);
  assert.equal(m.draws, 4);
  assert.equal(m.blendedShapes, 3);
  // Trunk uses data 7 (2 good tris, 2 degenerate), Trunk2 data 8 (2), leaves data 7 (2 each).
  assert.equal(m.tris, 2 + 2 + 3 * 2);
  assert.equal(m.blendedTris, 6);
  assert.equal(m.degenerate, 4 * 2);
  assert.equal(m.dupVerts, 4); // the duplicated vertex of data 7, once per drawn copy (4 shapes)
  assert.equal(m.hiddenTris, 2); // Ghost, under scale 0
  assert.ok(m.findings.has('zero-scale node hides loaded geometry'));
  assert.equal(m.hasCollisionNode, true);
  assert.equal(m.collisionTris, 2);
  assert.deepEqual([...m.textures.keys()].sort(), ['textures\\bark.dds', 'textures\\leaves.dds']);
  // Soft alpha (50% partial texels): not an alpha-test candidate.
  assert.equal(m.testable, 0);
  assert.equal(m.drawsTested, 4);
  assert.equal(m.drawsAtlas, 4);
});

test('blended shapes on binary alpha become alpha-test candidates, and then merge', () => {
  for (const leaves of [DXT1, DXT3(0.02)]) {
    const m = analyseNif(parseNif(sampleTree()), texOf(leaves), 'meshes\\f\\tree.nif');
    assert.equal(m.testable, 3);
    assert.equal(m.testableTris, 6);
    assert.equal(m.draws, 4);
    assert.equal(m.drawsTested, 2); // trunk group + the three leaves as one tested group
    assert.equal(m.drawsAtlas, 2); // trunk has no alpha property, leaves do: two states still
    assert.ok([...m.findings].some((f: string) => f.startsWith('3 sorted blended shapes on binary alpha')));
  }
});

test('the NoSorter alpha flag keeps a blended shape out of the transparent bin, so it merges', () => {
  const buf = nif([node('R', [1, 2]), shape('A', 3, [4, 5]), shape('B', 3, [4, 6]), triData(), texProp(7), alphaProp(BLEND | 0x2000), alphaProp(BLEND | 0x2000), srcTex('leaves.tga')]);
  const m = analyseNif(parseNif(buf), texOf(DXT1), 'meshes\\f\\a.nif');
  assert.equal(m.draws, 1);
  assert.equal(m.blendedShapes, 2);
  assert.equal(m.testable, 0);
});

test('x*.nif, base_anim* and skin* models skip the optimizer: one draw per shape', () => {
  assert.equal(canOptimize('meshes\\r\\xsiltstrider.nif'), false);
  assert.equal(canOptimize('meshes\\base_anim.nif'), false);
  assert.equal(canOptimize('meshes\\f\\flora_tree_01.nif'), true);
  const m = analyseNif(parseNif(sampleTree()), texOf(DXT1), 'meshes\\f\\xtree.nif');
  assert.equal(m.draws, 5);
});

test('loader warnings: an empty base texture slot, an out-of-bounds UV set, a missing texture, an unknown blend mode', () => {
  const badTex = ['NiTexturingProperty', Buffer.concat([
    objnet(''), u16(0), u32(2), u32(1), u32(1), i32(-1), u32(3), u32(2), u32(4), Buffer.alloc(4), Buffer.alloc(2)])] as const;
  const buf = nif([node('R', [1, 2]), shape('A', 3, [4]), shape('B', 3, [5, 7]), triData(), badTex, texProp(6), srcTex('nowhere.tga'), alphaProp(1 | (12 << 1))]);
  const m = analyseNif(parseNif(buf), texOf(DXT1), 'meshes\\a.nif');
  assert.ok(m.warnings.has('base texture slot in use but empty (loader warning)'));
  assert.ok(m.warnings.has('texture uses an out-of-bounds UV set (loader warning)'));
  assert.ok(m.warnings.has('missing texture nowhere.tga'));
  assert.ok(m.warnings.has('unexpected blend mode (loader warning)'));
});

test('scoreMesh: draws + tris/1000 + blended/1000 + shared texture MB + waste, with reasons', () => {
  const m = analyseNif(parseNif(sampleTree()), texOf(DXT1), 'meshes\\f\\tree.nif');
  const share = (p: string) => (p === 'textures\\bark.dds' ? 4 : 1);
  const s = scoreMesh(m, share);
  const texMB = 43691 / 1048576 / 4 + 43691 / 1048576;
  assert.ok(Math.abs(s.texMB - texMB) < 1e-9);
  assert.ok(Math.abs(s.frame - (4 + 10 / 1000 + 6 / 1000)) < 1e-9);
  assert.ok(Math.abs(s.score - (s.frame + texMB + 4 / 1000 + 2 / 1000)) < 1e-9);
  assert.ok(s.reasons.some((r: string) => r.includes('degenerate tris')));
});

// ----------------------------------------------------------------- textures and archives

function dds(four: string, w: number, h: number, pfFlags = 4) {
  const b = Buffer.alloc(128);
  b.write('DDS ', 0, 'latin1'); b.writeUInt32LE(124, 4); b.writeUInt32LE(h, 12); b.writeUInt32LE(w, 16);
  b.writeUInt32LE(32, 76); b.writeUInt32LE(pfFlags, 80); b.write(four, 84, 'latin1');
  return b;
}

test('textureInfo reads DDS, TGA and BMP headers into GPU bytes with mipmaps', () => {
  assert.deepEqual(textureInfo(dds('DXT1', 256, 128), 'a.dds'), { w: 256, h: 128, format: 'DXT1', alpha: false, maybeAlpha: true, gpuBytes: Math.round((256 * 128 * 0.5 * 4) / 3) });
  assert.equal(textureInfo(dds('DXT5', 64, 64), 'a.dds').gpuBytes, Math.round((64 * 64 * 4) / 3));
  const tga = Buffer.alloc(18); tga.writeUInt16LE(32, 12); tga.writeUInt16LE(16, 14); tga[16] = 24;
  assert.deepEqual(textureInfo(tga, 'x.tga'), { w: 32, h: 16, format: 'TGA24', alpha: false, gpuBytes: Math.round((32 * 16 * 4 * 4) / 3) });
  const bmp = Buffer.alloc(30); bmp.write('BM', 0, 'latin1'); bmp.writeInt32LE(8, 18); bmp.writeInt32LE(-8, 22); bmp.writeUInt16LE(32, 28);
  assert.equal(textureInfo(bmp, 'x.bmp').format, 'BMP32');
  assert.equal(textureInfo(Buffer.alloc(4), 'x.png'), null);
});

test('partialAlpha counts soft texels in DXT3 and DXT5 top mips', () => {
  // DXT3 4x4: one block, 16 four-bit alphas. 4 of them mid-range.
  const d3 = Buffer.concat([dds('DXT3', 4, 4), Buffer.from([0xff, 0xff, 0x00, 0x00, 0x77, 0x77, 0xff, 0xf0]), Buffer.alloc(8)]);
  assert.equal(partialAlpha(d3, { w: 4, h: 4, format: 'DXT3' }), 4 / 16);
  // DXT5 4x4: a0=255 a1=0, all indices 0 (alpha 255) -> no soft texels; index 4 everywhere -> soft.
  const d5 = (idx: number) => {
    let bits = 0n; for (let t = 0; t < 16; t++) bits |= BigInt(idx) << BigInt(3 * t);
    const ib = Buffer.alloc(6); for (let i = 0; i < 6; i++) ib[i] = Number((bits >> BigInt(8 * i)) & 0xffn);
    return Buffer.concat([dds('DXT5', 4, 4), Buffer.from([255, 0]), ib, Buffer.alloc(8)]);
  };
  assert.equal(partialAlpha(d5(0), { w: 4, h: 4, format: 'DXT5' }), 0);
  assert.equal(partialAlpha(d5(4), { w: 4, h: 4, format: 'DXT5' }), 1);
  assert.equal(partialAlpha(d3.subarray(0, 130), { w: 4, h: 4, format: 'DXT3' }), undefined);
  assert.equal(partialAlpha(d3, { w: 4, h: 4, format: 'DXT1' }), undefined);
});

test('resolveTexture follows the engine: textures\\ prefix, the .dds sibling first', () => {
  const has = (n: string) => ['textures\\tx_a.dds', 'textures\\tx_b.tga'].includes(n);
  assert.equal(resolveTexture('Tx_A.tga', has), 'textures\\tx_a.dds');
  assert.equal(resolveTexture('textures/TX_B.tga', has), 'textures\\tx_b.tga');
  assert.equal(resolveTexture('tx_c.bmp', has), null);
});

test('openArchives reads BSA v103 directories and files; a later archive wins a name', async () => {
  const dir = tmpDir('meshcost-');
  writeFileSync(join(dir, 'tree'), sampleTree());
  writeFileSync(join(dir, 'leaves'), dds('DXT1', 16, 16));
  writeFileSync(join(dir, 'leaves2'), dds('DXT5', 32, 32));
  const a = join(dir, 'a.bsa'), b = join(dir, 'b.bsa');
  await writeBsa(a, [{ name: 'meshes/f/Tree.nif', path: join(dir, 'tree'), size: sampleTree().length }, { name: 'textures/leaves.dds', path: join(dir, 'leaves'), size: 128 }]);
  await writeBsa(b, [{ name: 'textures/leaves.dds', path: join(dir, 'leaves2'), size: 128 }]);
  const head = readFileSync(a);
  const parsed = parseBsaDirectory(head);
  assert.deepEqual([...parsed.files.keys()].sort(), ['meshes\\f\\tree.nif', 'textures\\leaves.dds']);
  assert.throws(() => parseBsaDirectory(Buffer.alloc(12)), /not a TES3 BSA/);
  const vfs = openArchives([a, b]);
  try {
    assert.deepEqual(vfs.read('meshes\\f\\tree.nif'), sampleTree());
    assert.equal(textureInfo(vfs.read('textures\\leaves.dds', 128), 'leaves.dds').format, 'DXT5');
    assert.equal(vfs.read('nothing'), undefined);
  } finally { vfs.close(); }
});

// ----------------------------------------------------------------- placements

const sub = (name: string, data: Buffer) => [name, data] as [string, Buffer];
const z = (s: string) => Buffer.from(s + '\0', 'latin1');
const rec = (type: string, subs: [string, Buffer][], flags = 0) => ({ type, flags, subs });

test('countPlacements counts CELL refs per model across files: edits replace, DELE removes, MVRF moves count once', () => {
  const records = [
    { ...rec('TES3', []), fileName: 'Morrowind.esm' },
    rec('STAT', [sub('NAME', z('rock_01')), sub('MODL', z('F\\Rock_01.NIF'))]),
    rec('CONT', [sub('NAME', z('barrel')), sub('MODL', z('o/barrel.nif'))]),
    rec('CELL', [sub('NAME', z('')), sub('DATA', Buffer.alloc(12)),
      sub('FRMR', u32(1)), sub('NAME', z('rock_01')),
      sub('FRMR', u32(2)), sub('NAME', z('Rock_01')),
      sub('FRMR', u32(3)), sub('NAME', z('barrel')),
      sub('FRMR', u32(4)), sub('NAME', z('unknown_thing'))]),
    { ...rec('TES3', [sub('MAST', z('Morrowind.esm')), sub('DATA', Buffer.alloc(8))]), fileName: 'Tribunal.esm' },
    rec('CELL', [sub('NAME', z('')), sub('DATA', Buffer.alloc(12)),
      sub('FRMR', u32((1 << 24) | 2)), sub('NAME', z('rock_01')), sub('DELE', Buffer.alloc(4)), // removes Morrowind ref 2
      sub('FRMR', u32((1 << 24) | 3)), sub('NAME', z('rock_01')), // Morrowind ref 3 now a rock
      sub('MVRF', u32((1 << 24) | 1)), sub('FRMR', u32((1 << 24) | 1)), sub('NAME', z('rock_01')), // moved, same ref
      sub('FRMR', u32(1)), sub('NAME', z('barrel'))]), // Tribunal's own ref 1
  ];
  const out = countPlacements(records);
  assert.equal(out.get('meshes\\f\\rock_01.nif').count, 2);
  assert.deepEqual([...out.get('meshes\\f\\rock_01.nif').types], ['STAT']);
  assert.equal(out.get('meshes\\o\\barrel.nif').count, 1);
  assert.equal(out.size, 2);
});

// ----------------------------------------------------------------- the retail data

const MWDATA = process.env['OMW_MWDATA'] ?? join(fileURLToPath(new URL('../../play/mwdata', import.meta.url)));
test('retail: every vanilla NIF walks to its end, and the flora rank where docs/MESH-HANDFIX.md says', { skip: !existsSync(join(MWDATA, 'Morrowind.bsa')) && 'no retail data (play/mwdata)' }, () => {
  const res = run({ dataDir: MWDATA, top: 100 });
  assert.equal(res.stats.errors, 0);
  assert.equal(res.stats.stopped, 0);
  assert.ok(res.stats.nifs > 7000);
  assert.ok(res.stats.refs > 300000);
  const chokeweed = res.world.find((r: { path: string }) => r.path === 'meshes\\o\\flora_chokeweed_01.nif');
  assert.ok(chokeweed && chokeweed.m.draws > 10 && chokeweed.m.drawsTested < chokeweed.m.draws);
  assert.ok(res.world.slice(0, 20).includes(chokeweed));
});

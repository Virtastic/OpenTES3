// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-214: tools/mesh-cost.mjs, the tool behind docs/MESH-HANDFIX.md. Synthetic NIF 4.0.0.2 and
// BSA buffers pin the parser, the loader rules it follows (what is drawn, what merges), the
// texture facts and the placement count. One test reads the retail data and skips without it.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeBsa } from '../src/core/bsa-pack';
import {
  ALPHA_BEGIN, ALPHA_END, HAND_BEGIN, HAND_END, alphaExcludes, alphaFixPlan, applyHandFixes, f32str, handExcludes, handFixPlan, handFixYaml, parseHandBlock, replaceHandBlock, alphaFixYaml, analyseNif, canOptimize, countPlacements, isFlora, murmur3x64,
  nifHashHex, openArchives, parseBsaDirectory, parseNif, partialAlpha, replaceAlphaBlock, resolveTexture, run, alphaFringe, alphaMap,
  scoreMesh, textureInfo, repeatedTrianglePlan, repeatedSurvey,
// @ts-expect-error plain ESM tool, no types
} from '../tools/mesh-cost.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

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
  srcMatch(cut.error, /past end of file/);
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

// ----------------------------------------------------------------- OT3-964: the alpha fixes

test('alphaFixPlan: every sorted blended shape on binary alpha -> one alpha fix for the whole mesh', () => {
  const m = analyseNif(parseNif(sampleTree()), texOf(DXT1), 'meshes\\f\\tree.nif');
  assert.deepEqual(m.blendShapes, [{ name: 'Leaf1', testable: true }, { name: 'Leaf2', testable: true }, { name: 'Leaf3', testable: true }]);
  assert.deepEqual(alphaFixPlan(m), { all: true, shapes: [] });
  // Soft alpha (50% partial texels): nothing to fix.
  const soft = analyseNif(parseNif(sampleTree()), texOf(DXT3(0.5)), 'meshes\\f\\tree.nif');
  assert.equal(soft.blendShapes.length, 3);
  assert.equal(alphaFixPlan(soft), null);
});

test('alphaFixPlan: a mesh with soft blended shapes names its binary ones, minus a name a soft shape shares', () => {
  const buf = nif([
    node('R', [1, 2, 3, 4]), // 0
    shape('Leaf A', 5, [6, 10]), // 1 binary
    shape('Leaf B', 5, [6, 10]), // 2 binary
    shape('Soft', 5, [7, 10]), // 3 soft
    shape('leaf b', 5, [7, 10]), // 4 soft, the same name as Leaf B to the engine (case-insensitive)
    triData(), // 5
    texProp(8), // 6
    texProp(9), // 7
    srcTex('leaves.tga'), // 8
    srcTex('soft.tga'), // 9
    alphaProp(BLEND), // 10
  ]);
  const tex = (file: string) => (file === 'leaves.tga' ? { path: 'textures\\leaves.dds', info: DXT1 }
    : file === 'soft.tga' ? { path: 'textures\\soft.dds', info: DXT3(0.5) } : null);
  const m = analyseNif(parseNif(buf), tex, 'meshes\\f\\mixed.nif');
  assert.equal(m.testable, 2);
  assert.equal(m.softBlend, 2);
  assert.deepEqual(alphaFixPlan(m), { all: false, shapes: ['Leaf A'] });
});

test('nifHashHex is NIFFile::mHash as Nif::hashToHex prints it (MurmurHash3_x64_128 chained over 4096-byte blocks)', () => {
  // Vectors from openmw/extern/smhasher/MurmurHash3.cpp driven the way Files::getHash drives it
  // (g++, x86-64), over bytes (i * 31 + 7) & 255.
  const vectors: [number, string][] = [
    [0, '00000000000000000000000000000000'], [1, '17bd72899d9027c4dd99b1452a70155c'],
    [7, '1cb9d9c2fcfd143f4f20f19810fdeb01'], [8, '5dafa33e0c1327d932687efbb44cabee'],
    [9, 'e43bfbfbf3430f32a2f746d02d1773a3'], [15, '17ab8267b5f475375e412bb1809d296c'],
    [16, '14da89f6eb796b468a8505b8028b548c'], [17, '24e59d30842f32eb1b4828271fa02a08'],
    [31, '69059632da93db491e6cdc33601eb290'], [4095, '4b931cc3c74957c5fbec04f258258700'],
    [4096, 'f68527d238bc3eab6716becc9c4d58d6'], [4097, '0a3b0b026336fe40b56af5434ab68142'],
    [10000, 'cd4b4ad47b451c358a59070a9287a6f4'],
  ];
  for (const [len, hex] of vectors) {
    const b = Buffer.alloc(len); for (let i = 0; i < len; i++) b[i] = (i * 31 + 7) & 255;
    assert.equal(nifHashHex(b), hex, `length ${len}`);
  }
  assert.ok(vectors.some(([n]) => n > 4096)); // the chaining across blocks is covered
  assert.deepEqual(murmur3x64(Buffer.alloc(0), [0n, 0n]), [0n, 0n]);
});

test('alphaFixYaml and replaceAlphaBlock write the generated block between its markers only', () => {
  const lines = alphaFixYaml([
    { path: 'meshes\\f\\flora_tree_01.nif', hash: 'ab', plan: { all: true, shapes: [] }, why: '2 shapes' },
    { path: 'meshes\\o\\flora_x.nif', hash: 'cd', plan: { all: false, shapes: ['Tri Leaf 01', 'odd: name', 'yes'] } },
  ]);
  assert.deepEqual(lines, [
    '  - mesh: meshes/f/flora_tree_01.nif', '    hash: ab', '    # 2 shapes', '    fixes:', '      - alpha: test',
    '  - mesh: meshes/o/flora_x.nif', '    hash: cd', '    fixes:', '      - {alpha: test, shape: Tri Leaf 01}',
    '      - {alpha: test, shape: "odd: name"}', '      - {alpha: test, shape: "yes"}',
  ]);
  const text = `version: 1\nmeshes:\n  - mesh: hand.nif\n    fixes: []\n${ALPHA_BEGIN}\n  - mesh: old.nif\n${ALPHA_END}\n# tail\n`;
  const out = replaceAlphaBlock(text, lines.slice(0, 5));
  assert.equal(out, `version: 1\nmeshes:\n  - mesh: hand.nif\n    fixes: []\n${ALPHA_BEGIN}\n${lines.slice(0, 5).join('\n')}\n${ALPHA_END}\n# tail\n`);
  assert.equal(replaceAlphaBlock(out, lines.slice(0, 5)), out); // idempotent
  assert.throws(() => replaceAlphaBlock('version: 1\nmeshes: []\n', lines), /markers are missing/);
  assert.equal(isFlora('meshes\\f\\flora_tree_01.nif'), true);
  assert.equal(isFlora('meshes\\i\\in_cave_plant00.nif'), true);
  assert.equal(isFlora('meshes\\f\\furn_de_tapestry_10.nif'), false);
});


const REPO = fileURLToPath(new URL('../../', import.meta.url));
const MESHFIXES = join(REPO, 'openmw/files/data/meshfixes/meshfixes.yaml');
const HANDFIX = join(REPO, 'docs/MESH-HANDFIX.md');
test('alphaExcludes: the per-entry switch, comment lines outside the block that survive a regeneration', () => {
  const text = `# alpha-exclude: meshes/f/flora_tree_01.nif  cut edges looked wrong\n  #   alpha-exclude: Meshes\\X\\Ex_De_Shack_01.NIF\nversion: 1\n# not: alpha-exclude meshes/f/x.nif\n`;
  assert.deepEqual([...alphaExcludes(text)], ['meshes\\f\\flora_tree_01.nif', 'meshes\\x\\ex_de_shack_01.nif']);
  assert.equal(alphaExcludes('').size, 0);
  // The shipped list documents the switch and excludes nothing yet.
  if (existsSync(MESHFIXES)) assert.equal(alphaExcludes(readFileSync(MESHFIXES, 'utf8')).size, 0);
});

test('the shipped alpha block: every row of docs/MESH-HANDFIX.md marked "alpha test instead", each with its retail hash',
  { skip: !(existsSync(MESHFIXES) && existsSync(HANDFIX)) && 'no openmw/ or docs/ beside server/' }, () => {
  const yaml = readFileSync(MESHFIXES, 'utf8');
  const a = yaml.indexOf(ALPHA_BEGIN), b = yaml.indexOf(ALPHA_END);
  assert.ok(a > yaml.indexOf('\nmeshes:\n') && b > a, 'the generated block sits inside meshes:');
  const block = yaml.slice(a + ALPHA_BEGIN.length, b).split('\n').filter((l) => l.trim() !== '');
  const doc = readFileSync(HANDFIX, 'utf8').split('\n');
  const meshes = block.filter((l) => l.startsWith('  - mesh: ')).map((l) => l.slice('  - mesh: '.length));
  assert.ok(meshes.length >= 20, `${meshes.length} meshes`);
  assert.equal(new Set(meshes).size, meshes.length);
  for (const mesh of meshes) {
    const rows = doc.filter((l) => l.includes(`\`${mesh.replace(/\//g, '\\')}\``));
    assert.ok(rows.length, `${mesh} is not in docs/MESH-HANDFIX.md`);
    assert.ok(rows.every((r) => r.includes('alpha test instead')), `${mesh}: not an "alpha test instead" row`);
  }
  // OT3-964 (2026-11-30): all of them, not only the flora; every such row of the doc is listed.
  const rowMeshes = new Set(doc.filter((l) => l.startsWith('| ') && l.includes('alpha test instead')).map((l) => /`(meshes\\[^`]+)`/.exec(l)?.[1]?.replace(/\\/g, '/')));
  assert.deepEqual([...rowMeshes].sort(), [...meshes].sort());
  assert.ok(meshes.some((m) => !isFlora(m.replace(/\//g, '\\'))), 'the tapestries, tents, shacks and ship are listed too');
  for (const l of block) {
    if (l.startsWith('    hash: ')) srcMatch(l, /^    hash: [0-9a-f]{32}$/);
    else if (l.startsWith('      - ')) srcMatch(l, /^      - (alpha: test|\{alpha: test, shape: .+\})$/);
    else srcMatch(l, /^(  - mesh: meshes\/[a-z0-9_/]+\.nif|    # .*|    fixes:)$/);
  }
  assert.equal(block.filter((l) => l.startsWith('    hash: ')).length, meshes.length);
});

// ----------------------------------------------------------------- OT3-214 hand fixes

/** NiTriShapeData with the given vertices (flat xyz) and triangles. */
function meshData(verts: number[], tris: number[][]) {
  const nv = verts.length / 3;
  const normals = Array.from({ length: nv }, () => [0, 0, 1]).flat();
  return ['NiTriShapeData', Buffer.concat([
    u16(nv), u32(1), f32s(...verts), u32(1), f32s(...normals), Buffer.alloc(16), u32(0),
    u16(0), u32(0), u16(tris.length), u32(3 * tris.length), ...tris.flat().map(u16), u16(0)])] as const;
}
function defectNif() {
  return nif([
    node('Room', [1, 2, 3, 4, 5, 6]), // 0
    // Floor: two quads in one plane with a 0.1 u slit between x = 10 and x = 10.1 (a seam).
    shape('Floor', 7, []), // 1
    // Lava under magma: the same quad twice, 0.5 u apart (a layer, never a seam).
    shape('Lava', 8, []), // 2
    shape('Magma', 9, []), // 3
    // Ceiling: one face twice, a corner 0.001 u off (a z-fight), and one bit-identical copy (not).
    shape('Ceiling', 10, []), // 4
    // A 0.002 u marker quad: its two triangles fit inside 0.01 u (not a z-fight).
    shape('Tri AttachLight', 11, []), // 5
    shape('Floor', 12, []), // 6: a second "Floor" elsewhere: names must be unique, so not touched
    meshData([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 10.1, 0, 0, 20, 0, 0, 20, 10, 0, 10.1, 10, 0], [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7]]), // 7
    meshData([100, 0, 0, 110, 0, 0, 110, 10, 0, 100, 10, 0], [[0, 1, 2], [0, 2, 3]]), // 8
    meshData([100, 0, 0.5, 110, 0, 0.5, 110, 10, 0.5, 100, 10, 0.5], [[0, 1, 2], [0, 2, 3]]), // 9
    meshData([0, 0, 5, 10, 0, 5, 10, 10, 5, 0.001, 0, 5, 10, 0, 5, 10, 10, 5, 0, 0, 5], [[0, 1, 2], [3, 4, 5], [6, 4, 5]]), // 10
    meshData([0, 0, 0, 0.002, 0, 0, 0.002, 0.002, 0, 0, 0.002, 0], [[0, 1, 2], [0, 2, 3]]), // 11
    meshData([0, 0, 0, 1, 0, 0, 1, 1, 0], [[0, 1, 2]]), // 12
  ]);
}

// OT3-1015: the cleanup pass's repeated-triangle rule, the same as Nif::dropRepeatedTriangles
// (testcleanup.cpp; NifCleanupRetail checks both agree on every retail shape).
test('repeatedTrianglePlan: the later copy in the same winding goes; back faces, other UVs, collision and shared data stay', () => {
  const buf = nif([
    node('Root', [1, 2, 3, 4, 5]), // 0
    shape('A', 6, []), // 1
    shape('Ctrl', 7, [], { ctrl: 6 }), // 2: controlled: the very same indices only
    node('Collision', [8], [], {}, 'RootCollisionNode'), // 3
    shape('S1', 9, []), // 4
    shape('S2', 9, []), // 5: shares 9 with S1
    // 6: copy, rotated copy, back face, a copy on vertex 4 (vertex 0 again, every attribute equal), a degenerate one
    triData([[0, 1, 2], [2, 0, 1], [0, 2, 1], [4, 1, 2], [0, 0, 1]], true),
    triData([[4, 1, 2], [1, 2, 0]], true), // 7
    shape('Coll', 10, []), // 8
    triData([[0, 1, 2]]), // 9
    triData([[0, 1, 2]]), // 10
  ]);
  const plan = repeatedTrianglePlan(parseNif(buf));
  assert.deepEqual(plan.map((p: Any) => [p.name, p.sameIndicesOnly, p.dropped, [...p.tris]]), [
    ['A', false, [2, 3, 5], [0, 1, 2, 0, 2, 3, 0, 2, 1]],
    ['Ctrl', true, [3], [0, 1, 2, 0, 2, 3, 4, 1, 2]],
  ]);
  // A copy whose vertex differs in its UV is another triangle (it would draw another texel).
  const uv = parseNif(nif([node('Root', [1]), shape('A', 2, []), triData([[4, 1, 2]], true)]));
  uv.blocks[2].uvs[8] = 0.5;
  assert.deepEqual(repeatedTrianglePlan(uv), []);
  // all: every shape the rule reaches, with or without copies.
  assert.deepEqual(repeatedTrianglePlan(parseNif(buf), { all: true }).map((p: Any) => p.name), ['A', 'Ctrl']);
});

test('handFixPlan: a slit across a flat face is welded, a z-fight dropped; layers, exact copies, markers and ambiguous names left alone', () => {
  // With a unique name the floor's slit is found; the second "Floor" makes the name ambiguous.
  const ambiguous = handFixPlan(parseNif(defectNif()));
  assert.equal(ambiguous.seams.length, 0, 'MeshFixList finds a shape by name, first match: a shared name is never fixed');
  const buf = defectNif();
  const at = buf.lastIndexOf(Buffer.from('Floor', 'latin1'));
  buf.write('Flor2', at, 'latin1');
  const p = parseNif(buf);
  const plan = handFixPlan(p);
  assert.deepEqual(plan.seams.map((x: Any) => [x.a, x.b, x.gap]), [['Floor', 'Floor', 0.1]]);
  // The far edge's ends (x = 10.1) move onto the near edge's (x = 10), as float32.
  assert.deepEqual(plan.fixes.filter((f: Any) => f.vertex !== undefined).map((f: Any) => [f.shape, f.vertex, f.position.map(f32str).join(',')]).sort(),
    [['Floor', 4, '10,0,0'], ['Floor', 7, '10,10,0']]);
  assert.deepEqual(plan.zfights.map((z: Any) => [z.shape, z.keep, z.drop]), [['Ceiling', 0, 1]], 'the 0.001 u copy flickers; the bit-identical one does not');
  assert.ok(!plan.fixes.some((f: Any) => /Lava|Magma|AttachLight/.test(f.shape)));
  // Applied the way Nif::applyMeshFixes does, nothing is left to fix.
  assert.deepEqual(applyHandFixes(p, plan.fixes), { applied: plan.fixes.length, skipped: 0 });
  const again = handFixPlan(p);
  assert.deepEqual([again.seams.length, again.zfights.length], [0, 0]);
  // The YAML round trip: the block the tool writes reads back as the same entries.
  const lines = handFixYaml([{ path: 'meshes\\i\\in_test.nif', hash: 'ab', plan, why: ['a slit'] }]);
  const text = `version: 1\nmeshes:\n${HAND_BEGIN}\n${HAND_END}\n`;
  const out = replaceHandBlock(text, lines);
  const back = parseHandBlock(out);
  assert.equal(back.length, 1);
  assert.equal(back[0].mesh, 'meshes/i/in_test.nif');
  assert.deepEqual(back[0].fixes.map((f: Any) => JSON.stringify(f)).sort(), plan.fixes.map((f: Any) => JSON.stringify(f.position ? { ...f, position: f.position.map((x: number) => Number(f32str(x))) } : f)).sort());
  assert.equal(replaceHandBlock(out, lines), out, 'idempotent');
  assert.throws(() => replaceHandBlock('version: 1\nmeshes: []\n', lines), /hand-fix markers are missing/);
  assert.deepEqual([...handExcludes('#   hand-exclude: meshes/I/X.nif  why\n# alpha-exclude: meshes/y.nif\n')], ['meshes\\i\\x.nif']);
});

test('f32str: the shortest decimal that reads back as the same float32', () => {
  for (const x of [0, 1, -0.107032776, 892.87366, 1e-7, 123456.789, Math.fround(0.1)]) assert.equal(Math.fround(Number(f32str(x))), Math.fround(x), String(x));
  assert.equal(f32str(10.000000001), '10');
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
  const res = run({ dataDir: MWDATA, top: 100, exclude: existsSync(MESHFIXES) ? alphaExcludes(readFileSync(MESHFIXES, 'utf8')) : new Set() });
  assert.equal(res.stats.errors, 0);
  assert.equal(res.stats.stopped, 0);
  assert.ok(res.stats.nifs > 7000);
  assert.ok(res.stats.refs > 300000);
  const chokeweed = res.world.find((r: { path: string }) => r.path === 'meshes\\o\\flora_chokeweed_01.nif');
  assert.ok(chokeweed && chokeweed.m.draws > 10 && chokeweed.m.drawsTested < chokeweed.m.draws);
  assert.ok(res.world.slice(0, 20).includes(chokeweed));
  // OT3-964: the shipped alpha block is what the tool generates from these files.
  if (existsSync(MESHFIXES)) {
    const yaml = readFileSync(MESHFIXES, 'utf8');
    assert.equal(replaceAlphaBlock(yaml, alphaFixYaml(res.alphaFixes)), yaml, 'meshfixes.yaml is stale: rerun mesh-cost.mjs --alpha-fixes');
    assert.ok(res.alphaFixes.some((f: { path: string }) => f.path === 'meshes\\o\\flora_chokeweed_01.nif'));
    // OT3-214: the hand-fix block is what the tool generates, every entry applies to its retail
    // file (hash, shape, index) the way Nif::applyMeshFixes does, and leaves no seam or z-fight.
    assert.equal(replaceHandBlock(yaml, handFixYaml(res.handFixes)), yaml, 'meshfixes.yaml hand fixes are stale: rerun mesh-cost.mjs --hand-fixes');
    const vfs = openArchives(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(MWDATA, n)).filter(existsSync));
    try {
      const entries = parseHandBlock(yaml);
      assert.equal(entries.length, res.handFixes.length);
      assert.ok(entries.length >= 20, `${entries.length} hand-fixed meshes`);
      for (const e of entries) {
        const buf = vfs.read(e.mesh.replace(/\//g, '\\'));
        assert.ok(buf, e.mesh);
        assert.equal(nifHashHex(buf), e.hash, `${e.mesh}: the retail hash`);
        const p = parseNif(buf);
        assert.deepEqual(applyHandFixes(p, e.fixes), { applied: e.fixes.length, skipped: 0 }, e.mesh);
        const left = handFixPlan(p);
        const planned = handFixPlan(parseNif(buf));
        assert.deepEqual([left.seams.length, left.zfights.length], [0, 0], `${e.mesh}: fixed${planned.seamsLeft ? ` (${planned.seamsLeft} seams the weld could not take stay as they are)` : ''}`);
      }
    } finally { vfs.close(); }
  }
});

test('retail: the repeated triangles the cleanup pass drops, and none of them is a hand fix\'s (OT3-1015)', { skip: !existsSync(join(MWDATA, 'Morrowind.bsa')) && 'no retail data (play/mwdata)' }, () => {
  const yaml = existsSync(MESHFIXES) ? readFileSync(MESHFIXES, 'utf8') : '';
  const { stats, meshes } = repeatedSurvey({ dataDir: MWDATA, fixList: yaml });
  assert.ok(stats.nifs > 7000);
  // 2026-11-30: 209 meshes, 1165 triangles, of 3.5 M in 31198 reached shapes.
  assert.ok(stats.meshes >= 150 && stats.meshes <= 300, `${stats.meshes} meshes`);
  assert.ok(stats.dropped >= 1000 && stats.dropped <= 2000, `${stats.dropped} triangles`);
  const at = (p: string) => meshes.find((m: Any) => m.path === p);
  assert.ok(at('meshes\\x\\ex_dae_mehrunesdagon.nif')?.dropped >= 80);
  assert.ok(at('meshes\\x\\ex_dae_sheogorath.nif')?.dropped >= 40);
  if (yaml) {
    // Every hand-fixed mesh is the retail file the list names, and applying its entries first
    // (as the engine does) changes nothing the rule drops: a hand fix never removes a repeat,
    // and the rule never touches a face a hand fix is about.
    assert.equal(stats.handMeshes, parseHandBlock(yaml).length);
    assert.equal(stats.handChanged, 0);
    for (const m of meshes) if (m.handFixed) assert.equal(m.dropped, m.before, m.path);
  }
});

// ----------------------------------------------------------------- OT3-1126 soft-alpha rows

/** A DXT3 texture of w x h (multiples of 4) whose alpha is alphaAt(x, y) (0-15 per texel). */
function dxt3(w: number, h: number, alphaAt: (x: number, y: number) => number): Buffer {
  const blocks: Buffer[] = [];
  for (let by = 0; by < h / 4; by++) {
    for (let bx = 0; bx < w / 4; bx++) {
      const a = Buffer.alloc(8);
      for (let t = 0; t < 16; t++) { const v = alphaAt(bx * 4 + (t & 3), by * 4 + (t >> 2)) & 15; a[t >> 1] = a[t >> 1]! | (t & 1 ? v << 4 : v); }
      blocks.push(a, Buffer.alloc(8));
    }
  }
  return Buffer.concat([dds('DXT3', w, h), ...blocks]);
}

test('alphaMap and alphaFringe: a card\'s soft rim is fringe, a translucent patch is not; the test threshold keeps the near-solid ones', () => {
  // 16x16: solid square 4..11 with a one-texel soft rim (alpha 12 -> 204) around it, the rest clear.
  const rim = dxt3(16, 16, (x, y) => {
    const inside = x >= 4 && x <= 11 && y >= 4 && y <= 11;
    const ring = x >= 3 && x <= 12 && y >= 3 && y <= 12;
    return inside ? 15 : ring ? 12 : 0;
  });
  const info = { w: 16, h: 16, format: 'DXT3' };
  const A = alphaMap(rim, info);
  assert.equal(A.length, 256);
  assert.deepEqual([A[0], A[3 * 16 + 3], A[5 * 16 + 5]], [0, 204, 255]);
  const r = alphaFringe(rim, info);
  assert.equal(r.soft, 36 / 256);
  assert.equal(r.fringe, 1, 'every soft texel touches a clear or solid one');
  assert.equal(r.aboveTest, 1, 'alpha 204 passes a test at 64');
  assert.equal(partialAlpha(rim, info), r.soft, 'the same soft rule as partialAlpha');
  // A translucent 8x8 patch (alpha 102) in the middle of clear: only its border touches clear.
  const patch = dxt3(16, 16, (x, y) => (x >= 4 && x <= 11 && y >= 4 && y <= 11 ? 6 : 0));
  const q = alphaFringe(patch, info);
  assert.equal(q.soft, 64 / 256);
  assert.equal(q.fringe, 28 / 64, 'the 6x6 inside of the patch is not fringe');
  assert.equal(alphaFringe(patch, info, 128).aboveTest, 0, 'alpha 102 is cut at 128');
  assert.equal(alphaFringe(patch, info, 64).aboveTest, 1);
  assert.equal(alphaFringe(rim, { w: 16, h: 16, format: 'DXT1' }), undefined);
  assert.equal(alphaFringe(rim.subarray(0, 140), info), undefined);
});

/** The hand alpha entries after the generated alpha block: [{ mesh, hash, fixes: [line] }]. */
function handAlphaEntries(yaml: string): { mesh: string; hash: string; fixes: string[] }[] {
  const from = yaml.indexOf(ALPHA_END) + ALPHA_END.length;
  const to = yaml.indexOf('  # BEGIN ', from);
  const out: { mesh: string; hash: string; fixes: string[] }[] = [];
  for (const line of yaml.slice(from, to < 0 ? undefined : to).split('\n')) {
    let m;
    if ((m = /^  - mesh: (.+)$/.exec(line))) out.push({ mesh: m[1]!, hash: '', fixes: [] });
    else if ((m = /^    hash: ([0-9a-f]+)$/.exec(line))) out[out.length - 1]!.hash = m[1]!;
    else if ((m = /^      - (.+)$/.exec(line))) out[out.length - 1]!.fixes.push(m[1]!);
  }
  return out.filter((e) => !e.fixes.some((f) => f.includes('switch: hair'))); // OT3-1190: hair has a test of its own (cleanhair.test.ts)
}

/** What a card covers on mip `l` (w and h: that mip's size): blended, and tested at `threshold` with objects.frag's
 * coverage scale of 1 + mip/4. Shares of the card. */
function cardCover(buf: Buffer, info: Any, l: number, threshold: number): { blended: number; tested: number } {
  let at = 128, { w, h } = info as { w: number; h: number };
  for (let i = 0; i < l; i++) { at += Math.ceil(w / 4) * Math.ceil(h / 4) * 16; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); }
  const A = alphaMap(Buffer.concat([buf.subarray(0, 128), buf.subarray(at)]), { ...info, w, h })!;
  let blended = 0, tested = 0;
  for (const a of A) { blended += a / 255; if (a * (1 + l / 4) >= threshold) tested++; }
  return { blended: blended / A.length, tested: tested / A.length };
}

test('OT3-1126: the Bitter Coast trees are hand alpha entries at threshold 160, rows the doc marks for a visual check',
  { skip: !(existsSync(MESHFIXES) && existsSync(HANDFIX)) && 'no openmw/ or docs/ beside server/' }, () => {
  const yaml = readFileSync(MESHFIXES, 'utf8');
  const hand = handAlphaEntries(yaml);
  assert.deepEqual(hand.map((e) => e.mesh), ['meshes/f/flora_bc_tree_01.nif', 'meshes/f/flora_bc_tree_02.nif']);
  const doc = readFileSync(HANDFIX, 'utf8').split('\n');
  for (const e of hand) {
    srcMatch(e.hash, /^[0-9a-f]{32}$/, `${e.mesh}: keyed by its retail hash`);
    assert.deepEqual(e.fixes, ['{alpha: test, threshold: 160}'], `${e.mesh}: every sorted blended shape, tested at 160`);
    const rows = doc.filter((l) => l.includes(`\`${e.mesh.replace(/\//g, '\\')}\``));
    assert.ok(rows.length && rows.every((r) => r.includes('alpha test only after a visual check')), `${e.mesh}: a visual-check row`);
    // Not also in the generated block (the tool would write it there only for binary alpha).
    const block = yaml.slice(yaml.indexOf(ALPHA_BEGIN), yaml.indexOf(ALPHA_END));
    assert.ok(!block.includes(`- mesh: ${e.mesh}`), `${e.mesh}: once`);
  }
});

test('retail (OT3-1126): the Bitter Coast trees\' hashes, their soft texels are the cards\' fringe, and the test merges them',
  { skip: !(existsSync(join(MWDATA, 'Morrowind.bsa')) && existsSync(MESHFIXES)) && 'no retail data (play/mwdata)' }, () => {
  const hand = handAlphaEntries(readFileSync(MESHFIXES, 'utf8'));
  const vfs = openArchives(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(MWDATA, n)).filter(existsSync));
  try {
    for (const e of hand) {
      const buf = vfs.read(e.mesh.replace(/\//g, '\\'));
      assert.ok(buf, e.mesh);
      assert.equal(nifHashHex(buf), e.hash, `${e.mesh}: the retail hash`);
      const soft: { path: string; f: Any }[] = [];
      const tex = (file: string, binary = false) => {
        const p = resolveTexture(file, (n: string) => vfs.files.has(n)); if (!p) return null;
        const info = textureInfo(vfs.read(p, 128), p);
        if (info.format === 'DXT3' || info.format === 'DXT5') {
          const data = vfs.read(p);
          info.partial = binary ? 0 : partialAlpha(data, info);
          if (!binary && !soft.some((s) => s.path === p)) soft.push({ path: p, f: alphaFringe(data, info, 64) });
        }
        return { path: p, info };
      };
      const m = analyseNif(parseNif(buf), (f: string) => tex(f), e.mesh);
      assert.equal(m.testable, 0, `${e.mesh}: soft alpha (the generated block leaves it out)`);
      assert.ok(m.softBlend >= 50, `${e.mesh}: ${m.softBlend} sorted blended shapes`);
      assert.ok(soft.length >= 2, `${e.mesh}: its leaf and moss textures`);
      for (const s of soft) {
        assert.ok(s.f.soft > 0.1 && s.f.soft < 0.3, `${s.path}: ${s.f.soft} soft`);
        assert.ok(s.f.fringe >= 0.8, `${s.path}: ${Math.round(s.f.fringe * 100)}% of its soft texels are fringe`);
        // At 64 the test drew half as much again as retail's blending does, the near-black rim of every leaf with
        // it, and the crowns closed into dark lumps (2026-12-22). The entry's threshold covers what blending does.
        const data = vfs.read(s.path), info = textureInfo(vfs.read(s.path, 128), s.path);
        const over = (t: number) => {
          let sum = 0;
          for (let l = 0; l < 4; l++) { const c = cardCover(data, info, l, t); sum += c.tested / c.blended - 1; }
          return sum / 4;
        };
        const threshold = Number(/threshold: (\d+)/.exec(e.fixes[0]!)![1]);
        assert.ok(Math.abs(over(threshold)) < 0.2, `${s.path}: tested at ${threshold} a card covers ${Math.round(over(threshold) * 100)}% more than blended`);
        assert.ok(over(64) > 0.25, `${s.path}: ${over(64)} at 64`);
      }
      // Tested, every blended card merges: 60 draws a copy -> about 6.
      const tested = analyseNif(parseNif(buf), (f: string) => tex(f, true), e.mesh);
      assert.ok(m.draws >= 55 && tested.drawsTested <= 8, `${e.mesh}: draws ${m.draws} -> ${tested.drawsTested}`);
    }
  } finally { vfs.close(); }
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1131 part 2 (our rebuild of the Morrowind Optimization Patch): broken vanilla meshes, found by
// tools/mop-broken.mjs over the retail BSAs since MOP's named list could not be fetched, and
// repaired at load by Nif::repairGeometry (components/nif/cleanup.cpp), whose JS twin is
// repairPlan/geometryRepair. The synthetic cases are the C++ gtest's (NifRepairTest), so the two
// stay in step; the retail test (play/mwdata, or OMW_MWDATA; skips without it) pins the counts
// docs/mop-rebuild.md gives.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { brokenSurvey, dxt1HasTransparency, geometryRepair, repairPlan } from '../tools/mop-broken.mjs';
// @ts-expect-error plain ESM tool, no types
import { readRecords } from '../tools/esm-reader.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const MWDATA = process.env['OMW_MWDATA'] ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url));
// The shipped hand-fix list (outside server/): the survey applies it before the repair pass, and
// without it one more inverted normal is counted (2437, not 2436). A server-only copy (the peer
// image's suite) has no openmw/, so the retail test skips there instead of failing.
const FIXLIST = fileURLToPath(new URL('../../openmw/files/data/meshfixes/meshfixes.yaml', import.meta.url));

const tridata = (verts: number[][], tris: number[], normal?: number[]) => ({
  type: 'NiTriShapeData', kind: 'tridata', nv: verts.length, verts: verts.flat().map(Math.fround),
  normals: normal ? verts.flatMap(() => normal) : null, colors: null, uvSets: 0, uvs: null, tris, strips: false,
});
const quad = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]];

/** root (-> RootCollisionNode -> a shape, when `rcn`) -> each of `shapes`: [data, props]. */
function file(shapes: [Any, Any[]][], { rcn = true } = {}) {
  const blocks: Any[] = [];
  const add = (b: Any) => { blocks.push(b); return blocks.length - 1; };
  const av = { name: '', extra: -1, ctrl: -1, flags: 0, trans: [0, 0, 0], rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: 1, props: [] as number[] };
  const shape = (d: Any, props: number[] = []) => add({ ...av, type: 'NiTriShape', kind: 'shape', particles: false, data: add(d), skin: -1, props });
  const kids: number[] = [];
  if (rcn) kids.push(add({ ...av, type: 'RootCollisionNode', kind: 'node', children: [shape(tridata(quad, [0, 1, 2]))], effects: [] }));
  const shapeIdx = shapes.map(([d, props]) => shape(d, props.map((p) => add(p))));
  kids.push(...shapeIdx);
  const root = add({ ...av, type: 'NiNode', kind: 'node', name: 'root', children: kids, effects: [] });
  return { nif: { blocks, roots: [root], stoppedAt: null, error: null }, shapeIdx };
}

test('an inverted normal becomes the mean of its faces, but not on an alpha shape (NifRepairTest twin)', () => {
  const d = tridata(quad, [0, 1, 2, 0, 2, 3], [0, 0, 1]);
  d.normals!.splice(6, 3, Math.fround(0), Math.fround(0.6), Math.fround(-0.8));
  const leaf = tridata(quad, [0, 1, 2, 0, 2, 3], [0, 0, 1]);
  leaf.normals!.splice(6, 3, 0, 0, -1);
  const { nif, shapeIdx } = file([[d, []], [leaf, [{ type: 'NiAlphaProperty', kind: 'prop', flags: 0x200, ctrl: -1 }]]], { rcn: false });
  const plan = repairPlan(nif);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].block, shapeIdx[0]);
  assert.deepEqual(plan[0].normals, [[2, [0, 0, 1]]]);
  assert.deepEqual(plan[0].slivers, [], 'no collision node: the shape is the collision, nothing moves');
  assert.equal(geometryRepair(leaf).normals.length, 1, 'found on the card too, only not repaired');
});

test('a sliver goes only from a shape the collision does not read', () => {
  const v = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [2, 0, 0]];
  assert.deepEqual(geometryRepair(tridata(v, [0, 1, 2, 0, 1, 3])).slivers, [1]);
  assert.deepEqual(repairPlan(file([[tridata(v, [0, 1, 2, 0, 1, 3]), []]]).nif)[0].slivers, [1]);
  assert.deepEqual(repairPlan(file([[tridata(v, [0, 1, 2, 0, 1, 3]), []]], { rcn: false }).nif), []);
});

test('a hairline seam is welded onto the lower vertex, and only that', () => {
  const v = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [1.004, 0, 0], [2, 0, 0], [2, 1, 0], [1.004, 1, 0], [2.02, 0, 0], [3, 0, 0], [3, 1, 0], [2.02, 1, 0]];
  const d = tridata(v, [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11]);
  assert.deepEqual(geometryRepair(d).welds, [[4, 1], [7, 2]]);
  // Exactly together (split vertices): watertight already, nothing to weld.
  const split = tridata([[0, 0, 0], [1, 0, 0], [1, 1, 0], [1, 0, 0], [2, 0, 0], [1, 1, 0]], [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(geometryRepair(split).welds, []);
});

test('dxt1HasTransparency: a punch-through block with index 3 is transparent, a four-colour block never', () => {
  const head = Buffer.alloc(128);
  const block = (c0: number, c1: number, idx: number) => { const b = Buffer.alloc(8); b.writeUInt16LE(c0, 0); b.writeUInt16LE(c1, 2); b.writeUInt32LE(idx >>> 0, 4); return b; };
  const info = { w: 4, h: 4 };
  assert.equal(dxt1HasTransparency(Buffer.concat([head, block(0xffff, 0, 0xffffffff)]), info), false);
  assert.equal(dxt1HasTransparency(Buffer.concat([head, block(0, 0xffff, 0xffffffff)]), info), true);
  assert.equal(dxt1HasTransparency(Buffer.concat([head, block(0, 0xffff, 0)]), info), false);
  assert.equal(dxt1HasTransparency(head, info), undefined);
});

test('OT3-1131 retail: broken vanilla meshes found and repaired, by class', { skip: (!existsSync(join(MWDATA, 'Morrowind.bsa')) && 'no retail data (play/mwdata or OMW_MWDATA)')
  || (!existsSync(FIXLIST) && 'no openmw/files/data/meshfixes/meshfixes.yaml (a server-only copy)'), timeout: 900_000 }, () => {
  function* recs() {
    for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MWDATA, f))) yield r.type === 'TES3' ? { ...r, fileName: f } : r;
  }
  const { totals: T } = brokenSurvey({ dataDir: MWDATA, recordsOf: recs });
  const pick = (k: string) => [T[k].meshes, T[k].items, T[k].fixedMeshes, T[k].fixedItems];
  // The numbers docs/mop-rebuild.md gives (found meshes, found, repaired meshes, repaired).
  assert.deepEqual(pick('normalInverted'), [797, 4587, 530, 2436]);
  assert.deepEqual(pick('seamVertex'), [544, 7143, 180, 2111]);
  assert.deepEqual(pick('sliver'), [33, 345, 1, 1]);
  for (const k of ['normalNaN', 'normalZero', 'normalLength', 'alphaOpaque', 'alphaTestOpaque', 'alphaBadMode']) assert.equal(T[k].items, 0, k);
  // Missing textures: none in a placed mesh; OT3-1075's block remaps every one.
  assert.deepEqual([T['missingTexture'].meshes, T['missingTexture'].placedMeshes], [58, 0]);
});

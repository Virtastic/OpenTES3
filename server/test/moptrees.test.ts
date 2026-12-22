// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1131 part 2 (our rebuild of the Morrowind Optimization Patch): how well each vanilla tree's
// collision fits its trunk (tools/mop-trees.mjs, mesh-cost.mjs --tree-collision). A report, no
// runtime change: the outliers are the candidates for new collision (docs/mop-rebuild.md). The
// retail test (play/mwdata, or OMW_MWDATA; skips without it) pins the outlier list the doc gives.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { isTree, pointTriangleDistance, treeCollisionReport, treeFit, treeGeometry } from '../tools/mop-trees.mjs';
// @ts-expect-error plain ESM tool, no types
import { readRecords } from '../tools/esm-reader.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const MWDATA = process.env['OMW_MWDATA'] ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url));

test('pointTriangleDistance: the face, an edge, a corner', () => {
  const t = [[0, 0, 0], [10, 0, 0], [0, 10, 0]];
  assert.equal(pointTriangleDistance([2, 2, 5], t), 5);
  assert.equal(pointTriangleDistance([5, -3, 0], t), 3);
  assert.equal(pointTriangleDistance([-3, -4, 0], t), 5);
});

/** A box of half size h around (cx, cy), z from z0 to z1, as triangles. */
function box(cx: number, cy: number, h: number, z0: number, z1: number) {
  const c = (x: number, y: number, z: number) => [cx + x * h, cy + y * h, z];
  const tris: number[][][] = [];
  const quad = (a: number[], b: number[], d: number[], e: number[]) => { tris.push([a, b, d], [a, d, e]); };
  const sides: [number, number, number, number][] = [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]];
  for (const [x0, y0, x1, y1] of sides) quad(c(x0, y0, z0), c(x1, y1, z0), c(x1, y1, z1), c(x0, y0, z1));
  return tris;
}

test('treeFit: a box around the trunk fits; one pushed into the canopy strays; one short of the base leaves bark bare', () => {
  const trunk = box(0, 0, 10, 0, 300);
  assert.equal(treeFit({ collision: box(0, 0, 12, 0, 300), trunk, leaves: [], hasRcn: true }).outlier, false);
  const stray = treeFit({ collision: [...box(0, 0, 12, 0, 300), ...box(150, 0, 40, 250, 350)], trunk, leaves: [], hasRcn: true });
  assert.equal(stray.outlier, true);
  srcMatch(stray.why[0], /from any trunk/);
  const bare = treeFit({ collision: box(0, 0, 12, 200, 300), trunk, leaves: [], hasRcn: true });
  assert.ok(bare.bare > 0.5 && bare.outlier);
  assert.ok(isTree('meshes\\f\\flora_tree_wg_01.nif') && isTree('meshes\\f\\flora_emp_parasol_02.nif') && !isTree('meshes\\f\\flora_kelp_01.nif'));
});

test('treeGeometry: shapes in the RootCollisionNode are the collision, drawn opaque shapes the trunk, alpha ones the leaves; without one, everything collides', () => {
  const av = { name: '', extra: -1, ctrl: -1, flags: 0, trans: [0, 0, 0], rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: 1, props: [] as number[] };
  const data = { type: 'NiTriShapeData', kind: 'tridata', nv: 3, verts: [0, 0, 0, 1, 0, 0, 0, 1, 0], tris: [0, 1, 2], strips: false };
  const blocks: Any[] = [data, { type: 'NiAlphaProperty', kind: 'prop', flags: 0x200, ctrl: -1 }];
  const shape = (o: Any = {}) => { blocks.push({ ...av, type: 'NiTriShape', kind: 'shape', particles: false, data: 0, skin: -1, ...o }); return blocks.length - 1; };
  const trunk = shape({ trans: [100, 0, 0] }), leaf = shape({ props: [1] }), coll = shape();
  blocks.push({ ...av, type: 'RootCollisionNode', kind: 'node', children: [coll], effects: [] });
  const rcn = blocks.length - 1;
  blocks.push({ ...av, type: 'NiNode', kind: 'node', children: [trunk, leaf, rcn], effects: [] });
  const g = treeGeometry({ blocks, roots: [blocks.length - 1] });
  assert.deepEqual([g.collision.length, g.trunk.length, g.leaves.length, g.hasRcn], [1, 1, 1, true]);
  assert.deepEqual(g.trunk[0][0], [100, 0, 0], 'in model space');
  blocks[blocks.length - 1].children = [trunk, leaf];
  assert.equal(treeGeometry({ blocks, roots: [blocks.length - 1] }).collision.length, 2);
});

test('OT3-1131 retail: the tree collision outliers', { skip: !existsSync(join(MWDATA, 'Morrowind.bsa')) && 'no retail data (play/mwdata or OMW_MWDATA)', timeout: 600_000 }, () => {
  function* recs() {
    for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MWDATA, f))) yield r.type === 'TES3' ? { ...r, fileName: f } : r;
  }
  const rows = treeCollisionReport({ dataDir: MWDATA, recordsOf: recs });
  assert.equal(rows.length, 81);
  const base = (p: string) => p.slice(p.lastIndexOf('\\') + 1, -4);
  assert.deepEqual(rows.filter((r: Any) => r.outlier).map((r: Any) => base(r.path)), [
    'flora_ashtree_01', 'flora_tree_wg_01', 'flora_tree_03', 'flora_tree_wg_04', 'flora_tree_ai_06', 'flora_bc_tree_03', 'flora_tree_04',
    'flora_bc_tree_02', 'flora_tree_wg_08', 'flora_bc_tree_04', 'flora_bc_tree_01', 'flora_bc_tree_05', 'flora_tree_gl_02', 'flora_tree_mh_01',
    'flora_treedead_mh_01', 'flora_tree_gl_09', 'flora_bm_treebranch_01', 'flora_bm_treebranch_02',
  ]);
});

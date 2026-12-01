// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1131 part 2 (our rebuild of the Morrowind Optimization Patch): foliage normals on the leaf
// clumps of flora models, Nif::foliageNormals (components/nif/cleanup.cpp, off by default) and its
// JS twin foliagePlan (tools/mop-foliage.mjs). The synthetic cases are the C++ gtest's
// (NifFoliageTest); the retail test (play/mwdata, or OMW_MWDATA; skips without it) checks the generic
// rule's premise on the trees and pins the reach docs/mop-rebuild.md gives.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { foliagePlan, foliageSurvey } from '../tools/mop-foliage.mjs';
// @ts-expect-error plain ESM tool, no types
import { readRecords } from '../tools/esm-reader.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const MWDATA = process.env['OMW_MWDATA'] ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url));

/** Cards (quads in the xz plane) starting at the given x offsets, normals -y. */
const cards = (xs: number[]) => {
  const verts: number[] = [], tris: number[] = [];
  for (const x of xs) { const b = verts.length / 3; verts.push(x, 0, 0, x + 2, 0, 0, x + 2, 0, 2, x, 0, 2); tris.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  return { type: 'NiTriShapeData', kind: 'tridata', nv: verts.length / 3, verts, normals: verts.map((_, i) => (i % 3 === 1 ? -1 : 0)), tris, strips: false };
};

function flora(datas: [Any, boolean][]) {
  const blocks: Any[] = [{ type: 'NiAlphaProperty', kind: 'prop', flags: 0x200, ctrl: -1 }];
  const av = { name: '', extra: -1, ctrl: -1, flags: 0, trans: [0, 0, 0], rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: 1 };
  const kids = datas.map(([d, alpha]) => { blocks.push(d); blocks.push({ ...av, type: 'NiTriShape', kind: 'shape', particles: false, data: blocks.length - 1, skin: -1, props: alpha ? [0] : [] }); return blocks.length - 1; });
  blocks.push({ ...av, type: 'NiNode', kind: 'node', children: kids, effects: [], props: [] });
  return { blocks, roots: [blocks.length - 1], stoppedAt: null, error: null };
}

test('the cards of one leaf clump get normals out from its centre; opaque, scattered or two-card shapes and other models do not (NifFoliageTest twin)', () => {
  const nif = flora([[cards([0, 1, 2]), true], [cards([0, 1, 2]), false], [cards([0, 1, 100]), true], [cards([0, 1]), true]]);
  const plan = foliagePlan(nif, 'meshes\\f\\flora_test_tree.nif');
  assert.equal(plan.length, 1);
  assert.equal(plan[0].cards, 3);
  const n = plan[0].normals;
  assert.ok(Math.abs(n[0] - -2 / Math.sqrt(5)) < 1e-6 && Math.abs(n[2] - -1 / Math.sqrt(5)) < 1e-6 && n[1] === 0);
  assert.deepEqual(foliagePlan(nif, 'meshes\\x\\ex_banner.nif'), []);
});

test('OT3-1131 retail: every leaf shape foliage normals reach is one clump; 44 placed flora models', { skip: !existsSync(join(MWDATA, 'Morrowind.bsa')) && 'no retail data (play/mwdata or OMW_MWDATA)', timeout: 600_000 }, () => {
  function* recs() {
    for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MWDATA, f))) yield r.type === 'TES3' ? { ...r, fileName: f } : r;
  }
  const res = foliageSurvey({ dataDir: MWDATA, recordsOf: recs });
  assert.deepEqual([res.models, res.placements, res.shapes], [44, 4955, 758]);
  const top = res.rows[0];
  assert.deepEqual([top.path, top.shapes], ['meshes\\f\\flora_tree_bm_snow_01.nif', 43]);
});

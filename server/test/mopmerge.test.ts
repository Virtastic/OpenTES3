// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1131 part 2 (our rebuild of the Morrowind Optimization Patch): merging shapes that sit under
// separate parent nodes. tools/mop-merge.mjs models SceneUtil::Optimizer per group (osgDraws) and
// mirrors the cleanup pass's node collapse (collapseNif, the twin of Nif::collapseStaticNodes).
// The retail test (play/mwdata, or OMW_MWDATA; skips without it) runs the survey and checks, on
// every collapsed retail file, that the collision transforms NifBullet composes stay bit-identical.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { analyseNif, openArchives, parseNif } from '../tools/mesh-cost.mjs';
// @ts-expect-error plain ESM tool, no types
import { collapseNif, fromMatrix, isReservedName, mergeSurvey, multMatrix, osgDraws, toMatrix } from '../tools/mop-merge.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const MWDATA = process.env['OMW_MWDATA'] ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url));

/** A parsed NIF as mesh-cost's parseNif returns it, built by hand. */
function nifBuilder() {
  const blocks: Any[] = [];
  const add = (b: Any) => { blocks.push(b); return blocks.length - 1; };
  const av = (o: Any) => ({ name: '', extra: -1, ctrl: -1, flags: 0, trans: [0, 0, 0], rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: 1, props: [], ...o });
  const tex = (file: string) => {
    const src = add({ type: 'NiSourceTexture', kind: 'srctex', name: '', extra: -1, ctrl: -1, external: true, file });
    return add({ type: 'NiTexturingProperty', kind: 'prop', name: '', extra: -1, ctrl: -1, flags: 0, slots: [{ slot: 0, src, uvSet: 0, clamp: 3 }] });
  };
  const data = () => add({
    type: 'NiTriShapeData', kind: 'tridata', nv: 3, verts: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], colors: null,
    uvSets: 1, uvs: [0, 0, 1, 0, 0, 1], numTris: 1, tris: [0, 1, 2], strips: false,
  });
  const shape = (o: Any = {}) => add(av({ type: 'NiTriShape', kind: 'shape', particles: false, data: data(), skin: -1, ...o }));
  const node = (children: number[], o: Any = {}) => add(av({ type: 'NiNode', kind: 'node', children, effects: [], ...o }));
  return { blocks, add, tex, shape, node, nif: (root: number) => ({ blocks, roots: [root], stoppedAt: null, error: null }) };
}

const texInfo = () => ({ path: 'textures\\t.dds', info: { w: 64, h: 64, format: 'DXT1', alpha: false, gpuBytes: 1 } });
const draws = (nif: Any, atlas = false) => osgDraws(nif, analyseNif(nif, texInfo, 'meshes\\x\\ex_test.nif'), 'meshes\\x\\ex_test.nif', { atlas });

test('osgDraws: the optimizer merges inside one group; textured parents keep their shapes apart from the atlas, the collapse brings them together', () => {
  // root -> [A(tex a) -> 2 shapes, B(tex b) -> 2 shapes]: the shapes of A merge (1 draw), of B (1).
  const b = nifBuilder();
  const ta = b.tex('a.dds'), tb = b.tex('b.dds');
  const A = b.node([b.shape(), b.shape()], { props: [ta], name: 'A' });
  const B = b.node([b.shape(), b.shape()], { props: [tb], name: 'B' });
  const nif = b.nif(b.node([A, B], { name: 'root' }));
  assert.equal(draws(nif), 2);
  // The atlas packs siblings of one parent only: each parent's shapes already share a texture.
  assert.equal(draws(nif, true), 2);
  const { nif: c, stats } = collapseNif(nif);
  assert.equal(stats.collapsed, 2);
  assert.equal(draws(c), 2, 'two textures are two draws without the atlas');
  assert.equal(draws(c, true), 1, 'one atlas once the four shapes are siblings');

  // The same texture record on two sibling nodes: their state sets are equal, MergeGroups joins
  // them already (1 draw), and the collapse changes nothing.
  const s = nifBuilder();
  const t = s.tex('a.dds');
  const same = s.nif(s.node([s.node([s.shape()], { props: [t] }), s.node([s.shape()], { props: [t] })]));
  assert.equal(draws(same), 1);
  assert.equal(draws(collapseNif(same).nif), 1);
});

test('osgDraws: what the optimizer leaves alone stays a draw per shape', () => {
  const b = nifBuilder();
  const t = b.tex('a.dds');
  // A reserved name (AttachLight) keeps its group, and a controlled node is dynamic.
  const nif = b.nif(b.node([b.node([b.shape(), b.shape()], { props: [t], name: 'AttachLight' }), b.node([b.shape({ props: [t] }), b.shape({ props: [t] })], { ctrl: 99 })]));
  assert.equal(draws(nif), 3);
  // x*.nif, base_anim* and skin* are never optimized: every shape draws alone.
  assert.equal(osgDraws(nif, analyseNif(nif, texInfo, 'meshes\\x\\xtest.nif'), 'meshes\\x\\xtest.nif'), 4);
});

test('collapseNif: the rules of Nif::collapseStaticNodes', () => {
  const b = nifBuilder();
  const t1 = b.tex('a.dds'), t2 = b.tex('b.dds');
  const ok = b.node([b.shape(), b.shape({ props: [t1] })], { props: [t1] }); // same record below: no conflict
  const conflict = b.node([b.shape({ props: [t2] })], { props: [t1] });
  const reserved = b.node([b.shape()], { name: 'Bip01 Spine' });
  const bbox = b.node([b.shape()], { name: 'Bounding Box' });
  const hidden = b.node([b.shape()], { flags: 1 });
  const extra = b.node([b.shape()], { extra: 0 });
  const holder = b.node([b.node([b.shape()], { name: 'Tri AttachLight x' })]);
  const rcn = b.node([b.node([b.shape()])], { type: 'RootCollisionNode' });
  const root = b.node([ok, conflict, reserved, bbox, hidden, extra, holder, rcn], { name: 'root' });
  const { nif, stats } = collapseNif(b.nif(root));
  assert.equal(stats.collapsed, 1);
  const kids = nif.blocks[root].children;
  assert.equal(kids.length, 9, 'ok gave way to its two shapes, in its place');
  assert.deepEqual(kids.slice(2), [conflict, reserved, bbox, hidden, extra, holder, rcn]);
  assert.deepEqual(nif.blocks[kids[0]].props, [t1], 'the node\'s texture went to the shape without one');
  assert.deepEqual(nif.blocks[kids[1]].props, [t1]);
  assert.ok(isReservedName('tri bip01 head') && isReservedName('ARROWBONE') && !isReservedName('Box01'));

  // A file with a controller (or skin, particles, a light) is left as it is.
  const c = nifBuilder();
  c.add({ type: 'NiKeyframeController', kind: 'ctrl' });
  const n = c.nif(c.node([c.node([c.shape()])]));
  assert.equal(collapseNif(n).stats.collapsed, 0);
  assert.equal(collapseNif(n).nif, n);
});

test('collapseNif: the child takes child x node as osg multiplies it, stored with scale 1 so it reads back exactly', () => {
  const b = nifBuilder();
  const rot = (deg: number) => { const r = (deg * Math.PI) / 180; return [Math.cos(r), -Math.sin(r), 0, Math.sin(r), Math.cos(r), 0, 0, 0, 1].map(Math.fround); };
  const s = b.shape({ rot: rot(10), scale: Math.fround(1.1), trans: [1, 2, 3].map(Math.fround) });
  const mid = b.node([s], { rot: rot(33), scale: Math.fround(0.7), trans: [10.5, -3.25, 7].map(Math.fround) });
  const nif = b.nif(b.node([mid], { name: 'root' }));
  const want = multMatrix(toMatrix(nif.blocks[s]), toMatrix(nif.blocks[mid]));
  const { nif: c } = collapseNif(nif);
  assert.equal(c.blocks[s].scale, 1);
  assert.deepEqual(toMatrix(c.blocks[s]), want);
  assert.deepEqual(fromMatrix(want), { rot: c.blocks[s].rot, trans: c.blocks[s].trans, scale: 1 });
});

// The collision NifBullet composes for each drawn geometry (shape x parent x ... x root, left to
// right), before and after the collapse, for every placed retail model it changes.
function collisionMatrices(nif: Any) {
  const out = new Map<number, number[][]>();
  const walk = (i: number, chain: number[], depth: number) => {
    const o = nif.blocks[i];
    if (!o || depth > 64) return;
    if (o.kind === 'shape') {
      let m = toMatrix(o);
      for (const p of chain) m = multMatrix(m, toMatrix(nif.blocks[p]));
      out.set(i, m);
      return;
    }
    if (o.kind === 'node') for (const c of o.children) walk(c, [i, ...chain], depth + 1);
  };
  for (const r of nif.roots) walk(r, [], 0);
  return out;
}

test('OT3-1131 retail: the collapse cuts the atlas draws, never the plain ones, and keeps every collision transform bit-identical', { skip: !existsSync(join(MWDATA, 'Morrowind.bsa')) && 'no retail data (play/mwdata or OMW_MWDATA)', timeout: 600_000 }, async () => {
  const res = await mergeSurvey({ dataDir: MWDATA, top: 10 });
  const T = res.totals;
  assert.ok(T.collapsedNodes > 1000, `collapsed ${T.collapsedNodes}`);
  assert.ok(T.changedModels > 100);
  assert.equal(T.after, T.now, 'without the atlas the optimizer already merges equal state across removable groups');
  assert.ok(T.afterAtlas < T.nowAtlas - 5000, `atlas draws ${T.nowAtlas} -> ${T.afterAtlas}`);
  // Raven Rock's colony is where it shows most.
  const rr = res.cells.filter((c: Any) => c.cell.startsWith('Raven Rock (-25,19)'))[0];
  assert.ok(rr && rr.afterAtlas < rr.nowAtlas * 0.7, JSON.stringify(rr));

  // Bit for bit, per drawn shape, on every changed model.
  const bsas = ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(MWDATA, n)).filter(existsSync);
  const vfs = openArchives(bsas);
  try {
    let checked = 0;
    for (const r of res.all.filter((x: Any) => x.collapsed)) {
      const nif = parseNif(vfs.read(r.path));
      const before = collisionMatrices(nif);
      const after = collisionMatrices(collapseNif(nif).nif);
      assert.equal(after.size, before.size, r.path);
      for (const [i, m] of before) {
        const a = after.get(i);
        const bits = (x: number[][]) => Buffer.from(new Float32Array(x.flat()).buffer).toString('hex');
        if (!a || bits(a) !== bits(m)) assert.fail(`${r.path}: shape #${i} collision transform changed`);
        checked++;
      }
    }
    assert.ok(checked > 1000, `checked ${checked}`);
  } finally { vfs.close(); }
});

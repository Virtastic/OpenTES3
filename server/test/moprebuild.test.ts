// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1131 (our rebuild of the Morrowind Optimization Patch's fix list, from the player's own
// files): the alpha pass for every placed world mesh and the flora collision pass, the two blocks
// of meshfixes.yaml that tools/mesh-cost.mjs --mop-fixes writes. OT3-964 converted the 40 meshes of the two top-100
// tables only; MOP converts all the blended flora, and so does this block. One test reads the
// retail data (play/mwdata, or OMW_MWDATA) and skips without it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALPHA_BEGIN, ALPHA_END, MOP_ALPHA_BEGIN, MOP_ALPHA_END, MOP_COLLISION_BEGIN, MOP_COLLISION_END, alphaExcludes,
  alphaFixYaml, collisionExcludes, collisionFixPlan, collisionFixYaml, isCollisionFlora, mopAlphaFixes, nifHashHex,
  openArchives, parseNif, replaceBlock, run,
// @ts-expect-error plain ESM tool, no types
} from '../tools/mesh-cost.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const MESHFIXES = fileURLToPath(new URL('../../openmw/files/data/meshfixes/meshfixes.yaml', import.meta.url));
const MWDATA = process.env['OMW_MWDATA'] ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url));

/** An analysed mesh as run() keeps it: m from analyseNif, placements, types and world cost. */
const mesh = (path: string, opts: { testable?: boolean; soft?: boolean; count?: number; types?: string[]; world?: number }) => ({
  path,
  count: opts.count ?? 1,
  types: new Set(opts.types ?? ['STAT']),
  world: opts.world ?? 1,
  m: {
    testable: opts.testable ? 2 : 0,
    draws: opts.testable ? 3 : 1,
    drawsTested: 1,
    blendShapes: [
      ...(opts.testable ? [{ name: 'Leaf A', testable: true }, { name: 'Leaf B', testable: true }] : []),
      ...(opts.soft ? [{ name: 'Glow', testable: false }] : []),
    ],
  },
});

test('mopAlphaFixes: every placed, non-creature mesh with binary blended shapes, less the OT3-964 block and the excludes', () => {
  const list = [
    mesh('meshes\\f\\flora_a.nif', { testable: true, world: 5 }),
    mesh('meshes\\f\\flora_b.nif', { testable: true, world: 50 }),
    mesh('meshes\\f\\flora_in_964.nif', { testable: true, world: 500 }),
    mesh('meshes\\f\\flora_excluded.nif', { testable: true }),
    mesh('meshes\\f\\opaque.nif', {}),
    mesh('meshes\\b\\b_n_hair.nif', { testable: true, count: 0 }), // body part: never placed
    mesh('meshes\\r\\creature.nif', { testable: true, types: ['CREA'] }),
    mesh('meshes\\f\\mixed.nif', { testable: true, soft: true, world: 1 }),
  ];
  const got = mopAlphaFixes(list, new Set(['meshes\\f\\flora_in_964.nif']), new Set(['meshes\\f\\flora_excluded.nif']));
  // Most costly in the world first.
  assert.deepEqual(got.map((f: Any) => f.path), ['meshes\\f\\flora_b.nif', 'meshes\\f\\flora_a.nif', 'meshes\\f\\mixed.nif']);
  assert.deepEqual(got[0].plan, { all: true, shapes: [] });
  // A soft blended shape keeps its blending: only the binary ones are named.
  assert.deepEqual(got[2].plan, { all: false, shapes: ['Leaf A', 'Leaf B'] });
  srcMatch(got[0].why, /^2 sorted blended shapes on binary alpha; draws 3 -> 1$/);
});

test('replaceBlock rewrites only between its own markers, and refuses a list without them', () => {
  const text = `version: 1\nmeshes:\n${ALPHA_BEGIN}\n  - mesh: meshes/keep.nif\n${ALPHA_END}\n${MOP_ALPHA_BEGIN}\n  - mesh: meshes/old.nif\n${MOP_ALPHA_END}\n`;
  const lines = alphaFixYaml([{ path: 'meshes\\f\\new.nif', hash: 'ab', plan: { all: true, shapes: [] }, why: '' }]);
  const out = replaceBlock(text, lines, MOP_ALPHA_BEGIN, MOP_ALPHA_END, 'x');
  assert.ok(out.includes('meshes/keep.nif'));
  assert.ok(!out.includes('meshes/old.nif'));
  assert.ok(out.includes(`${MOP_ALPHA_BEGIN}\n  - mesh: meshes/f/new.nif\n    hash: ab\n    fixes:\n      - alpha: test\n${MOP_ALPHA_END}`));
  assert.throws(() => replaceBlock('meshes:\n', lines, MOP_ALPHA_BEGIN, MOP_ALPHA_END, 'OT3-1131 alpha'), /OT3-1131 alpha markers are missing/);
});

const blockOf = (yaml: string, begin: string, end: string) => {
  const a = yaml.indexOf(begin), b = yaml.indexOf(end);
  assert.ok(a > yaml.indexOf('\nmeshes:\n') && b > a, `${begin.trim()}: the block sits inside meshes:`);
  return yaml.slice(a + begin.length, b).split('\n').filter((l) => l.trim() !== '');
};
const meshesOf = (block: string[]) => block.filter((l) => l.startsWith('  - mesh: ')).map((l) => l.slice('  - mesh: '.length));

test('the shipped OT3-1131 alpha block: well formed, hashed, and never repeats a mesh of the OT3-964 block',
  { skip: !existsSync(MESHFIXES) && 'no openmw/ beside server/' }, () => {
  const yaml = readFileSync(MESHFIXES, 'utf8');
  const block = blockOf(yaml, MOP_ALPHA_BEGIN, MOP_ALPHA_END);
  const mop = meshesOf(block);
  const old = new Set(meshesOf(blockOf(yaml, ALPHA_BEGIN, ALPHA_END)));
  assert.ok(mop.length >= 100, `${mop.length} meshes`);
  assert.equal(new Set(mop).size, mop.length);
  for (const m of mop) assert.ok(!old.has(m), `${m} is in both alpha blocks`);
  // World objects only: no body part, hair, creature, armour or effect directory.
  for (const m of mop) srcNoMatch(m, /^meshes\/(b|r|wolf|c|w|e)\//, m);
  for (const l of block) {
    if (l.startsWith('    hash: ')) srcMatch(l, /^    hash: [0-9a-f]{32}$/);
    else if (l.startsWith('      - ')) srcMatch(l, /^      - (alpha: test|\{alpha: test, shape: .+\})$/);
    else srcMatch(l, /^(  - mesh: meshes\/[a-z0-9_/ -]+\.nif|    # .*|    fixes:)$/);
  }
  assert.equal(block.filter((l) => l.startsWith('    hash: ')).length, mop.length);
});

test('retail: the OT3-1131 alpha block is what the tool generates, and with OT3-964 it covers every placed world mesh on binary blending',
  { skip: !(existsSync(join(MWDATA, 'Morrowind.bsa')) && existsSync(MESHFIXES)) && 'no retail data (play/mwdata) or no openmw/' }, () => {
  const yaml = readFileSync(MESHFIXES, 'utf8');
  const res = run({ dataDir: MWDATA, top: 100, exclude: alphaExcludes(yaml) });
  assert.equal(replaceBlock(yaml, alphaFixYaml(res.mopAlpha), MOP_ALPHA_BEGIN, MOP_ALPHA_END, 'OT3-1131 alpha'), yaml,
    'meshfixes.yaml is stale: rerun mesh-cost.mjs --mop-fixes');
  const listed = new Set([...res.alphaFixes, ...res.mopAlpha].map((f: Any) => f.path));
  const missing = res.world.filter((r: Any) => r.m.testable && !listed.has(r.path)).map((r: Any) => r.path);
  assert.deepEqual(missing, []);
  // The flora the first pass left out: the Bitter Coast ferns and the West Gash's tree_wg_06.
  for (const p of ['meshes\\f\\flora_bc_fern_04.nif', 'meshes\\f\\flora_tree_wg_06.nif']) assert.ok(listed.has(p), p);
  // Each entry is keyed by its retail file.
  const vfs = openArchives(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(MWDATA, n)).filter(existsSync));
  try {
    for (const f of res.mopAlpha) assert.equal(nifHashHex(vfs.read(f.path)), f.hash, f.path);
  } finally { vfs.close(); }
  // World draw calls of the newly converted meshes go down.
  assert.ok(res.stats.mopAlphaDrawsAfter < res.stats.mopAlphaDraws, `${res.stats.mopAlphaDraws} -> ${res.stats.mopAlphaDrawsAfter}`);
});

// ----------------------------------------------------------------- the collision pass

/** A parsed NIF as parseNif returns it, from a compact description. */
function parsed(rootChildren: Any[], opts: { rcn?: boolean } = {}) {
  const blocks: Any[] = [];
  const add = (b: Any) => { blocks.push(b); return blocks.length - 1; };
  const root = add({ kind: 'node', type: 'NiNode', name: 'Root', props: [], children: [] });
  const data = (tris: number) => add({ kind: 'tridata', strips: false, tris: new Array(3 * tris).fill(0) });
  const alpha = (flags: number) => add({ kind: 'prop', type: 'NiAlphaProperty', flags });
  for (const c of rootChildren) {
    const props = c.alpha === undefined ? [] : [alpha(c.alpha)];
    if (c.under) { // a node carries the alpha property, the shape inherits it
      const sh = add({ kind: 'shape', name: c.name, particles: false, props: [], data: data(c.tris ?? 2) });
      blocks[root].children.push(add({ kind: 'node', type: 'NiNode', name: 'Leaves', props, children: [sh] }));
    } else blocks[root].children.push(add({ kind: 'shape', name: c.name, particles: false, props, data: data(c.tris ?? 2) }));
  }
  if (opts.rcn) blocks[root].children.push(add({ kind: 'node', type: 'RootCollisionNode', props: [], children: [] }));
  return { blocks, roots: [root] };
}
const BLENDED = 0xed, TESTED = 0x200 | (4 << 10);

test('collisionFixPlan: the leaf cards of a flora mesh with no collision node leave the collision; the stems stay', () => {
  const plan = collisionFixPlan(parsed([
    { name: 'Stem', tris: 40 },
    { name: 'Frond 01', alpha: BLENDED, tris: 18 },
    { name: 'Frond 02', alpha: TESTED, tris: 18 }, // OT3-964 already made it a test: still a leaf card
    { name: 'Frond 03', alpha: BLENDED, under: true, tris: 18 }, // inherited from its node
    { name: 'frond 01', alpha: BLENDED }, // same name, other case: listed once
    { name: '', alpha: BLENDED }, // unnamed: cannot be named, stays colliding
  ]));
  assert.deepEqual(plan.shapes, ['Frond 01', 'Frond 02', 'Frond 03']);
  assert.equal(plan.leafTris, 18 * 3 + 2);
  assert.equal(plan.solidTris, 40);
  assert.equal(plan.unnamed, 1);
});

test('collisionFixPlan: nothing for a mesh with its own collision node, an all-leaf mesh, or a leaf named like a stem', () => {
  assert.equal(collisionFixPlan(parsed([{ name: 'Stem' }, { name: 'Leaf', alpha: BLENDED }], { rcn: true })), null);
  assert.equal(collisionFixPlan(parsed([{ name: 'Leaf 1', alpha: BLENDED }, { name: 'Leaf 2', alpha: TESTED }])), null);
  assert.equal(collisionFixPlan(parsed([{ name: 'Stem' }])), null);
  // A blending-off, testing-off alpha property is opaque.
  assert.equal(collisionFixPlan(parsed([{ name: 'Stem' }, { name: 'Leaf', alpha: 0 }])), null);
  // The engine matches by name: a leaf sharing the stem's name would take the stem with it.
  assert.equal(collisionFixPlan(parsed([{ name: 'Tri Plant' }, { name: 'Tri Plant', alpha: BLENDED }])), null);
});

test('isCollisionFlora: placed flora of a colliding type only; collisionExcludes reads its own lines', () => {
  assert.equal(isCollisionFlora('meshes\\o\\flora_wickwheat_01.nif', new Set(['CONT'])), true);
  assert.equal(isCollisionFlora('meshes\\f\\flora_bc_fern_02.nif', new Set(['STAT'])), true);
  assert.equal(isCollisionFlora('meshes\\f\\furn_de_tapestry_01.nif', new Set(['STAT'])), false);
  assert.equal(isCollisionFlora('meshes\\n\\ingred_bittergreen_01.nif', new Set(['INGR'])), false);
  assert.equal(isCollisionFlora('meshes\\f\\flora_bc_fern_02.nif', new Set(['MISC'])), false);
  assert.deepEqual([...collisionExcludes('#   collision-exclude: meshes/f/flora_bc_lilypad_01.nif  why\n# alpha-exclude: meshes/y.nif\n')],
    ['meshes\\f\\flora_bc_lilypad_01.nif']);
  const yaml = collisionFixYaml([{ path: 'meshes\\f\\flora_x.nif', hash: 'ab', count: 3, plan: { shapes: ['Leaf A', 'yes'], leafTris: 4, solidTris: 9, unnamed: 0 } }]);
  assert.deepEqual(yaml, ['  - mesh: meshes/f/flora_x.nif', '    hash: ab',
    '    # 2 leaf shapes (4 tris) out of the collision; 9 opaque tris still collide; placed 3', '    fixes:',
    '      - {collision: none, shape: Leaf A}', '      - {collision: none, shape: "yes"}']);
});

test('the shipped OT3-1131 collision block: well formed, hashed, flora only, and the excluded lily pads are not in it',
  { skip: !existsSync(MESHFIXES) && 'no openmw/ beside server/' }, () => {
  const yaml = readFileSync(MESHFIXES, 'utf8');
  const block = blockOf(yaml, MOP_COLLISION_BEGIN, MOP_COLLISION_END);
  const list = meshesOf(block);
  assert.ok(list.length >= 30, `${list.length} meshes`);
  assert.equal(new Set(list).size, list.length);
  const ex = collisionExcludes(yaml);
  assert.ok(ex.has('meshes\\f\\flora_bc_lilypad_01.nif'));
  for (const m of list) {
    srcMatch(m, /^meshes\/[a-z]\/flora_[a-z0-9_-]+\.nif$/, m);
    assert.ok(!ex.has(m.replace(/\//g, '\\')), `${m} is excluded`);
  }
  for (const l of block) {
    if (l.startsWith('    hash: ')) srcMatch(l, /^    hash: [0-9a-f]{32}$/);
    else if (l.startsWith('      - ')) srcMatch(l, /^      - \{collision: none, shape: .+\}$/);
    else srcMatch(l, /^(  - mesh: meshes\/[a-z0-9_/ -]+\.nif|    # .*|    fixes:)$/);
  }
});

test('retail: the OT3-1131 collision block is what the tool generates; every named shape is a leaf card of its retail file',
  { skip: !(existsSync(join(MWDATA, 'Morrowind.bsa')) && existsSync(MESHFIXES)) && 'no retail data (play/mwdata) or no openmw/' }, () => {
  const yaml = readFileSync(MESHFIXES, 'utf8');
  const res = run({ dataDir: MWDATA, top: 100, exclude: alphaExcludes(yaml), collisionExclude: collisionExcludes(yaml) });
  assert.equal(replaceBlock(yaml, collisionFixYaml(res.mopCollision), MOP_COLLISION_BEGIN, MOP_COLLISION_END, 'OT3-1131 collision'), yaml,
    'meshfixes.yaml is stale: rerun mesh-cost.mjs --mop-fixes');
  const paths = new Set(res.mopCollision.map((f: Any) => f.path));
  for (const p of ['meshes\\o\\flora_wickwheat_04.nif', 'meshes\\f\\flora_bc_fern_03.nif']) assert.ok(paths.has(p), p);
  const vfs = openArchives(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(MWDATA, n)).filter(existsSync));
  try {
    for (const f of res.mopCollision) {
      const buf = vfs.read(f.path);
      assert.equal(nifHashHex(buf), f.hash, f.path);
      const nif = parseNif(buf);
      const names = new Set(nif.blocks.filter((b: Any) => b?.kind === 'shape').map((b: Any) => (b.name ?? '').toLowerCase()));
      for (const s of f.plan.shapes) assert.ok(names.has(s.toLowerCase()), `${f.path}: ${s}`);
      assert.ok(f.plan.solidTris > 0, f.path);
    }
  } finally { vfs.close(); }
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1131 (our rebuild of the Morrowind Optimization Patch's fix list, from the player's own
// files): the alpha pass for every placed world mesh, the block of meshfixes.yaml that
// tools/mesh-cost.mjs --mop-fixes writes. OT3-964 converted the 40 meshes of the two top-100
// tables only; MOP converts all the blended flora, and so does this block. One test reads the
// retail data (play/mwdata, or OMW_MWDATA) and skips without it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALPHA_BEGIN, ALPHA_END, MOP_ALPHA_BEGIN, MOP_ALPHA_END, alphaExcludes, alphaFixYaml, mopAlphaFixes, nifHashHex,
  openArchives, replaceBlock, run,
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
  assert.match(got[0].why, /^2 sorted blended shapes on binary alpha; draws 3 -> 1$/);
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
  for (const m of mop) assert.doesNotMatch(m, /^meshes\/(b|r|wolf|c|w|e)\//, m);
  for (const l of block) {
    if (l.startsWith('    hash: ')) assert.match(l, /^    hash: [0-9a-f]{32}$/);
    else if (l.startsWith('      - ')) assert.match(l, /^      - (alpha: test|\{alpha: test, shape: .+\})$/);
    else assert.match(l, /^(  - mesh: meshes\/[a-z0-9_/ -]+\.nif|    # .*|    fixes:)$/);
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

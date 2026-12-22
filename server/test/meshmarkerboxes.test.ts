// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1400: the untextured marker boxes the retail meshes draw. `hide: <shape>` entries in
// openmw/files/data/meshfixes/meshfixes.yaml set the hidden flag (Nif::applyMeshFixes, gtest in
// openmw/apps/components_tests/nif/testmeshfixes.cpp). This checks each entry against the retail
// BSAs: the hash is the retail file's, the named shape exists, is an untextured NiTriShape with no
// children and no controller (so hiding it cannot hide anything else), and the mesh keeps its
// particle emitter. Skips without play/mwdata.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { nifHashHex, openArchives, parseNif } from '../tools/mesh-cost.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MESHFIXES = join(ROOT, 'openmw/files/data/meshfixes/meshfixes.yaml');
const MWDATA = process.env['OMW_MWDATA'] ?? join(ROOT, 'play/mwdata');
const BSAS = ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(MWDATA, n));

const EXPECTED = [
  { mesh: 'meshes/f/active_bubbles00.nif', shape: 'Box01', material: true },
  { mesh: 'meshes/i/act_sotha_steam00.nif', shape: 'Tri Box01', material: true },
];

/** The `hide:` entries of the shipped list: [{mesh, hash, shapes}], read without a YAML library. */
function hideEntries(text: string): { mesh: string; hash: string; shapes: string[] }[] {
  const out: { mesh: string; hash: string; shapes: string[] }[] = [];
  let cur: { mesh: string; hash: string; shapes: string[] } | null = null;
  for (const line of text.split('\n')) {
    const m = /^ {2}- mesh: (\S+)/.exec(line);
    if (m) { cur = { mesh: m[1]!, hash: '', shapes: [] }; out.push(cur); continue; }
    if (!cur) continue;
    const h = /^ {4}hash: (\S+)/.exec(line);
    if (h) cur.hash = h[1]!;
    const s = /^ {6}- \{hide: ([^}]+)\}/.exec(line);
    if (s) cur.shapes.push(s[1]!.trim());
  }
  return out.filter((e) => e.shapes.length > 0);
}

test('the shipped list hides exactly the two marker boxes, each keyed by a hash',
  { skip: !existsSync(MESHFIXES) && 'no openmw/ beside server/' }, () => {
    const got = hideEntries(readFileSync(MESHFIXES, 'utf8'));
    assert.deepEqual(got.map((e) => [e.mesh, e.shapes]), EXPECTED.map((e) => [e.mesh, [e.shape]]));
    for (const e of got) srcMatch(e.hash, /^[0-9a-f]{32}$/, e.mesh);
  });

test('each hide entry matches its retail file: hash, an untextured childless shape with no controller, the emitter kept',
  { skip: !(existsSync(MESHFIXES) && BSAS.every(existsSync)) && 'no retail data (play/mwdata)' }, () => {
    const arch = openArchives(BSAS);
    try {
      for (const e of hideEntries(readFileSync(MESHFIXES, 'utf8'))) {
        const buf = arch.read(e.mesh.replace(/\//g, '\\'));
        assert.ok(buf, `${e.mesh} is in the BSAs`);
        assert.equal(nifHashHex(buf), e.hash, `${e.mesh} hash`);
        const nif = parseNif(buf);
        assert.equal(nif.error, null, e.mesh);
        const blocks: Any[] = nif.blocks;
        for (const name of e.shapes) {
          const shapes = blocks.filter((b) => b.type === 'NiTriShape' && String(b.name).toLowerCase() === name.toLowerCase());
          assert.equal(shapes.length, 1, `${e.mesh}: one NiTriShape named ${name}`);
          const s = shapes[0];
          assert.equal(s.ctrl, -1, `${e.mesh}: ${name} has no controller`);
          assert.equal(s.flags & 1, 0, `${e.mesh}: ${name} is not hidden in the file`);
          const types = s.props.map((i: number) => blocks[i]?.type);
          assert.ok(!types.includes('NiTexturingProperty'), `${e.mesh}: ${name} is untextured`);
          assert.ok(types.includes('NiMaterialProperty'), `${e.mesh}: ${name} has a material only`);
        }
        // The emitter stays: a particle shape is still there and not named by the entry.
        assert.ok(blocks.some((b) => b.particles), `${e.mesh} keeps its particle shape`);
      }
    } finally { arch.close(); }
  });

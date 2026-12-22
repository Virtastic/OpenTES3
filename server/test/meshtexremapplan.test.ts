// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1075: the texture-remap kind of the mesh fix list. 58 vanilla meshes give a texture name that
// no BSA holds (the loader draws its checker texture); tools/mesh-cost.mjs TEXTURE_REMAP maps each
// name to a vanilla texture and --texture-fixes writes one hash-keyed entry per mesh into
// openmw/files/data/meshfixes/meshfixes.yaml. The engine applies it in Nif::applyMeshFixes (gtest:
// openmw/apps/components_tests/nif/testmeshfixes.cpp). The synthetic tests pin the tool; the plan
// test reads the retail BSAs and skips without play/mwdata. It also checks the hand entries that
// replace the Greater Bonewalker's NaN texture coordinates.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TEXTURE_BEGIN, TEXTURE_END, TEXTURE_REMAP, applyTextureFixes, missingTextures, nifHashHex, openArchives, parseNif,
  parseTextureBlock, replaceTextureBlock, resolveTexture, textureFixPlan, textureFixYaml,
// @ts-expect-error plain ESM tool, no types
} from '../tools/mesh-cost.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MESHFIXES = join(ROOT, 'openmw/files/data/meshfixes/meshfixes.yaml');
const DOC = join(ROOT, 'docs/MESH-FIXES.md');
const MWDATA = process.env['OMW_MWDATA'] ?? join(ROOT, 'play/mwdata');

const src = (file: string, external = true) => ({ type: 'NiSourceTexture', kind: 'srctex', external, file });
const has = (n: string) => ['textures\\tx_hlaalu_wall2_01.dds', 'textures\\tx_present.dds'].includes(n);

test('textureFixPlan: each missing name once (its first spelling) mapped by the table; present and embedded textures left; an unknown name reported', () => {
  const nif = { blocks: [
    src('Tx_Hlaalu_Wall1_01.tga'), src('TX_HLAALU_WALL1_01.TGA'), src('tx_present.tga'),
    { ...src(''), external: false }, src('tx_brand_new.tga'), { type: 'NiNode' },
  ] };
  assert.deepEqual(missingTextures(nif, has), ['Tx_Hlaalu_Wall1_01.tga', 'tx_brand_new.tga']);
  const plan = textureFixPlan(nif, has);
  assert.deepEqual(plan.fixes.map((f: Any) => [f.from, f.to]), [['Tx_Hlaalu_Wall1_01.tga', 'tx_hlaalu_wall2_01.dds']]);
  assert.deepEqual(plan.unmapped, ['tx_brand_new.tga']);
});

test('applyTextureFixes renames every external texture of that name, case and slashes alike, as Nif::applyMeshFixes does', () => {
  const nif = { blocks: [src('Tx_Moon.tga'), src('textures\\TX_MOON.TGA'), src('tx_moon2.tga'), { ...src('tx_moon.tga'), external: false }] };
  assert.deepEqual(applyTextureFixes(nif, [{ from: 'tx_moon.tga', to: 'tx_secunda_full.dds' }, { from: 'textures/tx_moon.tga', to: 'x.dds' }, { from: 'nope.tga', to: 'y.dds' }]),
    { applied: 2, skipped: 1 });
  assert.deepEqual(nif.blocks.map((b) => b.file), ['tx_secunda_full.dds', 'x.dds', 'tx_moon2.tga', 'tx_moon.tga']);
});

test('textureFixYaml writes flow entries that parseTextureBlock reads back; names with a slash or odd characters are quoted', () => {
  const list = [
    { path: 'meshes\\f\\furn_skull_01.nif', hash: 'ab12', plan: { fixes: [{ from: 'test skull.psd', to: 'tx_bone_skull_01.dds', why: 'skulls' }] } },
    { path: 'meshes\\x\\ex_imp_pool_01.nif', hash: 'cd34', plan: { fixes: [{ from: 'Droplet1.bmp', to: 'nvwater\\droplet1.dds', why: 'same file' }, { from: 'yes', to: 'a: b.dds', why: 'odd' }] } },
  ];
  const lines = textureFixYaml(list);
  assert.ok(lines.includes('      - {texture: {from: test skull.psd, to: tx_bone_skull_01.dds}}'));
  assert.ok(lines.includes('      - {texture: {from: Droplet1.bmp, to: "nvwater/droplet1.dds"}}'));
  assert.ok(lines.includes('      # test skull.psd is in no BSA: skulls'));
  const text = `meshes:\n${TEXTURE_BEGIN}\n${TEXTURE_END}\n`;
  const out = replaceTextureBlock(text, lines);
  assert.deepEqual(parseTextureBlock(out), [
    { mesh: 'meshes/f/furn_skull_01.nif', hash: 'ab12', fixes: [{ from: 'test skull.psd', to: 'tx_bone_skull_01.dds' }] },
    { mesh: 'meshes/x/ex_imp_pool_01.nif', hash: 'cd34', fixes: [{ from: 'Droplet1.bmp', to: 'nvwater/droplet1.dds' }, { from: 'yes', to: 'a: b.dds' }] },
  ]);
  // Only the block changes; a second run is a no-op; no markers is an error.
  assert.equal(replaceTextureBlock(out, lines), out);
  assert.ok(out.startsWith('meshes:\n') && out.endsWith(`${TEXTURE_END}\n`));
  assert.throws(() => replaceTextureBlock('meshes:\n', lines), /markers/);
});

test('the remap table: one row per missing name, a .dds target, every row in docs/MESH-FIXES.md and used by the shipped block',
  { skip: !(existsSync(MESHFIXES) && existsSync(DOC)) && 'no openmw/ or docs/ beside server/' }, () => {
    assert.equal(TEXTURE_REMAP.size, 45);
    const doc = readFileSync(DOC, 'utf8');
    for (const [from, { to, why }] of TEXTURE_REMAP as Map<string, { to: string; why: string }>) {
      assert.equal(from, from.toLowerCase(), from);
      srcMatch(to, /^[a-z0-9_\\]+\.dds$/, `${from} -> ${to}`);
      assert.ok(why.length > 0, from);
      assert.ok(doc.includes(`| \`${from}\` | \`${to}\` |`), `docs/MESH-FIXES.md lists ${from} -> ${to}`);
    }
    const entries = parseTextureBlock(readFileSync(MESHFIXES, 'utf8'));
    assert.equal(entries.length, 58);
    const used = new Set<string>();
    for (const e of entries) {
      srcMatch(e.hash, /^[0-9a-f]{32}$/, e.mesh);
      assert.ok(e.fixes.length > 0, e.mesh);
      for (const f of e.fixes) {
        const row = TEXTURE_REMAP.get(f.from.toLowerCase());
        assert.ok(row, `${e.mesh}: ${f.from} has a row`);
        assert.equal(f.to, row.to.replace(/\\/g, '/'), `${e.mesh}: ${f.from}`);
        used.add(f.from.toLowerCase());
      }
    }
    assert.equal(used.size, TEXTURE_REMAP.size, 'every row is used by some mesh');
  });

const RETAIL = existsSync(join(MWDATA, 'Morrowind.bsa'));
test('retail plan: the 58 meshes with a texture in no BSA, each remapped to a texture the BSAs hold; the shipped block is what the tool writes',
  { skip: !(RETAIL && existsSync(MESHFIXES)) && 'no retail data (play/mwdata)' }, () => {
    const vfs = openArchives(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(MWDATA, n)).filter(existsSync));
    try {
      const inBsa = (n: string) => vfs.files.has(n);
      // Every target resolves the way the engine resolves a NIF texture name.
      for (const [from, { to }] of TEXTURE_REMAP as Map<string, { to: string }>)
        assert.ok(resolveTexture(to, inBsa), `${from} -> ${to}: in the retail BSAs`);
      // The block as the tool generates it from these files.
      const generated: Any[] = [];
      let slots = 0;
      for (const name of [...vfs.files.keys()].sort()) {
        if (!name.endsWith('.nif')) continue;
        const buf = vfs.read(name);
        const nif = parseNif(buf);
        const plan = textureFixPlan(nif, inBsa);
        assert.deepEqual(plan.unmapped, [], `${name}: a missing name with no TEXTURE_REMAP row`);
        if (!plan.fixes.length) continue;
        generated.push({ path: name, hash: nifHashHex(buf), plan });
        slots += nif.blocks.filter((b: Any) => b?.type === 'NiSourceTexture' && b.external && !resolveTexture(b.file, inBsa)).length;
      }
      // 2026-12-01: 58 meshes, 45 names, 85 texture slots.
      assert.equal(generated.length, 58);
      assert.equal(slots, 85);
      assert.equal(new Set(generated.flatMap((g) => g.plan.fixes.map((f: Any) => f.from.toLowerCase()))).size, 45);
      const yaml = readFileSync(MESHFIXES, 'utf8');
      assert.equal(replaceTextureBlock(yaml, textureFixYaml(generated)), yaml, 'meshfixes.yaml texture remaps are stale: rerun mesh-cost.mjs --texture-fixes');
      // Every shipped entry applies to its retail file (hash, names) and leaves no missing texture.
      for (const e of parseTextureBlock(yaml)) {
        const buf = vfs.read(e.mesh.replace(/\//g, '\\'));
        assert.ok(buf, e.mesh);
        assert.equal(nifHashHex(buf), e.hash, `${e.mesh}: the retail hash`);
        const nif = parseNif(buf);
        assert.deepEqual(applyTextureFixes(nif, e.fixes), { applied: e.fixes.length, skipped: 0 }, e.mesh);
        assert.deepEqual(missingTextures(nif, inBsa), [], `${e.mesh}: nothing left to the checker texture`);
      }
    } finally { vfs.close(); }
  });

test('retail plan: the Greater Bonewalker hand entries leave every texture coordinate of its arm shape finite',
  { skip: !(RETAIL && existsSync(MESHFIXES)) && 'no retail data (play/mwdata)' }, () => {
    const yaml = readFileSync(MESHFIXES, 'utf8');
    const vfs = openArchives(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(MWDATA, n)).filter(existsSync));
    try {
      for (const mesh of ['meshes/r/greatbonewalker.nif', 'meshes/r/xgreatbonewalker.nif']) {
        const at = yaml.indexOf(`  - mesh: ${mesh}\n`);
        assert.ok(at > yaml.indexOf(TEXTURE_END), `${mesh}: a hand entry outside the generated blocks`);
        const body = yaml.slice(at).split('\n').slice(1);
        const hash = /^    hash: ([0-9a-f]+)$/.exec(body[0] ?? '')?.[1];
        const fixes: { v: number; uv: number[] }[] = [];
        for (const line of body.slice(2)) {
          const m = /^      - \{shape: Tri Bonewalker00 13, vertex: (\d+), uv: \[([^\]]+)\]\}$/.exec(line);
          if (!m) break;
          fixes.push({ v: Number(m[1]), uv: m[2]!.split(',').map(Number) });
        }
        assert.equal(fixes.length, 3, mesh);
        const buf = vfs.read(mesh.replace(/\//g, '\\'));
        assert.equal(nifHashHex(buf), hash, `${mesh}: the retail hash`);
        const nif = parseNif(buf);
        // Nif::applyMeshFixes: the first NiTriShape of that name (case-insensitive).
        const shape = nif.blocks.find((b: Any) => b?.type === 'NiTriShape' && String(b.name).toLowerCase() === 'tri bonewalker00 13');
        const data = nif.blocks[shape.data];
        const bad = () => [...data.uvs].map((x: number, i: number) => (Number.isFinite(x) ? -1 : i >> 1)).filter((i: number) => i >= 0);
        assert.deepEqual([...new Set(bad())], [328, 330, 342], `${mesh}: the retail NaNs`);
        for (const f of fixes) { data.uvs[2 * f.v] = f.uv[0]; data.uvs[2 * f.v + 1] = f.uv[1]; }
        assert.deepEqual(bad(), [], `${mesh}: finite after the entries`);
      }
    } finally { vfs.close(); }
  });

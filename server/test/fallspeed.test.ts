// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1274 (WF5), ?fallspeed=1: the water of a fall bolted over the lip, slowed down and sped up again; now it gathers speed from the
// lip to the foot in the same time. Checks: the rule (components/nif/fallflow.hpp, compiled here) on the front sheet of
// ex_vivec_waterfall_01 and on what is no fall, that the engine does it to those five files alone and only with the setting,
// and on the player's own files that the hashes are right and every sheet comes out faster toward the foot.
// The page's part: outdoorlooks.test.ts. How it looks: s2009, look fallspeed, the clips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { bootPage } from './outdoorpage';
import { hasGpp } from './glslhost';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';
// @ts-expect-error -- a plain JS tool
import { nifHashHex, openArchives, parseNif } from '../tools/mesh-cost.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const ROOT = join(import.meta.dirname, '..', '..'), HPP = join(ROOT, 'openmw', 'components', 'nif', 'fallflow.hpp');
const DATA = process.env['OMW_MWDATA'] ?? join(ROOT, 'play', 'mwdata'), BSA = ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((f) => join(DATA, f));
const opts = existsSync(HPP) ? {} : { skip: 'openmw/ is not part of the server image' };
const gpp = hasGpp ? opts : { skip: 'no g++' };
const retail = hasGpp && existsSync(HPP) && BSA.every((f) => existsSync(f)) ? {} : { skip: 'no retail data or no g++' };
const page = existsSync(join(ROOT, 'play', 'index.html')) ? opts : { skip: 'play/ is not part of the server image' };

type Vertex = [x: number, y: number, z: number, v: number];
let exe = '';
/** Runs the engine's own rule over sheets of vertices; per sheet: did it change, and the new V of each vertex. */
function quicken(sheets: Vertex[][]): { done: boolean; v: number[] }[] {
  if (!exe) {
    const dir = tmpDir('fallspeed-'), file = join(dir, 't.cpp');
    writeFileSync(file, `#include "${HPP}"
#include <cstdio>
int main() { int n; while (std::scanf("%d", &n) == 1) { std::vector<std::array<float, 3>> p(n); std::vector<std::array<float, 2>> uv(n);
  for (int i = 0; i < n; ++i) if (std::scanf("%f %f %f %f", &p[i][0], &p[i][1], &p[i][2], &uv[i][1]) != 4) return 1;
  std::printf("%d", Nif::FallFlow::quicken(p, uv)); for (const auto& c : uv) std::printf(" %.6f", c[1]); std::printf("\\n"); } }
`);
    const cc = spawnSync('g++', ['-std=c++20', '-O1', '-Wall', '-Werror', '-o', join(dir, 't'), file], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr);
    exe = join(dir, 't');
  }
  const run = spawnSync(exe, [], { input: sheets.map((s) => `${s.length} ${s.flat().join(' ')}`).join('\n'), encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.equal(run.status, 0);
  return run.stdout.trim().split('\n').map((l) => { const [done, ...v] = l.split(' ').map(Number); return { done: done === 1, v }; });
}
/** Units a second from row to row down a sheet, for a texture that runs one length of itself a second. */
function speeds(sheet: Vertex[], v: number[]): number[] {
  const rows = new Map<string, { at: number[]; n: number; v: number }>();
  sheet.forEach(([x, y, z], i) => { const k = v[i]!.toFixed(3), r = rows.get(k) ?? { at: [0, 0, 0], n: 0, v: v[i]! }; r.at[0]! += x; r.at[1]! += y; r.at[2]! += z; r.n++; rows.set(k, r); });
  const list = [...rows.values()].sort((a, b) => a.v - b.v).map((r) => ({ v: r.v, at: r.at.map((a) => a / r.n) }));
  return list.slice(1).map((r, i) => Math.hypot(...r.at.map((a, k) => a - list[i]!.at[k]!)) / (r.v - list[i]!.v));
}

// Half of the front sheet, as deep, high and laid out as the original's: edge and middle of each row.
const ROWS: [y: number, z: number, yMiddle: number, zMiddle: number, v: number][] = [[78, 114, 78, 114, -2.44], [5, 114, -11, 111, -2.08], [-5, 111, -21, 108, -1.98], [-21, 101, -37, 98, -1.88],
  [-33, 79, -49, 79, -1.71], [-48, 36, -64, 36, -1.3], [-56, -3, -72, -3, -1.05], [-62, -112, -78, -112, -0.44]];
const SHEET: Vertex[] = ROWS.flatMap(([y, z, ym, zm, v]): Vertex[] => [[-72, y, z, v], [-37, ym, zm, v], [36, ym, zm, v], [72, y, z, v]]);

test('the water gathers speed from the lip to the foot, in the time it always took', gpp, () => {
  const [out] = quicken([SHEET]), before = speeds(SHEET, SHEET.map((p) => p[3])).map((s) => 3 * s), after = speeds(SHEET, out!.v).map((s) => 3 * s);
  assert.ok(out!.done);
  assert.ok(before[2]! > before[4]!, `the fault: as made it is faster over the lip than below it: ${before.map(Math.round)}`);
  for (let i = 3; i < after.length; i++) assert.ok(after[i]! > after[i - 1]! * 1.1, `row ${i}: ${after.map(Math.round)}`);
  assert.ok(after[2]! > 120 && after[2]! < 220 && after.at(-1)! > 650 && after.at(-1)! < 900, `${after.map(Math.round)}`);
  const at = (row: number) => out!.v.slice(4 * row, 4 * row + 4);
  for (const row of [0, 1, 2, 7]) for (const v of at(row)) assert.ok(Math.abs(v - ROWS[row]![4]) < 1e-4, `row ${row} keeps its place: what flows to the lip, the lip and the foot`);
  for (let row = 0; row < 8; row++) assert.ok(Math.max(...at(row)) - Math.min(...at(row)) < 1e-6, 'a row stays one row');
});

test('what does not fall stays as it is: a flat pool, a wall laid out the other way, a single stretch', gpp, () => {
  const flat = SHEET.map(([x, y, , v]): Vertex => [x, y, 0, v]), up = SHEET.map(([x, y, z, v]): Vertex => [x, y, z, -v]), one: Vertex[] = [[0, 0, 100, 0], [10, 0, 100, 0], [0, 0, 0, 1], [10, 0, 0, 1]];
  const out = quicken([flat, up, one]);
  [flat, up, one].forEach((s, i) => { assert.equal(out[i]!.done, false, `sheet ${i}`); s.forEach((p, k) => assert.ok(Math.abs(out[i]!.v[k]! - p[3]) < 1e-4)); });
});

test('the engine: only with the setting, only the five files, before anything else touches the mesh; off as shipped', opts, () => {
  const read = (...p: string[]) => readFileSync(join(ROOT, 'openmw', ...p), 'utf8'), mgr = read('components', 'resource', 'niffilemanager.cpp');
  srcMatch(mgr, /sMeshFallSpeed\{ false \};/);
  srcMatch(mgr, /if \(sMeshFallSpeed && [^\n]*"waterfall"[^\n]*\n\s*&& Nif::FallFlow::isFall\(Nif::hashToHex\(file->mHash\)\)\)[\s\S]{0,420}Nif::FallFlow::quicken\(data\.mVertices, data\.mUVList\[0\]\);\s*\}\s*if \(sMeshCleanup\)/);
  srcMatch(read('apps', 'openmw', 'engine.cpp'), /setMeshFallSpeed\(Settings::models\(\)\.mMeshFallSpeed\);/);
  srcMatch(read('files', 'settings-default.cfg'), /\n\[Models\]\n(?:(?!\n\[)[^])*\nmesh fall speed = false\n/);
});

test('the player\'s files: the five hashes, and both sheets of each gather speed', retail, () => {
  const vfs = openArchives(BSA), hashes = [...readFileSync(HPP, 'utf8').matchAll(/"([0-9a-f]{32})", \/\/ ([xi])\/(\w+)/g)];
  try {
    assert.equal(hashes.length, 5);
    for (const [, hash, dir, name] of hashes) {
      const buf = vfs.read(`meshes\\${dir}\\${name}.nif`), nif = parseNif(buf);
      assert.equal(nifHashHex(buf), hash, name);
      const blocks = nif.blocks.filter((b: Any) => b.kind === 'tridata' && b.uvs);
      for (const b of blocks) assert.equal(b.type, 'NiTriShapeData', `${name}: the engine changes no other kind`);
      const sheets: Vertex[][] = blocks.map((b: Any) => Array.from({ length: b.nv }, (_, i): Vertex => [b.verts[3 * i], b.verts[3 * i + 1], b.verts[3 * i + 2], b.uvs[2 * i + 1]]));
      assert.ok(sheets.length >= 1, name);
      quicken(sheets).forEach((out, i) => {
        const s = speeds(sheets[i]!, out.v), foot = s.at(-1)!;
        assert.ok(out.done, `${name}, sheet ${i}`);
        assert.ok(foot > s.at(-2)! && foot > s.at(-3)! * 1.2, `${name}, sheet ${i}: ${s.map((v) => v.toFixed(0))}`);
      });
    }
  } finally { vfs.close(); }
});

test('the switch writes its line, and one [Models] heading beside the hair\'s', page, () => {
  for (const tier of ['low', 'mid', 'high']) {
    const [off, on] = [0, 1].map((v) => bootPage(`?stream&tier=${tier}&cleanhair=0&meshflat=0&meshround=0&weaponclose=0&fallspeed=${v}`).text.split('\n'));
    assert.deepEqual([on!.filter((l) => !off!.includes(l)), off!.filter((l) => !on!.includes(l))], [['[Models]', 'mesh fall speed = true'], []], tier);
  }
  const both = bootPage('?stream&tier=high&meshflat=0&meshround=0&weaponclose=0&cleanhair=1&fallspeed=1').text;
  srcMatch(both, /\n\[Models\]\nmesh fix hair = true\nmesh fall speed = true\n\[/);
  assert.equal(both.match(/^\[Models\]$/gm)?.length, 1);
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The mesh fix list as a whole. The engine reads it at once (components/nif/meshfixes.cpp): one entry it refuses and
// every repair is gone, with a line in the log (resource/niffilemanager.cpp getMeshFixes). An entry that does not fit
// its mesh is skipped. The rules here are narrower than the engine's: what passes, the engine takes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// @ts-expect-error -- a plain JS tool
import { applyGeometryFixes, parseGeometryFixes } from '../tools/mesh-fixlist.mjs';
// @ts-expect-error -- a plain JS tool
import { nifHashHex, openArchives, parseNif } from '../tools/mesh-cost.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
const repo = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const LIST = repo('openmw/files/data/meshfixes/meshfixes.yaml'), DATA = process.env['OMW_MWDATA'] ?? repo('play/mwdata');
const BSA = ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((f) => `${DATA}/${f}`);
const list = existsSync(LIST) ? {} : { skip: 'openmw/ is not part of the server image' };
const retail = existsSync(LIST) && BSA.every((f) => existsSync(f)) ? {} : { skip: 'no retail data' };

const N = String.raw`-?\d+(?:\.\d+)?(?:e-?\d+)?`, NAME = String.raw`(?:"[^"\\]+"|[A-Za-z][^",:#{}[\]]*)`, V = (n: number) => String.raw`\[${Array(n).fill(N).join(', ')}\]`;
const FIX = [
  `shape: ${NAME}, vertex: \\d+(?:, position: ${V(3)})?(?:, normal: ${V(3)})?(?:, uv: ${V(2)}(?:, uvset: \\d)?)?`, `shape: ${NAME}, drop_triangle: \\d+`, `shape: ${NAME}, patch: "[^"\\\\]+"`,
  `alpha: test(?:, shape: ${NAME})?`, String.raw`alpha: test, blend: keep, threshold: (?:1?\d?\d|2[0-4]\d|25[0-5]), switch: hair`, String.raw`alpha: test, threshold: (?:1?\d?\d|2[0-4]\d|25[0-5])`, `collision: none, shape: ${NAME}`, `hide: ${NAME}`, `texture: \\{from: ${NAME}, to: ${NAME}\\}`,
].map((s) => new RegExp(`^(?:${s})$`));

/** Every line the engine could refuse or would read as something else, and every entry with what it asks for. */
function read(text: string) {
  const bad: string[] = [], entries: { mesh: string; hash: string; line: number; fixes: string[] }[] = [];
  let e: any = null, head = '', keys = new Set<string>();
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/^(\s*)#.*$/, '').replace(/\s+#.*$/, '').trimEnd(), no = (why: string) => { bad.push(`line ${i + 1}: ${why}: ${raw.slice(0, 90)}`); };
    let m;
    if (!line.trim()) return;
    if (!e && /^(version: 1|meshes:)$/.test(line)) { head += line + ';'; return; }
    if ((m = /^  - mesh: (meshes\/[a-z0-9_()+\-./ ]+\.nif)$/.exec(line))) { entries.push(e = { mesh: m[1]!, hash: '', line: i + 1, fixes: [] }); keys = new Set(); return; }
    if ((m = /^    (hash|drawn_only|fixes):(?: (.*))?$/.exec(line)) && e) {
      if (keys.has(m[1]!)) no('twice in one entry');
      keys.add(m[1]!);
      if (m[1] === 'hash' ? !/^[0-9a-f]{32}$/.test(m[2] ?? '') : m[1] === 'fixes' ? m[2] !== undefined : m[2] !== 'true') no('not a value of it');
      if (m[1] === 'hash') e.hash = m[2];
      return;
    }
    m = /^      - (?:\{(.*)\}|(alpha: test))$/.exec(line);
    const fix = m && (m[1] ?? m[2])!;
    if (!fix || !e || !keys.has('fixes') || !FIX.some((r) => r.test(fix)) || /vertex: \d+$/.test(fix)) no('not a fix the engine knows');
    else e.fixes.push(fix);
  });
  if (head !== 'version: 1;meshes:;') bad.push(`the head is ${head}`);
  for (const x of entries) if (!x.hash || !x.fixes.length) bad.push(`line ${x.line}: ${x.mesh}: no hash or no fixes`);
  try { parseGeometryFixes(text); } catch (x) { bad.push(String(x)); } // the patch steps, and drawn_only where they need it
  return { bad, entries };
}

test('the mesh fix list: the engine takes every line of it', list, () => {
  const { bad, entries } = read(readFileSync(LIST, 'utf8'));
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} lines`);
  assert.ok(entries.length >= 380, `${entries.length} entries`);
});

test('...and a line it would refuse is found', list, () => {
  const text = readFileSync(LIST, 'utf8').replace(/^\s*#.*\n/gm, ''); // the comments hold examples of all of it
  assert.deepEqual(read(text).bad, []);
  for (const [from, to] of [['{collision: none,', '{collision: off,'], [', drop_triangle: ', ', drop_triangles: '], [', to: ', ', too: '], ['    drawn_only: true\n', ''], ['patch: "back ', 'patch: "bakc '],
    [', vertex: ', ', vertex: x'], ['    hash: ', '    hash: 0'], ['version: 1', 'version: 2'], ['    fixes:\n', '    fixes:\n    fixes:\n'], ['      - {', '      - {{']] as const) {
    assert.ok(text.includes(from), from);
    assert.ok(read(text.replace(from, to)).bad.length > 0, `${from} -> ${to}`);
  }
});

test('the mesh fix list: every entry is for the retail file and finds its shapes, its textures and its numbers', retail, () => {
  const { entries } = read(readFileSync(LIST, 'utf8')), A = openArchives(BSA), bad: string[] = [], nifs = new Map<string, any>();
  const geometry = new Map<number, any>(parseGeometryFixes(readFileSync(LIST, 'utf8')).map((g: any) => [g.line, g]));
  const plain = (s: string) => s.replace(/^"|"$/g, '').toLowerCase().replace(/\//g, '\\'), stem = (s: string) => plain(s).replace(/\.\w+$/, '');
  try {
    for (const e of entries) {
      const path = plain(e.mesh), buf = A.read(path), no = (why: string) => { bad.push(`${path}: ${why}`); };
      if (!buf) { no('not in the archives'); continue; }
      if (nifHashHex(buf) !== e.hash) { no('the hash of another file'); continue; }
      const nif = nifs.get(path) ?? nifs.set(path, parseNif(buf)).get(path), names = new Set(nif.blocks.filter((b: any) => b.name).map((b: any) => b.name.toLowerCase()));
      const held = buf.toString('latin1').toLowerCase();
      for (const f of e.fixes) {
        const shape = /(?:shape|hide): ("[^"]+"|[^,]+)/.exec(f), t = /from: ("[^"]+"|[^,]+), to: ("[^"]+"|[^,}]+)/.exec(f);
        if (shape && !names.has(shape[1]!.replace(/^"|"$/g, '').toLowerCase())) no(`no shape ${shape[1]}`);
        if (t && !held.includes(stem(t[1]!))) no(`does not name ${t[1]}`);
        if (t && !['.dds', '.tga', '.bmp'].some((x) => A.files.has(`textures\\${stem(t[2]!)}${x}`))) no(`${t[2]} is no texture`);
      }
      const g = geometry.get(e.line);
      if (g) try { applyGeometryFixes(nif, g.fixes); } catch (x) { no((x as Error).message); }
    }
  } finally { A.close(); }
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} faults`);
});

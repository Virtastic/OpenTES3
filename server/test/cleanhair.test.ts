// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1190 (K5), ?cleanhair=1: 16 hair models are blended and have no alpha test, so a clear strip of one frill or lock writes depth and
// cuts a piece out of the hair drawn after it. Their entries in the mesh fix list give them the test and keep the blending, as the
// original's own tested hair (Helseth's) has it. Checks: just those 16 are listed, all behind the switch, off as shipped; in the player's
// files they are all the hair of that kind and no other hair has an entry; and what the hair then is, WebGPU has a shader for.
// What the engine does with an entry: apps/components_tests/nif/testmeshfixes.cpp. The page's part: outdoorlooks.test.ts. How it looks: s2005, look cleanhair.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
// @ts-expect-error -- a plain JS tool
import { alphaMap, nifHashHex, openArchives, parseNif, resolveTexture, textureInfo } from '../tools/mesh-cost.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const ROOT = join(import.meta.dirname, '..', '..'), LIST = join(ROOT, 'openmw', 'files', 'data', 'meshfixes', 'meshfixes.yaml');
const DATA = process.env['OMW_MWDATA'] ?? join(ROOT, 'play', 'mwdata'), BSA = ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((f) => join(DATA, f));
const opts = existsSync(LIST) ? {} : { skip: 'openmw/ is not part of the server image' };
const retail = existsSync(LIST) && BSA.every((f) => existsSync(f)) ? {} : { skip: 'no retail data' };

const HAIR = ['argonian_f_hair02', 'argonian_f_hair03', 'argonian_f_hair04', 'argonian_f_hair05', 'argonian_m_hair01', 'argonian_m_hair03', 'argonian_m_hair04',
  'dark elf_f_hair_08', 'dark elf_m_hair_09', 'dark elf_m_hair_16',
  'khajiit_f_hair01', 'khajiit_f_hair03', 'khajiit_f_hair04', 'khajiit_f_hair05', 'khajiit_m_hair01', 'khajiit_m_hair03'].map((n) => `meshes/b/b_n_${n}.nif`);

/** Every entry of the list: the mesh, its hash and its lines of fixes. */
const entries = () => readFileSync(LIST, 'utf8').replace(/^\s*#.*\n/gm, '').split(/^ {2}- mesh: /m).slice(1).map((e) => {
  const [mesh, ...rest] = e.trimEnd().split('\n');
  return { mesh: mesh!, hash: /^ {4}hash: (\w+)$/m.exec(e)?.[1], fixes: rest.filter((l) => l.startsWith('      - ')).map((l) => l.trim()) };
});
/** Counted over the retail files on 25 December: models, opaque, tested and blended shapes. LOST: the most of what is seen of a shape that the test may take,
 *  close by (the sheet itself) and some steps away (its third smaller copy: soft edges grow there, and a threshold too high eats thin locks). */
const COUNTS = [158, 281, 1, 24], LOST: Record<number, number> = { 0: 0.03, 3: 0.08 };
const FIX = /^- \{alpha: test, blend: keep, threshold: (\d+), switch: hair\}$/;

/** The shapes a model draws, each with the alpha block the loader gives it (the last on the way down) and its texture. */
function shapes(nif: Any) {
  const at = (i: number) => nif.blocks[i], out: Any[] = [];
  const walk = (o: Any, alpha: Any, tex: Any) => {
    for (const p of (o?.props ?? []).map(at)) { if (p?.type === 'NiAlphaProperty') alpha = p; if (p?.type === 'NiTexturingProperty') tex = p; }
    if (o?.kind === 'node') o.children.forEach((c: number) => walk(at(c), alpha, tex));
    else if (o?.kind === 'shape') out.push({ name: o.name, alpha, file: at(tex?.slots.find((s: Any) => s.slot === 0)?.src)?.file, data: at(o.data) });
  };
  nif.roots.forEach((r: number) => walk(at(r), null, null));
  return out;
}
/** How much of what is seen of a shape, by its area, goes under a test at `least`: each triangle asked at 136 places. */
function lostOf(d: Any, A: Uint8Array, w: number, h: number, least: number) {
  let all = 0, lost = 0;
  for (let i = 0; i < d.tris.length; i += 3) {
    const v = [0, 1, 2].map((k) => d.tris[i + k] as number), P = v.map((x) => [0, 1, 2].map((c) => d.verts[3 * x + c] as number));
    const e = [0, 1, 2].map((c) => P[1]![c]! - P[0]![c]!), f = [0, 1, 2].map((c) => P[2]![c]! - P[0]![c]!);
    const area = Math.hypot(e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!);
    for (let x = 0; x < 16; x++) for (let y = 0; y < 16 - x; y++) {
      const p1 = (x + 1 / 3) / 16, p2 = (y + 1 / 3) / 16, at = (c: number) => (1 - p1 - p2) * d.uvs[2 * v[0]! + c] + p1 * d.uvs[2 * v[1]! + c] + p2 * d.uvs[2 * v[2]! + c];
      const texel = (t: number, n: number) => Math.floor((t - Math.floor(t)) * n) % n, a = A[texel(at(1), h) * w + texel(at(0), w)]!;
      all += area * a; if (a <= least) lost += area * a;
    }
  }
  return lost / all;
}
const blended = (s: Any) => !!s.alpha && (s.alpha.flags & 1) === 1 && !(s.alpha.flags & 0x200) && !(s.alpha.flags & 0x2000);

const listed = () => entries().filter((e) => e.fixes.some((f) => f.includes('switch')));

test('the 16 hair models have one entry each, all behind the switch, and nothing else is behind it', opts, () => {
  const all = entries(), ours = listed();
  assert.deepEqual(all.filter((e) => /[^c]hair/.test(e.mesh) && !HAIR.includes(e.mesh)), [], 'no other hair has an entry of any kind');
  assert.deepEqual(ours.map((e) => e.mesh).sort(), [...HAIR].sort());
  for (const e of ours) { assert.equal(e.fixes.length, 1, e.mesh); assert.match(e.fixes[0]!, FIX); }
});

test('it is off as shipped, and the engine asks the setting before the first model loads', opts, () => {
  const read = (...p: string[]) => readFileSync(join(ROOT, 'openmw', ...p), 'utf8');
  srcMatch(read('files', 'settings-default.cfg'), /\n\[Models\]\n(?:(?!\n\[)[^])*\nmesh fix hair = false\n/);
  srcMatch(read('components', 'settings', 'categories', 'models.hpp'), /SettingValue<bool> mMeshFixHair\{ mIndex, "Models", "mesh fix hair" \};/);
  srcMatch(read('components', 'resource', 'niffilemanager.cpp'), /sMeshFixHair\{ false \};[^]*Nif::applyMeshFixes\(\*file, \*fixes, sMeshFixAlpha, sMeshFixCollision, sMeshFixHair\);/);
  srcMatch(read('apps', 'openmw', 'engine.cpp'), /setMeshCleanup\(Settings::models\(\)\.mMeshCleanup\);[^]*setMeshFixHair\(Settings::models\(\)\.mMeshFixHair\);/);
});

test('WebGPU has the shader: a blended and tested model like it is in the list the bake works from', opts, (t) => {
  const file = join(ROOT, 'wasm-build', 'webgpu', 'nif-materials.json');
  if (!existsSync(file)) return t.skip('wasm-build/ is not part of the server image');
  const like = (blend: boolean, func: number) => JSON.parse(readFileSync(file, 'utf8')).tuples
    .filter((m: Any) => JSON.stringify(m.maps) === '{"diffuseMap":0}' && m.blend === blend && m.alphaFunc === func && !m.additive && !m.particle && !m.texmat);
  assert.equal(like(true, 519).length, 1, 'as it is now');
  assert.equal(like(true, 516).length, 1, 'with the test');
});

test('in the player\'s files these are all the hair that is blended without a test, and the test takes little of what is seen', retail, () => {
  const vfs = openArchives(BSA), list = new Map(entries().map((e) => [e.mesh, e]));
  try {
    const names = [...vfs.files.keys()].filter((n: string) => /^meshes\\.*[^c]hair.*\.nif$/.test(n)), found: string[] = [];
    let opaque = 0, tested = 0, ours = 0;
    for (const n of names) {
      const buf = vfs.read(n), nif = parseNif(buf), path = n.replaceAll('\\', '/'), drawn = shapes(nif);
      assert.ok(!nif.error && !nif.stoppedAt, `${n}: ${nif.error ?? nif.stoppedAt}`);
      opaque += drawn.filter((s) => !s.alpha).length; tested += drawn.filter((s) => s.alpha && (s.alpha.flags & 0x200)).length;
      const bad = drawn.filter(blended);
      if (!bad.length) continue;
      found.push(path); ours += bad.length;
      const e = list.get(path), least = Number(FIX.exec(e?.fixes[0] ?? '')?.[1]);
      assert.equal(e?.hash, nifHashHex(buf), `${path}: the hash of the player's file`);
      for (const s of bad) {
        assert.equal(s.alpha.flags, 237, `${path}: ${s.name}`);
        const tex = resolveTexture(s.file, (f: string) => vfs.files.has(f)), b = vfs.read(tex), info = textureInfo(b, tex);
        assert.match(info.format, /^DXT[35]$/, tex);
        for (let mip = 0, at = 128, w = info.w, h = info.h; mip <= 3; mip++, at += w * h, w >>= 1, h >>= 1) {
          if (mip !== 0 && mip !== 3) continue;
          const A = alphaMap(Buffer.concat([b.subarray(0, 128), b.subarray(at, at + w * h)]), { ...info, w, h }) as Uint8Array;
          const lost = lostOf(s.data, A, w, h, least);
          assert.ok(lost < LOST[mip]!, `${path}, ${s.name}, ${w}x${h}, over ${least}: ${(100 * lost).toFixed(1)} % of what is seen goes`);
        }
      }
    }
    assert.deepEqual(found.sort(), [...HAIR].sort());
    assert.deepEqual([names.length, opaque, tested, ours], COUNTS);
  } finally { vfs.close(); }
});

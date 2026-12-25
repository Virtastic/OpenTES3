// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2148 judges findings 663 and 1085 from what it saw. Good facts pass; each fault put back, and each "nobody asked", fails
// under its own finding. The chip it makes hides S3TC and nothing else, and the folder is as deep as the page looks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { SCEN_DIR } from './esmfacts';

const FILE = join(SCEN_DIR, 's2148-own-files-on-a-small-graphics-chip.mjs'), PAGE = join(process.cwd(), '..', 'play', 'index.html');
const opts = { skip: !existsSync(FILE) || !existsSync(PAGE) };
interface Plan { JUDGE: Record<string, (seen: any) => void>; CLAIMS: Record<string, string>; CHIP: string; ABOVE: string[]; MAX_BLACK: number }
const plan = async () => await import(FILE) as Plan;

test('s2148: each finding passes on a good run and fails on its own fault', opts, async () => {
  const p = await plan(), pic = { colours: 60, dominant: 0.3, dominantRgb: [51, 51, 34], meanLum: 50 };
  const good: Record<string, object> = {
    1085: { wrong: 'Morrowind.esm and Morrowind.bsa were not found there.', first: '', picks: 2, mounted: true, content: 'content=Morrowind.esm' },
    663: { asked: 2, tried: 0, uploads: 400, pic },
  };
  assert.deepEqual(Object.keys(good).sort(), Object.keys(p.CLAIMS).sort(), 'every claim is judged');
  for (const [n, seen] of Object.entries(good)) p.JUDGE[n]!(seen);
  const bad = (n: number, change: object, says: RegExp) => assert.throws(() => p.JUDGE[n]!({ ...good[n], ...change }), says, `${n} ${JSON.stringify(change)}`);
  bad(1085, { first: 'Morrowind.esm and Morrowind.bsa were not found there.', mounted: false }, /the folder above the game was refused/);
  bad(1085, { wrong: '' }, /a folder without the game was answered with/);
  bad(1085, { mounted: false }, /did not start/);
  bad(1085, { picks: 1 }, /nothing was tested/);
  bad(663, { tried: 300 }, /they are black/);
  bad(663, { pic: { ...pic, dominant: p.MAX_BLACK + 0.1, dominantRgb: [0, 0, 0] } }, /the ground has no textures/);
  bad(663, { pic: { ...pic, colours: 1 } }, /the ground has no textures/);
  bad(663, { asked: 0 }, /nothing was tested/);
  bad(663, { uploads: 0 }, /nothing was tested/);
});

test('s2148: the chip hides S3TC alone and counts an upload in it; the picker gives the wrong folder once', opts, async () => {
  const p = await plan(), given: string[] = [];
  class Gl {
    getExtension(n: string) { return { n }; }
    getSupportedExtensions() { return ['WEBGL_compressed_texture_s3tc', 'WEBGL_compressed_texture_astc', 'EXT_color_buffer_float']; }
    compressedTexImage2D() {} compressedTexSubImage2D() {} texStorage2D() {} texImage2D() {} texSubImage2D() {}
  }
  const box: Record<string, any> = { WebGL2RenderingContext: Gl, navigator: { storage: { getDirectory: async () => ({ getDirectoryHandle: async (n: string) => { given.push(n); return n; } }) } } };
  box.window = box;
  vm.runInNewContext(p.CHIP, box);
  const gl = new Gl() as any;
  assert.equal(gl.getExtension('WEBGL_compressed_texture_s3tc'), null);
  assert.equal(gl.getExtension('EXT_color_buffer_float').n, 'EXT_color_buffer_float');
  assert.equal(gl.getSupportedExtensions().join(), 'WEBGL_compressed_texture_astc,EXT_color_buffer_float');
  gl.compressedTexImage2D(0, 0, 0x83F3); gl.texStorage2D(0, 1, 0x83F1); gl.compressedTexSubImage2D(0, 0, 0, 0, 4, 4, 0x83F0); gl.texStorage2D(0, 1, 0x8058); gl.texImage2D();
  assert.deepEqual({ ...box.__s2148 }, { asked: 1, tried: 3, uploads: 1, picks: 0 });
  for (let i = 0; i < 3; i++) await box.showDirectoryPicker();
  assert.deepEqual(given, ['Pictures', p.ABOVE[0], p.ABOVE[0]]);
});

test('s2148: the names it takes hold of are still the page\'s, and it looks as deep as the folder lies', opts, async () => {
  const p = await plan(), page = readFileSync(PAGE, 'utf8');
  for (const name of ['omw-local-pick', 'omw-local-note', 'src=local', '__omwGlNoS3tc', 'not found there']) assert.ok(page.includes(name), `play/index.html has no "${name}" any more`);
  const deep = Number(/for \(var level = \[root\], d = 0; d <= (\d+)/.exec(page)?.[1]);
  assert.equal(p.ABOVE.length - 1, deep, 'Data Files lies exactly as deep as the page looks');
});

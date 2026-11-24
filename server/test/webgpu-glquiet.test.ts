// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-920: the JS half of wasm-build/webgpu/wg_glquiet.cpp, the wrappers that make the hidden
// WebGL2 context of the dual engine stop allocating and drawing while WebGPU owns the scene. The
// decisions are C++ (wg_glquiet.hpp, host-tested by webgpu-logic.test.ts); this runs the EM_JS
// body, joined onto one line as the preprocessor's stringification leaves it, against a fake
// context and a stub planner, and checks that each plan code is applied to the right arguments.
// Skips when wasm-build/ is absent (the server image).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const SRC = join(ROOT, 'wasm-build', 'webgpu', 'wg_glquiet.cpp');
// Skip on the directory, not the file: a checkout without wg_glquiet.cpp fails here.
const opts = existsSync(join(ROOT, 'wasm-build', 'webgpu')) ? {} : { skip: 'wasm-build/ is not part of the server image' };

function emJsBody(src: string, name: string): string {
  const head = `EM_JS(int, ${name}, (), {`;
  const at = src.indexOf(head);
  assert.ok(at >= 0, `${name} not found`);
  let depth = 1;
  let i = at + head.length;
  const start = i;
  for (; i < src.length && depth > 0; ++i) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') depth--;
  }
  return src.slice(start, i - 1);
}

type Call = { name: string; args: unknown[] };
const SKIP = 1;
const SHRINK = (shift: number) => 2 | (shift << 4);

function setup(planFor: (call: number, args: number[]) => number) {
  const body = emJsBody(readFileSync(SRC, 'utf8'), 'omw_wg_glq_install_js');
  // The stringified body is one line: a statement that relied on a newline would break here.
  const oneLine = body.replace(/\s*\n\s*/g, ' ');
  assert.ok(!/\/\/|\/\*/.test(oneLine), 'no comments inside the EM_JS body');
  const calls: Call[] = [];
  const planned: number[][] = [];
  const names = ['texImage2D', 'texImage3D', 'texStorage2D', 'texStorage3D', 'copyTexImage2D', 'compressedTexImage2D',
    'compressedTexImage3D', 'texSubImage2D', 'texSubImage3D', 'compressedTexSubImage2D', 'compressedTexSubImage3D',
    'copyTexSubImage2D', 'copyTexSubImage3D', 'generateMipmap', 'renderbufferStorage', 'renderbufferStorageMultisample',
    'bufferData', 'bufferSubData', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced',
    'drawRangeElements', 'clear', 'clearBufferfv', 'clearBufferiv', 'clearBufferuiv', 'clearBufferfi', 'blitFramebuffer',
    'bindTexture'];
  const gl: Record<string, any> = {};
  for (const n of names) gl[n] = function (this: unknown, ...args: unknown[]) { assert.equal(this, gl); calls.push({ name: n, args }); return 'ret'; };
  const GL = { currentPixelUnpackBufferBinding: 0 };
  const plan = (...a: number[]) => { planned.push(a); return planFor(a[0] ?? 0, a); };
  const install = new Function('GLctx', 'GL', '_omw_wg_glq_plan', oneLine) as (g: unknown, G: unknown, p: unknown) => number;
  return { gl, GL, calls, planned, install: () => install(gl, GL, plan) };
}

test('OT3-920: no context yet -> 0, nothing wrapped', opts, () => {
  const body = emJsBody(readFileSync(SRC, 'utf8'), 'omw_wg_glq_install_js').replace(/\s*\n\s*/g, ' ');
  const install = new Function('GLctx', 'GL', '_omw_wg_glq_plan', body) as (g: unknown, G: unknown, p: unknown) => number;
  assert.equal(install(null, {}, () => 0), 0);
});

test('OT3-920: RTT storage shrinks to the planned size with the format kept; mip levels and uploads are skipped', opts, () => {
  const t = setup((call, a) => {
    if (call === 1) return (a[2] ?? 0) > 0 ? SKIP : SHRINK(31); // texImage2D: level > 0 skipped
    if (call === 3) return SHRINK(8); // texStorage2D
    return 0;
  });
  assert.equal(t.install(), 1);
  // A shadow cascade: texImage2D(TEXTURE_2D, 0, DEPTH_COMPONENT24, 8192, 8192, 0, DEPTH_COMPONENT, UNSIGNED_INT, null)
  t.gl.texImage2D(0x0de1, 0, 0x81a6, 8192, 8192, 0, 0x1902, 0x1405, null);
  assert.deepEqual(t.planned.at(-1), [1, 0x0de1, 0, 0x81a6, 0x1902, 0x1405, 8192, 8192, 1, 0]);
  assert.deepEqual(t.calls.at(-1), { name: 'texImage2D', args: [0x0de1, 0, 0x81a6, 1, 1, 0, 0x1902, 0x1405, null] });
  // Emscripten's heap form (10 args) loses its data too; with a pixel unpack buffer bound the source is offset 0.
  t.GL.currentPixelUnpackBufferBinding = 7;
  t.gl.texImage2D(0x0de1, 0, 0x8058, 256, 256, 0, 0x1908, 0x1401, new Uint8Array(16), 4);
  assert.deepEqual(t.calls.at(-1)!.args, [0x0de1, 0, 0x8058, 1, 1, 0, 0x1908, 0x1401, 0]);
  t.GL.currentPixelUnpackBufferBinding = 0;
  // Level 1: skipped, GL never sees it.
  const n = t.calls.length;
  assert.equal(t.gl.texImage2D(0x0de1, 1, 0x8058, 128, 128, 0, 0x1908, 0x1401, null), undefined);
  assert.equal(t.calls.length, n);
  // The 6-argument TexImageSource overload is not emscripten's; forwarded untouched.
  t.gl.texImage2D(0x0de1, 0, 0x1908, 0x1908, 0x1401, { image: true });
  assert.equal(t.calls.at(-1)!.args.length, 6);
  // texStorage2D keeps the level count, shrinks by the planned shift.
  t.gl.texStorage2D(0x0de1, 3, 0x881a, 1920, 1080);
  assert.deepEqual(t.calls.at(-1)!.args, [0x0de1, 3, 0x881a, 7, 4]);
});

test('OT3-920: arrays keep their layers, renderbuffers keep samples, buffers get an empty store', opts, () => {
  const t = setup((call, a) => {
    if (call === 2 || call === 4 || call === 11) return SHRINK(31);
    if (call === 12) return a[1] === 0x8892 ? SHRINK(0) : 0;
    if (call === 13) return a[1] === 0x8892 ? SKIP : 0;
    return 0;
  });
  t.install();
  t.gl.texImage3D(0x8c1a, 0, 0x8cac, 4096, 4096, 3, 0, 0x1902, 0x1406, null);
  assert.deepEqual(t.planned.at(-1), [2, 0x8c1a, 0, 0x8cac, 0x1902, 0x1406, 4096, 4096, 3, 0]);
  assert.deepEqual(t.calls.at(-1)!.args, [0x8c1a, 0, 0x8cac, 1, 1, 3, 0, 0x1902, 0x1406, null]);
  t.gl.texStorage3D(0x8c1a, 1, 0x8058, 1024, 1024, 2);
  assert.deepEqual(t.calls.at(-1)!.args, [0x8c1a, 1, 0x8058, 1, 1, 2]);
  t.gl.renderbufferStorageMultisample(0x8d41, 4, 0x88f0, 1920, 1080);
  assert.deepEqual(t.planned.at(-1), [11, 0x8d41, 4, 0x88f0, 0, 0, 1920, 1080, 1, 0]);
  assert.deepEqual(t.calls.at(-1)!.args, [0x8d41, 4, 0x88f0, 1, 1]);
  t.gl.renderbufferStorage(0x8d41, 0x81a6, 1024, 1024);
  assert.deepEqual(t.calls.at(-1)!.args, [0x8d41, 0x81a6, 1, 1]);
  // bufferData: emscripten's WebGL2 heap form (target, HEAPU8, usage, ptr, size) -> size planned, empty store.
  const heap = new Uint8Array(1 << 16);
  t.gl.bufferData(0x8892, heap, 0x88e4, 128, 4096);
  assert.equal(t.planned.at(-1)![9], 4096);
  assert.deepEqual(t.calls.at(-1)!.args, [0x8892, 0, 0x88e4]);
  t.gl.bufferData(0x8892, 2048, 0x88e8);
  assert.equal(t.planned.at(-1)![9], 2048);
  // Other targets forward with every argument.
  t.gl.bufferData(0x8a11, heap, 0x88e8, 0, 256);
  assert.deepEqual(t.calls.at(-1)!.args, [0x8a11, heap, 0x88e8, 0, 256]);
  const n = t.calls.length;
  t.gl.bufferSubData(0x8892, 0, heap, 0, 64);
  assert.equal(t.calls.length, n);
  assert.equal(t.planned.at(-1)![9], 64);
  t.gl.bufferSubData(0x8a11, 0, heap, 0, 64);
  assert.equal(t.calls.length, n + 1);
});

test('OT3-920: compressed uploads, sub-uploads, mipmaps, draws, clears and blits are skipped; sizes reach the planner', opts, () => {
  const t = setup((call) => (call >= 5 && call <= 10) || call >= 14 ? SKIP : 0);
  t.install();
  const heap = new Uint8Array(1 << 16);
  t.gl.compressedTexImage2D(0x0de1, 0, 0x83f3, 512, 512, 0, heap, 64, 262144);
  assert.deepEqual(t.planned.at(-1), [5, 0x0de1, 0, 0x83f3, 0, 0, 512, 512, 1, 262144]);
  t.gl.compressedTexImage2D(0x0de1, 0, 0x83f3, 512, 512, 0, 131072, 0); // PBO form: imageSize, offset
  assert.equal(t.planned.at(-1)![9], 131072);
  t.gl.compressedTexImage3D(0x8c1a, 0, 0x83f3, 64, 64, 4, 0, heap, 0, 16384);
  assert.equal(t.planned.at(-1)![9], 16384);
  t.gl.texSubImage2D(0x0de1, 0, 0, 0, 64, 32, 0x1908, 0x1401, heap, 0);
  assert.deepEqual(t.planned.at(-1), [6, 0x0de1, 0, 0, 0x1908, 0x1401, 64, 32, 1, 0]);
  t.gl.texSubImage3D(0x8c1a, 0, 0, 0, 1, 64, 64, 1, 0x1908, 0x1401, heap, 0);
  assert.deepEqual(t.planned.at(-1), [6, 0x8c1a, 0, 0, 0x1908, 0x1401, 64, 64, 1, 0]);
  t.gl.compressedTexSubImage2D(0x0de1, 0, 0, 0, 64, 64, 0x83f3, heap, 0, 4096);
  assert.equal(t.planned.at(-1)![9], 4096);
  t.gl.compressedTexSubImage3D(0x8c1a, 0, 0, 0, 0, 64, 64, 1, 0x83f3, heap, 0, 4096);
  assert.equal(t.planned.at(-1)![9], 4096);
  t.gl.copyTexSubImage2D(0x0de1, 0, 0, 0, 0, 0, 16, 16);
  t.gl.copyTexSubImage3D(0x8c1a, 0, 0, 0, 0, 0, 0, 16, 16);
  t.gl.generateMipmap(0x0de1);
  for (const d of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements',
    'clear', 'clearBufferfv', 'clearBufferiv', 'clearBufferuiv', 'clearBufferfi', 'blitFramebuffer'])
    t.gl[d](4, 0, 3);
  assert.deepEqual(t.calls, [], 'GL saw none of them');
  // A call that is not intercepted is not wrapped.
  t.gl.bindTexture(0x0de1, 5);
  assert.deepEqual(t.calls, [{ name: 'bindTexture', args: [0x0de1, 5] }]);
});

test('OT3-920: loud again (device lost) forwards every call unchanged; a second install reuses the wrappers', opts, () => {
  const t = setup(() => SHRINK(31));
  t.install();
  const src = readFileSync(SRC, 'utf8');
  const loud = /EM_JS\(void, omw_wg_glq_loud_js, \(\), \{([\s\S]*?)\}\);/.exec(src);
  assert.ok(loud, 'omw_wg_glq_loud_js');
  new Function('GLctx', (loud![1] ?? '').replace(/\s*\n\s*/g, ' '))(t.gl);
  const before = t.planned.length;
  t.gl.texImage2D(0x0de1, 0, 0x81a6, 8192, 8192, 0, 0x1902, 0x1405, null);
  assert.deepEqual(t.calls.at(-1)!.args, [0x0de1, 0, 0x81a6, 8192, 8192, 0, 0x1902, 0x1405, null]);
  t.gl.drawArrays(4, 0, 3);
  assert.equal(t.calls.at(-1)!.name, 'drawArrays');
  assert.equal(t.planned.length, before, 'the planner is not consulted while loud');
  const wrapped = t.gl.texImage2D;
  assert.equal(t.install(), 1);
  assert.equal(t.gl.texImage2D, wrapped, 'not wrapped twice');
  t.gl.texImage2D(0x0de1, 0, 0x81a6, 8192, 8192, 0, 0x1902, 0x1405, null);
  assert.deepEqual(t.calls.at(-1)!.args.slice(3, 5), [1, 1]);
});

test('OT3-920: the quiet hooks are called from the WebGPU loop (omw_webgpu.cpp): every WebGPU frame, and loud on device loss', opts, () => {
  const dev = readFileSync(join(ROOT, 'wasm-build', 'webgpu', 'omw_webgpu.cpp'), 'utf8');
  const draw = dev.slice(dev.indexOf('void drawFrame()'), dev.indexOf('bool onAnimationFrame'));
  assert.match(draw, /omw::wg::quietHiddenGl\(\);/);
  // before the early return that the scene path takes, so it runs on every WebGPU frame
  assert.ok(draw.indexOf('quietHiddenGl') < draw.indexOf('if (g.sceneOwnsSurface)'));
  const lost = dev.slice(dev.indexOf('void onDeviceLost'), dev.indexOf('void onDevice('));
  assert.match(lost, /omw::wg::hiddenGlLoud\(\);/);
});

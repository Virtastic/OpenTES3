// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1137: no browser says how much graphics memory a page holds, so the page counts what it asked WebGPU
// for and has not destroyed, and puts it in the 5 s telemetry line. The page's own counter is cut out and run
// against a small stand-in for the browser's classes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const url = new URL('../../play/index.html', import.meta.url);
const page = existsSync(url) ? readFileSync(url, 'utf8') : '';
const opts = page ? {} : { skip: 'play/ is not part of the server image' };
const MB = 1048576;

/* eslint-disable @typescript-eslint/no-explicit-any */
function boot(over: any = {}) {
  const m = /\/\*GPUMEM\*\/([\s\S]*?)\/\*END GPUMEM\*\//.exec(page);
  assert.ok(m, 'GPUMEM block present');
  class GPUTexture { destroyed = 0; destroy() { this.destroyed++; } }
  class GPUBuffer { destroyed = 0; destroy() { this.destroyed++; } }
  class GPUDevice {
    asked: any[] = [];
    createTexture(d: any) { this.asked.push(d); if (d.bad) throw new TypeError('bad descriptor'); return new GPUTexture(); }
    createBuffer(d: any) { this.asked.push(d); return new GPUBuffer(); }
  }
  const win: any = { GPUTexture, GPUBuffer, GPUDevice, ...over };
  const text = new Function('window', `${m![1]}; return omwGpuMemTelemetry;`)(win) as (r?: string) => string;
  return { win, text, dev: new GPUDevice() };
}
const tex = (width: number, height: number, format: string, more: any = {}) => ({ size: { width, height, depthOrArrayLayers: 1 }, format, ...more });

test('buffers and textures count while they live, and a second destroy counts nothing', opts, () => {
  const { dev, text } = boot();
  assert.equal(text('webgpu'), ' gpuMb=0 gpuBufMb=0');
  const b = dev.createBuffer({ size: 32 * MB }), t = dev.createTexture(tex(2048, 2048, 'rgba8unorm'));
  assert.equal(text('webgpu'), ' gpuMb=48 gpuBufMb=32');
  b.destroy(); b.destroy();
  assert.equal(b.destroyed, 2, 'the browser still gets every call');
  assert.equal(text('webgpu'), ' gpuMb=16 gpuBufMb=0');
  t.destroy();
  assert.equal(text('webgpu'), ' gpuMb=0 gpuBufMb=0');
});

test('a texture is counted by format, mip levels, samples and layers', opts, () => {
  const mb = (d: any) => { const { dev, text } = boot(); dev.createTexture(d); return Number(/gpuMb=(\d+)/.exec(text('webgpu'))![1]); };
  assert.equal(mb(tex(4096, 4096, 'bc1-rgba-unorm')), 8);
  assert.equal(mb(tex(4096, 4096, 'bc3-rgba-unorm-srgb')), 16);
  assert.equal(mb(tex(4096, 4096, 'bc3-rgba-unorm', { mipLevelCount: 13 })), 21);
  assert.equal(mb(tex(1920, 1080, 'rgba16float', { sampleCount: 4 })), 63);
  assert.equal(mb(tex(2048, 2048, 'depth32float', { size: { width: 2048, height: 2048, depthOrArrayLayers: 3 } })), 48);
  assert.equal(mb(tex(0, 0, 'r8unorm', { size: [4096, 2048] })), 8);
  assert.equal(mb(tex(4096, 4096, 'rg8unorm')), 32);
  assert.equal(mb(tex(4096, 4096, 'r8unorm')), 16);
});

test('the engine sees no difference: the same descriptor, the same error, no count for what was not made', opts, () => {
  const { dev, text } = boot();
  const d = tex(64, 64, 'rgba8unorm', { bad: true });
  assert.throws(() => dev.createTexture(d), /bad descriptor/);
  assert.equal(dev.asked[0], d);
  assert.equal(text('webgpu'), ' gpuMb=0 gpuBufMb=0');
});

test('a size that comes as a BigInt (wasm64) or not at all never reaches the engine as an error', opts, () => {
  const { dev, text } = boot();
  const b = dev.createBuffer({ size: BigInt(8 * MB) }), odd = dev.createBuffer({});
  assert.equal(text('webgpu'), ' gpuMb=8 gpuBufMb=8');
  b.destroy(); odd.destroy();
  assert.equal(text('webgpu'), ' gpuMb=0 gpuBufMb=0');
});

test('nothing on WebGL2 or in a browser without WebGPU', opts, () => {
  assert.equal(boot().text('webgl2'), '');
  assert.equal(boot({ GPUDevice: undefined, GPUTexture: undefined, GPUBuffer: undefined }).text('webgpu'), '');
});

test('the telemetry line carries it', opts, () => {
  assert.match(page, /\+ omwUsedHeapTelemetry\(window\.Module\)[^\n]*\n\s*\+ omwGpuMemTelemetry\(window\.__omwRenderer && window\.__omwRenderer\.chosen\)/);
});

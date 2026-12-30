// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The render worker of the thread test (page.html). It owns a WebGPU device and an OffscreenCanvas, and writes what
// happened into shared memory, so that it is known while the page's main thread does not run.
//   shared Int32: 0 frames submitted, 1 frames the queue finished, 2 phase, 3 input number seen, 4 stop
'use strict';
let spare = null, soft = false, seen = [], ctl, device, ctx, canvas, format, pipe, ubo, bind, frames = [], failed = [], lostWhy = null;
const now = () => performance.timeOrigin + performance.now();
const WGSL = `@group(0) @binding(0) var<uniform> c: vec4f;
@vertex fn v(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0); }
@fragment fn f() -> @location(0) vec4f { return c; }`;

async function start() {
  const t = { ask: now() };
  // soft: the software adapter or none, never the machine's card (run.mjs --soft)
  const adapter = await navigator.gpu.requestAdapter(soft ? { forceFallbackAdapter: true } : { powerPreference: 'high-performance' });
  if (!adapter) throw new Error('no adapter in the worker');
  t.adapter = now();
  const info = adapter.info || {};
  device = await adapter.requestDevice();
  t.device = now();
  device.lost.then((l) => { lostWhy = { reason: l.reason, at: now() }; fetch('/say', { method: 'POST', body: JSON.stringify({ k: 'deviceLost', v: { reason: l.reason, message: l.message.slice(0, 200), at: now() } }) }); });
  device.addEventListener('uncapturederror', (e) => failed.push(String(e.error.message).slice(0, 200)));
  format = navigator.gpu.getPreferredCanvasFormat();
  configure();
  const module = device.createShaderModule({ code: WGSL });
  pipe = device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'v' }, fragment: { module, entryPoint: 'f', targets: [{ format }] } });
  ubo = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  bind = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ubo } }] });
  return {
    at: now(), ms: { adapter: t.adapter - t.ask, device: t.device - t.adapter },
    adapter: { vendor: info.vendor, architecture: info.architecture, description: info.description, fallback: info.isFallbackAdapter },
    features: [...device.features].sort(), adapterFeatures: [...adapter.features].sort(),
    limits: Object.fromEntries(['maxBindGroups', 'maxSampledTexturesPerShaderStage', 'maxStorageBuffersPerShaderStage', 'maxTextureArrayLayers', 'maxStorageBufferBindingSize', 'maxBufferSize', 'maxTextureDimension2D'].map((k) => [k, adapter.limits[k]])),
  };
}
function configure() {
  ctx = ctx || canvas.getContext('webgpu');
  ctx.configure({ device, format, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
}
// One frame in one flat colour: its number is in the colour, so a picture of the screen says which frame it shows.
function frame(extra) {
  const n = Atomics.add(ctl, 0, 1) + 1;
  device.queue.writeBuffer(ubo, 0, new Float32Array([(n % 16) / 15, ((n >> 4) % 16) / 15, 0.5, 1]));
  const enc = device.createCommandEncoder(), tex = ctx.getCurrentTexture();
  const p = enc.beginRenderPass({ colorAttachments: [{ view: tex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
  p.setPipeline(pipe); p.setBindGroup(0, bind); p.draw(3); p.end();
  if (extra) extra(enc, tex);
  device.queue.submit([enc.finish()]);
  frames.push(now());
  device.queue.onSubmittedWorkDone().then(() => Atomics.add(ctl, 1, 1), () => {});
  return n;
}
let looping = false;
function loop() {
  if (!looping) return;
  const i = Atomics.load(ctl, 3);
  const n = frame();
  if (i !== loop.seen) { loop.seen = i; seen.push([i, now(), n]); }
  self.requestAnimationFrame(loop);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function readback() {
  const t = now(), w = canvas.width, h = canvas.height, row = Math.ceil(w * 4 / 256) * 256;
  const buf = device.createBuffer({ size: row * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  frame((enc, tex) => enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: row }, [w, h]));
  await buf.mapAsync(GPUMapMode.READ);
  const px = [...new Uint8Array(buf.getMappedRange()).slice(0, 4)];
  buf.destroy();
  return { px, ms: now() - t };
}
const tryIt = async (fn) => { try { const value = await fn(); return { ok: true, value, at: now() }; } catch (e) { return { ok: false, error: `${e.name}: ${e.message}`.slice(0, 200) }; } };

const jobs = {
  async start(m) { soft = m.soft; ctl = new Int32Array(m.ctl); canvas = m.canvas; return start(); },
  async loop() { looping = true; loop(); },
  async halt() { looping = false; await wait(100); return { frames: frames.splice(0), seen: seen.splice(0) }; },
  // One call that answers later, asked while the main thread is blocked. A heartbeat beside it says whether the call
  // only waits itself or freezes this whole thread until the page runs.
  async late(m) {
    const adapter = soft ? { forceFallbackAdapter: true } : {}, calls = {
      nothing: () => wait(50),
      readback,
      pipelineAsync: () => {
        const module = device.createShaderModule({ code: WGSL.replace('return c;', `return c * ${(1 + Math.random()).toFixed(6)};`) });
        return device.createRenderPipelineAsync({ layout: 'auto', vertex: { module, entryPoint: 'v' }, fragment: { module, entryPoint: 'f', targets: [{ format }] } });
      },
      errorScope: () => { device.pushErrorScope('validation'); device.createBuffer({ size: 4, usage: 0 }); return device.popErrorScope(); },
      message: () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(1); }),
      resize: () => { canvas.width = canvas.width === 320 ? 322 : 320; return readback(); },
      fetch: async () => (await fetch('small.txt?' + Math.random())).text(),
      bitmap: () => createImageBitmap(new ImageData(4, 4)),
      png: () => { frame(); return canvas.convertToBlob({ type: 'image/png' }); },
      storage: () => navigator.storage.getDirectory(),
      adapter: () => navigator.gpu.requestAdapter(adapter),
      device: () => { const d = spare.requestDevice(); spare = null; return d; },
      worker: () => new Promise((r) => { const w = new Worker('nothing.js'); w.onmessage = () => { w.terminate(); r(); }; }),
      waitAsync: () => { const c = new Int32Array(new SharedArrayBuffer(4)); setTimeout(() => Atomics.notify(c, 0), 20); return Atomics.waitAsync(c, 0, 0).value; },
    };
    if (m.names) { spare = await navigator.gpu.requestAdapter(adapter); return Object.keys(calls); }
    let last = now(), gap = 0; const beat = setInterval(() => { const t = now(); gap = Math.max(gap, t - last); last = t; }, 5);
    const r = await tryIt(calls[m.name]);
    const t = now(); gap = Math.max(gap, t - last); clearInterval(beat);
    return { ok: r.ok, error: r.error, at: r.ok ? r.at : t, longestSilenceMs: Math.round(gap) };
  },
  // A thread that never goes back to its event loop, as a plain C++ loop on a pthread would not.
  async neverYield(m) {
    const from = Atomics.load(ctl, 0), done0 = Atomics.load(ctl, 1), cell = new Int32Array(new SharedArrayBuffer(4));
    Atomics.store(ctl, 2, 1);
    for (let i = 0; i < m.frames; ++i) { frame(); Atomics.wait(cell, 0, 0, 16); }
    const inside = Atomics.load(ctl, 1) - done0;
    Atomics.store(ctl, 2, 2);
    await wait(500);
    return { submitted: Atomics.load(ctl, 0) - from, answeredInside: inside, answeredAfter: Atomics.load(ctl, 1) - done0 };
  },
  async shared() {
    const sab = new SharedArrayBuffer(65536), mem = new WebAssembly.Memory({ initial: 4, maximum: 8, shared: true });
    const buf = device.createBuffer({ size: 65536, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    const tex = device.createTexture({ size: [64, 64], format: 'rgba8unorm', usage: GPUTextureUsage.COPY_DST });
    const out = {
      writeBufferShared: await tryIt(() => { device.queue.writeBuffer(buf, 0, new Uint8Array(sab), 0, 65536); return 'taken'; }),
      writeBufferWasm: await tryIt(() => { device.queue.writeBuffer(buf, 0, new Uint8Array(mem.buffer), 0, 65536); return 'taken'; }),
      writeTextureShared: await tryIt(() => { device.queue.writeTexture({ texture: tex }, new Uint8Array(sab), { bytesPerRow: 256 }, [64, 64]); return 'taken'; }),
    };
    // Can the device, a buffer, a texture or a finished command buffer go to another thread?
    const enc = device.createCommandEncoder(), ch = new MessageChannel();
    for (const [k, v] of Object.entries({ device, queue: device.queue, buffer: buf, texture: tex, pipeline: pipe, commandBuffer: enc.finish() }))
      out['send_' + k] = await tryIt(() => { ch.port1.postMessage(v); return 'taken'; });
    // What an upload costs: 8 MB in 64 KB pieces out of shared memory.
    const t = performance.now();
    for (let i = 0; i < 128; ++i) device.queue.writeBuffer(buf, 0, new Uint8Array(sab), 0, 65536);
    out.upload8MBms = performance.now() - t;
    return out;
  },
  async resize(m) { canvas.width = m.w; canvas.height = m.h; const r = await readback(); return { w: canvas.width, h: canvas.height, texture: [ctx.getCurrentTexture().width, ctx.getCurrentTexture().height], ms: r.ms }; },
  // The device is lost and made again on the same canvas, with nobody's help.
  async lose() {
    const t = now(); device.destroy();
    while (!lostWhy && now() - t < 5000) await wait(5);
    const lost = lostWhy; lostWhy = null;
    await start();
    const r = await readback();
    return { reason: lost && lost.reason, toLost: lost && lost.at - t, toPicture: now() - t, px: r.px };
  },
  async errors() { return failed.splice(0); },
};
self.onmessage = async (e) => {
  const m = e.data;
  try { self.postMessage({ id: m.id, ok: true, value: await jobs[m.job](m) }); }
  catch (err) { self.postMessage({ id: m.id, ok: false, error: `${err.name}: ${err.message}`.slice(0, 300) }); }
};

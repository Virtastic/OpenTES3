#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-256 (WG14): does this Chrome, with a harness mode's flags, get BOTH a WebGPU adapter and a
// WebGL2 context? The WG4 engine needs both (OSG still draws on WebGL2; the WebGPU surface is
// presented beside it), so a mode that trades one for the other is broken even when the other
// works. Seconds instead of a scenario: run it in the harness image before a WebGPU sweep.
//
//   SMOKE_GL=webgpu-gpu node wasm-build/webgpu-probe.mjs          # one line of JSON, exit 0 = both
//   CHROME_BIN=/usr/bin/google-chrome PROBE_EXTRA="--use-vulkan" SMOKE_GL=webgpu-gpu node ...
//
// SMOKE_GL is any gpu-modes.mjs WebGPU mode, or angle-gpu (the WebGL2 harness flags, for a
// baseline). PROBE_EXTRA adds flags (space separated) to try a variant without editing the modes.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webgpuMode } from './gpu-modes.mjs';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const gl = process.env.SMOKE_GL || 'webgpu-gpu';
const mode = webgpuMode(gl);
const ANGLE_GPU = ['--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist']; // mp-harness.mjs angle-gpu
if (!mode && gl !== 'angle-gpu') { console.error(`SMOKE_GL=${gl}: not a WebGPU mode (or angle-gpu)`); process.exit(2); }
const flags = [...(mode ? mode.chromeArgs : ANGLE_GPU), ...(process.env.PROBE_EXTRA || '').split(/\s+/).filter(Boolean)];

// localhost is a secure context (navigator.gpu needs one); about:blank and data: are not reliably.
const page = `<!doctype html><title>probe</title><script>
window.__probe = (async () => {
  const out = { webgpu: null, webgl2: null };
  try {
    if (!navigator.gpu) out.webgpu = { error: 'no navigator.gpu' };
    else {
      const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!a) out.webgpu = { error: 'requestAdapter returned null' };
      else {
        const i = a.info || {};
        const d = await a.requestDevice().catch((e) => ({ error: String(e) }));
        // Presenting is a second question: an adapter can exist while the canvas never reaches the
        // page (Dawn -> compositor shared images). Clear a webgpu canvas green and read it back.
        let present = null;
        if (d && !d.error) {
          try {
            const c = document.createElement('canvas'); c.width = c.height = 4;
            const ctx = c.getContext('webgpu');
            ctx.configure({ device: d, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'opaque' });
            const enc = d.createCommandEncoder();
            enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 1, b: 0, a: 1 } }] }).end();
            d.queue.submit([enc.finish()]);
            await d.queue.onSubmittedWorkDone();
            const k = document.createElement('canvas'); k.width = k.height = 4;
            const k2 = k.getContext('2d'); k2.drawImage(c, 0, 0);
            present = [...k2.getImageData(1, 1, 1, 1).data].join(',');
          } catch (e) { present = 'error: ' + e; }
        }
        out.webgpu = { present, vendor: i.vendor, architecture: i.architecture, device: i.device, description: i.description,
          fallback: !!(a.isFallbackAdapter || i.isFallbackAdapter), features: a.features.size,
          device_ok: !!(d && !d.error), device_error: d && d.error };
      }
    }
  } catch (e) { out.webgpu = { error: String(e) }; }
  try {
    const g = document.createElement('canvas').getContext('webgl2');
    if (!g) out.webgl2 = { error: 'no webgl2 context' };
    else {
      const x = g.getExtension('WEBGL_debug_renderer_info');
      g.clearColor(0, 0, 1, 1); g.clear(g.COLOR_BUFFER_BIT);
      const px = new Uint8Array(4); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
      out.webgl2 = { renderer: x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER), clear: [...px].join(',') };
    }
  } catch (e) { out.webgl2 = { error: String(e) }; }
  return out;
})();
</script>`;
const srv = createServer((_q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(page); });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${srv.address().port}/`;

const profile = mkdtempSync(join(tmpdir(), 'wgprobe-'));
const chrome = spawn(CHROME, ['--headless=new', ...flags,
  ...(process.env.CHROME_BIN ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
  '--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check',
  '--user-data-dir=' + profile, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let stderr = '';
const done = (code, result) => {
  try { chrome.kill('SIGKILL'); } catch {}
  srv.close();
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  console.log(JSON.stringify({ mode: gl, flags, ...result }));
  process.exit(code);
};
setTimeout(() => done(1, { error: 'timeout', stderr: stderr.slice(-2000) }), 60000).unref();
const ws = await new Promise((ok) => chrome.stderr.on('data', (d) => {
  stderr += d;
  const m = String(stderr).match(/DevTools listening on (ws:\/\/\S+)/);
  if (m) ok(m[1]);
}));
const sock = new WebSocket(ws);
await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
let seq = 0; const pending = new Map();
sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}, sessionId) => new Promise((ok) => { const id = ++seq; pending.set(id, ok); sock.send(JSON.stringify({ id, method, params, sessionId })); });
const { result: { targetId } } = await send('Target.createTarget', { url });
const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
for (let i = 0; i < 100; i++) {
  const r = await send('Runtime.evaluate', { expression: 'window.__probe ? window.__probe.then(JSON.stringify) : null', awaitPromise: true, returnByValue: true }, sessionId);
  const v = r.result && r.result.result && r.result.result.value;
  if (v) {
    const out = JSON.parse(v);
    // webgpu-gpu must reach the real GPU: a fallback (software) adapter there is a failure.
    const gpuOk = !!(out.webgpu && out.webgpu.device_ok && out.webgpu.present === '0,255,0,255') && (gl === 'webgpu-swiftshader' || !out.webgpu.fallback);
    const ok = (!mode || gpuOk) && !!(out.webgl2 && out.webgl2.clear === '0,0,255,255');
    done(ok ? 0 : 1, { ...out, ...(ok ? {} : { stderr: stderr.split('\n').filter((l) => /vulkan|webgpu|dawn|gpu|egl|angle/i.test(l)).slice(-15) }) });
  }
  await new Promise((ok) => setTimeout(ok, 200));
}
done(1, { error: 'page never answered' });

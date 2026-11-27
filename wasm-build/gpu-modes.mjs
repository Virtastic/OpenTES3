// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-256 (WG14): the WebGPU renderer modes for headless Chrome, shared by mp-harness.mjs,
// smoke.mjs and perf-ab.mjs. Only the two webgpu-* values of SMOKE_GL are handled here; every
// existing mode (angle-gpu, swiftshader, angle-swiftshader, metal, unset) returns null and the
// caller keeps its own flags, so a WebGL2 run launches exactly the Chrome it always did.
//
// Headless Linux Chrome has no WebGPU adapter by default. Measured 2026-11-23 with
// wasm-build/webgpu-probe.mjs (adapter + device, a WebGPU canvas cleared and read back through a
// 2D canvas, a WebGL2 clear read back), google-chrome 158 in the harness image plus Ubuntu 24.04's
// mesa-vulkan-drivers 25.2.8 (what Dockerfile.harness-peer WEBGPU=1 installs):
//
//  webgpu-gpu, /dev/dri of the laptop's Arc A750 (HARNESS_GPU=auto/intel):
//    adapter intel/gen-12hp (Mesa ANV), not a fallback, 27 features incl. texture-compression-bc,
//    timestamp-query; the canvas presents; WebGL2 stays "ANGLE (Intel, Mesa Intel(R) Arc(tm) A750
//    Graphics (DG2), OpenGL ES 3.2)" -- the angle-gpu path of every WebGL2 sweep, because the WG4
//    engine still draws its scene with OSG on WebGL2 (docs/WEBGPU.md) and the two renderers must
//    be compared on the same GL. --enable-features=Vulkan is what gives Dawn the real GPU: without
//    it the adapter is SwiftShader (fallback). The first cut copied --use-angle=vulkan from Dawn CI:
//    it also works once the image has a Vulkan ICD (WebGL2 then runs on ANGLE-Vulkan instead), but
//    it moves WebGL2 off the measured gl-egl path for no gain, so it is gone. --disable-vulkan-surface
//    (in Chrome's headless WebGPU guidance) breaks presentation here: the canvas reads back 0,0,0,0.
//    Without a GPU this mode gets SwiftShader and the probe fails it, as it should.
//  webgpu-swiftshader, no GPU device:
//    --use-webgpu-adapter=swiftshader alone gets an adapter but the canvas never presents ("Could not
//    find SharedImageBackingFactory ... WebgpuSwapChainTexture"); --enable-features=Vulkan plus
//    --use-vulkan=swiftshader gives the compositor a Vulkan to share images with, and it presents.
// --enable-dawn-features=allow_unsafe_apis exposes timestamp-query for WG15's GPU timing.

const COMMON = ['--enable-unsafe-webgpu', '--enable-dawn-features=allow_unsafe_apis'];

export const WEBGPU_MODES = {
  'webgpu-gpu': [...COMMON, '--enable-features=Vulkan', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'],
  'webgpu-swiftshader': [...COMMON, '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
};

/** null for every WebGL2 mode; otherwise { name, chromeArgs } for a WebGPU one. */
export function webgpuMode(smokeGl) {
  const args = Object.prototype.hasOwnProperty.call(WEBGPU_MODES, smokeGl || '') ? WEBGPU_MODES[smokeGl] : null;
  return args ? { name: smokeGl, chromeArgs: [...args] } : null;
}

/** Adds renderer=webgpu to a game URL (before any #fragment). Unchanged when mode is null. */
export function withRenderer(url, mode) {
  if (!mode || /[?&]renderer=/.test(url)) return url;
  const i = url.indexOf('#');
  const base = i < 0 ? url : url.slice(0, i), frag = i < 0 ? '' : url.slice(i);
  return base + (base.includes('?') ? '&' : '?') + 'renderer=webgpu' + frag;
}

/** The page expression that reads the renderer decision (play/index.html window.__omwRenderer). */
export const RENDERER_EXPR = 'JSON.stringify(window.__omwRenderer && window.__omwRenderer.chosen ? window.__omwRenderer : null)';

/**
 * Fail-fast verdict for a WebGPU run, given the page's decision (parsed RENDERER_EXPR) once it
 * exists: null when the client really is on WebGPU, else the one-line reason to stop the run.
 * A run that silently fell back would otherwise pass every scenario on WebGL2.
 */
export function rendererVerdict(mode, decision) {
  // A WebGL2 run never waits for a decision (an older page has none) and never checks the adapter,
  // but a page that answered a WebGL2 run with WebGPU (a saved setting or a policy flipped on) ran
  // the wrong renderer as surely as a fallback does (OT3-256 HARNESS_RENDERER=both).
  if (!mode) {
    return decision && decision.chosen === 'webgpu'
      ? `webgl2: the client chose webgpu (${decision.source || decision.reason || '?'}) on a WebGL2 run`
        + ' -- a saved opentes3.renderer setting or OMW_RENDERER_POLICY in play/index.html'
      : null;
  }
  if (!decision) return `${mode.name}: the page made no renderer decision (is play/index.html older than OT3-255?)`;
  if (decision.chosen !== 'webgpu') {
    return `${mode.name}: the client fell back to ${decision.chosen} (${decision.reason || '?'})`
      + (decision.adapter ? ` adapter=${decision.adapter}` : '')
      + ' -- no WebGPU adapter in this Chrome (check the Vulkan loader/ICD in the harness image) or an engine baked without OMW_WEBGPU=1';
  }
  // The page allows a software adapter when the URL asks for WebGPU (index.html omwWebGpuProbe), so
  // a webgpu-gpu client whose Chrome found no Vulkan GPU still says chosen=webgpu, on SwiftShader --
  // and a "GPU" sweep would quietly measure the CPU. Same names the page counts as software.
  if (mode.name === 'webgpu-gpu' && SOFTWARE_ADAPTER.test(decision.adapter || '')) {
    return `webgpu-gpu: the client is on a software adapter (${decision.adapter}), not the box's GPU`
      + ' -- no Vulkan ICD for the GPU in the harness image (WEBGPU=1: mesa-vulkan-drivers) or no /dev/dri in the container';
  }
  return null;
}

export const SOFTWARE_ADAPTER = /swiftshader|llvmpipe|lavapipe|softpipe|basic render driver/i;

// OT3-256 HARNESS_RENDERER=both and per-client renderers (mp-harness launchClient opts.renderer):
// the SMOKE_GL that runs `renderer` on the same box as the container's SMOKE_GL. GPU modes map to
// GPU modes, software to software, so a WebGL2 client beside a webgpu-gpu one is angle-gpu (ANGLE
// gl-egl on the same Mesa: the path every WebGL2 sweep measured, docs/WEBGPU.md WG14) and a WebGPU
// client beside angle-swiftshader is webgpu-swiftshader. Unset (a developer Mac: ANGLE Metal) asks
// for webgpu-gpu (Chrome's WebGPU is Metal there; the Vulkan feature flag is ignored).
const TO_WEBGPU = { 'angle-gpu': 'webgpu-gpu', metal: 'webgpu-gpu', '': 'webgpu-gpu',
  swiftshader: 'webgpu-swiftshader', 'angle-swiftshader': 'webgpu-swiftshader',
  'webgpu-gpu': 'webgpu-gpu', 'webgpu-swiftshader': 'webgpu-swiftshader' };
const TO_WEBGL2 = { 'webgpu-gpu': 'angle-gpu', 'webgpu-swiftshader': 'angle-swiftshader' };
export const RENDERERS = ['webgl2', 'webgpu'];
export function smokeGlFor(smokeGl, renderer) {
  const s = smokeGl || '';
  if (renderer === undefined || renderer === null || renderer === '') return smokeGl;
  if (renderer === 'webgpu') {
    if (!Object.prototype.hasOwnProperty.call(TO_WEBGPU, s)) throw new Error(`no WebGPU mode for SMOKE_GL=${s}`);
    return TO_WEBGPU[s];
  }
  if (renderer === 'webgl2') return Object.prototype.hasOwnProperty.call(TO_WEBGL2, s) ? TO_WEBGL2[s] : smokeGl;
  throw new Error(`renderer must be webgl2 or webgpu (got ${renderer})`);
}

/**
 * The one-word-and-detail tag of what a client really ran, from the page's decision (parsed
 * RENDERER_EXPR): 'webgpu adapter=intel/gen-12hp', 'webgl2', 'webgl2 fallback=no-navigator-gpu',
 * or 'unknown' for a page with no decision. The harness prints it per client and on the
 * scenario's verdict line, and run-harness.sh counts it per pass.
 */
export function rendererTag(decision) {
  if (!decision || !decision.chosen) return 'unknown';
  if (decision.chosen === 'webgpu') return `webgpu adapter=${String(decision.adapter || '?').replace(/\s+/g, '_')}`;
  return decision.fellBack ? `webgl2 fallback=${decision.reason || '?'}` : String(decision.chosen);
}

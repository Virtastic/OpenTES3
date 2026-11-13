// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-256 (WG14): the WebGPU renderer modes for headless Chrome, shared by mp-harness.mjs,
// smoke.mjs and perf-ab.mjs. Only the two webgpu-* values of SMOKE_GL are handled here; every
// existing mode (angle-gpu, swiftshader, angle-swiftshader, metal, unset) returns null and the
// caller keeps its own flags, so a WebGL2 run launches exactly the Chrome it always did.
//
// Headless Linux Chrome has no WebGPU adapter by default. It needs --enable-unsafe-webgpu and a
// Vulkan backend: the box's GPU through the Vulkan loader + ICD (webgpu-gpu), or Chrome's
// bundled SwiftShader Vulkan (webgpu-swiftshader, CPU only, slow but always there). The GL
// flags stay, because the WG4 engine still draws its scene with OSG on WebGL2 (docs/WEBGPU.md).
// --enable-dawn-features=allow_unsafe_apis exposes timestamp-query for WG15's GPU timing.
// Flags are from Chromium's and Dawn's own headless CI; unverified here until the first bake.

const COMMON = ['--enable-unsafe-webgpu', '--enable-dawn-features=allow_unsafe_apis'];

export const WEBGPU_MODES = {
  'webgpu-gpu': [...COMMON, '--enable-features=Vulkan', '--use-angle=vulkan', '--use-gl=angle', '--ignore-gpu-blocklist'],
  'webgpu-swiftshader': [...COMMON, '--use-webgpu-adapter=swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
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
  if (!mode) return null;
  if (!decision) return `${mode.name}: the page made no renderer decision (is play/index.html older than OT3-255?)`;
  if (decision.chosen !== 'webgpu') {
    return `${mode.name}: the client fell back to ${decision.chosen} (${decision.reason || '?'})`
      + (decision.adapter ? ` adapter=${decision.adapter}` : '')
      + ' -- no WebGPU adapter in this Chrome (check the Vulkan loader/ICD in the harness image) or an engine baked without OMW_WEBGPU=1';
  }
  return null;
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065 pass 270: s1613 proves the WebGL2 fallback (WebGPU missing at boot; WebGPU device lost
// while running). Pinned without a browser: one scenario of that id; the harness's one-client
// fallback allowance (gpu-modes.mjs fallbackVerdict, mp-harness.mjs opts.allowRendererFallback)
// accepts only a WebGL2 fallback for the named reason while the default verdict still stops a
// fallback; the scenario's expected lines are exactly what play/index.html prints for those
// decisions (omwRendererLine on the page's own omwRendererDecide), and the no-gpu init script
// really hides navigator.gpu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1613-webgl2-fallback.mjs');
const HARNESS = join(ROOT, 'wasm-build', 'mp-harness.mjs');
const PAGE = join(ROOT, 'play', 'index.html');
const skip = existsSync(FILE) && existsSync(PAGE) ? false : 'wasm-build/ or play/ is not in this build context';
type D = Record<string, unknown> | null;
const gm = async () => await import(pathToFileURL(join(ROOT, 'wasm-build', 'gpu-modes.mjs')).href) as {
  fallbackVerdict: (a: unknown, d: D) => string | null; rendererVerdict: (m: unknown, d: D) => string | null; webgpuMode: (s: string) => unknown;
};
const scen = async () => await import(pathToFileURL(FILE).href) as {
  FALLBACK_LINE: string; LOST_LINE: string; NO_GPU_SCRIPT: string; ALLOW: RegExp; webgpuRun: (e: Record<string, string>) => boolean;
};
// The page's own decision and line functions, lifted out of play/index.html.
function pageFns() {
  const html = readFileSync(PAGE, 'utf8');
  const pick = (name: string) => {
    const i = html.indexOf(` function ${name}(`);
    assert.ok(i >= 0, `${name} not in play/index.html`);
    let depth = 0, j = html.indexOf('{', i);
    for (; j < html.length; j++) { if (html[j] === '{') depth++; else if (html[j] === '}' && --depth === 0) break; }
    return html.slice(i, j + 1);
  };
  const src = ['omwRendererDecide', 'omwRendererLine', 'omwAdapterName', 'omwAdapterDetail', 'omwSoftwareAdapter', 'omwToken'].map(pick).join('\n')
    + '\nvar OMW_SOFTWARE_ADAPTER = /swiftshader|llvmpipe|lavapipe|softpipe|microsoft basic render|basic render driver/i;';
  const c: Record<string, any> = {};
  vm.runInNewContext(src + '\nthis.decide = omwRendererDecide; this.line = omwRendererLine;', c);
  return c as { decide: (r: unknown, p: unknown, t: string) => any; line: (d: unknown, p: unknown) => string };
}

test('s1613: one scenario of that id, both legs and the allowance wired', { skip }, () => {
  assert.equal(readdirSync(DIR).filter((n) => /^s1613-/.test(n)).length, 1);
  const s = readFileSync(FILE, 'utf8');
  assert.match(s, /launchClient\('fb-nogpu', '&renderer=webgpu', \{[^}]*newDocScript: NO_GPU_SCRIPT \+ KEEP_PAGE_LINES, allowRendererFallback: ALLOW \}/);
  assert.match(s, /launchClient\('fb-lost', '', \{ \.\.\.JOIN, renderer: 'webgpu', newDocScript: KEEP_PAGE_LINES \}\)/);
  assert.match(s, /window\.omwWebGpuDeviceLost\(1, /);
  assert.ok(!/allowRendererFallback/.test(s.slice(s.indexOf("'fb-lost'"))), 'leg 2 boot must keep the default stop-on-fallback');
  const h = readFileSync(HARNESS, 'utf8');
  assert.match(h, /const bad = allowFb \? fallbackVerdict\(allowFb, d\) : rendererVerdict\(gpuMode, d, \{ vendor: fx \? null : requiredVendor\(\) \}\);/);
  assert.match(h, /const allowFb = opts\.allowRendererFallback;/);
});

test('s1613: fallbackVerdict accepts only the named WebGL2 fallback; the default still stops it', { skip }, async () => {
  const { fallbackVerdict, rendererVerdict, webgpuMode } = await gm();
  const fb = { chosen: 'webgl2', fellBack: true, reason: 'no-navigator-gpu', source: 'url' };
  assert.equal(fallbackVerdict(/^no-navigator-gpu$/, fb), null);
  assert.match(String(fallbackVerdict(/^no-navigator-gpu$/, { ...fb, reason: 'no-adapter' })), /fell back for no-adapter/);
  assert.match(String(fallbackVerdict(/^no-navigator-gpu$/, { chosen: 'webgpu', adapter: 'intel/gen-12hp' })), /expected a WebGL2 fallback/);
  assert.match(String(fallbackVerdict(/x/, { chosen: 'webgl2', source: 'default', reason: 'default' })), /expected a WebGL2 fallback/);
  assert.match(String(fallbackVerdict(/x/, null)), /no renderer decision/);
  assert.match(String(fallbackVerdict('no-navigator-gpu', fb)), /must be a RegExp/);
  assert.match(String(rendererVerdict(webgpuMode('webgpu-gpu'), fb)), /fell back to webgl2/, 'the default verdict must still stop a fallback');
});

test('s1613: the expected lines are what the page prints for those decisions', { skip }, async () => {
  const { FALLBACK_LINE, LOST_LINE, NO_GPU_SCRIPT, ALLOW, webgpuRun } = await scen();
  const P = pageFns();
  const req = { want: 'webgpu', source: 'url' };
  const d1 = P.decide(req, { ok: false, reason: 'no-navigator-gpu' }, '');
  assert.ok(ALLOW.test(d1.reason) && d1.fellBack && d1.chosen === 'webgl2');
  assert.equal(P.line(d1, { ok: false, reason: 'no-navigator-gpu' }), FALLBACK_LINE);
  const d2 = P.decide(req, null, 'device-lost');
  assert.deepEqual([d2.chosen, d2.fellBack, d2.reason], ['webgl2', true, 'failed-this-tab:device-lost']);
  assert.equal(P.line(d2, null), LOST_LINE);
  // The init script hides navigator.gpu on a navigator that has one on its prototype.
  class Navigator {} Object.defineProperty(Navigator.prototype, 'gpu', { get: () => ({ requestAdapter() {} }), configurable: true });
  const ctx: Record<string, any> = { Navigator, navigator: new Navigator() };
  vm.runInNewContext(NO_GPU_SCRIPT, ctx);
  assert.equal(ctx.navigator.gpu, undefined);
  assert.equal(webgpuRun({ HARNESS_RENDERER: 'webgpu' }), true);
  assert.equal(webgpuRun({ HARNESS_RENDERER: 'both' }), true);
  assert.equal(webgpuRun({ SMOKE_GL: 'angle-gpu' }), false);
});

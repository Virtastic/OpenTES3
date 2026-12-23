// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Shared reads for the hotfix 15 WebGPU proof scenarios s1711-s1716 (docs/graphics-overhaul/
// hotfix15-webgpu-proof.md). Library, not a scenario (leading underscore). Every read here uses a
// probe or a log line that exists on OpenTES3 now:
//   - window.__omwRenderer (play/index.html omwRendererDecide): chosen, fellBack, reason, source;
//   - Module._omw_wgpu_last_draws / _omw_wgpu_pipelines_async(which) / _omw_wgpu_prewarm(which)
//     (wasm-build/webgpu/wgpu_scene.cpp, OT3-1789 / OT3-1792);
//   - globalThis.__omwWgpuPerf health sums of the last 5 s window (wgpu_scene.cpp, OT3-1793:
//     missModules, missTextures, missUniforms, skippedDraws, pendingPipelines, asyncFail, texSkipped);
//   - the engine lines '[gpu] limits: maxTextureDimension2D=N (adapter M)' (omw_webgpu.cpp, OT3-1790),
//     '[gpu] wgsl miss: <template> <hash>' and '[gpu] error type=' (validation), and the page's
//     '[renderer] ...' and '[cfg] ...' lines.

export const DECISION = 'JSON.stringify(window.__omwRenderer || null)';
export const PAGE_LOG = '(document.getElementById("log") || {}).textContent || ""';
export const JOIN = { joinTimeoutMs: 240_000 };
export const RETAIL = { retail: true, joinTimeoutMs: 420_000 };

export const decision = async (c) => JSON.parse(String(await c.eval(DECISION).catch(() => 'null')) || 'null');
export const onWebGpu = async (c) => (await decision(c))?.chosen === 'webgpu';

/** A numeric engine probe, -1 when the engine does not export it (an older bake). */
export async function probe(c, fn, arg) {
  const call = arg === undefined ? `Module.${fn}()` : `Module.${fn}(${Number(arg)})`;
  return Number(await c.eval(`(window.Module && typeof Module.${fn} === 'function') ? ${call} : -1`).catch(() => -1));
}
export const lastDraws = (c) => probe(c, '_omw_wgpu_last_draws');
/** OT3-1789: 0 pending, 1 started, 2 deferred draws, 3 failed. */
export async function asyncPipes(c) {
  const [pending, started, deferred, failed] = [await probe(c, '_omw_wgpu_pipelines_async', 0), await probe(c, '_omw_wgpu_pipelines_async', 1),
    await probe(c, '_omw_wgpu_pipelines_async', 2), await probe(c, '_omw_wgpu_pipelines_async', 3)];
  return { pending, started, deferred, failed };
}
/** OT3-1792: phase (0 idle, 1 running, 2 ready, 3 timed out), total, started, done, failed. */
export async function prewarm(c) {
  const v = [];
  for (let i = 0; i <= 4; i++) v.push(await probe(c, '_omw_wgpu_prewarm', i));
  return { phase: v[0], total: v[1], started: v[2], done: v[3], failed: v[4] };
}

/** The health sums of the last finished 5 s telemetry window (null on WebGL2 or an engine without OT3-1793). */
export async function health(c) {
  const h = JSON.parse(String(await c.eval('JSON.stringify(globalThis.__omwWgpuPerf || null)').catch(() => 'null')) || 'null');
  return h && typeof h.missModules === 'number' ? h : null;
}
/** Waits for the next window (the sums are not per frame) and returns the worse of two windows. */
export async function healthWindows(ctx, c, windows = 2) {
  let worst = null;
  for (let i = 0; i < windows; i++) {
    await ctx.sleep(5_500);
    const h = await health(c);
    if (!h) return worst;
    worst = worst ? Object.fromEntries(Object.keys(h).map((k) => [k, Math.max(Number(h[k]) || 0, Number(worst[k]) || 0)])) : h;
  }
  return worst;
}

/** Every console line of the client so far, in order (survives a reload: the handle keeps them). */
export const lines = (c) => (typeof c.logMatches === 'function' ? c.logMatches(/./) : String(c.logTail?.(1_000_000) ?? '').split('\n'));
/** A shader the bake lacks: nothing drew, or (finding 1354) the nearest one did. A dropped map's stand-in is not one. */
export const WGSL_GAP = /\[gpu\] wgsl (?:miss: |fallback: .*\(nearest; )/;
export const wgslMisses = (c) => lines(c).filter((l) => WGSL_GAP.test(l));
export const gpuErrors = (c) => lines(c).filter((l) => /\[gpu\] error type=/.test(l));

/** '[gpu] limits: maxTextureDimension2D=N (adapter M)' -> { max, adapter } or null. */
export function limitsOf(all) {
  for (const l of all) {
    const m = /\[gpu\] limits: maxTextureDimension2D=(\d+) \(adapter (\d+)\)/.exec(l);
    if (m) return { max: Number(m[1]), adapter: Number(m[2]), line: l.trim() };
  }
  return null;
}

/**
 * newDocScript: keeps the page's own tagged lines as they are appended. #log holds the last 400 lines only (append()
 * in play/index.html), and a chatty engine is past that before a boot is judged; those lines never reach the console.
 */
export const KEEP_PAGE_LINES = `(function(){
  var kept = window.__pageKept = [], onLog = false;
  if (typeof MutationObserver === 'undefined') return;
  var o = new MutationObserver(function(ms){
    ms.forEach(function(m){ if (m.target.id === 'log') m.addedNodes.forEach(function(n){
      var t = String(n.textContent || '').replace(/\\n$/, '');
      if (kept.length < 4000 && /^\\[(gpu|gl|renderer|boot|cfg|resize|tier)\\]/.test(t)) kept.push(t);
    }); });
    var log = document.getElementById('log');
    if (log && !onLog) { onLog = true; o.disconnect(); o.observe(log, { childList: true }); }
  });
  o.observe(document, { childList: true, subtree: true });
})();`;
/** The page's own lines (play/index.html #log): with KEEP_PAGE_LINES every tagged one of this document, else the last 400. */
export const pageLines = async (c) => JSON.parse(String(await c.eval(`(function(){ var k = window.__pageKept || [];
  return JSON.stringify(k.concat((${PAGE_LOG}).split('\\n').filter(function(l){ return !k.length || k.indexOf(l) < 0; }))); })()`).catch(() => '[]')));

/**
 * The page URL with query keys set (appended) or, for a null value, removed, as text: the page
 * reads valueless switches (?stream&novid), which URLSearchParams would rewrite to stream=&novid=.
 * Pure; also runs inside the page (serialised by toString).
 */
export function editUrl(href, search) {
  var hash = '', i = href.indexOf('#');
  if (i >= 0) { hash = href.slice(i); href = href.slice(0, i); }
  for (var k in search) {
    var esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    href = href.replace(new RegExp('([?&])' + esc + '(=[^&]*)?(&|$)'), function(m, a, b, c){ return c ? a : ''; });
    if (search[k] !== null) href += (href.indexOf('?') >= 0 ? '&' : '?') + k + '=' + encodeURIComponent(String(search[k]));
  }
  return href + hash;
}

/** The page's boot overlay is gone (the harness's own rule after a launch, mp-harness.mjs BOOT HEALTH). */
export const LOADING_CLEAR = `(function(){var el=document.getElementById('loading');return !el || el.classList.contains('hide') || el.style.display === 'none';})()`;

/** Reload the same tab (same profile: localStorage and IDBFS survive), wait for Joined, then for the loading
 * screen to clear (up to 30 s more: a frame read before that is the loading picture). Returns ms to Joined.
 * search: query keys to set on the reload (a null value deletes that key). */
export async function reloadJoined(ctx, c, { search = null, timeoutMs = 420_000, what = 'rejoined after the reload' } = {}) {
  const t0 = Date.now();
  // __omwAllowLeave: after a click (dismissTour) the page's 'Leave site?' guard would hold a scripted reload for
  // ever, the page frozen under the dialog. __oldDoc: the wait below must not be answered by the page being left.
  const go = search ? `location.href = (${editUrl.toString()})(location.href, ${JSON.stringify(search)});` : 'location.reload();';
  await c.eval(`window.__omwAllowLeave = true; window.__oldDoc = true; setTimeout(function(){ ${go} }, 50); 1`);
  await ctx.sleep(2_000);
  await c.waitFor('!window.__oldDoc && window.omw && window.omw.state && window.omw.state.state === "Joined"', timeoutMs, what);
  const ms = Date.now() - t0;
  await c.waitFor(LOADING_CLEAR, 60_000, `${what}: the loading screen cleared`);
  return ms;
}

/** A WebGPU run (the WEBGPU=1 image, HARNESS_RENDERER=webgpu|both or a webgpu-* SMOKE_GL), as s1613. */
export const webgpuRun = (env = process.env) => /^(webgpu|both)$/.test(env.HARNESS_RENDERER ?? '') || /^webgpu-/.test(env.SMOKE_GL ?? '');

/**
 * '' when a frameStats() result is a drawn world, else why not. A void (black, one colour, fog) behind the HUD is over 90%
 * one colour and has up to 206 colours itself, so the colour count tells little (webgpu-walk.mjs isScene): real frames
 * of any hour and weather were 85 to 385 colours and up to 56% in one.
 */
export function notScene(f) {
  if (!f) return 'no frame stats';
  return f.colours > 60 && f.dominant < 0.7 && f.meanLum > 4 && f.meanLum < 245 ? ''
    : `not a rendered scene: ${f.colours} colours, ${Math.round(f.dominant * 100)}% one colour, mean luminance ${Math.round(f.meanLum)}`;
}

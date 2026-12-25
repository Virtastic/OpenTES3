// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1999 (OT3-1835, OT3-1821, OT3-1822, OT3-1732, OT3-1820, OT3-1819): A WEAK MACHINE STAYS ON WEBGPU. Six merged
// fixes that no other scenario can fail on, because the harness's own GPU is strong and its Chrome has every extension. A script
// that runs before the page (newDocScript) makes the real GPU answer like a weak one:
//   - WebGL2 has no EXT_clip_control. Before OT3-1835 the engine went off reverse-Z, a define every scene
//     shader is baked with, so the whole world missed its shaders and the page ended on WebGL2;
//   - the device's maxBufferSize is BUFFER_CAP (24 MiB), and a larger buffer is an invalid one, as on a real
//     device. The vertex arena starts at 16 MiB and doubled past any limit before OT3-1821;
//   - the machine has 4 GB (navigator.deviceMemory): the engine starts with 512 MiB (OT3-1820), and the page
//     reads how much of it is in use (OT3-1819: the old counter fell below zero).
// Boot 1 (?tier=high&rtoomtest=Shadow, the engine's own test switch: the first shadow map is answered "out of
// memory"): the graphics step down (OT3-1822: '[gpu] rt-oom target=Shadow ... rung R2') and the world is drawn.
// Boot 2, the same tab, finds the mark a tab killed while WebGPU was starting leaves behind (OT3-1732): it
// starts lighter ('[renderer] boot-pending', '[gpu] rt start at R'), on WebGPU, and the mark is gone once the
// game has run in the world.
// FAILS when a boot is not on WebGPU or starts with other than 512 MiB, the memory in use is not a possible
// number, a scene shader is missing, a buffer over the cap was asked for, a validation error or lost device is logged, the step down or the lighter start is not there, the picture is
// not a scene, or the mark is still there after 3 minutes.
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s1999 ... bash ci/jenkins/run-harness.sh  (TEST_HOOKS=1 engine)
// WRITTEN, NOT RUN (2026-12-22): the script and the verdicts are run without a browser by
// server/test/webgpu-weakgpu-scenarios.test.ts.
import assert from 'node:assert/strict';
import { acceptSkip, atPose, bootClient, faultLines, sameWorld } from './_abrun.mjs';
import { decision, lines, notScene, reloadJoined } from './_wgproof.mjs';
import { REGIONS, SERVER_RULES, WEATHER, poseOf } from '../look-ab.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1280,720';

export const BUFFER_CAP = 24 * 1024 * 1024;
export const PENDING_KEY = 'opentes3.gpuBootPending';
/** sessionStorage: '1' = the next document finds the mark of a killed tab. */
export const KILLED_FLAG = 'omwTestKilled';

export const WEAK_GPU = `(function(){
  var w = window; w.__omwWeak = { clipControlAsked: 0, tooBig: [], page: [] };
  // The page's own lines never reach the console, and its log keeps the last 400 only.
  if (typeof MutationObserver !== 'undefined') new MutationObserver(function(ms){ ms.forEach(function(m){
    if (m.target.id === 'log') m.addedNodes.forEach(function(n){
      var t = String(n.textContent || '').trim();
      if (/^\\[(gpu|renderer|boot)\\]/.test(t) && w.__omwWeak.page.length < 2000) w.__omwWeak.page.push(t);
    });
  }); }).observe(document, { childList: true, subtree: true });
  try { Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: function(){ return 4; } }); } catch (e) {}
  try {
    if (sessionStorage.getItem('${KILLED_FLAG}') === '1') {
      sessionStorage.removeItem('${KILLED_FLAG}');
      localStorage.setItem('${PENDING_KEY}', JSON.stringify({ n: 1, beat: Date.now() - 20000, tab: 'a-killed-tab', hidden: false }));
    }
  } catch (e) {}
  if (typeof WebGL2RenderingContext !== 'undefined') {
    var P = WebGL2RenderingContext.prototype, ext = P.getExtension, list = P.getSupportedExtensions;
    P.getExtension = function(name){
      if (name === 'EXT_clip_control') { w.__omwWeak.clipControlAsked++; return null; }
      return ext.call(this, name);
    };
    P.getSupportedExtensions = function(){ return (list.call(this) || []).filter(function(n){ return n !== 'EXT_clip_control'; }); };
  }
  if (typeof GPUSupportedLimits === 'undefined' || typeof GPUDevice === 'undefined') return;
  var limit = Object.getOwnPropertyDescriptor(GPUSupportedLimits.prototype, 'maxBufferSize');
  Object.defineProperty(GPUSupportedLimits.prototype, 'maxBufferSize', { configurable: true, enumerable: true,
    get: function(){ return Math.min(${BUFFER_CAP}, limit.get.call(this)); } });
  var make = GPUDevice.prototype.createBuffer;
  GPUDevice.prototype.createBuffer = function(d){
    if (!(d.size > ${BUFFER_CAP})) return make.call(this, d);
    w.__omwWeak.tooBig.push((d.label || 'buffer') + ' ' + d.size);
    return make.call(this, Object.assign({}, d, { size: 4, usage: 0 })); // usage 0: a validation error, an invalid buffer
  };
})();`;

/** What is wrong with a boot, by its decision, its lines, what the script counted and the memory report
 *  (window.__omwMem.report()). [] = nothing. Pure. */
export function bootProblems(dec, all, weak, mem) {
  const out = [];
  if (dec?.chosen !== 'webgpu' || dec.fellBack) out.push(`not on WebGPU: ${JSON.stringify(dec)}`);
  const miss = all.filter((l) => /\[gpu\] wgsl miss: compatibility\//.test(l));
  if (miss.length) out.push(`${miss.length} scene shader(s) missing without EXT_clip_control, first: ${miss[0].trim()}`);
  if (!weak) out.push('the weak-GPU script did not run');
  else if (weak.tooBig.length) out.push(`buffer(s) over the device's maxBufferSize: ${weak.tooBig.slice(0, 3).join(', ')}`);
  const start = all.find((l) => /\[boot\] memory start=/.test(l));
  if (!/start=512MB$/.test(start?.trim() ?? '')) out.push(`a 4 GB machine started with ${start?.trim() ?? 'no "[boot] memory start" line'}`);
  if (!(mem?.usedMb > 50 && mem.usedMb <= mem.heapMb)) out.push(`the memory in use is not a possible number: ${JSON.stringify(mem)}`);
  return out;
}
/** Boot 1: the refused shadow map stepped the graphics down, once, and stayed on WebGPU. Pure. */
export function stepDownProblems(all) {
  const oom = all.filter((l) => /\[gpu\] rt-oom target=/.test(l));
  const out = [];
  if (!oom.some((l) => /target=Shadow .*-> rung R[2-9]/.test(l))) out.push(`no step down after the refused shadow map (${oom[0]?.trim() ?? 'no [gpu] rt-oom line: is this a TEST_HOOKS engine?'})`);
  if (oom.length > 3) out.push(`${oom.length} render targets were refused after one forced failure`);
  return out;
}
/** Boot 2: the killed tab was noticed, and the start was a lighter one. Pure. */
export function killedProblems(all) {
  const out = [];
  if (!all.some((l) => /\[renderer\] boot-pending: .*starting at R[2-9]/.test(l))) out.push('the mark of a killed tab was not noticed');
  if (!all.some((l) => /\[gpu\] rt start at R[2-9] /.test(l))) out.push('the step down of the boot before was forgotten');
  return out;
}

export default async function run(ctx) {
  const why = acceptSkip(ctx);
  if (why) { ctx.log(`SKIP: ${why}`); return; }
  const failures = [];
  const weakOf = async (c) => JSON.parse(String(await c.eval('JSON.stringify(window.__omwWeak || null)')) || 'null');
  const memOf = async (c) => JSON.parse(String(await c.eval(`(function(){ var M = window.__omwMem, r = M && M.sample ? (M.sample(), M.report()) : {};
    return JSON.stringify({ usedMb: r.usedMb, heapMb: r.heapMb }); })()`)) || 'null');
  const scene = async (c, what) => {
    await c.dismissTour().catch(() => {});
    await atPose(ctx, c, poseOf('street'));
    const bad = notScene(await c.frameStats());
    if (bad) failures.push(`${what}: ${bad}`);
  };
  const c = await bootClient(ctx, 'webgpu', 'weak-gpu', '&tier=high&rtoomtest=Shadow', { newDocScript: WEAK_GPU });
  // Clear at noon: the sun casts, so there is a shadow map to refuse.
  failures.push(...await sameWorld(ctx, c, { hour: 12, regions: REGIONS.slice(0, 1), weather: WEATHER.clear }));
  await scene(c, 'boot 1');
  const weak = await weakOf(c), first = [...lines(c), ...(weak?.page ?? [])];
  failures.push(...bootProblems(await decision(c), first, weak, await memOf(c)), ...stepDownProblems(first));
  if (!weak?.clipControlAsked) failures.push('nobody asked for EXT_clip_control: this boot proves nothing about OT3-1835');
  const grown = first.filter((l) => /arena grown to/.test(l)).pop();
  ctx.log(`boot 1: ${grown ? grown.trim() : 'NOTE: no arena grew here, so the cap of OT3-1821 was not reached'}`);

  await c.eval(`sessionStorage.setItem('${KILLED_FLAG}', '1'); 1`);
  const n0 = lines(c).length;
  await reloadJoined(ctx, c, { search: { rtoomtest: null }, what: 'joined after a tab killed at the start' });
  await scene(c, 'boot 2');
  const weak2 = await weakOf(c), second = [...lines(c).slice(n0), ...(weak2?.page ?? [])];
  failures.push(...bootProblems(await decision(c), second, weak2, await memOf(c)), ...killedProblems(second));
  await c.waitFor(`localStorage.getItem('${PENDING_KEY}') === null`, 180_000, 'the start is proven and its mark is gone')
    .catch(() => failures.push('the boot mark is still there after 3 minutes in the world: the next boot would start lighter for nothing'));
  // The refused shadow map is this scenario's own doing; every other error is not.
  failures.push(...faultLines(c));
  if (failures.length) assert.fail(failures.join('\n'));
  ctx.log('PASS: no clip control, small buffers, a refused shadow map and a killed start: still on WebGPU, with a picture');
  c.close();
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2000 (OT3-1874, OT3-1875, OT3-1801, OT3-1653): WHAT IS DRAWN IS KEPT WITHOUT SHADOWS, AND A MISSING SHADER OR A
// FREED TEXTURE LEAVES NO HOLE. One retail client on WebGPU, two boots, in Seyda Neen under Overcast (no sun, so
// no shadow maps: live, nothing was kept in 2,214 of 2,331 such windows).
//
// Boot 1, standing still at the 'street' view: the draws of an unchanged scene are drawn again from their record
// (OT3-1874: kept at all without shadows) and few are recorded anew each frame (OT3-1875: live 168 of 639, meshes
// drawn more than four times a frame). Two 5 s windows of __omwWgpuPerf, keepVerdict.
// Boot 2 (?wgunref=1&gennormals=2, the same tab): before the first scene frame a script takes every objects shader
// with a normal map out of the baked set and its index, so the walls and rocks that ask for one find the nearest
// baked key (OT3-1801: '[gpu] wgsl fallback') and nothing is missing; the pixels of uploaded textures are freed in
// the engine's memory (OT3-1653), and after a trip to another view and back every texture is still there.
// FAILS when a boot is not on WebGPU, keepVerdict says no, nothing asked for a removed shader (then the run proves
// nothing), a '[gpu] wgsl miss' or a missing texture or skipped draw is reported, no image was freed, or a
// validation error or lost device is logged.
// Needs an engine with finding 714 (e849e9c5f): before it a driver with 32 texture units (Linux) keeps nothing.
// The keep limits are set between the live numbers before the fixes and none measured after: tighten them after the
// first run (the numbers are logged).
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2000 ... bash ci/jenkins/run-harness.sh
// WRITTEN, NOT RUN (2026-12-22): the script and the verdicts are run without a browser by
// server/test/webgpu-weakgpu-scenarios.test.ts.
import assert from 'node:assert/strict';
import { acceptSkip, atPose, bootClient, faultLines, sameWorld } from './_abrun.mjs';
import { decision, healthWindows, lines, reloadJoined } from './_wgproof.mjs';
import { REGIONS, SERVER_RULES, WEATHER, poseOf } from '../look-ab.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1280,720';

/** Shares of the scene's leaves: kept at least, recorded anew at most. */
// Live before the fixes, at rest: 0% kept without shadows (OT3-1874); 16% kept and 26% anew with them (OT3-1875).
export const KEPT_MIN = 0.25, RECORDS_MAX = 0.15;
export function keepVerdict(h) {
  if (!h || !(h.leaves > 50)) return { ok: false, why: `no scene in the window (leaves ${h?.leaves ?? 'unknown'})` };
  const kept = h.keptDraws / h.leaves, anew = h.keepRecords / h.leaves;
  const why = [kept < KEPT_MIN ? `only ${Math.round(kept * 100)}% of ${Math.round(h.leaves)} draws kept` : '',
    anew > RECORDS_MAX ? `${Math.round(anew * 100)}% recorded anew every frame` : ''].filter(Boolean).join(', ');
  return { ok: !why, why, kept, anew };
}

/** Takes the objects shaders with a normal map out of the baked set: { index, drop }. A hash also used by a key
 *  without one stays. Runs inside the page too (serialised by toString), so it uses nothing from here. Pure. */
export function withoutNormalMaps(text) {
  var rows = String(text).split('\n').filter(Boolean).map(function(l){ return l.split('\t'); });
  var gone = function(r){ return /^compatibility\/objects\.(vert|frag)\|/.test(r[2]) && /\|normalMap=1(\||$)/.test(r[2]); };
  var used = {}, drop = {};
  rows.forEach(function(r){ if (!gone(r)) used[r[1]] = true; });
  rows.forEach(function(r){ if (gone(r) && !used[r[1]]) drop[r[1]] = true; });
  return { drop: Object.keys(drop), index: rows.filter(function(r){ return !drop[r[1]]; }).map(function(r){ return r.join('\t') + '\n'; }).join('') };
}

/** Takes the modules of those hashes out of the engine's shader pack (wg_shaderpack.hpp), in place: under a name nobody
 *  asks for, one letter off, so the list stays in order. Returns how many. Runs inside the page too. Pure. */
export function dropFromPack(pack, drop) {
  var at = 36, end = at + new DataView(pack.buffer, pack.byteOffset).getUint32(24, true), n = 0;
  for (var from = at + 1; from < end; from = to + 1) {
    var to = pack.indexOf(10, from), name = String.fromCharCode.apply(null, pack.subarray(from, to));
    if (drop.indexOf(name.split('.')[0]) < 0) continue;
    pack[from + name.indexOf('.wgsl') + 4] = 107; n++;
  }
  return n;
}

export const DROP_FLAG = 'omwTestDropNormals';
export const WGSL_DIR = '/resources/shaders/wgsl';
/** Before the page: once the engine's files are there and long before its first scene frame. */
export const DROP_SCRIPT = `(function(){
  try { if (sessionStorage.getItem('${DROP_FLAG}') !== '1') return; } catch (e) { return; }
  var cut = ${withoutNormalMaps.toString()}, dropFrom = ${dropFromPack.toString()};
  var t = setInterval(function(){
    if (!window.Module || !Module.__omwRuntimeUp || typeof FS === 'undefined') return;
    clearInterval(t);
    var r = { dropped: 0, files: 0, error: '' };
    try {
      var c = cut(FS.readFile('${WGSL_DIR}/fallback.idx', { encoding: 'utf8' })), pack = FS.readFile('${WGSL_DIR}/modules.pack');
      r.dropped = c.drop.length;
      r.files = dropFrom(pack, c.drop);
      FS.writeFile('${WGSL_DIR}/modules.pack', pack);
      FS.writeFile('${WGSL_DIR}/fallback.idx', c.index);
    } catch (e) { r.error = String(e && e.message || e); }
    window.__omwDropped = r;
  }, 20);
})();`;

/** Boot 2: what the removed shaders and the freed textures left behind ([] = nothing). Pure. */
export function wholeProblems({ all, dropped, health, unref }) {
  const out = [];
  if (!dropped || dropped.error || !(dropped.files > 0)) out.push(`the normal-map shaders were not taken out: ${JSON.stringify(dropped)}`);
  else if (!all.some((l) => /\[gpu\] wgsl fallback: compatibility\/objects\.frag /.test(l))) out.push('nothing asked for a removed shader: no "[gpu] wgsl fallback" line');
  const miss = all.filter((l) => /\[gpu\] wgsl miss: /.test(l));
  if (miss.length) out.push(`${miss.length} shader(s) missing, first: ${miss[0].trim()}`);
  if (!health) out.push('no health window');
  else for (const k of ['missTextures', 'skippedDraws', 'texSkipped']) if (health[k] > 0) out.push(`${k} ${health[k]} after the trip`);
  if (!(unref?.images > 0)) out.push(`?wgunref=1 freed no image (${JSON.stringify(unref)})`);
  return out;
}

export default async function run(ctx) {
  const why = acceptSkip(ctx);
  if (why) { ctx.log(`SKIP: ${why}`); return; }
  const failures = [];
  const world = { hour: 12, regions: REGIONS.slice(0, 1), weather: WEATHER.overcast };
  const c = await bootClient(ctx, 'webgpu', 'kept', '&tier=mid', { newDocScript: DROP_SCRIPT });
  failures.push(...await sameWorld(ctx, c, world));
  await atPose(ctx, c, poseOf('street'));
  const still = keepVerdict(await healthWindows(ctx, c));
  ctx.log(`KEPT without shadows: ${still.kept === undefined ? still.why : `${Math.round(still.kept * 100)}% of the draws, ${Math.round(still.anew * 100)}% recorded anew`}`);
  if (!still.ok) failures.push(`boot 1: ${still.why}`);

  await c.eval(`sessionStorage.setItem('${DROP_FLAG}', '1'); 1`);
  const n0 = lines(c).length;
  await reloadJoined(ctx, c, { search: { wgunref: '1', gennormals: '2' }, what: 'joined without the normal-map shaders' });
  const dec = await decision(c);
  for (const view of ['street', 'bay', 'street']) await atPose(ctx, c, poseOf(view));
  const read = async (js) => JSON.parse(String(await c.eval(`JSON.stringify(${js} || null)`)) || 'null');
  const dropped = await read('window.__omwDropped'), unref = await read('globalThis.__omwUnref');
  ctx.log(`boot 2: removed ${JSON.stringify(dropped)}, freed ${JSON.stringify(unref)}`);
  if (dec?.chosen !== 'webgpu' || dec.fellBack) failures.push(`boot 2 is not on WebGPU: ${JSON.stringify(dec)}`);
  failures.push(...wholeProblems({ all: lines(c).slice(n0), dropped, health: await healthWindows(ctx, c), unref }), ...faultLines(c));
  if (failures.length) assert.fail(failures.join('\n'));
  ctx.log('PASS: draws are kept without shadows; a missing shader is drawn with the nearest one and freed textures stay on screen');
  c.close();
}

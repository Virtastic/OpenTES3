// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1020 (OT3-963): A MESH IN THE DISTORTION RENDER BIN DISTORTS THE VIEW BEHIND IT, on WebGL2 and on
// WebGPU alike. Run it once per renderer pass (HARNESS_RENDERER=both).
//
// The bin (14, "Distortion") is mod content only: vanilla Morrowind and the demo have no mesh in
// it, which is why OT3-963's WebGPU fix (36ced339: the bin recorded into Tex_Distortion in a pass of
// its own, not into the scene pass) had no proof. The fixture (_distort.mjs) is a single-player mod
// made here from scratch: a 4.0.0.2 NIF whose root carries the `omw:data` extra data
// `shader: distortion: strength 1` (nifloader.cpp handleExtraData -> SceneUtil::setupDistortion), a
// billboard square textured pure white (rg = +1: the scene shifts by 0.14 of the screen right and
// up, internal_distortion.omwfx), and the Lua that places it 60 units ahead of the camera on K
// and removes it on L (a Static record made with world.createRecord). Installed through
// window.OmwSpMods as the Mods page does (s303), booted on the free demo (?nomw, ?start=Village),
// object shadows off (?objshadow=0: the square would otherwise shadow the ground behind it).
//
// Steps: the game runs (the fixture's player script prints S1020 READY: no UI mode, first person,
// vanity orbit off); the renderer the pass asked for is the one the page chose (rendererVerdict,
// as launchClient does for game pages); four headings (yaw 0/90/180/270 at pitch -8, the test
// export omw_debug_look) are shot and the one where a shift changes the most is kept; then three
// shots of that view: WITHOUT the mesh, WITH it (K, its PLACED line, S1020_SETTLE_S), and WITHOUT
// again (L, REMOVED). _distort.mjs distortionVerdict, in the middle of the square (crosshair
// excluded): the mesh changed the view by at least half what the expected shift gives, the
// changed view is the scene shifted by (0.14 W, 0.14 H) right and up (within +-4 px; a flipped
// axis or a flat fill -- OT3-963's bug painted the bin's offset colour into the scene -- is named),
// the before/after pair moved little, and nothing changed outside the square. On the WebGPU pass
// also no "[gpu] error type=" line, and a "[gpu] wgsl miss" for objects.frag is named in a failure
// (the DISTORTION=1 variant of the 'diffuse' material must be in the bake: permutations.mjs).
// PNGs and verdict.json in wasm-build/harness-out/s1020/<renderer>/.
//
// Needs a TEST_HOOKS engine (omw_debug_look) with OT3-963 for the WebGPU pass (an OMW_WEBGPU=1
// bake with wgsl/out regenerated from this permutations.mjs) and the WEBGPU=1 harness image:
//   HARNESS_RENDERER=both HARNESS_GPU=intel ENGINE_TAG=morrowind:webgpu-<tag> SCENARIOS="s1020" \
//     bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXTURE, TAG, distortionVerdict, expectedShift, modFiles, parseLine, regionDelta, regions } from './_distort.mjs';
import { decodePng } from '../image-diff.mjs';
import { RENDERER_EXPR, rendererVerdict, requiredVendor, smokeGlFor, webgpuMode, withRenderer } from '../gpu-modes.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const num = (k, d) => (Number.isFinite(Number(process.env[k])) && process.env[k] !== '' && process.env[k] !== undefined ? Number(process.env[k]) : d);
const STEP = 60_000;
const SETTLE_S = num('S1020_SETTLE_S', 4);
const PITCH = num('S1020_PITCH', -8);
const YAWS = (process.env.S1020_YAWS ?? '0,90,180,270').split(',').map(Number).filter(Number.isFinite);

export const windowSize = '1280,720';
export const bootTimeoutMs = 300_000;
export const timeoutMs = 20 * 60_000;

const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 300);
const k = (key, code, keyCode) => ({ key, code, keyCode, text: key });
const KEY_PLACE = k('k', 'KeyK', 75), KEY_REMOVE = k('l', 'KeyL', 76);
const files64 = (files) => files.map((f) => ({ rel: f.rel, b64: Buffer.from(f.bytes).toString('base64') }));
const MSGBOX = "((window.Module && typeof Module._omw_debug_msgbox === 'function') ? Module._omw_debug_msgbox(-1) : -9)";

async function goTo(c, ctx, path) {
  await c.eval(`window.__omwAllowLeave = true; setTimeout(function(){ location.href = ${JSON.stringify(path)}; }, 50); 'ok'`);
  await ctx.sleep(3_000);
}

// The fixture as the Mods page installs a loose-file mod (s303 installMod).
async function installFixture(c) {
  const payload = { name: FIXTURE.name, files: files64(modFiles()) };
  return JSON.parse(await c.evalAsync(`(async function(){
    var P = ${JSON.stringify(payload)};
    function bytes(b64){ var s = atob(b64), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
    if (!window.OmwSpMods) return JSON.stringify({ ok: false, why: 'window.OmwSpMods missing' });
    var modlib = await import('./modlib.mjs');
    await OmwSpMods.removeAll();
    var r = await OmwSpMods.install(modlib, { name: P.name, archiveName: '', files: P.files.map(function(f){
      var blob = new Blob([bytes(f.b64)]); return { rel: f.rel, size: blob.size, open: function(){ return blob.stream(); } }; }) });
    return JSON.stringify({ ok: !!r.ok, why: r.why || '', slug: r.mod && r.mod.slug, plugins: r.mod ? r.mod.plugins.map(function(p){ return p.file; }) : [] });
  })()`));
}

/** The newest `S1020 <kind>` line after `seen` lines of that kind, waiting up to ms. */
async function waitLine(c, ctx, kind, seen, ms, what) {
  const re = new RegExp(`${TAG} (${kind}|ERROR)\\b`);
  for (const until = Date.now() + ms; Date.now() < until;) {
    const got = c.logMatches(re);
    if (got.length > seen) {
      const p = parseLine(got[got.length - 1]);
      if (p?.kind === 'ERROR') throw new Error(`${what}: the fixture's Lua says ${got[got.length - 1].slice(got[got.length - 1].indexOf(TAG))}`);
      return p;
    }
    await ctx.sleep(500);
  }
  const lua = c.luaErrors().slice(-5).join(' | ');
  throw new Error(`${what}: no "${TAG} ${kind}" line in ${Math.round(ms / 1000)} s (Lua errors: ${lua || 'none'}; message box buttons: ${await c.eval(MSGBOX).catch(() => '?')})\n--- last logs ---\n${c.logTail()}`);
}
const count = (c, kind) => c.logMatches(new RegExp(`${TAG} ${kind}\\b`)).length;

async function shot(c, dir, name) {
  const path = join(dir, `${name}.png`);
  await c.screenshot(path);
  return { path, img: decodePng(readFileSync(path)) };
}

export default async function run(ctx) {
  const gpuMode = webgpuMode(smokeGlFor(process.env.SMOKE_GL));
  const renderer = gpuMode ? 'webgpu' : 'webgl2';
  const dir = join(ROOT, 'wasm-build', 'harness-out', 's1020', renderer);
  mkdirSync(dir, { recursive: true });
  const c = await ctx.launchClient(`distort-${renderer === 'webgpu' ? 'gpu' : 'gl2'}`, '', { rawPath: '/', noAuto: true, noJoin: true });
  await c.waitFor("!!window.OmwSpMods && !!document.getElementById('chooser')", STEP, 'the front page with the mod store');

  // 1. The fixture, installed as a player's loose-file mod.
  const inst = await installFixture(c);
  assert.equal(inst.ok, true, `installing the distortion fixture failed: ${inst.why}`);
  assert.deepEqual(inst.plugins, ['s1020.omwscripts'], `the fixture mod lists plugins ${JSON.stringify(inst.plugins)} (want s1020.omwscripts)`);

  // 2. The demo, straight into the Village, on this pass's renderer.
  const url = withRenderer('/index.html?nomw&skipintro=1&start=Village&objshadow=0', gpuMode);
  ctx.log(`  ${renderer}: booting ${url}`);
  await goTo(c, ctx, url);
  const ready0 = count(c, 'READY');
  for (const until = Date.now() + bootTimeoutMs; Date.now() < until && count(c, 'READY') <= ready0;) {
    if (Number(await c.eval(MSGBOX).catch(() => -9)) >= 1) { ctx.log('  a message box is up: pressing its first button'); await c.eval('Module._omw_debug_msgbox(0)').catch(() => {}); }
    await ctx.sleep(2_000);
  }
  const ready = await waitLine(c, ctx, 'READY', ready0, 5_000, 'the fixture never reported the game ready');
  ctx.log(`  ${TAG} READY ${ready.rest}`);
  const cfg = String(await c.eval("FS.readFile('/openmw.cfg',{encoding:'utf8'})"));
  assert.ok(/^content=s1020\.omwscripts$/m.test(cfg), 'the generated openmw.cfg has no content=s1020.omwscripts');
  const decision = JSON.parse((await c.eval(RENDERER_EXPR)) || 'null');
  const bad = rendererVerdict(gpuMode, decision, { vendor: requiredVendor() });
  assert.equal(bad, null, `[${renderer}] ${bad}`);
  ctx.log(`  renderer: ${decision ? `${decision.chosen} (${decision.source || decision.reason || '?'})` : 'webgl2 (no decision record)'}`);
  assert.equal(await c.eval("typeof Module._omw_debug_look === 'function'"), true, 'Module._omw_debug_look is missing: s1020 needs a TEST_HOOKS=1 engine');
  await c.eval("document.getElementById('canvas').focus(); 1");
  const rect = JSON.parse(await c.eval("JSON.stringify((function(r){ return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })(document.getElementById('canvas').getBoundingClientRect()))"));
  const { dx, dy } = expectedShift(rect);

  // 3. The heading where a shift shows the most (the demo's start view is not known in advance).
  const look = async (yaw) => { await c.eval(`Module._omw_debug_look(${yaw}, ${PITCH}); 1`); await ctx.sleep(2_500); };
  let pick = null;
  for (const yaw of YAWS) {
    await look(yaw);
    const { img } = await shot(c, dir, `heading-${yaw}`);
    const { box, hole } = regions(rect);
    const e = regionDelta(img, img, box, { ox: dx, oy: -dy, hole });
    ctx.log(`  heading ${yaw}: a shift would change the view by ${e.toFixed(4)}`);
    if (!pick || e > pick.e) pick = { yaw, e };
  }
  await look(pick.yaw);
  await ctx.sleep(1_500);

  // 4. Without, with, without again.
  const without = await shot(c, dir, 'without');
  const placed0 = count(c, 'PLACED');
  await c.key(KEY_PLACE);
  const placed = await waitLine(c, ctx, 'PLACED', placed0, 20_000, 'K did not place the fixture');
  ctx.log(`  ${TAG} PLACED ${placed.rest}`);
  await ctx.sleep(SETTLE_S * 1000);
  const withMesh = await shot(c, dir, 'with');
  const removed0 = count(c, 'REMOVED');
  await c.key(KEY_REMOVE);
  await waitLine(c, ctx, 'REMOVED', removed0, 20_000, 'L did not remove the fixture');
  await ctx.sleep(SETTLE_S * 1000);
  const after = await shot(c, dir, 'after');

  const v = distortionVerdict({ without: without.img, withMesh: withMesh.img, after: after.img, rect });
  const gpuErrors = [...new Set(c.logMatches(/\[gpu\] error type=/))];
  const misses = [...new Set(c.logMatches(/\[gpu\] wgsl miss: .*objects\.frag/))];
  writeFileSync(join(dir, 'verdict.json'), JSON.stringify({ renderer, decision, url, yaw: pick.yaw, pitch: PITCH, placed: placed.rest, ...v, gpuErrors: gpuErrors.slice(0, 5), misses }, null, 2));
  ctx.log(`  verdict ${v.pass ? 'PASS' : 'FAIL'} at yaw ${pick.yaw}: expected ${v.metrics.expected}, signal ${v.metrics.signal}, shifted ${v.metrics.shifted} at ${JSON.stringify(v.metrics.shiftedAt)} (best sign ${v.metrics.bestSign}), noise ${v.metrics.noise}, flat ${v.metrics.flat}, side ${v.metrics.side}/${v.metrics.sideNoise}; shift (${dx}, ${-dy}) px in ${rect.w}x${rect.h}`);
  const failures = v.reasons.map((r) => `[${renderer}] ${r}`);
  if (gpuMode && gpuErrors.length) failures.push(`[webgpu] ${gpuErrors.length} WebGPU validation error line(s), first: ${gpuErrors[0].slice(0, 200)}`);
  if (failures.length && misses.length) failures.push(`[${renderer}] objects.frag modules missing from the bake: ${misses.slice(0, 3).join(' | ')} (the DISTORTION=1 variants: permutations.mjs, regenerate wgsl/out)`);
  assert.deepEqual(failures, [], `s1020 on ${renderer}: ${failures.length} failure(s) -- shots in ${dir}`);
  await c.evalAsync('(async function(){ try { await OmwSpMods.removeAll(); } catch (e) {} return 1; })()').catch((e) => ctx.log(`  cleanup: ${errMsg(e)}`));
}

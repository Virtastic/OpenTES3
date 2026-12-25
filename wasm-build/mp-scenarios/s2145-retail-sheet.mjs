// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2145 (OT3-2403): RETAIL AGAINST OURS, a picture sheet for the maintainer. A MEASUREMENT: it SKIPS unless MEASURE_ON=1.
// The plan is wasm-build/retail-sheet.mjs (BOOTS, VIEWS, RETAIL_SETTINGS); server/test/retailsheet.test.ts pins it.
//
// Four boots, one after another: our engine imitating retail (fixed-function light at the vertices, no shadow maps, 7168
// units of view, retail's fog and plain water, gamma 1, no post effects), then our high, mid and low tier as a player gets
// them. Five views a boot, the same camera: noon and Clear outdoors, then Arrille's shop.
//
// THE LEFT SIDE IS NOT THE ORIGINAL PROGRAM, and the sheet says so. It always runs on WebGL2: its settings ask for shaders
// the WebGPU bake does not hold. Ours run on the renderer of the run.
//
//   MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_RENDERER=webgpu [S2145_BOOTS=retail,high] [S2145_VIEWS=crowns] \
//     SCENARIOS=s2145 ENGINE_TAG=... PEER_TAG=... bash ci/jenkins/run-harness.sh
//
// Out: harness-out/s2145/index.html (four columns a view, with how dark each picture is), <boot>-<view>.png, index.json.
// About 36 minutes (an estimate). FAILS: a setting that did not reach settings.cfg, an hour, sky, door or pose missed, a
// frame that is no scene, a shader that did not compile, a WebGPU error or a shader the bake lacks, a minimap or a cell on the world
// map that is nearly white (OT3-2521). How it looks is for the eye.
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine. WRITTEN, NOT RUN (2026-12-22).
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RETAIL } from './_phase.mjs';
import { measuring } from './_measure.mjs';
import { enterDoor } from './_journey.mjs';
import { bootClient, errMsg, faultLines } from './_abrun.mjs';
import { forceWeather, pinHour, pinViewDistance, poseNow, reachPose, settleScene, setupCamera } from './_fixedpose.mjs';
import { awaitSky, engineStamp } from './_webgpuab.mjs';
import { wgslMisses } from './_wgproof.mjs';
import { decodePng, sceneStats } from '../image-diff.mjs';
import { webgpuMode } from '../gpu-modes.mjs';
import { SERVER_RULES, SHADER_ERROR_RE } from '../look-ab.mjs';
import { CLEAR, placeNamed, settingsSections } from '../drawup.mjs';
import { HIDE_PAGE_NOTES, isScene } from '../webgpu-walk.mjs';
import { cfgProblems } from '../light-looks.mjs';
import { HOUR, MAP_LIGHT_MAX, VIEWS, darkness, minimapLight, retailHook, retailSheet, sheetMinutes, sheetPlan, tileLight } from '../retail-sheet.mjs';

const list = (k) => (process.env[k] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
let PLAN = null, PLAN_ERROR = null;
try { PLAN = sheetPlan({ boots: list('S2145_BOOTS'), views: list('S2145_VIEWS') }); } catch (e) { PLAN_ERROR = errMsg(e); }

const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'harness-out', 's2145');
export const windowSize = process.env.S2145_WINDOW || '1920,1080';
export const managedPeer = true; // the peer follows the client to the swamp and to Balmora
export const bootTimeoutMs = 420_000;
export const timeoutMs = (PLAN ? 2 * sheetMinutes(PLAN) : 10) * 60_000; // the estimate twice: a slow box is not a finding
export const serverRules = SERVER_RULES; // frozen clock, personal rest sky

const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";

const START_CELL = '-2,-9';
async function worldMapTile(ctx, c, cell) {
  for (let i = 0; i < 10; i++) { // painted a few frames after the cell is entered
    await c.cmd(`maptile:${cell}`);
    await ctx.sleep(3000);
    const m = String(await c.eval('String(window.omw.state.mapTile||"")').catch(() => ''));
    if (m.startsWith(`${cell}=`) && m.length > cell.length + 1) return tileLight(m.slice(cell.length + 1));
  }
  return null;
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(PLAN, `the plan: ${PLAN_ERROR}`);
  mkdirSync(OUT, { recursive: true });
  const ours = webgpuMode(process.env.SMOKE_GL) ? 'webgpu' : 'webgl2';
  const failures = [], shots = {}, t0 = Date.now();
  ctx.log(`${PLAN.boots.length} boots, ${PLAN.views.length} views each, about ${sheetMinutes(PLAN)} min; ours on ${ours}`);

  async function bootOnce(boot) {
    const fail = (m) => { failures.push(`${boot.name}: ${m}`); ctx.log(`  ${boot.name}: FAIL ${m}`); };
    const c = await bootClient(ctx, boot.renderer ?? ours, `sheet${boot.name}`, boot.query, { newDocScript: boot.hook ? retailHook() : undefined });
    try {
      for (const p of cfgProblems(boot, settingsSections(await c.eval(READ_CFG).catch(() => '')))) fail(p);
      await c.eval(HIDE_PAGE_NOTES).catch(() => {});
      await setupCamera(ctx, c);
      const start = placeNamed('seyda-street');
      await reachPose(ctx, c, { ...start.spot, yaw: start.yaw, pitch: start.pitch }, { snap: true }); // Fargoth is here (ChangeWeather runs on him)
      const h = await pinHour(ctx, c, HOUR);
      if (h.problem) fail(h.problem);
      const regions = [...new Set(PLAN.views.map((v) => VIEWS[v].region).filter(Boolean))];
      const filed = await forceWeather(ctx, c, regions, CLEAR);
      for (const r of regions) if (!filed.includes(r)) fail(`Clear not filed in ${r}`);
      const pin = await pinViewDistance(ctx, c, { to: 'max' });
      if (!pin.ok) fail(pin.problem);
      for (const name of PLAN.views) {
        const v = VIEWS[name];
        try {
          if (v.interior) {
            await enterDoor(ctx, c, v.interior);
            await ctx.sleep(3000); // the shadow light eases to the lamps
            const p = await poseNow(c);
            await reachPose(ctx, c, { x: p.x, y: p.y, z: p.z, yaw: v.yaw, pitch: v.pitch }, { snap: false });
          } else {
            await reachPose(ctx, c, v.pose, { snap: true });
            const sky = await awaitSky(ctx, c, CLEAR, { timeoutS: 180 });
            if (sky.mirror && !sky.arrived) fail(`${name}: the sky is not Clear after ${sky.waitedS} s: ${sky.reason}`);
          }
          const st = await settleScene(ctx, c, { minS: 5, quietS: 3, capS: 45 });
          const file = `${boot.name}-${name}.png`;
          await c.screenshot(join(OUT, file));
          const img = decodePng(readFileSync(join(OUT, file))), stats = sceneStats(img), dark = darkness(img);
          if (!isScene(stats, { night: !!v.interior })) fail(`${name}: not a rendered scene (${stats.colours} colours, ${Math.round(stats.dominant * 100)}% one colour)`);
          const map = minimapLight(img);
          if (map > MAP_LIGHT_MAX) fail(`${name}: the minimap is nearly white (${map} of 255, retail about 31)`);
          (shots[boot.name] ??= {})[name] = { file, renderer: c.renderer?.tag ?? null, darkness: dark, minimap: map, settled: !!st.verdict?.settled };
          ctx.log(`VIEW ${name} [${boot.name}]: brightness ${dark.mean}, nearly black ${dark.dark}%, black ${dark.black}%, minimap ${map}${st.verdict?.settled ? '' : ' (NOT settled)'} -> ${file}`);
        } catch (e) { fail(`${name}: ${errMsg(e)}`); }
      }
      // the picture of the first cell that the world map keeps, and the save with it
      const tile = await worldMapTile(ctx, c, START_CELL);
      if (tile === null) fail(`cell ${START_CELL} is not painted on the world map`);
      else if (tile > MAP_LIGHT_MAX) fail(`cell ${START_CELL} is nearly white on the world map (${tile} of 255)`);
      ctx.log(`  ${boot.name}: cell ${START_CELL} on the world map: ${tile}`);
      for (const l of [...new Set(c.logMatches(SHADER_ERROR_RE).map((x) => x.trim()))].slice(0, 3)) fail(`a shader that did not compile: ${l.slice(0, 200)}`);
      if (c.renderer?.chosen === 'webgpu') {
        for (const l of faultLines(c)) fail(l);
        for (const l of [...new Set(wgslMisses(c).map((x) => x.trim()))].slice(0, 5)) fail(`a shader the bake lacks: ${l.slice(0, 200)}`);
      }
    } finally { await c.close?.(); }
  }

  for (const boot of PLAN.boots) {
    ctx.log(`BOOT ${boot.name} (${boot.query})`);
    try { await bootOnce(boot); } catch (e) { failures.push(`${boot.name}: ${errMsg(e)}`); ctx.log(`  ${boot.name}: FAIL ${errMsg(e)}`); }
    // after every boot, so a run that is cut short leaves what it has
    const engine = engineStamp(), when = new Date().toISOString();
    writeFileSync(join(OUT, 'index.html'), retailSheet(shots, { boots: PLAN.boots, views: PLAN.views, engine: engine ?? '', when }));
    writeFileSync(join(OUT, 'index.json'), JSON.stringify({ engine, when, shots, failures }, null, 1) + '\n');
  }
  ctx.log(`the sheet: ${join(OUT, 'index.html')} (${Math.round((Date.now() - t0) / 60_000)} min)`);
  assert.equal(failures.length, 0, failures.slice(0, 20).join('; '));
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1068 (OT3-1068): EDGE ANTI-ALIASING, ON AGAINST OFF, ON BOTH RENDERERS. The default game had
// no anti-aliasing (the web scene is single-sample under post-processing); OT3-1068 appends an
// FXAA-style pass (shaders/edgeaa.omwfx) after the chain, on by default ([Post Processing] edge
// antialiasing). This shoots fixed views where edges alias worst -- Seyda Neen's roofs, fence and
// dock posts and the Bitter Coast tree line, Balmora's roof lines -- with the pass on and off, and
// measures what it costs per tier.
//
// A MEASUREMENT: it SKIPS unless MEASURE_ON=1 (docs/MEASUREMENTS.md), like s990/s1280. One retail
// client per renderer pass (_webgpuab.mjs openPass): HARNESS_RENDERER=both on an OMW_WEBGPU=1 bake
// runs it once on WebGL2 and once on WebGPU; on a WebGL2-only bake the single pass is WebGL2.
//
// Per pass, per tier (edge-aa.mjs TIERS, EDGEAA_TIERS: high, mid, low; one boot each, ?tier=):
//   the boot's chain load must say "[pp] edge antialiasing on" (postprocessor.cpp loadChain; an
//   engine without OT3-1068 FAILS here: rebake); the world clock frozen and rested to noon (look-ab
//   SERVER_RULES, pinHour), Clear forced in the Bitter Coast and the West Gash (ChangeWeather on
//   Fargoth), first person with the vanity orbit off, the page's notes hidden; then per view
//   (edge-aa.mjs EDGE_VIEWS: renderer-ab.mjs AB_SCENES poses, read back from the pose mirror; the
//   first tier takes all six, the others EDGEAA_COST_VIEWS for their cost) at the tier's ceiling
//   view distance (vdpin:max) under a Clear sky (awaitSky):
//     on    a settled shot (pass.shot: <renderer>-<tier>-<view>-on.png), then EDGEAA_SAMPLE_S (8)
//           of displayed frames with the GPU process's engine-busy share (gpu-memory.mjs cpuUsage);
//     off   pp:off:<edgeaa, or smaa on high> (pptoggle.lua, the post-processor HUD's own calls: no reload, same
//           world), the pose read back, the shot (-off.png) and the same window;
//     on2   the pass on again, the same window again (the cost is on1+on2 against off, so a scene still
//           settling does not land on one side) and a frame that must be the first one again
//           (webgpu-accept.mjs toggleSame: the toggle undid itself).
//   Read per view (edge-aa.mjs): the hard luma steps of each frame (hardSteps), where the pass
//   changed pixels (edgeChange: on edges, not flat texture), a zoom of the window it changed most,
//   4x nearest, off | on (-zoom.png), and the cost (viewCost; costSummary per tier).
//   THE HUD (first tier, first view): with the HUD shown, the pass on and off; then the HUD hidden
//   (ToggleMenus) and a second shown/hidden pair 2 s later (OT3-1289: the mask is the static widgets
//   only, not the scene that moved between frames); the HUD's own pixels must not change with the
//   pass (edge-aa.mjs hudCheck: the GUI is drawn after the chain, so text and bars stay sharp).
//   OT3-1283: "texture softened" counts still flat pixels only (the back frame says which moved;
//   FLAT_CHANGE_MAX 0.04, the note's recommendation, a look call). OT3-1295: water-and-sky views
//   (sparse) are judged on the sparse scene rule and their "back on" by hard steps. OT3-1300: a fixed
//   zoom where a view names one (seyda-coast: the tree line), and on high and mid three more views:
//   Fargoth 1.5 m away (hair), seyda-street at 23:00 (stars), the Balmora Mages Guild at 23:00 (far
//   candles).
//   THE SWITCH (EDGEAA_SWITCH, default on): one more boot with ?postaa=0 must load the chain with
//   "[pp] edge antialiasing off" (the setting the Options checkbox writes).
// Out: harness-out/edge-aa/: <renderer>-<tier>-<view>-{on,off,zoom}.png, the HUD frames,
// <renderer>-edgeaa.json and <renderer>-edgeaa.html (per view off | on | zoom with the numbers, the
// cost per tier, the HUD check), and once both passes are on record for one engine index.html (the
// WebGL2 | WebGPU pairs of every on and off shot, _webgpuab.mjs).
// FAILS on: a boot line missing or "off" on the default page, "on" under ?postaa=0; the hour, the
// weather, a pose, a shot that is not a rendered scene; per view, a toggle that did not reach the
// frame or did not undo itself, or more hard steps with the pass on than off; the HUD check; on
// the WebGPU pass "[gpu] post: an omwfx pass has no WGSL module" (the chain fell back to a copy:
// the WGSL bake lacks edgeaa) and the _webgpuab.mjs faults. EDGEAA_GATE=1 also fails on the
// provisional look thresholds (edge-aa.mjs EDGE: hard steps down >= 15%, flat pixels changed
// <= 3%) and EDGEAA_COST_GATE=<ms> on a tier whose median p50 rises more than that.
//
// OT3-2069: the high tier runs smaa.omwfx in edgeaa's place; EDGEAA_QUERY='&smaa=0' takes the same views with
// edgeaa (its own run: the files have the same names), which gives the cost of the one against the other.
//
//   MEASURE_ON=1 SCENARIOS="s1068" [EDGEAA_TIERS=high] [HARNESS_RENDERER=both HARNESS_GPU=intel] \
//     ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 bash ci/jenkins/run-harness.sh
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine (snapto:, face:, mwscript:, vdpin:, pp:).
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL } from './_phase.mjs';
import { measuring } from './_measure.mjs';
import { runLine } from './_trib.mjs';
import { awaitSky, envNum, openPass } from './_webgpuab.mjs';
import { forceWeather, pinHour, poseNow, reachPose, setupCamera, standBeforeNpc } from './_fixedpose.mjs';
import { compareImages, decodePng, encodePng } from '../image-diff.mjs';
import { SERVER_RULES, poseCheck } from '../look-ab.mjs';
import { HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';
import { sampleExpr } from '../webgpu-accept-sky.mjs';
import { POST_NO_MODULE_RE, toggleSame } from '../webgpu-accept.mjs';
import { chromeCpuSnapshot, cpuUsage } from '../gpu-memory.mjs';
import { AB_HOUR, AB_WEATHER } from '../renderer-ab.mjs';
import { BOOT_LINE_RE, COST_VIEWS, PASS_LINE_RE, TIERS, backSame, bootState, costSummary, edgeAaPlan, edgeAaSheet, edgeChange, fixedZoomBox, hardSteps, hudCheck, ppToggle, runMinutes,
  shotName, sideBySide, techniqueOf, viewCost, viewVerdict, zoomBox } from '../edge-aa.mjs';
import { enterDoor } from './_journey.mjs';

const list = (k, d) => {
  const v = (process.env[k] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return v.length ? v : d;
};
const SAMPLE_S = envNum('EDGEAA_SAMPLE_S', 8);
const TOGGLE_S = envNum('EDGEAA_TOGGLE_S', 2);
const SKY_S = envNum('EDGEAA_SKY_S', 180);
const SWITCH = process.env.EDGEAA_SWITCH !== '0';
const GATE = process.env.EDGEAA_GATE === '1';
const COST_GATE = envNum('EDGEAA_COST_GATE', null);
const UNCAPPED = process.env.EDGEAA_UNCAPPED !== '0';

let PLAN = null, PLAN_ERROR = null;
try { PLAN = edgeAaPlan({ tiers: list('EDGEAA_TIERS', TIERS), views: list('EDGEAA_VIEWS', []), costViews: list('EDGEAA_COST_VIEWS', COST_VIEWS) }); }
catch (e) { PLAN_ERROR = String(e?.message ?? e); }

export const windowSize = process.env.EDGEAA_WINDOW || '1280,720';
export const managedPeer = true; // the server's peer follows the client from Seyda Neen to Balmora
export const bootTimeoutMs = 420_000;
export const timeoutMs = ((PLAN ? PLAN.runs.reduce((m, r) => m + runMinutes(r, { sampleS: SAMPLE_S, toggleS: TOGGLE_S, skyS: SKY_S }), 0) : 20) + (SWITCH ? 8 : 0) + 10) * 60_000;
export const serverRules = SERVER_RULES; // [time] scale = 0, [rules] restSky = "personal" (OT3-979)

const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(PLAN, `the plan: ${PLAN_ERROR}`);
  const pass = openPass(ctx, { dir: 'edge-aa', title: 's1068 edge anti-aliasing', ticket: 'OT3-1068', sampleS: 1,
    intro: 'OT3-1068: each view with the edge AA pass on and off (toggled live), the same camera on both renderers. The look and the cost per tier are on <renderer>-edgeaa.html.' });
  const { failures, manifest } = pass;
  const OUT = pass.out, R = pass.renderer;
  const chromeArgs = UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [];
  const rows = [];
  const names = [];
  let hud = null, PP = ppToggle('edgeaa');
  ctx.log(`pass ${R} (SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'}); tiers ${PLAN.runs.map((r) => `${r.tier} (${r.views.map((v) => v.key).join(',')})`).join('; ')}; `
    + `${SAMPLE_S} s a window, toggle ${TOGGLE_S} s; switch boot ${SWITCH ? 'on' : 'off'}; budget ${Math.round(timeoutMs / 60_000)} min`);

  /** `ms` of displayed frames and the GPU process's engines over the same window. */
  async function measure(c, msWin) {
    const a = chromeCpuSnapshot(c.chromePid);
    const s = JSON.parse(await c.evalAsync(sampleExpr(msWin)));
    const u = cpuUsage(a, chromeCpuSnapshot(c.chromePid));
    return { raf: s.d, presented: s.presented, engineMs: s.engineMs, gpuBusy: u.error ? null : u.gpuBusy };
  }

  /** pp:off/on:edgeaa: the call queued (ppResult), then TOGGLE_S for the new chain to draw. */
  async function toggle(c, cmd) {
    await c.cmd(cmd);
    const r = JSON.parse(String(await c.eval('window.omw.state.ppResult||"null"')) || 'null');
    if (!r || !r.ok) throw new Error(`${cmd} failed: ${r?.err ?? 'no ppResult (an engine without the pp: hook: a TEST_HOOKS bake)'}`);
    await ctx.sleep(TOGGLE_S * 1000);
  }

  const shotPng = async (c, file) => {
    await c.screenshot(join(OUT, file));
    return decodePng(readFileSync(join(OUT, file)));
  };

  /**
   * The HUD check at the current pose (HUD shown on entry, hidden on return; the pass on on both
   * ends). OT3-1289: two shown/hidden pairs with the pass off, 2 s apart, so the mask holds the
   * static widgets only (hudCheck).
   */
  async function checkHud(c, tier) {
    const f = (k) => `${R}-${tier}-hud-${k}.png`;
    const hudOn = await shotPng(c, f('shown-on'));
    await toggle(c, PP.off);
    const hudOff = await shotPng(c, f('shown-off'));
    await runLine(ctx, c, 'fargoth', 'ToggleMenus');
    await ctx.sleep(1500);
    const bareOff = await shotPng(c, f('hidden-off'));
    await ctx.sleep(2000);
    await runLine(ctx, c, 'fargoth', 'ToggleMenus');
    await ctx.sleep(1500);
    const hudOff2 = await shotPng(c, f('shown-off2'));
    await runLine(ctx, c, 'fargoth', 'ToggleMenus');
    await ctx.sleep(1500);
    const bareOff2 = await shotPng(c, f('hidden-off2'));
    await toggle(c, PP.on);
    const bareOn = await shotPng(c, f('hidden-on'));
    const r = hudCheck({ hudOn, hudOff, bareOn, bareOff, hudOff2, bareOff2 });
    ctx.log(`HUD [${R}]: ${r.maskPx} static HUD pixels, ${r.changedPx} changed with the pass${r.ok ? ': pixel-exact' : ` -- ${r.reason}`}`);
    if (!r.ok) failures.push(`HUD: ${r.reason}`);
    return { ...r, files: ['shown-on', 'shown-off', 'hidden-off', 'shown-off2', 'hidden-off2', 'hidden-on'].map(f) };
  }

  /** What pass.shot judges a view by: night and interiors on the dim rule, water and sky on the sparse one. */
  const judge = (v) => ({ night: v.night, dim: v.dim, sparse: v.sparse });

  async function doView(c, tier, v) {
    const row = { tier, key: v.key, what: v.what, look: v.look };
    const fail = (m) => { failures.push(`${tier} ${v.key}: ${m}`); ctx.log(`  ${tier} ${v.key}: FAIL ${m}`); };
    try {
      const nOn = shotName(tier, v.key, 'on'), nOff = shotName(tier, v.key, 'off');
      const a = await pass.shot(c, nOn, { what: `${v.what} -- edge AA on`, sample: 1, ...judge(v) });
      names.push(nOn);
      row.onFile = a.shot.file;
      const on1 = await measure(c, SAMPLE_S * 1000);
      await toggle(c, PP.off);
      const chk = v.free ? { ok: true } : poseCheck(v, await poseNow(c));
      if (!chk.ok) await reachPose(ctx, c, v, { snap: chk.moved, rec: v.ref });
      const b = await pass.shot(c, nOff, { what: `${v.what} -- edge AA off`, settle: false, sample: 1, ...judge(v) });
      names.push(nOff);
      row.offFile = b.shot.file;
      const off = await measure(c, SAMPLE_S * 1000);
      await toggle(c, PP.on);
      const on2 = await measure(c, SAMPLE_S * 1000);
      const backFile = `${R}-${tier}-${v.key}-back.png`;
      const back = await shotPng(c, backFile);
      row.on = hardSteps(a.img);
      row.off = hardSteps(b.img);
      // OT3-1295: water moves in 20 s, so a view with water or sky is judged by its hard steps, not by SSIM.
      const same = v.sparse ? backSame(row.on, hardSteps(back)) : toggleSame(compareImages(a.img, back));
      if (!same.same) fail(`back on, the picture is not the first one: ${same.reason}`);
      row.change = edgeChange(b.img, a.img, { back }); // OT3-1283: still pixels only
      row.verdict = viewVerdict({ off: row.off, on: row.on, change: row.change });
      for (const m of row.verdict.reasons) fail(m);
      if (GATE) for (const m of row.verdict.gate) fail(`${m} (EDGEAA_GATE)`);
      row.cost = viewCost({ on1, off, on2 });
      const box = v.zoom ? fixedZoomBox(b.img, v.zoom) : zoomBox(b.img, a.img); // OT3-1300: a fixed crop where the view names one
      row.zoom = box;
      row.zoomFile = `${R}-${tier}-${v.key}-zoom.png`;
      writeFileSync(join(OUT, row.zoomFile), encodePng(sideBySide(b.img, a.img, box, 4)));
      ctx.log(`  ${tier} ${v.key} [${R}]: hard steps off ${row.off.steps} on ${row.on.steps} (${row.verdict.drop === null ? '-' : `${Math.round(row.verdict.drop * 100)}% fewer`}); `
        + `changed ${Math.round(row.change.changedShare * 1000) / 10}% (${Math.round(row.change.onEdges * 100)}% on edges), flat changed ${Math.round(row.change.flatShare * 1000) / 10}% of ${row.change.flatPx} still pixels (${row.change.movedFlatPx} moved); `
        + `p50 on ${row.cost.onP50} off ${row.cost.offP50} (${row.cost.dP50} ms), p95 delta ${row.cost.dP95} ms, GPU busy on ${row.cost.gpuBusyOn} off ${row.cost.gpuBusyOff} (~${row.cost.dGpuMs} ms); `
        + `zoom ${box.x},${box.y} -> ${row.zoomFile}${row.verdict.gate.length ? `; gate: ${row.verdict.gate.join('; ')}` : ''}`);
    } catch (e) {
      row.error = errMsg(e);
      fail(row.error);
      await c.cmd(PP.on).catch(() => {}); // never leave the next view with the pass off
    }
    return row;
  }

  async function doRun(run) {
    let c = null;
    try {
      c = await ctx.launchClient(`aa-${run.tier}`, `&tier=${run.tier}${process.env.EDGEAA_QUERY ?? ''}`, { ...BOOT, chromeArgs });
      await c.dismissTour().catch(() => {});
      pass.client(c);
      await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
      const st = bootState(c.logMatches(BOOT_LINE_RE));
      manifest.checks[`boot-${run.tier}`] = st;
      ctx.log(`  ${c.name}: chain load says edge antialiasing ${st ?? 'NOTHING'}`);
      // OT3-2069: the high tier has another pass (smaa) in the same place; the toggle needs its name.
      const technique = techniqueOf(c.logMatches(PASS_LINE_RE));
      PP = ppToggle(technique);
      manifest.checks[`pass-${run.tier}`] = technique;
      ctx.log(`  ${c.name}: the anti-aliasing pass is ${technique}`);
      const query = process.env.EDGEAA_QUERY ?? '', want = run.tier === 'high' && !/[?&]smaa=0\b/.test(query) ? 'smaa' : 'edgeaa';
      if (technique !== want) failures.push(`${run.tier}: the anti-aliasing pass is ${technique}, not ${want}`);
      if (st !== 'on') failures.push(`${run.tier}: the default page's chain load ${st ? 'says off' : 'never said "[pp] edge antialiasing" (an engine without OT3-1068: rebake)'}`);
      await c.eval(HIDE_PAGE_NOTES).catch(() => {});
      const h = await pinHour(ctx, c, AB_HOUR);
      ctx.log(`  hour ${h.h0} -> ${h.hour} (want ${AB_HOUR})${h.problem ? ` WRONG: ${h.problem}` : ''}`);
      if (h.problem) failures.push(`${run.tier}: ${h.problem}`);
      const filed = await forceWeather(ctx, c, PLAN.regions, AB_WEATHER);
      for (const r of PLAN.regions) if (!filed.includes(r)) failures.push(`${run.tier}: Clear not filed in ${r} (ChangeWeather on Fargoth)`);
      ctx.log(`  camera ${await setupCamera(ctx, c)}`);
      let spot = null, hudDone = !run.hudCheck, hour = AB_HOUR;
      for (const v of run.views) {
        try {
          // OT3-1300: the night views rest the clock to their hour once, and Clear is filed again.
          if (v.hour !== hour) {
            const hh = await pinHour(ctx, c, v.hour);
            ctx.log(`  hour ${hh.h0} -> ${hh.hour} (want ${v.hour})${hh.problem ? ` WRONG: ${hh.problem}` : ''}`);
            if (hh.problem) failures.push(`${run.tier} ${v.key}: ${hh.problem}`);
            hour = v.hour;
            await forceWeather(ctx, c, PLAN.regions, AB_WEATHER);
            spot = null; // the sky is waited for again
          }
          if (v.interior) {
            await enterDoor(ctx, c, v.interior);
            await ctx.sleep(2000);
            spot = v.spot;
          } else {
            const first = v.spot !== spot;
            await reachPose(ctx, c, v, { snap: first, rec: v.ref });
            if (first) {
              spot = v.spot;
              const sky = await awaitSky(ctx, c, AB_WEATHER, { timeoutS: SKY_S });
              if (sky.mirror && !sky.arrived) failures.push(`${run.tier} ${v.key}: the sky is not Clear after ${sky.waitedS} s: ${sky.reason}`);
              await reachPose(ctx, c, v, { snap: false, rec: v.ref });
            }
            if (v.npc) { // OT3-1300
              const [p, q] = await standBeforeNpc(ctx, c, v);
              ctx.log(`  ${v.key}: stood before ${v.npc.rec}: ${Math.round(p?.x)},${Math.round(p?.y)} -> ${Math.round(q?.x)},${Math.round(q?.y)}, ${v.npc.distance} u away`);
            }
          }
          if (!hudDone) {
            hudDone = true;
            await pass.pinViewDist(c);
            hud = await checkHud(c, run.tier);
            manifest.checks.hud = hud;
            for (const piece of ['compass', 'party', 'net']) await c.cmd(`hud:${piece}:off`).catch(() => {});
          }
        } catch (e) {
          failures.push(`${run.tier} ${v.key}: pose: ${errMsg(e)}`);
          spot = null;
          continue;
        }
        rows.push(await doView(c, run.tier, v));
      }
      if (!hudDone) failures.push(`${run.tier}: the HUD check never ran (no view reached)`);
      if (pass.mode) {
        const miss = c.logMatches(POST_NO_MODULE_RE);
        if (miss.length) failures.push(`${run.tier}: "[gpu] post: an omwfx pass has no WGSL module": WebGPU drew no post-processing at all (regenerate wgsl/out with edgeaa.omwfx and rebake)`);
      }
      await pass.endClient(c);
    } catch (e) {
      failures.push(`${run.tier}: the run stopped: ${errMsg(e)}`);
    } finally {
      await c?.close?.();
    }
  }

  async function doSwitch() {
    let c = null;
    try {
      c = await ctx.launchClient('aa-switch', `&tier=${PLAN.runs[0].tier}&postaa=0`, { ...BOOT, chromeArgs });
      await c.dismissTour().catch(() => {});
      await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
      const st = bootState(c.logMatches(BOOT_LINE_RE));
      manifest.checks.switch = st;
      ctx.log(`  ?postaa=0: chain load says edge antialiasing ${st ?? 'NOTHING'}`);
      if (st !== 'off') failures.push(`?postaa=0: the chain load ${st ? 'says on' : 'never said "[pp] edge antialiasing"'} (want off)`);
    } catch (e) {
      failures.push(`?postaa=0: ${errMsg(e)}`);
    } finally {
      await c?.close?.();
    }
  }

  try {
    for (const r of PLAN.runs) await doRun(r);
    if (SWITCH) await doSwitch();
  } finally {
    const costs = costSummary(rows);
    for (const k of costs) {
      ctx.log(`cost ${R} ${k.tier}: ${k.views} views, p50 off ${k.offP50} on ${k.onP50} (${k.dP50} ms), p95 delta ${k.dP95} ms, GPU ~${k.dGpuMs} ms`);
      if (COST_GATE !== null && Number.isFinite(k.dP50) && k.dP50 > COST_GATE) failures.push(`${k.tier}: the pass costs ${k.dP50} ms of p50 (EDGEAA_COST_GATE ${COST_GATE})`);
    }
    const record = { renderer: R, engine: manifest.engine, at: manifest.at, ticket: 'OT3-1068', window: windowSize, sampleS: SAMPLE_S, plan: PLAN, rows, costs, hud,
      switch: manifest.checks.switch ?? null, failures };
    writeFileSync(join(OUT, `${R}-edgeaa.json`), JSON.stringify(record, null, 1) + '\n');
    writeFileSync(join(OUT, `${R}-edgeaa.html`), edgeAaSheet({ renderer: R, engine: manifest.engine, at: manifest.at, rows, costs, hud,
      notes: [`window ${windowSize}, ${SAMPLE_S} s windows, frame cap ${UNCAPPED ? 'off' : 'on'}; the other renderer: ${R === 'webgl2' ? 'webgpu' : 'webgl2'}-edgeaa.html`] }));
    for (const other of ['webgl2', 'webgpu']) if (other !== R && existsSync(join(OUT, `${other}-edgeaa.json`))) ctx.log(`the ${other} pass is on record: ${join(OUT, `${other}-edgeaa.html`)}`);
    pass.finish(names);
  }
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT ${R}: ${failures.length ? 'FAIL' : 'PASS'}: ${rows.filter((r) => !r.error && r.verdict?.ok).length}/${rows.length} views clean -> ${join(OUT, `${R}-edgeaa.html`)}`);
  assert.equal(failures.length, 0, failures.slice(0, 20).join('; '));
}

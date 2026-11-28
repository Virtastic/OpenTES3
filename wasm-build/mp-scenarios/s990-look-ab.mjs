// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s990 (OT3-955, OT3-956, OT3-957, OT3-958): THE LOOK A/B OF THE OT3-917 AUDIT'S FOUR GRAPHICS
// CALLS, side by side, for a person to choose from. A measurement, not a gate: it SKIPS unless
// MEASURE_ON=1 (docs/MEASUREMENTS.md), like s989. Retail, the managed sim peer, WebGL2 clients on
// the images as baked (no rebuild: every variant is one of the page's existing QA switches).
//
// The plan is wasm-build/look-ab.mjs (pinned by server/test/lookab.test.ts):
//   OT3-955 composite maps   high: base, ?complevel=1, ?compres=1024, ?vlod=0, all three
//                            views grazing, hill-coast, hill-isles
//   OT3-956 shadows          high: base, ?objshadow=1; mid: base, ?objshadow=1; low: base,
//                            ?shadowdist=768; views ground, street, and ground again 1 s later
//                            standing still (the swim: the pair's ssim, 1 = no swim)
//   OT3-957 water            high: base (sky only), ?refldetail=2, ?refldetail=3; mid: base,
//                            ?refldetail=2; views coast, bay, shore
//   OT3-958 land fog         mid, forced Foggy: base (16384), ?fogend=24576, ?fogend=40960;
//                            views inland, coast, grazing
// Variants that boot alike share one boot (high with no switch is the baseline of three tickets),
// so the default selection is 16 boots, one after the other, one client at a time.
//
// Per boot: the tier and switches on the URL; the settings the page wrote (/settings.cfg) are read
// back and each switch's engine key checked (a switch that did not reach the engine fails the run:
// its pictures would compare nothing). The world clock is frozen ([time] scale = 0) and the
// character rests to MEASURE_LOOK_HOUR (12, noon; rest: = the clock only, personal), and the
// weather is forced in the Bitter Coast and the Ascadian Isles by the MWScript line a quest would
// run (`ChangeWeather "<region>" <n>` on Fargoth, the mwscript: test hook: the character's own sky,
// OT3-278, s628): Clear for 955/956/957 (MEASURE_LOOK_WEATHER=0 leaves the sky as it is), Foggy
// for 958 (MEASURE_LOOK_FOG=ash|blight|blizzard for another thick weather); then
// MEASURE_LOOK_WEATHER_S (90 s: a weather's transition delta is 0.015/s, ~67 s) for the sky to get
// there. Then each view: the spawn views from where the character stands in Seyda Neen, then a
// snap (snapto:, onGround) to the hilltop one cell north-east (look-ab.mjs SPOTS.hill) for the
// hill views; at each, after MEASURE_SPOT_SETTLE_S (4), a screenshot and MEASURE_SAMPLE_S (5) of
// displayed frame times (rAF, Chrome's cap off unless MEASURE_UNCAPPED=0) and the engine's 1 s
// means (window.__frameMs), the cost side of the call; per boot the wasm heap, JS heap and GPU memory.
//
// Out, in wasm-build/harness-out/look-ab/: <ticket>-<variant>-<view>.png (a shared boot's shot is
// hard-linked under every ticket that uses it), <ticket>-<variant>-<view>-diff.png against the
// ticket's baseline variant (wasm-build/image-diff.mjs: ssim, share of pixels perceptually
// different), index.json (per shot: variant, view, file, frame p50/p95, engine p50, ssim/diffShare
// against the baseline, the still pair's ssim; per boot: query, settings, hour, weather, memory)
// and index.html (a contact sheet: per ticket, a row per view and a column per variant).
// PASS: every planned shot taken and a rendered scene, every boot's switches applied, every forced
// weather filed. NOT judged: which picture is better. That is the call the pictures are for.
//
//   MEASURE_ON=1 SCENARIOS="s990" [MEASURE_LOOK_TICKETS=955,958] [MEASURE_LOOK_VARIANTS=high-base,high-all] \
//     ENGINE_TAG=... PEER_TAG=... bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num } from './_measure.mjs';
import { runLine } from './_trib.mjs';
import { snapTo } from './_dayone.mjs';
import { compareImages, decodePng, diffImage, encodePng, sceneStats } from '../image-diff.mjs';
import { gpuProcessMemory } from '../gpu-memory.mjs';
import { frameSummary } from '../renderer-ab.mjs';
import { REGIONS, SPOTS, STILL_SUFFIX, VIEWS, WEATHER, buildPlan, contactSheet, faceTarget, pickSettings, planMinutes, restHoursTo, settingsMismatch } from '../look-ab.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 'look-ab');
const list = (name) => (process.env[name] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const FOG = process.env.MEASURE_LOOK_FOG && process.env.MEASURE_LOOK_FOG in WEATHER ? process.env.MEASURE_LOOK_FOG : null;
const PLAN_OPTS = { tickets: list('MEASURE_LOOK_TICKETS'), variants: list('MEASURE_LOOK_VARIANTS'), weatherOn: process.env.MEASURE_LOOK_WEATHER !== '0', fogWeather: FOG };
const SETTLE_S = num('MEASURE_SETTLE_S', 15);
const SPOT_SETTLE_S = num('MEASURE_SPOT_SETTLE_S', 4);
const SAMPLE_S = num('MEASURE_SAMPLE_S', 5);
const WEATHER_S = num('MEASURE_LOOK_WEATHER_S', 90);
const HILL_S = num('MEASURE_LOOK_HILL_S', 25);
const HOUR = num('MEASURE_LOOK_HOUR', 12);
const UNCAPPED = process.env.MEASURE_UNCAPPED !== '0';
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

let PLAN = null, PLAN_ERROR = null;
try { PLAN = buildPlan(PLAN_OPTS); } catch (e) { PLAN_ERROR = String(e?.message ?? e); }

export const windowSize = process.env.MEASURE_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = (PLAN ? planMinutes(PLAN, { settleS: SETTLE_S, weatherS: WEATHER_S, spotSettleS: SPOT_SETTLE_S, sampleS: SAMPLE_S, hillS: HILL_S }) : 15) * 60_000;
export const serverRules = '\n[time]\nscale = 0\n';

const sampleFrames = (ms) => `new Promise(function(r){var d=[],last=null,end=performance.now()+${ms};`
  + 'function f(t){if(last!==null)d.push(+(t-last).toFixed(3));last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify(d));}'
  + 'requestAnimationFrame(f);})';
const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";
const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);

/** The same file under another name: a hard link (no extra disk), else a copy. */
function alias(from, to) {
  if (from === to) return;
  rmSync(to, { force: true });
  try { linkSync(from, to); } catch { copyFileSync(from, to); }
}

async function forceWeather(ctx, c, weather) {
  const idx = WEATHER[weather];
  const filed = [];
  for (const region of REGIONS) {
    try {
      await runLine(ctx, c, 'fargoth', `ChangeWeather "${region}" ${idx}`);
      const mark = `w:${region.toLowerCase()}=${idx}`;
      await c.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(mark)}) >= 0`, 30_000, `${c.name}: ${mark} filed`);
      filed.push(region);
    } catch (e) {
      ctx.log(`  ${c.name}: ${weather} in ${region} not filed: ${errMsg(e)}`);
    }
  }
  return filed;
}

async function sample(ctx, c) {
  const rafP = c.evalAsync(sampleFrames(SAMPLE_S * 1000));
  const eng = [];
  for (const until = Date.now() + SAMPLE_S * 1000; Date.now() < until;) {
    await ctx.sleep(1000);
    const v = Number(await c.eval('window.__frameMs || 0').catch(() => 0));
    if (v > 0) eng.push(v);
  }
  return { frame: frameSummary(JSON.parse(await rafP)), engine: frameSummary(eng) };
}

async function shootRun(ctx, run, plan) {
  const out = { name: run.name, tier: run.tier, query: run.query, weather: run.weather, uses: run.uses, problems: [], shots: {} };
  const shotsOf = (view) => plan.shots.filter((s) => s.run === run.key && s.view === view);
  let c = null;
  try {
    c = await ctx.launchClient(run.name, run.query, { ...BOOT, chromeArgs: UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [] });
    await c.dismissTour();
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
    await ctx.sleep(SETTLE_S * 1000);
    out.tierLine = (c.logMatches?.(/\[tier\] /)?.slice(-1)[0] ?? '').trim().slice(0, 200);
    out.settings = pickSettings(await c.eval(READ_CFG).catch(() => ''));
    const miss = settingsMismatch(run.params, out.settings);
    for (const m of miss) out.problems.push(`switch not applied: ${m}`);
    ctx.log(`${run.name} ${run.query}: ${out.tierLine}; ${JSON.stringify(out.settings)}${miss.length ? ` MISMATCH ${miss.join('; ')}` : ''}`);
    await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the restore hold lapsed').catch(() => {});

    const hourOf = async () => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"').catch(() => '{}')) || '{}').gameHour);
    const h0 = await hourOf();
    const rest = restHoursTo(h0, HOUR);
    if (rest > 0) {
      await c.cmd(`rest:${rest}`).catch((e) => out.problems.push(`rest:${rest}: ${errMsg(e)}`));
      await ctx.sleep(4000);
    }
    out.hour = await hourOf();
    ctx.log(`  ${run.name}: hour ${h0} -> ${out.hour} (want ${HOUR})`);

    if (run.weather !== null) {
      out.weatherFiled = await forceWeather(ctx, c, run.weather);
      if (!out.weatherFiled.length) out.problems.push(`weather ${run.weather} not filed in any region`);
      else if (!out.weatherFiled.includes(REGIONS[0])) out.problems.push(`weather ${run.weather} not filed in ${REGIONS[0]} (the spawn's region)`);
      await ctx.sleep(WEATHER_S * 1000);
    }

    let pose = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
    assert.ok(pose, `${run.name}: the client has a pose`);
    let spot = 'spawn';
    out.spawn = { x: Math.round(pose.x), y: Math.round(pose.y), z: Math.round(pose.z), region: await c.eval('window.omw.state.region||""') };
    for (const view of run.views) {
      const v = VIEWS[view];
      if (v.spot !== spot) {
        const where = SPOTS[v.spot];
        const region0 = await c.eval('window.omw.state.region||""');
        try {
          await snapTo(ctx, c, where, { within: 800, what: `the ${v.spot}` });
        } catch (e) {
          out.problems.push(`snap to the ${v.spot}: ${errMsg(e)}`);
          for (const s of shotsOf(view)) out.shots[s.file] = { error: `not at the ${v.spot}` };
          continue;
        }
        await ctx.sleep(HILL_S * 1000);
        const region1 = await c.eval('window.omw.state.region||""');
        // Into another region: the engine transitions to that region's (forced) weather.
        if (run.weather !== null && region1 !== region0) await ctx.sleep(WEATHER_S * 1000);
        pose = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
        spot = v.spot;
        out[v.spot] = { x: Math.round(pose.x), y: Math.round(pose.y), z: Math.round(pose.z), region: region1 };
        ctx.log(`  ${run.name}: at the ${v.spot} ${JSON.stringify(out[v.spot])}`);
      }
      const at = faceTarget(v, pose);
      await c.eval(`window.omw.send('face:${at.x},${at.y},${at.z}'); 1`);
      await ctx.sleep(SPOT_SETTLE_S * 1000);
      const uses = shotsOf(view);
      const first = join(OUT, uses[0].file);
      await c.screenshot(first);
      const stats = sceneStats(decodePng(readFileSync(first)));
      let still = null;
      if (run.still.includes(view)) {
        await ctx.sleep(1000);
        still = join(OUT, (uses.find((s) => s.still) ?? uses[0]).file.replace(/\.png$/, `${STILL_SUFFIX}.png`));
        await c.screenshot(still);
      }
      const perf = await sample(ctx, c);
      for (const s of uses) {
        alias(first, join(OUT, s.file));
        if (still && s.still) alias(still, join(OUT, s.still));
        out.shots[s.file] = { view, scene: stats, frame: perf.frame, engine: perf.engine, still: s.still };
      }
      if (!stats.scene) out.problems.push(`${view}: not a rendered scene (${stats.colours} colours, ${Math.round(stats.dominant * 100)}% one colour, lum ${stats.meanLum})`);
      ctx.log(`  ${run.name} ${view}: frame p50 ${perf.frame.p50} p95 ${perf.frame.p95} ms, engine p50 ${perf.engine.p50} ms, ${stats.colours} colours lum ${stats.meanLum} -> ${uses.map((s) => s.file).join(', ')}`);
    }
    const heap = await c.cdp('Runtime.getHeapUsage').catch(() => null);
    const mem = JSON.parse(await c.eval('JSON.stringify(window.__omwMem ? { heapMb: window.__omwMem.heapMb, peakMb: window.__omwMem.peakMb } : null)').catch(() => 'null'));
    out.memory = { jsHeapUsedMb: heap ? Math.round(heap.usedSize / 1048576) : null, wasmHeapMb: mem?.heapMb ?? null, wasmPeakMb: mem?.peakMb ?? null, gpu: gpuProcessMemory(c.chromePid) };
  } catch (e) {
    out.problems.push(`ERROR ${errMsg(e)}`);
    ctx.log(`${run.name}: ERROR ${errMsg(e)}`);
  } finally {
    await c?.close?.();
  }
  return out;
}

function compare(a, b, diffPath) {
  if (!existsSync(a) || !existsSync(b)) return { error: 'a screenshot is missing' };
  try {
    const ia = decodePng(readFileSync(a)), ib = decodePng(readFileSync(b));
    const cmp = compareImages(ia, ib);
    if (diffPath) writeFileSync(diffPath, encodePng(diffImage(ia, cmp)));
    return { ssim: cmp.ssim, diffShare: cmp.diffShare, meanDelta: cmp.meanDelta };
  } catch (e) {
    return { error: errMsg(e) };
  }
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(PLAN, `the plan: ${PLAN_ERROR}`);
  mkdirSync(OUT, { recursive: true });
  ctx.log(`tickets ${PLAN.tickets.join(', ')}: ${PLAN.runs.length} boots, ${PLAN.shots.length} shots, ${PLAN.pairs.length} pairs; window ${windowSize}; `
    + `hour ${HOUR}, weather ${PLAN_OPTS.weatherOn ? 'clear' : 'as is'} / ${FOG ?? 'foggy'} (${WEATHER_S} s); ${SAMPLE_S} s a view, frame cap ${UNCAPPED ? 'off' : 'on'}; budget ${Math.round(timeoutMs / 60_000)} min`);
  const runs = [];
  for (const r of PLAN.runs) runs.push(await shootRun(ctx, r, PLAN));

  const rows = PLAN.shots.map((s) => {
    const r = runs.find((x) => x.name === PLAN.runs.find((p) => p.key === s.run).name);
    const shot = r.shots[s.file];
    const row = { ticket: s.ticket, variant: s.variant, view: s.view, file: s.file, boot: r.name, tier: r.tier, query: r.query, weather: r.weather };
    if (!shot || shot.error) return { ...row, error: shot?.error ?? (r.problems.find((p) => p.startsWith('ERROR')) || 'not shot') };
    Object.assign(row, { frameP50: shot.frame.p50, frameP95: shot.frame.p95, frameP99: shot.frame.p99, engineP50: shot.engine.p50, colours: shot.scene.colours, meanLum: shot.scene.meanLum });
    if (s.still) {
      const st = compare(join(OUT, s.file), join(OUT, s.still), null);
      Object.assign(row, { still: s.still, stillSsim: st.ssim ?? null, stillDiffShare: st.diffShare ?? null });
    }
    return row;
  });
  for (const p of PLAN.pairs) {
    const diff = p.b.replace(/\.png$/, '-diff.png');
    const cmp = compare(join(OUT, p.a), join(OUT, p.b), join(OUT, diff));
    const row = rows.find((x) => x.ticket === p.ticket && x.variant === p.variant && x.view === p.view);
    Object.assign(row, { against: p.base, ssim: cmp.ssim ?? null, diffShare: cmp.diffShare ?? null, diff: cmp.error ? null : diff, diffError: cmp.error });
    ctx.log(`${p.ticket} ${p.view}: ${p.variant} vs ${p.base}: ${cmp.error ?? `ssim ${cmp.ssim}, ${Math.round(cmp.diffShare * 1000) / 10}% differ`}; frame p50 ${row.frameP50} vs ${rows.find((x) => x.ticket === p.ticket && x.variant === p.base && x.view === p.view)?.frameP50} ms`);
  }
  for (const r of rows) if (r.still) ctx.log(`${r.ticket} ${r.variant} ${r.view}: standing still 1 s apart: ssim ${r.stillSsim} (${Math.round((r.stillDiffShare ?? 0) * 1000) / 10}% differ)`);

  const failures = runs.flatMap((r) => r.problems.map((p) => `${r.name} ${r.query}: ${p}`));
  const index = { measure: 'look-ab', tickets: PLAN.tickets, window: windowSize, smokeGl: process.env.SMOKE_GL ?? null, uncapped: UNCAPPED,
    hour: HOUR, weatherS: WEATHER_S, sampleS: SAMPLE_S, views: Object.fromEntries(Object.entries(VIEWS).map(([k, v]) => [k, v.what])),
    boots: runs.map(({ shots, ...r }) => r), shots: rows, pass: failures.length === 0, failures };
  writeFileSync(join(OUT, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  writeFileSync(join(OUT, 'index.html'), contactSheet(PLAN, rows));
  ctx.log(`RESULT: ${failures.length ? 'FAIL' : 'PASS'}: ${rows.filter((r) => !r.error).length}/${rows.length} shots -> ${join(OUT, 'index.json')} (contact sheet index.html)${failures.length ? `: ${failures.slice(0, 8).join('; ')}` : ''}`);
  ctx.log('NOT JUDGED: which picture is better. Read harness-out/look-ab/index.html.');
  assert.equal(failures.length, 0, failures.join('; '));
}

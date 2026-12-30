// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2581 (OT3-2581): WHAT DRAWING COSTS TODAY, AND WITH ?wgen=1 (docs/webgpu-engine/GATE-STEP1.md). A measurement:
// it SKIPS unless MEASURE_ON=1. WebGPU, 1920x1080, one tier a run, one client at a time, every boot the same way:
// noon on a frozen clock, Clear, the view distance at the tier's ceiling, first person, no frame cap, no grass, no rounder outlines (OT3-2501); Balmora (4
// views), Seyda Neen (2), Vivec (2), the Balmora Mages Guild (2). At the first view of a place also one turn on the
// spot, and from the Balmora street a run over the border to the next cell.
//
// A view's line: cull + draw of every engine frame (p50, p95), the engine's frame by phase, the page's frame, the
// GPU by pass, draws and kept draws, the actors' draws by pass, and the longest frame with what it held.
//
// S2581_SIDES says what is booted, in order (default off,on,on,off):
//   off       today's path                      on    ?wgen=1; every frame has to be drawn by the new path
//   more      as on, with S2581_PARTS too: shadow (the still casters of the sun's maps), ground, cut (leaves), lamps (by cell); "off,on,more,more,on,off" says what a part brings
//             (pictures and check have the parts too, when S2581_PARTS is set)
//   pictures  ?wgen=1, actors hidden: old, new, new, old through the live switch, at noon and one view at dusk
//   ceiling   Balmora street, shadows as played: cull + draw with everything; without statics, then without actors, in
//             the main view alone; without statics in the sun's maps too (these three: an engine with
//             omw_debug_hide_mask, OT3-2583); without the world anywhere (ToggleWorld); and with everything again. Then what
//             was drawn is counted on the same page (omw_debug_wgcount)
//   count     ?wgcount=1 (OT3-2583): the frame's draws and triangles by pass, kind and surface. Its ms mean nothing
//   countnew  the same with ?wgen=1 and S2581_PARTS: what the new path drew stands beside it (fresh, freshTriangles). With "count" in the same run
//             ("count,countnew") every view says where the two pages differ in triangles. That is told and is no fault: people walk
// FIRST (OT3-2583 baked): S2581_SIDES=ceiling S2581_STREET=1, one boot, about 7 minutes a tier, low and mid: can step 1 reach the gate at all? The line "S2581 decides" says it.
// THEN TODAY'S BASELINE, an engine without the new path: S2581_SIDES=off,off. "on" is then "off" once more.
//   check     ?wgen=check, the FIRST boot of an engine with the new path: today's path draws everything, and each of its draws of a shape the new path would
//             take is compared with the material it has for it (shader, state, values, maps). Nothing may differ, and enough must have been compared
// S2581_FRAME=1 with S2581_SIDES=pictures: no pictures; the 512 bytes a frame that both paths' shaders read (sun, fog, shadows, matrices) as today's path
//             and the new one send them to the card, from the Balmora street, and every member that differs. check compares materials only, not these.
// S2581_NOPACK=1: without the asset pack (?noassets=1; play/moddata, or data/ on the live site), whose meshes put several textures on one sheet: other
// draws, so its numbers are compared with a run of the same kind only. Every boot says whether the pack was there.
// S2581_DOOR=1: also, after the street, into the Mages Guild for 45 s and out again: the longest frame of the way out, and how soon the new
// path draws the street again (its groups are kept indoors for some minutes). On the first boot of each side the same once more in rain: the sun's
// shadows are then off outside and on in the room, so every door changes the maps that the recordings name, and all of them are made again.
// S2581_STREET=1: Balmora street alone (off, on, count), for the ceiling's question or a trial.
//
// Needs a build with findings 1320 to 1322 (kept draws): e737b718 and fa9f1157 are no baseline. One without 1321 is refused.
// To decide anything, also finding 1422 (5d7a666c6, on its own branch 66acd1393): without it many merged pieces are drawn in full. NOT checked here.
//   MEASURE_ON=1 MEASURE_TIER=low|mid|high S2581_SIDES=... HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 \
//     SCENARIOS=s2581 ... bash ci/jenkins/run-harness.sh          (an idle machine; about 15 minutes a boot, a guess)
//   then, over the files of all runs:  node wasm-build/wgen-bench.mjs <file> <file> ...           (the gate)
// PASS here: every boot measured what it was meant to. Whether the gate is met is said by the line above, over runs.
//
// LIMITS: a desktop GPU: the CPU half only. The run through Balmora may meet somebody; it says whether it crossed.
// NEEDS TEST_HOOKS, retail data, the managed peer. WRITTEN, NOT RUN (2026-12-22): server/test/wgenbench.test.ts checks
// its arithmetic and the names it reads.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { acceptSkip, bootClient, errMsg } from './_abrun.mjs';
import { forceWeather, hourStill, pinHour, pinViewDistance, poseNow, reachPose, settleScene, setupCamera } from './_fixedpose.mjs';
import { enterDoor } from './_journey.mjs';
import { measuring, num, writeResult } from './_measure.mjs';
import { runLine } from './_trib.mjs';
import { gpuProcessMemory } from '../gpu-memory.mjs';
import { decodePng } from '../image-diff.mjs';
import { SERVER_RULES, faceCommand } from '../look-ab.mjs';
import { AB_HOUR, AB_WEATHER, deadClient } from '../renderer-ab.mjs';
import { PLACES, backOnTheStreet, bootFaults, ceilingOf, ceilingVerdict, crossed, noiseOf, pairsOf, pictureVerdict, readSample, recordsSettled, sampleExpr, stepOneShare, countsApart } from '../wgen-bench.mjs';

export const SIDES = ['off', 'on', 'more', 'pictures', 'ceiling', 'count', 'countnew', 'check'];
/** S2581_PARTS: the switches beside ?wgen=1, by name. gen_glue.cpp reads each of them. Not wglamps=all and wglampshadow: they change the picture. */
export const PARTS = { shadow: '&wgenshadow=1', ground: '&wgenground=1', cut: '&wgencut=1', lamps: '&wglamps=cell' };
export function partsOf(env = process.env) {
  const parts = (env.S2581_PARTS || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const p of parts) if (!PARTS[p]) throw new Error(`S2581_PARTS: "${p}" is none of ${Object.keys(PARTS).join(', ')}`);
  return parts;
}
/** The boots of a run and the tier, from the environment. */
export function plan(env = process.env) {
  const tier = env.MEASURE_TIER || 'mid', sides = (env.S2581_SIDES || 'off,on,on,off').split(',').map((s) => s.trim()).filter(Boolean);
  if (!/^(low|mid|high)$/.test(tier)) throw new Error(`MEASURE_TIER=${tier}: low, mid or high`);
  for (const s of sides) if (!SIDES.includes(s)) throw new Error(`S2581_SIDES: "${s}" is none of ${SIDES.join(', ')}`);
  if (sides.includes('more') && !partsOf(env).length) throw new Error('S2581_SIDES has "more": S2581_PARTS has to say more of what');
  const street = env.S2581_STREET === '1';
  return { tier, sides, street, places: street ? [{ ...PLACES[0], views: PLACES[0].views.slice(0, 1) }] : PLACES };
}
export const query = (tier, side) => `&tier=${tier}&perfstats=1&wgperf=0&grass=0&meshround=0${side === 'on' || side === 'more' || side === 'pictures' || side === 'countnew' ? '&wgen=1' : ''}${side === 'count' || side === 'countnew' ? '&wgcount=1' : ''}${side === 'check' ? '&wgen=check' : ''}${side === 'more' || side === 'pictures' || side === 'check' || side === 'countnew' ? partsOf().map((p) => PARTS[p]).join('') : ''}${process.env.S2581_NOPACK === '1' ? '&noassets=1' : ''}`;

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = plan().sides.length * 35 * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1920,1080';

const SAMPLE_S = num('MEASURE_SAMPLE_S', 10), WEATHER_S = num('MEASURE_AB_WEATHER_S', 90), TURN_STEPS = 24, DUSK = 19;
const STREET = PLACES[0], REF = STREET.ref;
/** What the ceiling boot hides: row, MWRender::VisMask bits, 1 = in the sun's maps too. */
const HIDDEN = [['no statics', 1 << 11, 0], ['no actors', (1 << 3) | (1 << 4), 0], ['no statics or their shadows', 1 << 11, 1]];
const json = async (c, what) => JSON.parse(String(await c.eval(`JSON.stringify(${what}||null)`).catch(() => 'null')) || 'null');
const wgen = (c) => json(c, 'globalThis.__omwWgen');

const RAIN = 4; // ChangeWeather's number
/** What is drawn, not what was asked for: this weather (Clear), and no other on its way. */
export const skyIsClear = (mirror, weather = AB_WEATHER) => { try { const w = JSON.parse(mirror); return w.current === weather && (w.next ?? -1) < 0; } catch { return false; } };
async function clearSky(ctx, c, capS = 60, weather = AB_WEATHER) {
  let sky = '';
  for (const until = Date.now() + capS * 1000; Date.now() < until; await ctx.sleep(1000)) {
    sky = String(await c.eval('window.omw.state.skyWeather||""').catch(() => ''));
    if (skyIsClear(sky, weather)) return;
  }
  throw new Error(`the sky did not ${weather === AB_WEATHER ? 'clear' : `turn to ${weather}`} in ${capS} s: ${sky || 'no mirror'}`);
}

/** Waits until the engine stopped recording its still draws again (at least 20 s, at most 60). */
async function recordsStill(ctx, c, name) {
  const t0 = Date.now(), windows = [];
  let seen = null, ok = false;
  while (Date.now() - t0 < 60_000) {
    const p = await json(c, 'globalThis.__omwWgpuPerf');
    if (p && p.frame !== seen) { if (seen !== null) windows.push(p.keepRecords); seen = p.frame; } // the first one began before
    if (Date.now() - t0 >= 20_000 && (ok = recordsSettled(windows))) break;
    await ctx.sleep(500);
  }
  if (!ok) ctx.log(`${name}: draws are still being recorded again after 60 s: ${windows.join(', ')} a frame`);
  return { recordsSettled: ok, recordWindows: windows };
}

async function sample(ctx, c, side, name, { during, seconds = SAMPLE_S } = {}) {
  const actors0 = await json(c, 'globalThis.__omwActorDraws');
  const got = c.evalAsync(sampleExpr(seconds * 1000));
  got.catch(() => {}); // awaited below; `during` may throw first
  if (during) await during();
  const v = { name, ...readSample(JSON.parse(await got)) };
  const [perf, actors, w] = [await json(c, 'globalThis.__omwWgpuPerf'), await json(c, 'globalThis.__omwActorDraws'), await wgen(c)];
  // Who drew, not who was asked for: a page can reload into WebGL2 in the middle (?grass=1 did, OT3-2494).
  v.renderer = await json(c, 'window.__omwRenderer');
  v.dead = v.renderer?.chosen !== 'webgpu' || !(v.presented > 0)
    ? `drawn by ${v.renderer?.chosen ?? 'nobody knows what'} (${v.renderer?.reason ?? 'no reason given'}), ${v.presented} WebGPU frames` : deadClient({ frame: v.frame, presented: v.presented });
  v.gpuMs = perf?.gpuMs ?? null;
  v.gpu = perf ? { shadow: perf.gpuShadow, before: perf.gpuBefore, scene: perf.gpuScene, post: perf.gpuPost, canvas: perf.gpuCanvas } : null;
  v.draws = perf?.draws ?? null; v.kept = perf?.keptDraws ?? null; v.leaves = perf?.leaves ?? null; v.unkept = perf?.unkept ?? null; v.keepRecords = perf?.keepRecords ?? null;
  const frames = actors && actors0 ? actors.frame - actors0.frame : 0;
  v.actorDraws = frames > 0 ? Object.fromEntries(['main', 'shadow', 'other', 'actors'].map((k) => [k, Math.round((actors[k] - actors0[k]) / frames)])) : null;
  if (w) v.wgen = w;
  const L = v.longest;
  ctx.log(`S2581 ${side} ${name.replace(/ /g, '_')} cullDraw=${v.judged.p50}/${v.judged.p95} cull=${v.cull.p50} draw=${v.draw.p50} new=${v.extra.p50} engine=${v.engine} `
    + `phases=${Object.entries(v.phases).filter(([, x]) => x >= 0.05).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${k}:${x}`).join(',')} frame=${v.frame.p50}/${v.frame.p95} frames=${v.frame.frames} rafs=${v.rafs} `
    + `gpu=${v.gpuMs}${v.gpu ? `(${Object.entries(v.gpu).map(([k, x]) => `${k}:${x}`).join(',')})` : ''} draws=${Math.round(v.draws ?? 0)} kept=${Math.round(v.kept ?? 0)}/${Math.round(v.leaves ?? 0)} `
    + `records=${v.keepRecords} newDraws=${v.newDraws} actors=${v.actorDraws ? `${v.actorDraws.main}/${v.actorDraws.shadow}/${v.actorDraws.other}` : null} longest=${L ? `${L.ms}@${L.at}(cull ${L.cull}, draw ${L.draw}, new ${L.extra})` : null}`);
  ctx.log(`S2581 ${side} ${name.replace(/ /g, '_')} not kept a frame: ${v.unkept || 'none'}`);
  if (v.dead) ctx.log(`${side} ${name}: ENGINE NOT DRAWING ${v.dead}`);
  return v;
}

/** The same world on every boot, and the character at the first view. */
async function sameStart(ctx, c, hour, side) {
  await reachPose(ctx, c, STREET.views[0], { rec: REF });
  const clock = await pinHour(ctx, c, hour);
  assert.ok(!clock.problem, clock.problem);
  const regions = [...new Set(plan().places.flatMap((p) => p.regions))];
  const filed = await forceWeather(ctx, c, regions, AB_WEATHER, REF);
  assert.equal(filed.length, regions.length, `Clear is filed in ${filed.join(', ')} only`);
  await setupCamera(ctx, c, REF);
  const pin = await pinViewDistance(ctx, c, { to: 'max' });
  assert.ok(pin.ok, pin.problem);
  if (side === 'ceiling') await clearSky(ctx, c, 180); // seen to take 67 to 122 s; its rows are compared with each other only
  else await ctx.sleep(WEATHER_S * 1000);
  return { clock, viewDist: pin.pinned.vd };
}

/** Once round on the spot, on both sides: the new path draws a group only after the old one has drawn it once. */
async function lookRound(ctx, c, v) {
  const at = await poseNow(c);
  for (let i = 1; i <= 12; i++) { await c.cmd(faceCommand(at, v.yaw + i * 30, 3)); await ctx.sleep(400); }
}
/** Until the new path draws as many groups three times in a row, a second apart (at most 30 s). Nothing to wait for without it. */
async function groupsStill(ctx, c, name) {
  const seen = [];
  for (let i = 0; i < 30; i++) {
    const w = await wgen(c);
    if (!w?.on) return;
    seen.push(w.draws);
    if (seen.length >= 3 && seen.slice(-3).every((x) => x > 0 && x === seen.at(-1))) return;
    await ctx.sleep(1000);
  }
  ctx.log(`${name}: the new path's draws still change after 30 s: ${seen.slice(-6).join(', ')}`);
}

/** Puts the character at every view in turn and calls `at(view, name, first view of its place?, place)`. A view that fails is a row. */
async function tour(ctx, c, rows, places, at) {
  for (const place of places) {
    let views = place.views, inside = false;
    if (place.interior) {
      await enterDoor(ctx, c, place.interior);
      await ctx.sleep(2000);
      const p = await poseNow(c);
      views = views.map((v) => ({ ...v, x: p.x, y: p.y, z: p.z }));
      inside = true;
    }
    for (const [i, v] of views.entries()) {
      const name = `${place.scene}/${v.name}`, firstAtSpot = i === 0 || views[i - 1].spot !== v.spot;
      try {
        await reachPose(ctx, c, v, { snap: firstAtSpot && !inside, rec: place.ref });
        if (firstAtSpot) { await lookRound(ctx, c, v); await reachPose(ctx, c, v, { snap: false, rec: place.ref }); }
        const s = await settleScene(ctx, c, { minS: firstAtSpot ? 15 : 6, quietS: 4, capS: 60 });
        if (!s.verdict.settled) ctx.log(`${name}: still loading after 60 s (${s.verdict.reason})`);
        if (i === 0 && !inside) await clearSky(ctx, c);
        await groupsStill(ctx, c, name);
        const still = await recordsStill(ctx, c, name), n0 = rows.length;
        await at(v, name, i === 0, place);
        if (rows[n0]) Object.assign(rows[n0], still);
      } catch (e) {
        rows.push({ name, error: errMsg(e) });
        ctx.log(`${name}: ERROR ${errMsg(e)}`);
      }
    }
  }
}

/** Out of a house onto the street, as a player does it. The sample begins indoors, so the way out is in it whole. */
async function outOfTheHouse(ctx, c, side, views, weather = AB_WEATHER) {
  const place = PLACES.find((p) => p.interior).interior, rain = weather === RAIN, name = `${STREET.scene}, out of a house${rain ? ' in rain' : ''}`;
  try {
    if (rain) {
      assert.equal((await forceWeather(ctx, c, STREET.regions, weather, REF)).length, STREET.regions.length, 'rain is not filed');
      await clearSky(ctx, c, 180, weather);
    }
    await enterDoor(ctx, c, place);
    await ctx.sleep(45_000);
    const before = await wgen(c);
    // [ms since the door, groups drawn, claimed, skipped frames, missing, recording ms], each time it differs, from when the page knows that it is outside
    await c.eval(`(function(){var t0=0,out=false,o=globalThis.__s2581Door=[],last='';globalThis.__s2581Go=function(){t0=performance.now();};
      globalThis.__s2581Timer=setInterval(function(){var w=globalThis.__omwWgen;if(!w||!t0||!(out=out||String(window.omw.state.cell||'')===${JSON.stringify(place.outsideCell)}))return;var r=[w.on?+w.groups||0:0,+w.claimed||0,+w.skipped||0,+w.missing||0,+w.encodeMs||0],k=r.slice(0,4).join();if(k===last)return;last=k;o.push([Math.round(performance.now()-t0)].concat(r));},30);})();1`);
    const row = await sample(ctx, c, side, name, { seconds: 25, during: async () => {
      await ctx.sleep(1000);
      await c.eval('globalThis.__s2581Go();1');
      await c.cmd('door:enter');
      await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(place.outsideCell)}`, 20_000, 'the street');
    } });
    const steps = await json(c, 'globalThis.__s2581Door');
    await c.eval('clearInterval(globalThis.__s2581Timer);1');
    row.door = { before: before ? { known: before.known, claimed: before.claimed } : null, ...backOnTheStreet(steps ?? []) };
    row.walkedOut = true;
    views.push(row);
    ctx.log(`S2581 door${rain ? ' rain' : ''} ${side} sunMapsGpu=${row.gpu?.shadow ?? null} longest=${row.longest ? `${row.longest.ms}@${row.longest.at}(cull ${row.longest.cull}, draw ${row.longest.draw}, new ${row.longest.extra})` : null} ${JSON.stringify(row.door)}`);
  } catch (e) {
    views.push({ name, error: errMsg(e) });
    ctx.log(`${name}: ERROR ${errMsg(e)}`);
  }
}

async function measure(ctx, c, boot) {
  const { side, views } = boot;
  await tour(ctx, c, views, plan().places, async (v, name, first, place) => {
    views.push(await sample(ctx, c, side, name));
    if (first) {
      const at = await poseNow(c);
      views.push(await sample(ctx, c, side, `${name}, turning`, { during: async () => {
        for (let i = 1; i <= TURN_STEPS; i++) { await c.cmd(faceCommand(at, v.yaw + (i * 360) / TURN_STEPS, 3)); await ctx.sleep((SAMPLE_S * 1000) / TURN_STEPS); }
      } }));
    }
    if (first && place.walk) {
      await reachPose(ctx, c, v, { rec: place.ref });
      const from = await poseNow(c);
      const row = await sample(ctx, c, side, `${name}, running`, { during: () => c.cmd(`walk:0,1,${SAMPLE_S * 1000}:run`) });
      const to = await poseNow(c);
      views.push({ ...row, walk: { crossed: crossed(place.walk.border, from, to), from: { x: from?.x, y: from?.y }, to: { x: to?.x, y: to?.y } } });
      ctx.log(`${side} ${name}, running: ${crossed(place.walk.border, from, to) ? 'crossed the border' : 'DID NOT CROSS the border: no crossing was measured'}, ${JSON.stringify(views.at(-1).walk)}`);
    }
  });
  if (process.env.S2581_DOOR === '1') {
    await outOfTheHouse(ctx, c, side, views);
    if (boot.firstOfSide) await outOfTheHouse(ctx, c, side, views, RAIN); // last: the next boot asks for Clear again
  }
}

/** Hides kinds in today's path. Never with ?wgen=1: the new path does not know the hidden kinds and goes on drawing the statics it took over. */
async function hideKinds(c, mask, everywhere) {
  assert.ok(!(await c.eval("/[?&]wgen=1(&|#|$)/.test(location.search)")), 'omw_debug_hide_mask on a page with ?wgen=1: the new path would still draw what is hidden');
  await c.eval(`Module._omw_debug_hide_mask(${mask},${everywhere})`);
}

async function ceiling(ctx, c, boot) {
  const v = STREET.views[0], hook = String(await c.eval('typeof Module._omw_debug_hide_mask')) === 'function';
  await reachPose(ctx, c, v, { rec: REF });
  await settleScene(ctx, c, { minS: 15, quietS: 4, capS: 60 });
  const row = async (what) => { // hiding and showing makes the engine record its draws again
    const name = `Balmora/street, ${what}`, still = await recordsStill(ctx, c, name);
    boot.views.push({ ...await sample(ctx, c, 'ceiling', name), ...still });
  };
  await row('everything');
  if (hook) {
    for (const [what, mask, everywhere] of plan().street ? HIDDEN.filter(([w]) => w !== 'no actors') : HIDDEN) {
      await hideKinds(c, mask, everywhere); await row(what);
      await hideKinds(c, 0, 0);
    }
  } else ctx.log('ceiling: this engine cannot hide a kind in the main view alone (omw_debug_hide_mask, OT3-2583): only the world, with its shadows');
  if (!hook || !plan().street) {
    await runLine(ctx, c, REF, 'ToggleWorld'); await row('no world');
    await runLine(ctx, c, REF, 'ToggleWorld');
  }
  await row('everything again');
  boot.ceiling = ceilingOf(boot.views);
  ctx.log(`S2581 ceiling ${JSON.stringify(boot.ceiling)}: ms of cull + draw saved, of ${boot.ceiling.all}. Step 1 can save at most the solid part of "no statics"`);
  assert.ok(!boot.ceiling.fault, boot.ceiling.fault);
  if (String(await c.eval('typeof Module._omw_debug_wgcount')) !== 'function') { ctx.log('ceiling: this engine cannot begin to count on a running page (omw_debug_wgcount): the solid share needs a boot "count"'); return; }
  await c.eval('Module._omw_debug_wgcount(1)');
  try { boot.counted = await counted(c); } finally { await c.eval('Module._omw_debug_wgcount(0)'); }
  sayCount(ctx, `${STREET.scene}/${v.name}`, boot.counted);
}

async function count(ctx, c, boot) {
  await tour(ctx, c, boot.views, plan().places, async (v, name) => {
    const n = await counted(c);
    const draws = (await json(c, 'globalThis.__omwWgpuPerf'))?.draws ?? null, today = boot.side !== 'countnew';
    sayCount(ctx, name, n, draws, today);
    boot.views.push({ name, count: n, ...(today ? { stepOne: stepOneShare(n) } : {}), draws });
  });
}

/** ?wgen=check at every view. The page's counters go on from view to view. */
async function check(ctx, c, boot) {
  let before = { compared: 0, differ: 0 };
  await tour(ctx, c, boot.views, plan().places, async (v, name) => {
    await ctx.sleep(3000);
    const w = await wgen(c), row = { name, shapes: w?.shapes ?? 0, compared: (w?.compared ?? 0) - before.compared, differ: (w?.differ ?? 0) - before.differ, reused: w?.reused ?? null };
    before = { compared: w?.compared ?? 0, differ: w?.differ ?? 0 };
    if (!(row.compared >= 1000)) row.error = `only ${row.compared} draws compared, of ${row.shapes} shapes (${w?.why ?? 'no __omwWgen'})`;
    else if (row.differ > 0) row.error = `${row.differ} of ${row.compared} draws differ`;
    boot.views.push(row);
    ctx.log(`S2581 check ${name.replace(/ /g, '_')} shapes=${row.shapes} compared=${row.compared} differ=${row.differ} reused=${row.reused}`); // reused: draws of a shape at the address of one that is gone; asked of nobody
  });
  for (const l of c.logMatches(/\[gpu\] wgen/).slice(0, 120)) ctx.log(`S2581 check says ${String(l).slice(0, 400)}`);
}

/** A whole window of the counter. */
async function counted(c) {
  await c.eval('globalThis.__omwWgCount = null; 1');
  const got = await c.waitFor('!!globalThis.__omwWgCount', 20_000, 'a window of the counter').then(() => true, () => false);
  assert.ok(got, 'this engine does not count (OT3-2583)');
  await c.eval('globalThis.__omwWgCount = null; 1'); // the first one held the way here
  await c.waitFor('!!globalThis.__omwWgCount', 20_000, 'a whole window');
  return json(c, 'globalThis.__omwWgCount');
}
/** `today`: today's path drew everything. With ?wgen=1 the leaves are only what it has left, and a share of those is not step 1's: no such line. */
export function sayCount(ctx, name, n, draws = null, today = true) {
  const s = today ? stepOneShare(n) : null;
  if (s) ctx.log(`S2581 step1 ${name.replace(/ /g, '_')} of ${s.total} leaves (${Math.round(draws ?? 0)} draws on the perf line): ${s.passes.map((p) => `${p.pass}${p.width ? `[${p.width}u]` : ''} ${p.paged} paged + ${p.live} live solid of ${p.all}, ${p.full} still ones in full`).join(', ')}; main view ${(100 * s.main).toFixed(1)}%, sun's maps ${(100 * s.shadows).toFixed(1)}%`);
  for (const r of n.rows) ctx.log(`S2581 count ${name.replace(/ /g, '_')} ${r.pass} ${r.kind} ${r.surface} leaves=${r.leaves} kept=${r.kept} triangles=${r.triangles} untold=${r.untold}${r.fresh ? ` fresh=${r.fresh} freshTriangles=${r.freshTriangles}` : ''}`);
}

/** Listens to what the page sends to the card. The new path's buffers have names (gen_frame_gpu.cpp); today's block is known by the same view matrix in it. */
const LISTEN = `(() => {
  const P = globalThis.__genFrame = { a: null, b: null, old: null, groups: null, writes: 0, seen: 0 }, q = GPUQueue.prototype, was = q.writeBuffer;
  q.writeBuffer = function (buf, at, data, from, size) {
    try {
      const el = ArrayBuffer.isView(data) ? data.BYTES_PER_ELEMENT || 1 : 1, base = ArrayBuffer.isView(data) ? data.byteOffset : 0, raw = ArrayBuffer.isView(data) ? data.buffer : data;
      const start = base + (from || 0) * el, n = size === undefined ? data.byteLength - (from || 0) * el : size * el;
      const floats = (o, k) => Array.from(new Float32Array(new Uint8Array(raw, start + o, k * 4).slice().buffer));
      P.writes++;
      if (buf.label === 'gen frame') P.a = floats(0, 128);
      else if (buf.label === 'gen frame 2') P.b = floats(0, n / 4);
      else if (buf.label === 'gen groups') P.groups = { at, first: floats(0, Math.min(84, n / 4)) };
      else if (P.a && n >= 512) for (let o = 0; o + 512 <= n; o += 256) {
        const v = floats(o + 64, 16);
        if (v.some((x) => x) && v.every((x, i) => x === P.a[16 + i])) { P.old = floats(o, 128); P.oldIn = buf.label; P.seen++; }
      }
    } catch (e) { P.error = String(e); }
    return was.apply(this, arguments);
  };
  return 1;
})()`;
async function frameBlocks(ctx, c) {
  const names = [...readFileSync('wasm-build/webgpu/gen/gen_frame.hpp', 'utf8').matchAll(/\{ "(\w+)", (\d+), (\d+) \},/g)].map((m) => [m[1], +m[2], +m[3]]);
  assert.equal(names.reduce((n, m) => n + m[2], 0), 128, 'the members of the frame block');
  await reachPose(ctx, c, STREET.views[0], { rec: REF });
  await c.eval(LISTEN);
  await ctx.sleep(3000);
  const p = await json(c, 'globalThis.__genFrame');
  ctx.log(`S2581 frame: ${p.writes} writes, today's block found ${p.seen} times (in "${p.oldIn ?? 'nothing'}")${p.error ? `, ${p.error}` : ''}`);
  assert.ok(p.a, 'the new path sent no frame block');
  for (const [name, at, n] of names) {
    const now = p.a.slice(at, at + n), old = p.old?.slice(at, at + n), same = old && old.every((x, i) => x === now[i]);
    ctx.log(`S2581 frame ${same ? 'same     ' : old ? 'DIFFERENT' : 'new only '} ${name}: new ${now.map((x) => +x.toPrecision(5)).join(' ')}${old && !same ? ` | today ${old.map((x) => +x.toPrecision(5)).join(' ')}` : ''}`);
  }
  ctx.log(`S2581 frame second block (haze 4, pbrState 4, sky 4, horizon 4, ground 3.., viewmodelDepth, webDayCap, sunDirectness): ${p.b?.map((x) => +x.toPrecision(5)).join(' ')}`);
  ctx.log(`S2581 frame groups (28 floats each: matrix 16, normal 12): ${JSON.stringify(p.groups && { at: p.groups.at, first: p.groups.first.map((x) => +x.toPrecision(4)) })}`);
}

async function pictures(ctx, c, boot, tier) {
  if (process.env.S2581_FRAME === '1') return frameBlocks(ctx, c);
  const dir = join(process.env.MEASURE_OUT ?? 'wasm-build/harness-out', `wgen-pictures-${tier}`);
  mkdirSync(dir, { recursive: true });
  const shoot = async (v, name) => {
    await c.eval('Module._omw_debug_hide_actors(1)');
    const shots = [];
    try {
      for (const [k, fresh] of [['old1', false], ['new1', true], ['new2', true], ['old2', false]]) {
        await c.eval(`globalThis.__omwWgenShow = ${fresh}; 1`);
        await ctx.sleep(600);
        const w = await wgen(c);
        assert.equal(!!w?.on && w.draws > 0, fresh, `${k}: ${fresh ? 'the new path did not draw' : 'the live switch did not go back to the old path'} (${w?.why ?? 'no reason given'})`);
        const file = join(dir, `${name.replace(/[ /]/g, '-')}-${k}.png`);
        await c.screenshot(file);
        shots.push(decodePng(readFileSync(file)));
      }
    } finally {
      await c.eval('globalThis.__omwWgenShow = true; Module._omw_debug_hide_actors(0)');
    }
    const p = { name, ...pictureVerdict(shots) };
    boot.pictures.push(p);
    ctx.log(`S2581 picture ${name}: ${p.pass ? 'SAME' : `DIFFERENT: ${p.why}`}; ${(100 * p.masked).toFixed(1)}% moves, ${(100 * p.equal).toFixed(3)}% equal${p.patches.length ? `, patches ${JSON.stringify(p.patches.slice(0, 5))}` : ''}`);
  };
  await tour(ctx, c, boot.views, PLACES.filter((p) => !p.interior), shoot);
  await reachPose(ctx, c, STREET.views[0], { rec: REF });
  const clock = await pinHour(ctx, c, DUSK);
  assert.ok(!clock.problem, clock.problem);
  await tour(ctx, c, boot.views, [STREET], (v, name) => shoot(v, `${name} at dusk`));
  await tour(ctx, c, boot.views, PLACES.filter((p) => p.interior), shoot);
}

async function bootOnce(ctx, tier, side, n) {
  const boot = { side, parts: side === 'more' || side === 'countnew' ? partsOf() : [], views: [], pictures: [], firstOfSide: plan().sides.indexOf(side) === n };
  let c = null;
  try {
    c = await bootClient(ctx, 'webgpu', `wgen-${n}-${side}`, query(tier, side), { startCell: 'Balmora', chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
    boot.tier = await json(c, 'window.__omwTier');
    assert.equal(boot.tier?.tier, tier, 'the page runs the tier asked for');
    boot.pack = await json(c, "(FS.analyzePath('/mods/openmw-web-assets.bsa').exists?'yes':'no')");
    ctx.log(`S2581 ${side} asset pack: ${boot.pack ?? 'nobody can say'}`);
    if (process.env.S2581_NOPACK === '1') assert.equal(boot.pack, 'no', 'S2581_NOPACK=1, and the pack is there or nobody can say');
    const start = await sameStart(ctx, c, AB_HOUR, side);
    boot.viewDist = start.viewDist;
    const perf = await json(c, 'globalThis.__omwWgpuPerf');
    assert.ok(perf?.keptHeld !== undefined, 'an engine without finding 1321 (no keptHeld on the perf line) is no baseline');
    const w = await wgen(c);
    boot.new = w; boot.why = w?.why ?? null;
    ctx.log(`${side}: ${JSON.stringify(boot.tier)}, view distance ${boot.viewDist}, the new path: ${w ? JSON.stringify(w) : 'not in this engine'}`);
    if (side === 'ceiling') await ceiling(ctx, c, boot);
    else if (side === 'count' || side === 'countnew') await count(ctx, c, boot);
    else if (side === 'check') await check(ctx, c, boot);
    else if (side === 'pictures') { if (w) await pictures(ctx, c, boot, tier); else boot.error = 'no new path in this engine: nothing to compare'; }
    else await measure(ctx, c, boot);
    const late = side === 'pictures' ? null : await hourStill(c, start.clock, AB_HOUR);
    if (late) boot.error = late;
    boot.renderer = await json(c, 'window.__omwRenderer');
    assert.equal(boot.renderer?.chosen, 'webgpu', `the page ended on ${boot.renderer?.chosen} (${boot.renderer?.reason})`);
    boot.memory = { page: await json(c, '(window.__omwMem&&window.__omwMem.report?(window.__omwMem.sample(),window.__omwMem.report()):null)'),
      gpuMb: await json(c, '(typeof omwGpuMem==="object"&&omwGpuMem.on?{textures:Math.round(omwGpuMem.tex/1048576),buffers:Math.round(omwGpuMem.buf/1048576)}:null)'), process: gpuProcessMemory(c.chromePid) };
    ctx.log(`S2581 ${side} memory used=${boot.memory.page?.usedMb} heap=${boot.memory.page?.heapMb} js=${boot.memory.page?.jsMb} gpu=${JSON.stringify(boot.memory.gpuMb)}`);
  } catch (e) {
    boot.error = errMsg(e);
    ctx.log(`${side}: ERROR ${boot.error}`);
  } finally { await c?.close?.(); }
  return boot;
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  const skip = acceptSkip(ctx);
  if (skip) { ctx.log(`SKIP: ${skip}`); return; }
  const { tier, sides, places } = plan(), boots = [];
  ctx.log(`tier ${tier}, boots ${sides.join(', ')}, places ${places.map((p) => `${p.scene} (${p.views.map((v) => v.name).join(', ')})`).join('; ')}`);
  for (const [n, side] of sides.entries()) boots.push(await bootOnce(ctx, tier, side, n));
  const isNew = (b) => b.side === 'on' || b.side === 'more';
  const hasNew = boots.some((b) => isNew(b) && b.new);
  const run = { measure: 'wgen-baseline', ticket: 'OT3-2581', tier, sides, parts: partsOf(), hasNew, boots, pictures: boots.flatMap((b) => b.pictures) };
  for (const v of boots.find((b) => b.side === 'countnew')?.views ?? []) {
    const old = boots.find((b) => b.side === 'count')?.views.find((o) => o.name === v.name);
    if (!old?.count || !v.count) continue;
    v.against = countsApart(old.count, v.count);
    ctx.log(`S2581 count ${v.name.replace(/ /g, '_')} today against ?wgen=1: ${v.against.old} and ${v.against.now} triangles, ${v.against.fresh} of them by the new path; ${v.against.apart.map((d) => `${d.row} ${d.old} -> ${d.now}`).join(', ') || 'every row the same'}`);
    if (!(v.against.fresh > 0)) v.error = 'the new path drew nothing that was counted';
  }
  run.faults = boots.flatMap((b) => (b.side === 'off' || isNew(b) ? bootFaults(b, hasNew) : [...(b.error ? [`${b.side}: ${b.error}`] : []), ...b.views.filter((v) => v.error).map((v) => `${b.side} ${v.name}: ${v.error}`)]));
  const top = boots.find((b) => b.ceiling), n = top?.counted ?? boots.find((b) => b.side === 'count')?.views.find((v) => v.name === `${STREET.scene}/${STREET.views[0].name}`)?.count;
  if (top && n) { run.decides = ceilingVerdict(top.ceiling, n); ctx.log(`S2581 decides ${tier}: ${run.decides.say}`); }
  const file = writeResult(`measure-wgen-${tier}-${Date.now()}`, run);
  const noise = noiseOf(run);
  if (Number.isFinite(noise)) ctx.log(`off against off at Balmora/street: ${(100 * noise).toFixed(1)}% apart (a run counts up to 5%)`);
  for (const [i, p] of ['on', 'more'].flatMap((side) => [...pairsOf(run, side).entries()])) {
    for (const a of p.off.views) {
      const b = p.on.views.find((v) => v.name === a.name);
      if (a.judged?.p50 && b?.judged?.p50) ctx.log(`S2581 pair ${i + 1}${p.on.side === 'more' ? ` with ${p.on.parts.join(' and ')}` : ''} ${a.name}: cull + draw ${a.judged.p50} -> ${b.judged.p50} ms, frame ${a.frame.p50} -> ${b.frame.p50}${hasNew ? '' : ' (both today\'s path)'}`);
    }
  }
  ctx.log(`RESULT: ${run.faults.length ? 'FAIL' : 'PASS'}: ${boots.length} boots measured on ${tier}${hasNew ? '' : ', an engine without the new path'} -> ${file}${run.faults.length ? `: ${run.faults.join('; ')}` : ''}`);
  assert.ok(!run.faults.length, run.faults.join('; '));
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1000 (OT3-249, WG7 acceptance): THE SKY AND THE WEATHER, WebGPU against WebGL2. Run once per
// renderer pass (HARNESS_RENDERER=both on one OMW_WEBGPU=1 engine), s992's way: the same states
// from the same absolute cameras on both, side by side on a contact sheet.
//
// The plan (wasm-build/webgpu-accept-sky.mjs SKY_*, pinned by server/test/webgpu-accept-sky.test.ts):
//   One retail client at the Seyda Neen start, booted with ?shaderlog=1, the world clock frozen
//   ([time] scale = 0, look-ab.mjs SERVER_RULES: a rest is kept whole), first person with the
//   vanity orbit off (_fixedpose.mjs setupCamera). Per state, in order (the clock only moves on):
//     dawn     hour 6, Clear          east-up, street (dim)
//     noon     hour 12, Clear         east-up, street
//     night    hour 23, Clear         east-up, street (both moons; a darker frame is allowed)
//     rain     hour 12, Rain          street-turning (S1000_TRANSITION_S after the weather is
//                                     forced: the transition), then street, east-up (dim)
//     thunder  hour 12, Thunderstorm  street; then S1000_FLASH_SHOTS quick half-size frames of
//                                     east-up, their mean luminance logged (lightning, reported)
//     ash      hour 12, Ash storm     street-turning, street, east-up (dim)
//   The weather is the character's own sky, forced the way a quest does (ChangeWeather on
//   Fargoth through mwscript:, in the Bitter Coast and the Ascadian Isles), then WAITED FOR
//   (OT3-249): the page mirror skyWeather (world.lua) must say the engine draws it with no
//   transition left (_webgpuab.mjs awaitSky, up to S1000_ARRIVE_S, default SKY_ARRIVE_S 180 s:
//   a ChangeWeather during a transition is queued behind it), at least S1000_WEATHER_S (75 s) after
//   the change, so the particles have filled in. Every state checks the sky first and forces it
//   again when a rest re-rolled the region (WeatherManager::updateWeatherTime expires every
//   region's weather each 20 game hours; a rest fast-forwards the roll). A sky that never comes
//   fails the state (the shots are still taken, as evidence). Dawn and the storms are judged as
//   dim views (_webgpuab.mjs shot dim: isScene's 5-bit rule), as the night is.
//   Then CHARGEN: a new character on the prison ship goes out by the hatch (door:enter, s905) onto
//   the deck in -2,-9, the sky forced Clear: chargen-deck (south over the bay into the sky); then
//   ui:ChargenRace opens the race window and chargen-race is shot with it open. The sky band above
//   the window must be drawn (bandStats: not black, white or one flat fill). Multiplayer never
//   pauses the world for a menu (player.lua disableMenuPause), so this is chargen's sky behind its
//   window, not the single-player paused simulation (renderingmanager.cpp:359's seeded sun).
//   Every view an absolute camera read back before the shot (look-ab.mjs poseCheck), each shot
//   after the scene settled (_fixedpose.mjs settleScene), a PNG
//   wasm-build/harness-out/webgpu-sky/<renderer>-<state>-<view>.png and S1000_SAMPLE_S (5 s) of
//   displayed frames (p50/p95).
//   THE VIEW DISTANCE (OT3-1013, OT3-1008's pin): the dynamic controller follows each client's
//   frame time (WebGPU went to the floor on webgpu-b7c6786, WebGL2 stayed near the ceiling), so
//   each client is pinned at the tier's ceiling ('vdpin:max', _webgpuab.mjs pinViewDist) once its
//   first sky has been waited for (before a transition's unsettled shot when the first state has
//   one), after logging the distance it chose free; every shot records its distance and its sky.
//
// FAILS, on both passes: a view distance that does not pin; a state's hour not reached, its weather not filed, a pose not reached,
//   a shot that is not a rendered scene, the chargen sky band not drawn; THE INFERRED WEATHER KEYS
//   (OT3-249, permutations.mjs 'weather particle*', from shadervisitor.cpp): in rain and in ash
//   the engine must record at least one weather particle permutation (globalThis.__omwShaderKeys:
//   an objects key with particle=1 and simpleLighting=1, new since the state began) and every
//   one of them must be in the WG5 corpus (permutations() + wgsl/captured-keys.txt at head). The
//   keys of each state go to <renderer>-keys-<state>.json, and the ?shaderlog=1 capture of the
//   whole pass to <renderer>-shaderlog.json (an omw-shaderlog/1 capture:
//   `node wasm-build/webgpu/permutations.mjs --add-capture <it>` adds what the corpus lacks).
// FAILS, on the WebGPU pass only (_webgpuab.mjs): frames dropped at a shot, any "[gpu] error type=",
//   "[gpu] ... not recorded" or "[gpu] device lost" line, the renderer decision failing
//   rendererVerdict at the end; and in rain, thunder and ash once the weather settled
//   (particleVerdict): an objects "[gpu] wgsl miss" (a weather particle module the bake lacks:
//   its draw is skipped) or a "[gpu] vertex ring full: chained buffer" (a buffer created while the
//   particles were steady: they must stream through the one reused ring).
// The contact sheet (harness-out/webgpu-sky/index.html, written by the pass that ends second when
// both are on record for one engine) is for a person; that pass FAILS a pair shot at two view
// distances, or under two skies once settled (_webgpuab.mjs acceptPairVerdict: not the same picture): sun, moons, clouds, lightning, the
// transitions, rain and ash, matched by eye. Its ssim numbers are not a verdict, but for one kind of view: rain and
// thunder are shot with drops, clouds and lightning held (OT3-1193, SKY_STATES still, _webgpuab.mjs holdStill) and
// whoever walks there hidden, and a pair of those under 0.97 FAILS that pass (stillPairVerdict).
//
// Run it (after an OMW_WEBGPU=1 TEST_HOOKS=1 engine bake tagged morrowind:webgpu-<tag>, and the
// tier2 peer; the WEBGPU=1 harness image is built by run-harness.sh for HARNESS_RENDERER=both):
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
//     HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s1000" LOG=<file> bash ci/jenkins/run-harness.sh
// S1000_STATES=rain,ash keeps some states; S1000_CHARGEN=0 drops the chargen leg. It SKIPS on an
// engine that is not a WebGPU bake (play/openmw.js preloads no /resources/shaders/wgsl), so a
// default sweep does not pay for it.
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine (snapto:, face:, rest:, mwscript:, door:enter, ui:).
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL } from './_phase.mjs';
import { cellOf } from './_dayone.mjs';
import { forceWeather, pinHour, poseNow, reachPose, setupCamera, snapToSpot } from './_fixedpose.mjs';
import { awaitSky, envNum, openPass, webgpuBakeHere } from './_webgpuab.mjs';
import { profileQuery } from '../frame-profile.mjs';
import { SERVER_RULES } from '../look-ab.mjs';
import { decodePng } from '../image-diff.mjs';
import { CHARGEN, SKY_ARRIVE_S, SKY_REGIONS, SKY_SPOT, SKY_VIEWS, SKY_WEATHER, bandStats, cropImage, flashSeries, particleVerdict, skyPlan,
  skyShot, skyShots, weatherKeyCheck } from '../webgpu-accept-sky.mjs';
import { keyAtHead, permutationKey, permutations, readCapturedKeys } from '../webgpu/permutations.mjs';

const list = (k) => (process.env[k] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const WEATHER_S = envNum('S1000_WEATHER_S', 75);
const ARRIVE_S = envNum('S1000_ARRIVE_S', SKY_ARRIVE_S);
const TRANSITION_S = envNum('S1000_TRANSITION_S', 8);
const SAMPLE_S = envNum('S1000_SAMPLE_S', 5);
const FLASH_SHOTS = envNum('S1000_FLASH_SHOTS', 10);
const FLASH_GAP_MS = envNum('S1000_FLASH_GAP_MS', 800);
const CHARGEN_ON = process.env.S1000_CHARGEN !== '0';
const UNCAPPED = process.env.S1000_UNCAPPED !== '0';
/** S1000_TIER=high: the page on that quality step (a pair of pictures for the eye, PICTURES section 11). Without it what this card gets by itself. */
const TIER = /^(low|mid|high)$/.test(process.env.S1000_TIER ?? '') ? `&tier=${process.env.S1000_TIER}` : '';
const OUTDOORS = /^-?\d+,-?\d+$/;

let PLAN = null, PLAN_ERROR = null;
try { PLAN = skyPlan(list('S1000_STATES')); } catch (e) { PLAN_ERROR = String(e?.message ?? e); }

export const windowSize = process.env.S1000_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 600_000;
export const timeoutMs = 80 * 60_000;
export const serverRules = SERVER_RULES; // [time] scale = 0, [rules] restSky = "personal" (OT3-979)

const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const keysOf = async (c) => JSON.parse(String(await c.eval('JSON.stringify(globalThis.__omwShaderKeys||[])').catch(() => '[]')) || '[]');

// The page's omwShaderDump() (?shaderlog=1) clicks a download link: catch the Blob, suppress the
// click (a navigation would end the page), as mp-harness.mjs saveShaderCapture does.
const SHADER_DUMP = `(async () => {
  if (typeof window.omwShaderDump !== 'function') return '';
  const keep = URL.createObjectURL, A = HTMLAnchorElement.prototype, click = A.click; let blob = null;
  URL.createObjectURL = (b) => { blob = b; return '#'; };
  A.click = function () {};
  try { window.omwShaderDump(); } finally { URL.createObjectURL = keep; A.click = click; }
  return blob ? await blob.text() : '';
})()`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (webgpuBakeHere() === false) { ctx.log('SKIP: play/ is not an OMW_WEBGPU=1 bake (openmw.js preloads no /resources/shaders/wgsl): the WebGL2/WebGPU pairs need one'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(PLAN, `the plan: ${PLAN_ERROR}`);
  const pass = openPass(ctx, { dir: 'webgpu-sky', title: 's1000 WebGPU sky and weather', ticket: 'OT3-249', sampleS: SAMPLE_S,
    intro: 'OT3-249, WG7 acceptance: dawn, noon, night, rain, thunder, ash and chargen, the same cameras on both renderers.' });
  const { failures, manifest } = pass;
  const known = new Set([...permutations().map(([t, d]) => permutationKey(t, d)), ...readCapturedKeys().map(keyAtHead)]);
  ctx.log(`pass ${pass.renderer} (SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'}); states ${PLAN.map((s) => s.name).join(',')}${CHARGEN_ON ? ' + chargen' : ''}; `
    + `weather ${WEATHER_S} s, transition shot at ${TRANSITION_S} s; ${known.size} keys in the WG5 corpus`);
  const chromeArgs = UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [];
  const whatOf = (name) => {
    const [state, ...v] = name.split('-');
    const view = v.join('-').replace(/-turning$/, '');
    if (state === 'chargen') return name === 'chargen-race' ? 'chargen with the race window open: the sky above it' : CHARGEN.view.what;
    return `${state}: ${SKY_VIEWS[view]?.what ?? view}${name.endsWith('-turning') ? ` (${TRANSITION_S} s into the weather transition)` : ''}`;
  };

  try {
    const a = await ctx.launchClient('sky', '&shaderlog=1' + TIER + profileQuery(), { ...BOOT, chromeArgs });
    try {
      await a.dismissTour().catch(() => {});
      pass.client(a);
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
      ctx.log(`  camera ${await setupCamera(ctx, a)}`);
      await snapToSpot(ctx, a, SKY_SPOT);
      const vp = await a.eval('innerWidth+","+innerHeight').then((s) => { const [w, h] = String(s).split(',').map(Number); return { w, h }; });
      let weatherNow = null;
      // OT3-1029: the sky the client booted under (a weather compiled now is not recorded again later).
      ctx.log(`  boot sky ${JSON.stringify((await awaitSky(ctx, a, SKY_WEATHER.clear, { timeoutS: 0 })).sky ?? null)}; ${(await keysOf(a)).length} permutation key(s) recorded`);
      for (const st of PLAN) {
        const keys0 = (await keysOf(a)).length;
        const hour = await pinHour(ctx, a, st.hour);
        ctx.log(`STATE ${st.name}: hour ${hour.h0} -> ${hour.hour} (want ${st.hour})${hour.problem ? ` WRONG: ${hour.problem}` : ''}`);
        if (hour.problem) failures.push(`${st.name}: ${hour.problem}`);
        const pose = (v) => ({ ...SKY_SPOT, yaw: SKY_VIEWS[v].yaw, pitch: SKY_VIEWS[v].pitch });
        const want = SKY_WEATHER[st.weather];
        // A rest can re-roll the region's sky: force it again whenever the engine does not draw it.
        const before = await awaitSky(ctx, a, want, { timeoutS: 0 });
        if (st.weather !== weatherNow || (before.mirror && !before.arrived)) {
          if (st.weather === weatherNow) ctx.log(`  ${st.name}: ${before.reason} (a rest re-rolled the region?): forced again`);
          const t0 = Date.now();
          const filed = await forceWeather(ctx, a, SKY_REGIONS, want);
          for (const r of SKY_REGIONS) if (!filed.includes(r)) failures.push(`${st.name}: ${st.weather} not filed in ${r} (ChangeWeather on Fargoth)`);
          weatherNow = st.weather;
          if (st.transition) {
            await pass.pinViewDist(a); // before the unsettled transition shot, with time to page in
            await reachPose(ctx, a, pose(st.transition), { snap: false });
            const wait = t0 + TRANSITION_S * 1000 - Date.now();
            if (wait > 0) await ctx.sleep(wait);
            await pass.shot(a, skyShot(st.name, `${st.transition}-turning`), { night: st.night, dim: st.dim, settle: false });
          }
          const sky = await awaitSky(ctx, a, want, { timeoutS: ARRIVE_S });
          manifest.checks[`${st.name}-sky`] = { ...sky, afterS: Math.round((Date.now() - t0) / 1000) };
          ctx.log(`  ${st.weather} filed in ${filed.join(', ') || 'nothing'}; sky ${sky.arrived ? `arrived (${JSON.stringify(sky.sky)})` : `NOT arrived: ${sky.reason}`} ${Math.round((Date.now() - t0) / 1000)} s after the change`);
          if (sky.mirror && !sky.arrived) failures.push(`${st.name}: the sky never became ${st.weather} in ${ARRIVE_S} s: ${sky.reason}`);
          if (!sky.mirror) failures.push(`${st.name}: ${sky.reason}; ${st.weather} is unconfirmed`);
          const left = t0 + WEATHER_S * 1000 - Date.now();
          if (left > 0) await ctx.sleep(left);
        }
        // OT3-1013: once the first sky was waited for, both renderers at the tier's ceiling (once).
        await pass.pinViewDist(a);
        // From here the weather holds: the WebGPU particle check covers only this window.
        const gmark = pass.gpuMark(a);
        for (const v of st.views) {
          try {
            await reachPose(ctx, a, pose(v), { snap: false });
          } catch (e) {
            failures.push(`${skyShot(st.name, v)}: pose: ${errMsg(e)}`);
            continue;
          }
          await pass.shot(a, skyShot(st.name, v), { night: st.night, dim: st.dim, still: st.still });
        }
        if (st.flashes) {
          await reachPose(ctx, a, pose(st.flashes), { snap: false }).catch((e) => ctx.log(`  flashes: pose ${errMsg(e)}`));
          const lums = [];
          for (let i = 0; i < FLASH_SHOTS; i++) {
            const shot = await a.cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: vp.w, height: vp.h, scale: 0.5 } }).catch(() => null);
            if (shot) lums.push(bandStats(decodePng(Buffer.from(shot.data, 'base64'))).meanLum);
            await ctx.sleep(FLASH_GAP_MS);
          }
          const fl = flashSeries(lums);
          manifest.checks[`${st.name}-flashes`] = { ...fl, lums };
          ctx.log(`  ${st.name}: lightning watch over ${fl.n} frames: lum ${fl.min}..${fl.max} (spread ${fl.spread}; a flash brightens the whole frame; reported, not judged)`);
          pass.note(skyShot(st.name, st.views[st.views.length - 1]), `lightning watch (${st.flashes}): lum ${fl.min}..${fl.max}, spread ${fl.spread} over ${fl.n} frames`);
        }
        if (st.particles && pass.mode) {
          const pv = particleVerdict(pass.gpuSince(a, gmark));
          manifest.checks[`${st.name}-particles`] = pv;
          ctx.log(`  ${st.name}: WebGPU particles ${pv.ok ? 'ok' : pv.problems.join('; ')} (objects misses ${pv.misses.length}, ring chains ${pv.chains})`);
          for (const p of pv.problems) failures.push(`${st.name}: ${p}`);
        }
        if (st.capture) {
          const all = await keysOf(a);
          const fresh = all.slice(keys0);
          // OT3-1029: a permutation compiled before the state (the page booted under that weather)
          // is recorded once, then: those count when the state recorded none of its own.
          const kc = weatherKeyCheck(fresh, known, { earlier: all.slice(0, keys0), want: st.weatherKey });
          manifest.checks[`${st.name}-keys`] = { recorded: fresh.length, before: keys0, weather: kc.weather, earlier: kc.earlier, missing: kc.missing, ok: kc.ok };
          writeFileSync(join(pass.out, `${pass.renderer}-keys-${st.name}.json`), JSON.stringify({ format: 'omw-shaderlog/1', state: st.name, keys: fresh, sources: [] }, null, 2) + '\n');
          ctx.log(`  ${st.name}: ${fresh.length} new permutation key(s) (${keys0} before), ${kc.weather.length} weather particle key(s)`
            + `${kc.earlier ? ' (recorded before the state: the page compiled them earlier)' : ''}, ${kc.missing.length} not in the WG5 corpus`);
          for (const k of kc.missing) ctx.log(`    NOT IN THE CORPUS: ${k}`);
          if (!kc.weather.length) failures.push(`${st.name}: the engine recorded no weather particle permutation (particle=1, simpleLighting=1) while it fell: the inferred keys are unconfirmed`);
          if (kc.missing.length) failures.push(`${st.name}: ${kc.missing.length} weather particle key(s) the WG5 corpus lacks (the inferred keys are wrong): add ${pass.renderer}-keys-${st.name}.json with permutations.mjs --add-capture`);
        }
      }
      const dump = await a.evalAsync(SHADER_DUMP).catch(() => '');
      if (dump) {
        writeFileSync(join(pass.out, `${pass.renderer}-shaderlog.json`), dump);
        ctx.log(`  ?shaderlog=1 capture: ${join(pass.out, `${pass.renderer}-shaderlog.json`)}`);
      } else ctx.log('  ?shaderlog=1 capture: the page had no omwShaderDump (not a WebGL2 context?)');
      await pass.endClient(a);
    } finally {
      await a.close?.();
    }

    if (CHARGEN_ON) await chargenLeg(ctx, pass, chromeArgs);
  } catch (e) {
    failures.push(`the run stopped: ${errMsg(e)}`);
    throw e;
  } finally {
    pass.finish(skyShots(PLAN, { chargen: CHARGEN_ON }), whatOf);
  }
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT ${pass.renderer}: ${failures.length ? 'FAIL' : 'PASS'}: ${manifest.views.length} shots -> ${pass.out}`);
  assert.equal(failures.length, 0, failures.join('; '));
}

/** A new character off the prison ship: the sky from the deck, then with the race window open. */
async function chargenLeg(ctx, pass, chromeArgs) {
  const { failures } = pass;
  const n = await ctx.launchClient('sky-new', profileQuery(), { retail: true, newGame: true, joinTimeoutMs: 600_000, charId: 'c' + randomBytes(12).toString('hex'), chromeArgs });
  try {
    await n.dismissTour(15_000).catch(() => {});
    pass.client(n);
    // The cell mirror is lower-case for an interior (shared.cellKeyOf): CHARGEN.shipKey.
    await n.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(CHARGEN.shipKey)}`, 300_000, 'the new character is on the prison ship');
    for (let i = 0; i < 4 && !OUTDOORS.test(await cellOf(n)); i++) {
      await n.eval("window.omw.state.doorEnter = ''; 'cleared'");
      await n.cmd('door:enter');
      await n.waitFor('/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))', 120_000, 'out on the deck').catch(() => {});
      ctx.log(`  chargen: hatch try ${i + 1}: cell=${await cellOf(n)} door=${await n.eval('String(window.omw.state.doorEnter||"")')}`);
    }
    const cell = await cellOf(n);
    assert.equal(cell, CHARGEN.deckCell, `chargen: the hatch led to "${cell}", not the deck in ${CHARGEN.deckCell}`);
    const filed = await forceWeather(ctx, n, SKY_REGIONS, SKY_WEATHER.clear);
    if (!filed.includes(SKY_REGIONS[0])) failures.push(`chargen: Clear not filed in ${SKY_REGIONS[0]}`);
    const sky = await awaitSky(ctx, n, SKY_WEATHER.clear, { timeoutS: ARRIVE_S });
    ctx.log(`  chargen: sky ${sky.arrived ? 'Clear' : `NOT Clear: ${sky.reason}`} after ${sky.waitedS} s`);
    if (sky.mirror && !sky.arrived) failures.push(`chargen: the sky never became clear in ${ARRIVE_S} s: ${sky.reason}`);
    if (!sky.arrived) await ctx.sleep(Math.round(WEATHER_S / 2) * 1000);
    ctx.log(`  chargen: camera ${await setupCamera(ctx, n).catch((e) => `not set (${errMsg(e)})`)}`);
    await pass.pinViewDist(n);
    const at = await poseNow(n);
    assert.ok(at, 'chargen: the new character has a pose');
    const dist = Math.hypot(at.x - CHARGEN.deck.x, at.y - CHARGEN.deck.y);
    ctx.log(`  chargen: on the deck at ${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z)} (${Math.round(dist)} u from the hatch's DODT)`);
    // No snap during chargen: only the camera turns, from where the hatch put the body.
    await reachPose(ctx, n, { x: at.x, y: at.y, z: at.z, yaw: CHARGEN.view.yaw, pitch: CHARGEN.view.pitch }, { snap: false })
      .catch((e) => failures.push(`chargen-deck: pose: ${errMsg(e)}`));
    // Judged by the dim rule (OT3-1029): the deck view is two thirds smooth sky and calm sea, 200-249
    // colours at 4 bits over three runs (WebGPU on 0b1ef2a7: exactly 200, the day rule wants more);
    // a void or a flat fill still fails the 5-bit rule.
    await pass.shot(n, 'chargen-deck', { what: CHARGEN.view.what, dim: true });
    await n.cmd(`ui:${CHARGEN.raceMode}`);
    await n.waitFor(`String(window.omw.state.uiMode||"") === ${JSON.stringify(CHARGEN.raceMode)}`, 30_000, 'the race window opened');
    await ctx.sleep(2000);
    const { img } = await pass.shot(n, 'chargen-race', { what: 'chargen with the race window open' });
    const band = bandStats(cropImage(img, CHARGEN.skyBand));
    pass.manifest.checks['chargen-sky'] = band;
    pass.note('chargen-race', `sky band above the window: lum ${band.meanLum}, ${band.colours} colours, ${Math.round(band.dominant * 100)}% one colour -> ${band.drawn ? 'drawn' : 'NOT DRAWN'}`);
    ctx.log(`  chargen: sky band above the race window lum ${band.meanLum}, ${band.colours} colours, dominant ${band.dominant} -> ${band.drawn ? 'drawn' : 'NOT DRAWN'}`);
    if (!band.drawn) failures.push(`chargen-race: the sky above the race window is not drawn (lum ${band.meanLum}, ${Math.round(band.dominant * 100)}% one colour)`);
    await pass.endClient(n);
  } catch (e) {
    failures.push(`chargen: ${errMsg(e)}`);
  } finally {
    await n.close?.();
  }
}

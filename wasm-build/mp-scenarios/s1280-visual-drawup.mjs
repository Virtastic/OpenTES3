// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1280 (OT3-1032): THE VISUAL DRAW-UP. The maintainer sees "strange dark to light" shading in the
// game. s989/s990/s992 and look-ab shoot settled stills and compare them by ssim, so they never see
// a light that switches off, a shadow cascade that changes, or fog that pumps WHILE THE CAMERA
// MOVES. This captures frame SEQUENCES at full resolution and reads them with detectors
// (wasm-build/drawup.mjs, pinned by server/test/drawup.test.ts).
//
// A MEASUREMENT: it SKIPS unless MEASURE_ON=1 (docs/MEASUREMENTS.md), like s990. One retail client
// per renderer pass: HARNESS_RENDERER=both on an OMW_WEBGPU=1 bake runs it once on WebGL2 and once
// on WebGPU; on a WebGL2-only bake (the live site's renderer) the default single pass is WebGL2.
//
// Per pass (s990/s1002's machinery): the world clock frozen (look-ab.mjs SERVER_RULES), first
// person with the vanity orbit off (_fixedpose.mjs setupCamera), the page's notes hidden
// (webgpu-walk.mjs HIDE_PAGE_NOTES), the HUD pieces off (hud:compass|party|net:off) and the HUD
// itself hidden by the MWScript ToggleMenus line (mwscript: on Fargoth; checked by the bottom-left
// HUD box changing while the scene does not), the settings that shape the lighting read back from
// /settings.cfg ([Shadows], [Shaders] lighting method / max lights, [Camera], [Fog], [Terrain],
// [Post Processing], [Video], [Water]). OT3-1106: DRAWUP_QUERY (page switches, e.g. &noshadow=1,
// &maxlights=8, &gamma=1) goes on the client's URL for the attribution runs, recorded in the
// manifest, findings.json and the sheet title; anything but &name=value pairs FAILS the run. Then,
// per HOUR BLOCK (drawup.mjs HOUR_ORDER: noon 12, dusk 19, night 23 by default; nightfall 20 and
// late 1 when DRAWUP_HOURS names them): back to the Seyda Neen start, rest to the hour (pinHour),
// Clear forced in every region of the route (ChangeWeather on Fargoth, drawup.mjs REGIONS), and
// per PLACE (drawup.mjs PLACES; DRAWUP_PLACES picks):
//   exteriors  seyda-street, seyda-docks, isles-fields, vivec-canton, balmora-street, ghostgate,
//              bitter-rock (OT3-1106: s992's night band on terrain_rock_bc_17/18, cell -2,-7):
//              snapto: + face: to the place's pose, read back (reachPose); the sky the engine
//              draws waited for to be Clear (awaitSky, DRAWUP_SKY_S 180 s);
//   interiors  vivec-waistworks (44 light refs), balmora-mages (30), arkngthand (a Dwemer ruin,
//              last: its actors are the route's only danger): through their own door
//              (_journey.mjs enterDoor), once, after the last hour's exteriors (no sky indoors;
//              DRAWUP_INTERIORS=all shoots them in every hour block).
//   At each: an ANCHOR still (settled, the view distance pinned at the tier's ceiling: _webgpuab.mjs
//   pass.shot, harness-out/drawup/<renderer>-<place>-<hour>.png), paired across the renderers on
//   index.html when both passes are on record for one engine, and (OT3-1120) checked: more than
//   0.5% exact black above the HUD (the OT3-811 black land; a place's blackMax may raise it) or any
//   warning-magenta pixel (a missing texture) FAILS the run (drawup.mjs anchorCheck); then three SEQUENCES, a full-res
//   frame every DRAWUP_CADENCE_MS (200) through Page.captureScreenshot at the window's native size
//   (DRAWUP_WINDOW 1280,720), each frame with its engine state (drawup.mjs FRAME_STATE: pose, view
//   distance and why, sky, hour, cell, region, frame time, paging chunks, streamed reads, and the
//   light/shadow stats hooks window.__omwLightStats / __omwShadowStats where an engine has them):
//     still  DRAWUP_STILL_MS (2000) not moving: the control (flicker, NPCs, water move on their own);
//     turn   a slow 360 degree turn from the place's yaw (face: every 100 ms at DRAWUP_TURN_RATE,
//            30 deg/s: ~12.6 s, ~60 frames);
//     walk   DRAWUP_WALK_MS (5000) straight ahead along the place's walk heading (walk:0,1,<ms>).
//   Each sequence is read by the detectors (pop, flip, seam, pumping/jump, far-band pumping, mip:
//   drawup.mjs) and written to harness-out/drawup/<renderer>-frames/<place>-<hour>/<sequence>/:
//   sheet.png (the contact sheet, a frame per cell, the findings boxed), strip.png (the animated
//   strip: an APNG of the same frames at their capture timing), frames.json (every frame's engine
//   state, every pair's motion and whole-frame/far-band change, the findings), and fNNN.png at full
//   resolution for the frames a finding names (fNNN-marked.png with its boxes; DRAWUP_KEEP=all
//   keeps every frame, DRAWUP_KEEP_MAX 24 a sequence otherwise: the disk).
// Out: harness-out/drawup/<renderer>-drawup.html (the sheet: a summary table per place, hour and
// sequence, then each sequence's contact sheet with frame numbers, its strip, its findings with
// the engine state between the frames, links to the full-res frames), <renderer>-findings.json
// (every finding as a row: place, hour, sequence, kind, frame, region, magnitude, state) and
// drawup.html (both renderers' counts side by side, whichever are on record).
//
// FAILS (both passes): the hour, a weather not filed, a sky not Clear in time, a pose not reached,
// a door not entered, an anchor that is not a rendered scene, a view distance that does not pin, a
// turn or walk whose frames did not move; on the WebGPU pass also dropped frames and the
// "[gpu] error type=" / "not recorded" / "device lost" lines and the renderer decision at the end
// (_webgpuab.mjs). On the pass that pairs (the second on one engine), an anchor pair at two view
// distances or under two skies. THE FINDINGS ARE NOT A VERDICT: they are for a person (and the
// engine agent) to read. DRAWUP_GATE=1 fails on findings of DRAWUP_GATE_LEVELS (20) levels or more
// (seams: half that) outside the still control (drawup.mjs gateFindings).
//
//   MEASURE_ON=1 SCENARIOS="s1280" [DRAWUP_PLACES=seyda-street,balmora-mages] [DRAWUP_HOURS=night] \
//     [HARNESS_RENDERER=both] ENGINE_TAG=... PEER_TAG=... bash ci/jenkins/run-harness.sh
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine (snapto:, face:, walk:, rest:, mwscript:, door:enter, vdpin:).
import assert from 'node:assert/strict';
import { webgpuMode } from '../gpu-modes.mjs';
import { offBake } from './_bakeswitch.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL } from './_phase.mjs';
import { measuring } from './_measure.mjs';
import { runLine } from './_trib.mjs';
import { enterDoor } from './_journey.mjs';
import { forceWeather, pinHour, poseNow, reachPose, setupCamera, settleScene, viewDistNow } from './_fixedpose.mjs';
import { awaitSky, envNum, openPass } from './_webgpuab.mjs';
import { decodePng, encodePng } from '../image-diff.mjs';
import { SERVER_RULES, faceCommand, snapCommand } from '../look-ab.mjs';
import { GPU_COUNTERS_RE, HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';
import { CADENCE_MS, CLEAR, DETECT, anchorCheck, FRAME_STATE, HOURS, HUD_BOX, REGIONS, SCENE_BOX, placeWeather, regionWeathers, SEQUENCES, STILL, TURN, WALK, boxesOn, contactSheet, createAnalyzer, drawBox,
  drawupIndex, drawupMinutes, drawupPlan, drawupQuery, drawupSheet, encodeApng, fovOfSettings, frameGrids, frameStateOf, framesToKeep, gateFindings, meanAbsDiff, placeNamed,
  rankFindings, sequenceMs, settingsSections, stateSummary, thumbOf, turnTarget } from '../drawup.mjs';

const list = (name) => (process.env[name] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const TIER = /^(low|mid|high)$/.test(process.env.DRAWUP_TIER ?? '') ? process.env.DRAWUP_TIER : 'high';
const CADENCE = envNum('DRAWUP_CADENCE_MS', CADENCE_MS);
const TURN_CFG = { ...TURN, rateDegS: envNum('DRAWUP_TURN_RATE', TURN.rateDegS) };
const WALK_CFG = { ...WALK, ms: envNum('DRAWUP_WALK_MS', WALK.ms) };
const STILL_CFG = { ...STILL, ms: envNum('DRAWUP_STILL_MS', STILL.ms) };
const SKY_S = envNum('DRAWUP_SKY_S', 180);
const VD_FREE = process.env.DRAWUP_VD === 'free';
const KEEP_ALL = process.env.DRAWUP_KEEP === 'all';
const KEEP_MAX = envNum('DRAWUP_KEEP_MAX', 24);
const THUMB = envNum('DRAWUP_THUMB', 4);
const GATE = process.env.DRAWUP_GATE === '1';
const GATE_LEVELS = envNum('DRAWUP_GATE_LEVELS', 20);
const UNCAPPED = process.env.DRAWUP_UNCAPPED !== '0';
const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";
// OT3-1106: the attribution runs' page switches (A: none, B: &noshadow=1, C: &maxlights=8, D: &gamma=1).
const QUERY = drawupQuery(process.env.DRAWUP_QUERY);
const OUTDOORS = '/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))';
const SEYDA = placeNamed('seyda-street');

let PLAN = null, PLAN_ERROR = null;
try { PLAN = drawupPlan({ places: list('DRAWUP_PLACES'), hours: list('DRAWUP_HOURS'), interiorHours: process.env.DRAWUP_INTERIORS === 'all' ? 'all' : 'once' }); }
catch (e) { PLAN_ERROR = String(e?.message ?? e); }

export const windowSize = process.env.DRAWUP_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = (PLAN ? drawupMinutes(PLAN) : 20) * 60_000;
// DRAWUP_CLOCK=30: the clock runs as in the game, for what moves with the sun or a moon (OT3-3283, shadow edges). It starts at the hour asked for and is
// half an hour to an hour and a half on when the first place is shot (the weather is waited for): noon is then about 13:00. One place a run.
const CLOCK = Math.max(0, envNum('DRAWUP_CLOCK', 0));
export const serverRules = SERVER_RULES.replace('scale = 0', `scale = ${CLOCK}`); // [time] scale = 0, [rules] restSky = "personal" (OT3-979)

const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const pad = (k) => String(k).padStart(3, '0');

async function screenshotImg(c) {
  const shot = await c.cdp('Page.captureScreenshot', { format: 'png' });
  return decodePng(Buffer.from(shot.data, 'base64'));
}

/** Out of an interior through its nearest door (the one it was entered by, when standing at its arrival). */
async function toOutdoors(ctx, c) {
  const cell = String(await c.eval('window.omw.state.cell||""').catch(() => ''));
  if (/^-?\d+,-?\d+$/.test(cell)) return;
  await c.cmd('door:enter');
  await c.waitFor(OUTDOORS, 60_000, `${c.name}: never left "${cell}" for the outdoors`);
  await ctx.sleep(1500);
}

/** The HUD off (ToggleMenus, once): the bottom-left HUD box must change while the scene box does not. */
async function hideHud(ctx, c) {
  const out = { toggled: false, hudDelta: null, sceneDelta: null };
  try {
    const before = await screenshotImg(c);
    await runLine(ctx, c, 'fargoth', 'ToggleMenus');
    out.toggled = true;
    await ctx.sleep(1500);
    const after = await screenshotImg(c);
    out.hudDelta = meanAbsDiff(before, after, HUD_BOX);
    out.sceneDelta = meanAbsDiff(before, after, SCENE_BOX);
    out.hidden = out.hudDelta !== null && out.hudDelta >= 6 && out.hudDelta > 2 * (out.sceneDelta ?? 0);
  } catch (e) {
    out.error = errMsg(e);
  }
  return out;
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(PLAN, `the plan: ${PLAN_ERROR}`);
  const lacks = webgpuMode(process.env.SMOKE_GL) ? offBake(QUERY.query) : [];
  assert.equal(lacks.join(' '), '', 'DRAWUP_QUERY asks WebGPU for shaders the bake does not hold: run it with HARNESS_RENDERER=webgl2');
  assert.ok(!QUERY.error, QUERY.error); // refused, never dropped: the run would be read as another
  const pass = openPass(ctx, { dir: 'drawup', title: 's1280 draw-up: the anchor stills', ticket: 'OT3-1032', sampleS: 2,
    intro: 'OT3-1032: each place and hour\'s settled still before its sequences, the same camera on both renderers. The sequences and their findings are on drawup.html.' });
  const { failures, manifest } = pass;
  const OUT = pass.out, R = pass.renderer;
  const FR = `${R}-frames`;
  mkdirSync(join(OUT, FR), { recursive: true });
  manifest.checks.query = QUERY.query;
  ctx.log(`pass ${R} (SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'}); tier ${TIER}; page switches ${QUERY.query || '(none: run A)'}; ${PLAN.segments.length} segments (${PLAN.blocks.join(', ')}; ${PLAN.places.join(', ')}); `
    + `cadence ${CADENCE} ms, turn ${TURN_CFG.totalDeg} deg at ${TURN_CFG.rateDegS} deg/s, walk ${WALK_CFG.ms} ms, still ${STILL_CFG.ms} ms; view distance ${VD_FREE ? 'free' : 'pinned at the ceiling'}; budget ${Math.round(timeoutMs / 60_000)} min`);
  const chromeArgs = UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [];
  const segments = [];
  const anchors = [];
  let settings = null, hud = null, fovY = 60;
  let c = null;

  /** One sequence: drive the camera and capture a frame every CADENCE ms with its engine state. */
  async function capture(kind, want) {
    const dur = sequenceMs(kind, { turn: TURN_CFG, walk: WALK_CFG, still: STILL_CFG });
    const mark = pass.gpuMark(c);
    const frames = [];
    let driver = Promise.resolve();
    const at = await poseNow(c);
    const t0 = Date.now();
    if (kind === 'turn') {
      driver = (async () => {
        for (;;) {
          const tt = turnTarget(want.yaw, Date.now() - t0, TURN_CFG);
          await c.cmd(faceCommand(at, tt.yaw, want.pitch)).catch(() => {});
          if (tt.done) break;
          await ctx.sleep(TURN_CFG.stepMs);
        }
      })();
    } else if (kind === 'walk') {
      await c.cmd(`walk:0,1,${WALK_CFG.ms}`);
    }
    for (let i = 0; ; i++) {
      const due = t0 + i * CADENCE;
      if (Date.now() - t0 > dur) break;
      if (due > Date.now()) await ctx.sleep(due - Date.now());
      const t = Date.now() - t0;
      const shot = await c.cdp('Page.captureScreenshot', { format: 'png' });
      const state = frameStateOf(await c.eval(FRAME_STATE).catch(() => null));
      frames.push({ t, png: Buffer.from(shot.data, 'base64'), state });
    }
    await driver;
    const counters = pass.mode ? (pass.gpuSince(c, mark).filter((l) => GPU_COUNTERS_RE.test(l)).slice(-1)[0] ?? '').trim().slice(0, 240) || null : null;
    return { frames, durationMs: Date.now() - t0, counters };
  }

  /** The detectors over a captured sequence, and its files. */
  function analyze(seg, kind, want, cap) {
    const rel = `${FR}/${seg.key}/${kind}`;
    const dir = join(OUT, rel);
    mkdirSync(dir, { recursive: true });
    const an = createAnalyzer({}, { pitch: want.pitch, fovY, name: `${seg.key}/${kind}` });
    const thumbs = [];
    for (const f of cap.frames) {
      const img = decodePng(f.png);
      an.add(frameGrids(img, { scale: DETECT.scale }), { t: f.t, state: f.state });
      thumbs.push(thumbOf(img, THUMB));
    }
    const res = an.finish();
    const findings = res.findings.map((f) => ({ ...f, sequence: kind }));
    thumbs.forEach((t, k) => { for (const b of boxesOn(findings, k)) drawBox(t, b.box, b.rgb, 2); });
    const sheet = contactSheet(thumbs, { cols: 8 });
    writeFileSync(join(dir, 'sheet.png'), encodePng(sheet));
    const delays = cap.frames.map((f, k) => (k + 1 < cap.frames.length ? cap.frames[k + 1].t - f.t : CADENCE));
    writeFileSync(join(dir, 'strip.png'), encodeApng(thumbs, delays));
    const keep = KEEP_ALL ? cap.frames.map((_, k) => k) : framesToKeep(findings, cap.frames.length, KEEP_MAX);
    const kept = [];
    for (const k of keep) {
      const file = `f${pad(k)}.png`;
      writeFileSync(join(dir, file), cap.frames[k].png);
      const boxes = boxesOn(findings, k);
      let marked = null;
      if (boxes.length) {
        const img = decodePng(cap.frames[k].png);
        for (const b of boxes) drawBox(img, b.box, b.rgb, 3);
        marked = `f${pad(k)}-marked.png`;
        writeFileSync(join(dir, marked), encodePng(img));
      }
      kept.push({ k, file: `${rel}/${file}`, marked: marked ? `${rel}/${marked}` : null });
    }
    const states = cap.frames.map((f) => f.state);
    const p0 = states.find((s) => s?.pose)?.pose, p1 = [...states].reverse().find((s) => s?.pose)?.pose;
    const moved = p0 && p1 ? Math.round(Math.hypot(p1.x - p0.x, p1.y - p0.y)) : null;
    // Straight ahead over open water the picture hardly shifts sideways: the docks' walk went 610 units and read "still" (2026-12-23). For a walk the player's place says it.
    const moving = kind === 'walk' && moved !== null ? moved >= 50 : res.moving;
    const summary = `${stateSummary(states)}${kind === 'walk' ? `; walked ${moved ?? '?'} u` : ''}${cap.counters ? `; ${cap.counters}` : ''}`;
    writeFileSync(join(dir, 'frames.json'), JSON.stringify({ key: seg.key, place: seg.place, hour: seg.hour, sequence: kind, renderer: R, durationMs: cap.durationMs, cadenceMs: CADENCE,
      grid: res.grid, horizonRow: res.horizonRow, moving, pictureMoves: res.moving, staticTiles: res.staticTiles.length, gpuCounters: cap.counters,
      frames: cap.frames.map((f, k) => ({ k, t: f.t, state: f.state })), pairs: res.perPair, findings }, null, 1) + '\n');
    return { kind, frames: cap.frames.length, durationMs: cap.durationMs, moving, moved, sheet: `${rel}/sheet.png`, strip: `${rel}/strip.png`, sheetW: sheet.width, sheetH: sheet.height,
      cols: sheet.cols, cell: sheet.cell, kept, findings, counts: res.counts, stateSummary: summary };
  }

  async function doSegment(seg) {
    const place = placeNamed(seg.place);
    const rec = { key: seg.key, place: seg.place, hour: seg.hour, hourValue: seg.hourValue, interior: seg.interior, what: place.what, problems: [], sequences: [] };
    const fail = (m) => { rec.problems.push(m); failures.push(`${seg.key}: ${m}`); ctx.log(`  ${seg.key}: FAIL ${m}`); };
    // OT3-1120: every anchor still proves the black land (OT3-811) and missing textures absent.
    const checkAnchor = (img) => {
      const chk = anchorCheck(img, place);
      rec.blackLand = chk.blackLand;
      rec.magenta = chk.magenta;
      ctx.log(`  ${seg.key}: anchor exact black ${Math.round(chk.blackLand.share * 1000) / 10}%, warning magenta ${chk.magenta.pixels} px`);
      for (const m of chk.problems) fail(`anchor (${seg.place}, ${seg.hour}): ${m}`);
    };
    let want = null, arrival = null;
    try {
      if (place.interior) {
        await enterDoor(ctx, c, place.interior);
        await ctx.sleep(2000);
        const p = await poseNow(c);
        arrival = { x: p.x, y: p.y, z: p.z };
        want = { ...arrival, yaw: place.yaw, pitch: place.pitch };
        await reachPose(ctx, c, want, { snap: false });
      } else {
        await toOutdoors(ctx, c);
        want = { ...place.spot, yaw: place.yaw, pitch: place.pitch, slip: place.slip };
        await reachPose(ctx, c, want, { snap: true });
        const wantSky = placeWeather(place);
        const sky = await awaitSky(ctx, c, wantSky, { timeoutS: SKY_S });
        rec.sky = sky;
        if (sky.mirror && !sky.arrived) fail(`the sky is not weather ${wantSky} after ${sky.waitedS} s: ${sky.reason}`);
        else ctx.log(`  ${seg.key}: sky ${sky.mirror ? `weather ${wantSky} (${sky.waitedS} s)` : sky.reason}`);
        const p = await poseNow(c);
        want = { ...want, x: p?.x ?? want.x, y: p?.y ?? want.y };
        await reachPose(ctx, c, want, { snap: false });
      }
      rec.pose = (await poseNow(c)) ?? null;
      rec.cell = String(await c.eval('window.omw.state.cell||""').catch(() => ''));
      // The anchor: a settled still at the place's pose (paired across the renderers).
      if (!VD_FREE) {
        const { shot, img } = await pass.shot(c, seg.key, { what: `${place.what} (${seg.hour})`, night: !place.interior && seg.hour !== 'noon', dim: !!place.interior });
        rec.anchor = shot.file;
        anchors.push(seg.key);
        checkAnchor(img);
      } else {
        const st = await settleScene(ctx, c, { minS: 4, quietS: 3, capS: 60 });
        const file = `${R}-${seg.key}.png`;
        await c.screenshot(join(OUT, file));
        rec.anchor = file;
        checkAnchor(decodePng(readFileSync(join(OUT, file))));
        rec.anchorSettled = st.verdict.settled;
        rec.viewDist = (await viewDistNow(c)).raw;
      }
      for (const kind of SEQUENCES) {
        const pose = kind === 'walk' ? { ...want, yaw: place.interior ? place.yaw : place.walkYaw } : want;
        try {
          await reachPose(ctx, c, pose, { snap: false });
          const cap = await capture(kind, pose);
          const q = analyze(seg, kind, pose, cap);
          rec.sequences.push(q);
          if (kind !== 'still' && q.moving === false) fail(`${kind}: the frames did not move (the camera stood still: face:/walk: not applied?)`);
          const top = rankFindings(q.findings).slice(0, 4).map((f) => `${f.kind} #${f.frame} ${f.sign ?? ''} ${f.magnitude}${f.region ? ` at ${f.region.x},${f.region.y} ${f.region.w}x${f.region.h}` : ''}`).join('; ');
          ctx.log(`SEQ ${seg.key}/${kind} [${R}]: ${q.frames} frames in ${(q.durationMs / 1000).toFixed(1)} s, ${q.moving ? 'moving' : 'still'}; findings ${JSON.stringify(q.counts)}${top ? `: ${top}` : ''}; ${q.stateSummary}`);
        } catch (e) {
          rec.sequences.push({ kind, error: errMsg(e), findings: [], counts: {} });
          fail(`${kind}: ${errMsg(e)}`);
        }
      }
      if (place.interior) {
        // Back to the arrival, so the nearest door is the one in (s992's walk ended at another).
        await c.cmd(snapCommand(arrival)).catch(() => {});
        await ctx.sleep(1500);
        await toOutdoors(ctx, c);
      }
    } catch (e) {
      fail(errMsg(e));
    }
    return rec;
  }

  try {
    c = await ctx.launchClient('drawup', `&tier=${TIER}${QUERY.query}`, { ...BOOT, chromeArgs });
    await c.dismissTour().catch(() => {});
    pass.client(c);
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
    settings = settingsSections(await c.eval(READ_CFG).catch(() => ''));
    fovY = fovOfSettings(settings);
    manifest.checks.settings = { tier: TIER, ...settings, fovY };
    ctx.log(`  settings: [Shadows] ${JSON.stringify(settings.Shadows)}; [Shaders] ${JSON.stringify(settings.Shaders)}; fov ${fovY}`);
    await c.eval(HIDE_PAGE_NOTES).catch(() => {});
    for (const piece of ['compass', 'party', 'net']) await c.cmd(`hud:${piece}:off`).catch(() => {});
    ctx.log(`  camera ${await setupCamera(ctx, c)}`);
    hud = await hideHud(ctx, c);
    manifest.checks.hud = hud;
    ctx.log(`  HUD: ${hud.error ? `ToggleMenus failed: ${hud.error}` : `ToggleMenus ran; bottom-left box changed ${hud.hudDelta} levels, the scene ${hud.sceneDelta}: ${hud.hidden ? 'hidden' : 'NOT CLEARLY HIDDEN (the overlay mask and seamBottom keep it out of the detectors)'}`}`);

    for (const block of PLAN.blocks) {
      ctx.log(`HOUR ${block} (${HOURS[block]})`);
      try {
        await toOutdoors(ctx, c);
        await reachPose(ctx, c, { ...SEYDA.spot, yaw: SEYDA.yaw, pitch: SEYDA.pitch }, { snap: true });
        const h = await pinHour(ctx, c, HOURS[block]);
        ctx.log(`  hour ${h.h0} -> ${h.hour} (want ${HOURS[block]})${h.problem ? ` WRONG: ${h.problem}` : ''}`);
        if (h.problem) failures.push(`hour ${block}: ${h.problem}`);
        // OT3-1651: Clear everywhere, except a place's own weather (Moesring: Blizzard).
        for (const [r, w] of regionWeathers(PLAN.places.map(placeNamed))) {
          const filed = await forceWeather(ctx, c, [r], w);
          if (!filed.includes(r)) failures.push(`hour ${block}: weather ${w} not filed in ${r} (ChangeWeather on Fargoth)`);
        }
        if (!VD_FREE) await pass.pinViewDist(c);
      } catch (e) {
        failures.push(`hour ${block}: ${errMsg(e)}`);
        ctx.log(`  hour ${block}: ${errMsg(e)}`);
      }
      for (const seg of PLAN.segments.filter((s) => s.hour === block)) segments.push(await doSegment(seg));
    }
    await pass.endClient(c);
  } catch (e) {
    failures.push(`the run stopped: ${errMsg(e)}`);
  } finally {
    await c?.close?.();
    // The findings, the sheet, the index (both renderers on record).
    const rows = segments.flatMap((s) => s.sequences.flatMap((q) => (q.findings ?? []).map((f) => ({ key: s.key, place: s.place, hour: s.hour, ...f }))));
    const lean = segments.map((s) => ({ ...s, sequences: s.sequences.map(({ findings, ...q }) => ({ ...q, findings: findings ?? [] })) }));
    const record = { renderer: R, engine: manifest.engine, at: manifest.at, ticket: 'OT3-1032', window: windowSize, tier: TIER, query: QUERY.query, cadenceMs: CADENCE, turn: TURN_CFG, walk: WALK_CFG, still: STILL_CFG,
      viewDistance: VD_FREE ? 'free' : 'pinned at the ceiling', detect: DETECT, settings, hud, plan: PLAN, segments: lean, findings: rows };
    writeFileSync(join(OUT, `${R}-findings.json`), JSON.stringify(record, null, 1) + '\n');
    writeFileSync(join(OUT, `${R}-drawup.html`), drawupSheet({ renderer: R, engine: manifest.engine, at: manifest.at, segments: lean, settings, hud, query: QUERY.query,
      notes: [`tier ${TIER}, window ${windowSize}, view distance ${VD_FREE ? 'free' : 'pinned at the ceiling'}, frame every ${CADENCE} ms`, `page switches (DRAWUP_QUERY): ${QUERY.query || 'none (run A, the shipped look)'}`] }));
    const byR = {};
    for (const r of ['webgl2', 'webgpu']) {
      const f = join(OUT, `${r}-findings.json`);
      try { if (existsSync(f)) byR[r] = JSON.parse(readFileSync(f, 'utf8')); } catch { /* left out */ }
    }
    writeFileSync(join(OUT, 'drawup.html'), drawupIndex(byR));
    pass.finish(anchors);
    const counts = {};
    for (const f of rows) counts[f.kind] = (counts[f.kind] ?? 0) + 1;
    ctx.log(`findings [${R}]: ${rows.length} (${JSON.stringify(counts)}) -> ${join(OUT, `${R}-drawup.html`)}, ${join(OUT, 'drawup.html')}`);
    for (const f of rankFindings(rows.filter((x) => x.sequence !== 'still')).slice(0, 15)) {
      ctx.log(`  ${f.key}/${f.sequence} ${f.kind} #${f.frame} ${f.sign ?? ''} ${f.magnitude}${f.region ? ` at ${f.region.x},${f.region.y} ${f.region.w}x${f.region.h}` : ''}${f.row !== undefined ? ` row ${f.row}` : ''}`
        + `${f.state?.length ? ` [${f.state.slice(0, 3).map((d) => `${d.what} ${JSON.stringify(d.from)}->${JSON.stringify(d.to)}`).join(', ')}]` : ''}`);
    }
    if (GATE) for (const f of gateFindings(rows, GATE_LEVELS)) failures.push(`finding ${f.key}/${f.sequence} ${f.kind} #${f.frame} ${f.sign ?? ''} ${f.magnitude} (DRAWUP_GATE)`);
  }
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT ${R}: ${failures.length ? 'FAIL' : 'PASS'}: ${segments.filter((s) => !s.problems.length).length}/${PLAN.segments.length} segments clean -> ${join(OUT, 'drawup.html')}`);
  assert.equal(failures.length, 0, failures.slice(0, 20).join('; '));
}

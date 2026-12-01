// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1281 (OT3-1071, OT3-1049, OT3-1048): THE LAMP AND SHADOW WALK. The engine half of the "dark to
// light" shading (OT3-1032): the stable light cut (lamp pools must not come and go as terrain and
// paging chunks split under a walking player) and the two blended shadow cascades (shadows must
// reach ~58 m on high and never switch resolution in a line). A moving camera walks s1280's routes
// past the known pop spots and shoots full-res frames on both renderers, with the engine's own
// counters beside every frame.
//
// A MEASUREMENT: it SKIPS unless MEASURE_ON=1 (docs/MEASUREMENTS.md). One retail client per
// renderer pass: HARNESS_RENDERER=both on an OMW_WEBGPU=1 bake runs a WebGL2 and a WebGPU pass.
//
// Per pass: s1280's machinery (clock frozen by SERVER_RULES, first person, page notes and HUD off,
// the settings read back). Per HOUR BLOCK (lampwalk.mjs: night 23 for the lamps, afternoon 16 for
// long shadows; LAMPWALK_HOURS picks): rest to the hour at the Seyda Neen start, Clear forced in
// every region of the route, the view distance pinned at the tier's ceiling; per PLACE
// (lampwalk.mjs ROUTES; LAMPWALK_PLACES picks): balmora-street (night, afternoon: the street past
// Caius Cosades' door, the known lamp pop), seyda-street (both), seyda-docks (night: the pier
// lanterns), vivec-canton (night), isles-fields and ghostgate (afternoon: open ground where a
// shadow 15-58 m out is new), then vivec-waistworks (44 light refs) and balmora-mages (30) at night
// through their own doors. At each: an anchor still (paired across renderers), then four SEQUENCES,
// a frame every LAMPWALK_CADENCE_MS (200) with drawup.mjs FRAME_STATE (pose, view distance, sky,
// cell, frame time, paging, window.__omwLightStats, window.__omwShadowStats):
//   still  2 s standing: the control;
//   turn   a slow 360 deg turn (30 deg/s);
//   walk   LAMPWALK_WALK_MS (12 s) along the place's walk heading;
//   back   the same walk back (turned 180 deg): a lamp that pops does it at the same spot both ways.
// The drawup.mjs detectors (pop, flip, seam, jump/pumping, far-band) read each sequence; per
// sequence a contact sheet with the findings boxed, an APNG strip, frames.json and the full-res
// frames a finding names, under harness-out/lampwalk/<renderer>-frames/<place>-<hour>/<sequence>/.
// Out: <renderer>-lampwalk.html (drawup.mjs drawupSheet), <renderer>-findings.json, lampwalk.html
// (both renderers' counts), index.html (the anchors side by side).
//
// FAILS (both passes): the hour, the weather, a pose, a door, an anchor that is not a scene, a turn
// or walk whose frames did not move, and the two engine checks of these tickets (lampwalk.mjs):
//   lights   no window.__omwLightStats (a bake before OT3-1071), or standing still an object's
//            light list changed its lamps (the held cut must not move with nothing moving);
//   shadows  outdoors: no window.__omwShadowStats (a bake before OT3-1048), fewer cascades than
//            the page's [Shadows] number of shadow maps, or a cascade split that moved during a
//            sequence (it is a fixed distance: a quarter of maximum shadow map distance).
// On the WebGPU pass also the _webgpuab.mjs checks (dropped frames, [gpu] errors, the renderer).
// The image findings are reported, not failed, unless LAMPWALK_GATE=1 (drawup.mjs gateFindings on
// the turn/walk/back sequences, LAMPWALK_GATE_LEVELS 20).
//
// WHAT THE FRAMES SHOULD SHOW on a bake with OT3-1071/1048: at night along balmora-street and
// past Seyda Neen's lanterns, a lamp's pool on the ground and walls stays lit from frame to frame
// while walking out and back (no pop/flip finding in walk/back that the still control lacks; the
// light counters' `changed` stays 0 standing still); in the afternoon, building, fence and tree
// shadows drawn out to ~58 m on high (~44 m mid), fading out from ~26 m (20 m), with no line or
// change of sharpness where the near cascade ends (~14.6 m high, 11 m mid) while walking or turning.
//
//   MEASURE_ON=1 SCENARIOS="s1281" [LAMPWALK_PLACES=balmora-street] [LAMPWALK_HOURS=night] \
//     [HARNESS_RENDERER=both HARNESS_GPU=intel] ENGINE_TAG=... PEER_TAG=... bash ci/jenkins/run-harness.sh
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine (snapto:, face:, walk:, rest:, mwscript:, door:enter, vdpin:).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL } from './_phase.mjs';
import { measuring } from './_measure.mjs';
import { runLine } from './_trib.mjs';
import { enterDoor } from './_journey.mjs';
import { forceWeather, pinHour, poseNow, reachPose, setupCamera } from './_fixedpose.mjs';
import { awaitSky, envNum, openPass } from './_webgpuab.mjs';
import { decodePng, encodePng } from '../image-diff.mjs';
import { SERVER_RULES, faceCommand, snapCommand } from '../look-ab.mjs';
import { GPU_COUNTERS_RE, HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';
import { CLEAR, DETECT, FRAME_STATE, HUD_BOX, REGIONS, SCENE_BOX, STILL, TURN, boxesOn, contactSheet, createAnalyzer, drawBox, drawupIndex, drawupSheet,
  encodeApng, fovOfSettings, frameGrids, frameStateOf, framesToKeep, gateFindings, meanAbsDiff, placeNamed, rankFindings, settingsSections, stateSummary,
  thumbOf, turnTarget } from '../drawup.mjs';
import { LAMPWALK_HOURS, LAMPWALK_WALK_MS, expectedSplit, lampwalkMinutes, lampwalkPlan, lightDelta, lightVerdict, shadowVerdict } from '../lampwalk.mjs';

const list = (name) => (process.env[name] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const TIER = /^(low|mid|high)$/.test(process.env.LAMPWALK_TIER ?? '') ? process.env.LAMPWALK_TIER : 'high';
const CADENCE = envNum('LAMPWALK_CADENCE_MS', 200);
const WALK_MS = envNum('LAMPWALK_WALK_MS', LAMPWALK_WALK_MS);
const SKY_S = envNum('LAMPWALK_SKY_S', 180);
const KEEP_MAX = envNum('LAMPWALK_KEEP_MAX', 24);
const THUMB = envNum('LAMPWALK_THUMB', 4);
const GATE = process.env.LAMPWALK_GATE === '1';
const GATE_LEVELS = envNum('LAMPWALK_GATE_LEVELS', 20);
const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";
const OUTDOORS = '/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))';
const SEYDA = placeNamed('seyda-street');

let PLAN = null, PLAN_ERROR = null;
try { PLAN = lampwalkPlan({ places: list('LAMPWALK_PLACES'), hours: list('LAMPWALK_HOURS') }); } catch (e) { PLAN_ERROR = String(e?.message ?? e); }

export const windowSize = process.env.LAMPWALK_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = (PLAN ? lampwalkMinutes(PLAN) : 20) * 60_000;
export const serverRules = SERVER_RULES;

const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const pad = (k) => String(k).padStart(3, '0');
const fold = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

async function screenshotImg(c) {
  const shot = await c.cdp('Page.captureScreenshot', { format: 'png' });
  return decodePng(Buffer.from(shot.data, 'base64'));
}

async function toOutdoors(ctx, c) {
  const cell = String(await c.eval('window.omw.state.cell||""').catch(() => ''));
  if (/^-?\d+,-?\d+$/.test(cell)) return;
  await c.cmd('door:enter');
  await c.waitFor(OUTDOORS, 60_000, `${c.name}: never left "${cell}" for the outdoors`);
  await ctx.sleep(1500);
}

async function hideHud(ctx, c) {
  const out = { toggled: false };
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
  const pass = openPass(ctx, { dir: 'lampwalk', title: 's1281 lamp and shadow walk: the anchor stills', ticket: 'OT3-1071', sampleS: 2,
    intro: 'OT3-1071 / OT3-1048: each place and hour\'s settled still before its walk, the same camera on both renderers. The sequences and their findings are on lampwalk.html.' });
  const { failures, manifest } = pass;
  const OUT = pass.out, R = pass.renderer;
  const FR = `${R}-frames`;
  mkdirSync(join(OUT, FR), { recursive: true });
  ctx.log(`pass ${R}; tier ${TIER}; ${PLAN.segments.length} segments (${PLAN.blocks.join(', ')}); cadence ${CADENCE} ms, walk ${WALK_MS} ms out and back; budget ${Math.round(timeoutMs / 60_000)} min`);
  const segments = [];
  const anchors = [];
  let settings = null, fovY = 60, shadowCfg = { maps: 1, split: 0 };
  let c = null;

  async function capture(kind, want) {
    const dur = kind === 'turn' ? Math.round((TURN.totalDeg / TURN.rateDegS) * 1000) + 600 : kind === 'still' ? STILL.ms : WALK_MS + 400;
    const mark = pass.gpuMark(c);
    const frames = [];
    let driver = Promise.resolve();
    const at = await poseNow(c);
    const t0 = Date.now();
    if (kind === 'turn') {
      driver = (async () => {
        for (;;) {
          const tt = turnTarget(want.yaw, Date.now() - t0, TURN);
          await c.cmd(faceCommand(at, tt.yaw, want.pitch)).catch(() => {});
          if (tt.done) break;
          await ctx.sleep(TURN.stepMs);
        }
      })();
    } else if (kind === 'walk' || kind === 'back') {
      await c.cmd(`walk:0,1,${WALK_MS}`);
    }
    for (let i = 0; ; i++) {
      const due = t0 + i * CADENCE;
      if (Date.now() - t0 > dur) break;
      if (due > Date.now()) await ctx.sleep(due - Date.now());
      const shot = await c.cdp('Page.captureScreenshot', { format: 'png' });
      const state = frameStateOf(await c.eval(FRAME_STATE).catch(() => null));
      frames.push({ t: Date.now() - t0, png: Buffer.from(shot.data, 'base64'), state });
    }
    await driver;
    const counters = pass.mode ? (pass.gpuSince(c, mark).filter((l) => GPU_COUNTERS_RE.test(l)).slice(-1)[0] ?? '').trim().slice(0, 240) || null : null;
    return { frames, durationMs: Date.now() - t0, counters };
  }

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
    const kept = [];
    for (const k of framesToKeep(findings, cap.frames.length, KEEP_MAX)) {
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
    const lights = lightDelta(states);
    const lv = lightVerdict(kind, lights);
    const sv = shadowVerdict(states, { ...shadowCfg, interior: seg.interior });
    const p0 = states.find((s) => s?.pose)?.pose, p1 = [...states].reverse().find((s) => s?.pose)?.pose;
    const moved = p0 && p1 ? Math.round(Math.hypot(p1.x - p0.x, p1.y - p0.y)) : null;
    const summary = `${stateSummary(states)}${moved !== null && kind !== 'still' && kind !== 'turn' ? `; walked ${moved} u` : ''}`
      + `; lights ${lights ? JSON.stringify(lights) : 'none'}; shadows cascades ${sv.cascades.join('/') || '?'} split ${sv.splits.join('/') || '?'}${cap.counters ? `; ${cap.counters}` : ''}`;
    writeFileSync(join(dir, 'frames.json'), JSON.stringify({ key: seg.key, place: seg.place, hour: seg.hour, sequence: kind, renderer: R, durationMs: cap.durationMs, cadenceMs: CADENCE,
      lights, lightVerdict: lv, shadowVerdict: sv, grid: res.grid, horizonRow: res.horizonRow, moving: res.moving, gpuCounters: cap.counters,
      frames: cap.frames.map((f, k) => ({ k, t: f.t, state: f.state })), pairs: res.perPair, findings }, null, 1) + '\n');
    return { kind, frames: cap.frames.length, durationMs: cap.durationMs, moving: res.moving, moved, sheet: `${rel}/sheet.png`, strip: `${rel}/strip.png`, sheetW: sheet.width, sheetH: sheet.height,
      cols: sheet.cols, cell: sheet.cell, kept, findings, counts: res.counts, stateSummary: summary, lights, lightVerdict: lv, shadowVerdict: sv };
  }

  async function doSegment(seg) {
    const place = placeNamed(seg.place);
    const rec = { key: seg.key, place: seg.place, hour: seg.hour, hourValue: seg.hourValue, interior: seg.interior, what: place.what, problems: [], sequences: [] };
    const fail = (m) => { rec.problems.push(m); failures.push(`${seg.key}: ${m}`); ctx.log(`  ${seg.key}: FAIL ${m}`); };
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
        want = { ...place.spot, yaw: place.yaw, pitch: place.pitch };
        await reachPose(ctx, c, want, { snap: true });
        const sky = await awaitSky(ctx, c, CLEAR, { timeoutS: SKY_S });
        rec.sky = sky;
        if (sky.mirror && !sky.arrived) fail(`the sky is not Clear after ${sky.waitedS} s: ${sky.reason}`);
        const p = await poseNow(c);
        want = { ...want, x: p?.x ?? want.x, y: p?.y ?? want.y };
        await reachPose(ctx, c, want, { snap: false });
      }
      rec.cell = String(await c.eval('window.omw.state.cell||""').catch(() => ''));
      const { shot } = await pass.shot(c, seg.key, { what: `${place.what} (${seg.hour})`, night: !place.interior && seg.hour === 'night', dim: !!place.interior });
      rec.anchor = shot.file;
      anchors.push(seg.key);
      const walkYaw = place.interior ? place.yaw : place.walkYaw;
      for (const kind of seg.sequences) {
        let pose = want;
        if (kind === 'walk') pose = { ...want, yaw: walkYaw };
        if (kind === 'back') { const here = await poseNow(c); pose = { ...want, x: here?.x ?? want.x, y: here?.y ?? want.y, z: here?.z ?? want.z, yaw: fold(walkYaw + 180) }; }
        try {
          await reachPose(ctx, c, pose, { snap: false });
          const cap = await capture(kind, pose);
          const q = analyze(seg, kind, pose, cap);
          rec.sequences.push(q);
          if (kind !== 'still' && q.moving === false) fail(`${kind}: the frames did not move (face:/walk: not applied?)`);
          for (const p of [...q.lightVerdict.problems, ...q.shadowVerdict.problems]) fail(`${kind}: ${p}`);
          const top = rankFindings(q.findings).slice(0, 4).map((f) => `${f.kind} #${f.frame} ${f.sign ?? ''} ${f.magnitude}`).join('; ');
          ctx.log(`SEQ ${seg.key}/${kind} [${R}]: ${q.frames} frames, ${q.moving ? 'moving' : 'still'}; findings ${JSON.stringify(q.counts)}${top ? `: ${top}` : ''}; ${q.stateSummary}`
            + `${q.lightVerdict.notes.length ? `; ${q.lightVerdict.notes.join('; ')}` : ''}`);
        } catch (e) {
          rec.sequences.push({ kind, error: errMsg(e), findings: [], counts: {} });
          fail(`${kind}: ${errMsg(e)}`);
        }
      }
      if (place.interior) {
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
    c = await ctx.launchClient('lampwalk', `&tier=${TIER}`, { ...BOOT, chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
    await c.dismissTour().catch(() => {});
    pass.client(c);
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
    settings = settingsSections(await c.eval(READ_CFG).catch(() => ''));
    fovY = fovOfSettings(settings);
    const maps = Number(settings?.Shadows?.['number of shadow maps'] ?? 1);
    const dist = Number(settings?.Shadows?.['maximum shadow map distance'] ?? 0);
    shadowCfg = { maps, split: expectedSplit(dist, maps, Number(settings?.Shadows?.['split point uniform logarithmic ratio'] ?? 0.5), Number(settings?.Shadows?.['split point bias'] ?? 0)) };
    manifest.checks.settings = { tier: TIER, ...settings, fovY, shadowCfg };
    ctx.log(`  settings: [Shadows] ${JSON.stringify(settings.Shadows)}; [Shaders] ${JSON.stringify(settings.Shaders)}; expected cascades ${maps}, split ${shadowCfg.split}`);
    await c.eval(HIDE_PAGE_NOTES).catch(() => {});
    for (const piece of ['compass', 'party', 'net']) await c.cmd(`hud:${piece}:off`).catch(() => {});
    ctx.log(`  camera ${await setupCamera(ctx, c)}`);
    manifest.checks.hud = await hideHud(ctx, c);

    for (const block of PLAN.blocks) {
      ctx.log(`HOUR ${block} (${LAMPWALK_HOURS[block]})`);
      try {
        await toOutdoors(ctx, c);
        await reachPose(ctx, c, { ...SEYDA.spot, yaw: SEYDA.yaw, pitch: SEYDA.pitch }, { snap: true });
        const h = await pinHour(ctx, c, LAMPWALK_HOURS[block]);
        if (h.problem) failures.push(`hour ${block}: ${h.problem}`);
        const filed = await forceWeather(ctx, c, REGIONS, CLEAR);
        for (const r of REGIONS) if (!filed.includes(r)) failures.push(`hour ${block}: Clear not filed in ${r} (ChangeWeather on Fargoth)`);
        await pass.pinViewDist(c);
      } catch (e) {
        failures.push(`hour ${block}: ${errMsg(e)}`);
      }
      for (const seg of PLAN.segments.filter((s) => s.hour === block)) segments.push(await doSegment(seg));
    }
    await pass.endClient(c);
  } catch (e) {
    failures.push(`the run stopped: ${errMsg(e)}`);
  } finally {
    await c?.close?.();
    const rows = segments.flatMap((s) => s.sequences.flatMap((q) => (q.findings ?? []).map((f) => ({ key: s.key, place: s.place, hour: s.hour, ...f }))));
    const lean = segments.map((s) => ({ ...s, sequences: s.sequences.map(({ findings, ...q }) => ({ ...q, findings: findings ?? [] })) }));
    writeFileSync(join(OUT, `${R}-findings.json`), JSON.stringify({ renderer: R, engine: manifest.engine, at: manifest.at, tickets: ['OT3-1071', 'OT3-1049', 'OT3-1048'], window: windowSize,
      tier: TIER, cadenceMs: CADENCE, walkMs: WALK_MS, settings, shadowCfg, plan: PLAN, segments: lean, findings: rows }, null, 1) + '\n');
    writeFileSync(join(OUT, `${R}-lampwalk.html`), drawupSheet({ renderer: R, engine: manifest.engine, at: manifest.at, segments: lean, settings, hud: manifest.checks.hud ?? null,
      notes: [`s1281 lamp and shadow walk: tier ${TIER}, window ${windowSize}, frame every ${CADENCE} ms, walk ${WALK_MS} ms out and back`] }));
    const byR = {};
    for (const r of ['webgl2', 'webgpu']) {
      const f = join(OUT, `${r}-findings.json`);
      try { if (existsSync(f)) byR[r] = JSON.parse(readFileSync(f, 'utf8')); } catch { /* left out */ }
    }
    writeFileSync(join(OUT, 'lampwalk.html'), drawupIndex(byR, { kinds: ['still', 'turn', 'walk', 'back'], title: 's1281 lamp and shadow walk (OT3-1071, OT3-1048)', sheet: 'lampwalk' }));
    pass.finish(anchors);
    ctx.log(`findings [${R}]: ${rows.length} -> ${join(OUT, `${R}-lampwalk.html`)}`);
    for (const f of rankFindings(rows.filter((x) => x.sequence !== 'still')).slice(0, 15)) ctx.log(`  ${f.key}/${f.sequence} ${f.kind} #${f.frame} ${f.sign ?? ''} ${f.magnitude}`);
    if (GATE) for (const f of gateFindings(rows.filter((x) => x.sequence !== 'still'), GATE_LEVELS)) failures.push(`finding ${f.key}/${f.sequence} ${f.kind} #${f.frame} ${f.magnitude} (LAMPWALK_GATE)`);
  }
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT ${R}: ${failures.length ? 'FAIL' : 'PASS'}: ${segments.filter((s) => !s.problems.length).length}/${PLAN.segments.length} segments clean -> ${join(OUT, 'lampwalk.html')}`);
  assert.equal(failures.length, 0, failures.slice(0, 20).join('; '));
}

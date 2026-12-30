// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-257 (WG15): the pure half of s989 (WebGPU vs WebGL2 side by side): frame-time summaries,
// boot times, the perf-ab-shaped rows perf-table.mjs aggregates across machines, and the
// verdict. Kept out of the scenario so server/test can pin it without a browser.

import { perfVerdict } from './perf-table.mjs';

// OT3-257 (s989 on 6ad759d4): a WebGPU client whose frame pump was dead (the engine threw every
// frame) left the page's requestAnimationFrame running empty, so each 10 s sample held ~65,000
// deltas of 0.15 ms; the run's frames (5 spots, 330,000) went through Math.max(...xs) and
// frameMs.push(...raf), which pass every element as a call argument, and Node threw "Maximum call
// stack size exceeded" for all three WebGPU runs. Every reduction here is a loop: any length.

/** The largest of `xs` (finite or not, as given); -Infinity when empty, like Math.max(). */
export function maxOf(xs) {
  let m = -Infinity;
  for (const x of xs ?? []) if (x > m || Number.isNaN(x)) m = x;
  return m;
}

/** The smallest of `xs`; Infinity when empty, like Math.min(). */
export function minOf(xs) {
  let m = Infinity;
  for (const x of xs ?? []) if (x < m || Number.isNaN(x)) m = x;
  return m;
}

/** Appends every element of `from` to `to`, one at a time (a spread call passes one argument per element). */
export function pushAll(to, from) {
  for (const x of from ?? []) to.push(x);
  return to;
}

/** Nearest-rank quantile (as _measure.mjs); NaN when empty. */
export function quantile(xs, q) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}

const r2 = (x) => (Number.isFinite(x) ? Number(x.toFixed(2)) : null);

/**
 * Frame times in ms (requestAnimationFrame deltas, or the engine's own 1 s means) ->
 * { frames, p50, p95, p99, max, mean, fps }. Non-finite and non-positive samples are dropped.
 */
export function frameSummary(ms) {
  const xs = (ms ?? []).map(Number).filter((x) => Number.isFinite(x) && x > 0);
  if (!xs.length) return { frames: 0, p50: null, p95: null, p99: null, max: null, mean: null, fps: null };
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return { frames: xs.length, p50: r2(quantile(xs, 0.5)), p95: r2(quantile(xs, 0.95)), p99: r2(quantile(xs, 0.99)),
    max: r2(maxOf(xs)), mean: r2(mean), fps: r2(1000 / mean) };
}

/**
 * Boot times in seconds from the page's window.__omwBoot marks (performance.now() of the
 * navigation: runtimeInit, firstFrame, netJoined, released) and the harness's launch-to-Joined
 * wall time. A missing mark is null.
 */
export function bootSummary(marks, harnessJoinS) {
  const s = (k) => (marks && Number.isFinite(Number(marks[k])) && marks[k] !== null ? r2(Number(marks[k]) / 1000) : null);
  return { runtimeInitS: s('runtimeInit'), firstFrameS: s('firstFrame'), joinedS: s('netJoined'), releasedS: s('released'),
    harnessJoinS: Number.isFinite(harnessJoinS) ? r2(harnessJoinS) : null };
}

/**
 * A client whose engine is not drawing (OT3-257, s989 on 6ad759d4: the WebGPU pump threw every
 * frame, "$16 is not defined"): the page's rAF still ticks, with nothing behind it, so the
 * displayed "frames" are 0.15 ms apart, the engine publishes no frame mean (window.__frameMs
 * stays 0 -> engine p50 null) and Module._omw_webgpu_frames does not move. Such a sample is not
 * a frame time; reporting it as one made WebGPU look 100x faster. frame / engine: frameSummary
 * of the displayed rAF deltas and of the engine's 1 s means; presented: WebGPU frames the engine
 * presented over the window (null when the page cannot say: WebGL2). Returns null for a live
 * client, else the plain problem.
 */
export const DEAD_FRAME_MS = 1;
export function deadClient({ frame, engine, presented = null } = {}) {
  const f = frame ?? {}, e = engine ?? {};
  const engineMs = Number.isFinite(e.p50) ? e.p50 : null;
  if (Number.isFinite(presented) && presented === 0 && f.frames > 0) {
    return `the engine is not drawing: 0 WebGPU frames presented over ${f.frames} displayed frames (frame p50 ${f.p50} ms, engine p50 ${engineMs ?? 'none'})`;
  }
  if (Number.isFinite(f.p50) && f.p50 < DEAD_FRAME_MS && !(engineMs !== null && engineMs >= DEAD_FRAME_MS)) {
    return `the engine is not drawing: displayed frames p50 ${f.p50} ms over ${f.frames} frames (an empty requestAnimationFrame), `
      + `engine p50 ${engineMs === null ? 'none (window.__frameMs never set)' : `${engineMs} ms`}`;
  }
  return null;
}

/**
 * OT3-257: s989's views, deterministic like s990's since 86efbfbb/16f218c5. On 6ad759d4 the run
 * took whatever sky the world had (Balmora: rain at dusk) and turned to fixed compass headings
 * from wherever ?start= put the character (Balmora: -12338,-12255 on the hill east of the town,
 * where east, south and west face the hillside: 182-193 colours, "not a rendered scene"), in the
 * camera the idle vanity orbit had left (third person, the body in frame).
 * Now per scene: the clock at AB_HOUR (noon, rest: on a frozen clock, look-ab.mjs SERVER_RULES),
 * the weather forced Clear (ChangeWeather on `ref`, the nearest content ref the mwscript: hook
 * runs the line on: it must stand within the 3x3 cells around the spot -- Fargoth is only in
 * Seyda Neen) in every region the spots stand in (Morrowind.esm CELL RGNN), first person with the
 * vanity orbit off, and each view an absolute pose (snapto: at the spot, onGround: z is only a
 * start height; yaw/pitch in degrees, engine convention: yaw 0 = north (+y), 90 = east, pitch > 0
 * looks down) read back from the pose mirror before the shot. Both renderers take the same poses.
 * Where the views come from (each one a rendered scene on record):
 *   Seyda Neen  s990's spawn views (look-ab.mjs VIEWS), all rendered scenes at noon in Clear on
 *               01d9ab99 (street 341 colours, coast 289, shore 300, grazing 314).
 *   Balmora     the strider port (Selvil Sareloth's platform, s992 balmora-port: north along the
 *               Odai into the town, 314 colours even at night on 6ad759d4) and two turns inside
 *               that same picture (the east bank's rows, the roofs below the platform); and s992's
 *               balmora-street outside Caius Cosades' door (-2,-2).
 *   Vivec       the ?start=Vivec spot (cell 5,-10, north of the Telvanni canton), whose
 *               west/south/ground turns were rendered scenes on 6ad759d4 (240-354 colours):
 *               the canton across the water, the bridge, the water south, the slope.
 */
// OT3-1008 (s989 on webgpu-b7c6786): Balmora east-bank and rooftops were 16.7% / 12.1% apart, the
// WebGPU shots fogged a few cells out. The dynamic view distance (scripts/mp/viewdistctl.lua) gave
// each client its own distance: WebGPU's 40-53 ms frames, whose cost follows the draws, took it to
// the floor (8192 on high: land fog 6144-8192), WebGL2's flat 22-27 ms left it at the ceiling. So
// both runs are pinned at the tier's ceiling (the 'vdpin:max' test hook) before their shots, what
// the controller had chosen on its own until then is reported (run.viewDistFree), each shot carries
// the distance it was taken at, and a pair taken at two distances is not judged as a parity pair.

/**
 * The view-distance mirror (viewdist.lua): omw.state.viewDistance (the live distance) and
 * viewDistanceWhy ("<last decision> <frame ms>ms c<ceiling> d<downs> u<ups> ..."; "pinned ..."
 * while a pin holds). { vd, why, ceiling, pinned, raw }; null fields where the mirror is silent.
 */
export function viewDistOf(vd, why) {
  const w = String(why ?? '').trim();
  const n = Number(vd);
  const c = /\bc(\d+)\b/.exec(w);
  return { vd: String(vd ?? '') !== '' && Number.isFinite(n) && n > 0 ? n : null, why: w.split(/\s+/)[0] || null,
    ceiling: c ? Number(c[1]) : null, pinned: /^pinned\b/.test(w), raw: `${String(vd ?? '') || '?'} (${w || 'no mirror'})` };
}

/** Did 'vdpin:<to>' land? Pinned, and at the ceiling ('max') or at min(to, ceiling). */
export function pinLanded(v, to = 'max') {
  if (!v?.pinned || v.vd === null || v.ceiling === null) return false;
  const want = to === 'max' ? v.ceiling : Math.min(Number(to), v.ceiling);
  return Number.isFinite(want) && v.vd === want;
}

export const AB_HOUR = 12;
export const AB_WEATHER = 0; // Clear (look-ab.mjs WEATHER.clear)
export const AB_SCENES = [
  {
    scene: 'Seyda Neen', ref: 'fargoth', regions: ['Bitter Coast Region'],
    spots: { spawn: { x: -12288, y: -69632, z: 120 } },
    views: [
      { name: 'street', spot: 'spawn', yaw: 78.7, pitch: 3.7, what: 'east down the street: buildings, NPCs and their shadows' },
      { name: 'coast', spot: 'spawn', yaw: -80.5, pitch: 0, what: 'west along the Bitter Coast, water in front' },
      { name: 'shore', spot: 'spawn', yaw: 116.6, pitch: 2.1, what: 'east along the shoreline: docks and the shore across the water' },
      { name: 'grazing', spot: 'spawn', yaw: 26.6, pitch: 8.1, what: 'down onto the land 1-2 cells out' },
    ],
  },
  {
    scene: 'Balmora', ref: 'a_siltstrider', regions: ['West Gash Region'],
    spots: { port: { x: -21319, y: -18232, z: 1300 }, street: { x: -15263, y: -12790, z: 541 } },
    views: [
      { name: 'river', spot: 'port', yaw: 20.4, pitch: 1.3, what: 'from the strider port north along the Odai into Balmora' },
      { name: 'east-bank', spot: 'port', yaw: 55, pitch: 8, what: 'from the port, the rows of houses on the east bank' },
      { name: 'rooftops', spot: 'port', yaw: -5, pitch: 14, what: 'from the port, down onto the roofs and the canal below the platform' },
      { name: 'street', spot: 'street', yaw: -116.57, pitch: 2.56, what: "outside Caius Cosades' door, down the street" },
    ],
  },
  {
    scene: 'Vivec', ref: 'ex_vivec_waterfall_01', regions: ['Ascadian Isles Region'],
    spots: { north: { x: 45070, y: -77827, z: 400 } },
    views: [
      { name: 'canton', spot: 'north', yaw: -95, pitch: 3, what: 'west across the water to a canton' },
      { name: 'bridge', spot: 'north', yaw: -135, pitch: 5, what: 'south-west: the bridge, the water and a canton' },
      { name: 'water', spot: 'north', yaw: 180, pitch: 4, what: 'south over the water, trees on the shore' },
      { name: 'slope', spot: 'north', yaw: 26.6, pitch: 15, what: 'north-east up the grassy slope' },
    ],
  },
  // OT3-1073: the ash ground, asked for by name (drawup.mjs PLACES ghostgate).
  {
    scene: 'Ghostgate', ref: 'assantushansar', regions: ['Ashlands Region'],
    spots: { court: { x: 19715, y: 38795, z: 1369 } },
    views: [
      { name: 'south', spot: 'court', yaw: 180, pitch: 3, what: 'outside the Tower of Dusk, south through the gate court; Red Mountain behind' },
      { name: 'ground', spot: 'court', yaw: 180, pitch: 20, what: 'the same way, down onto the ground' },
    ],
  },
  // OT3-1065 (low tier interiors): rooms, asked for by name. The client boots at `start`, walks in through the
  // door at the spot (_journey.mjs enterDoor; the doors are drawup.mjs PLACES', whose file imports this one), and every view is from where it arrives.
  {
    scene: 'Balmora Mages Guild', start: 'Balmora', ref: 'a_siltstrider', regions: ['West Gash Region'],
    interior: { cell: 'Balmora, Guild of Mages', outsideCell: '-3,-2', outside: { x: -22067, y: -14040, z: 621 } },
    spots: { door: { x: -22067, y: -14040, z: 621 } },
    views: [
      { name: 'face', spot: 'door', yaw: 0, pitch: 5, what: 'Galbedir, 170 units ahead, between candles' },
      { name: 'lanterns', spot: 'door', yaw: 60, pitch: 5, what: 'the hall and its hanging lanterns' },
      { name: 'stairs', spot: 'door', yaw: 180, pitch: 10, what: 'back to the wall and down the stairs' },
    ],
  },
  {
    scene: 'Vivec Waistworks', start: 'Vivec', ref: 'ex_vivec_waterfall_01', regions: ['Ascadian Isles Region'],
    interior: { cell: 'Vivec, Foreign Quarter Upper Waistworks', outsideCell: '3,-10', outside: { x: 32199, y: -79119, z: 3095 } },
    spots: { door: { x: 32199, y: -79119, z: 3095 } },
    views: [
      { name: 'corridor', spot: 'door', yaw: 90, pitch: 5, what: 'down the corridor from the door, paper lanterns' },
      { name: 'side', spot: 'door', yaw: 45, pitch: 5, what: 'the same walls at an angle' },
      { name: 'door', spot: 'door', yaw: -90, pitch: 5, what: 'the door the player came in by' },
    ],
  },
];

const sceneKey = (s) => String(s).trim().toLowerCase();

/**
 * The views of a run: per scene asked (MEASURE_SCENES, names as ?start= takes them, any case),
 * its plan with each view resolved to an absolute pose ({ name, spot, x, y, z, yaw, pitch, what });
 * `only` keeps the named views (MEASURE_SPOTS). Throws on a scene without fixed views (a compass
 * turn from wherever the character stands is what failed on 6ad759d4) or a selection that keeps
 * no view of a scene. A spot's views are contiguous, so the run snaps once per spot.
 */
export function abPlan(scenes, only = []) {
  const keep = (only ?? []).map((v) => String(v).trim()).filter(Boolean);
  return (scenes ?? []).map((name) => {
    const sc = AB_SCENES.find((s) => sceneKey(s.scene) === sceneKey(name));
    if (!sc) throw new Error(`no fixed views for scene "${name}" (renderer-ab.mjs AB_SCENES has ${AB_SCENES.map((s) => s.scene).join(', ')})`);
    const views = sc.views.filter((v) => !keep.length || keep.includes(v.name)).map((v) => {
      const at = sc.spots[v.spot];
      if (!at) throw new Error(`${sc.scene} ${v.name}: unknown spot ${v.spot}`);
      return { name: v.name, spot: v.spot, x: at.x, y: at.y, z: at.z, yaw: v.yaw, pitch: v.pitch, what: v.what };
    });
    if (!views.length) throw new Error(`MEASURE_SPOTS=${keep.join(',')} keeps no view of ${sc.scene} (${sc.views.map((v) => v.name).join(', ')})`);
    return { scene: sc.scene, ref: sc.ref, regions: [...sc.regions], views, ...(sc.interior ? { start: sc.start, interior: sc.interior } : {}) };
  });
}

/** OT3-1073: where a run goes to let the land around `spot` go: another scene's first spot, at least five cells off. */
export function awayFrom(spot) {
  const far = AB_SCENES.filter((s) => !s.interior).map((s) => Object.values(s.spots)[0]).find((p) => Math.hypot(p.x - spot.x, p.y - spot.y) > 5 * 8192);
  if (!far) throw new Error('no spot far enough away');
  return far;
}

/** Distance (world units) between two read-back poses; NaN when either is missing. */
export function poseApart(a, b) {
  if (!a || !b) return NaN;
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

/**
 * One row per (scene, renderer) in perf-ab.mjs's shape, so perf-table.mjs can merge machines:
 * frameMsMedian / frameMsP99 over every displayed frame sampled at every spot of the run,
 * firstFrameS from the boot. `runs[r].frameMs` is the run's raw rAF deltas.
 */
export function perfRows(machine, scenes) {
  const rows = [];
  for (const sc of scenes) {
    for (const [asked, run] of Object.entries(sc.runs ?? {})) {
      if (!run || run.error || run.dead) continue; // a dead client's empty rAF is not a frame time
      const f = frameSummary(run.frameMs ?? []);
      rows.push({ label: `s989-${asked}`, machine, scene: sc.scene, renderer: run.renderer?.chosen ?? asked,
        rendererReason: run.renderer?.reason ?? null, adapter: run.renderer?.adapter ?? null,
        frameMsMedian: f.p50 ?? 0, frameMsP99: f.p99 ?? 0, firstFrameS: run.boot?.firstFrameS ?? 0, samples: f.frames });
    }
  }
  return rows;
}

/**
 * The verdict of a whole s989 run.
 * scenes: [{ scene, runs: { webgl2: run, webgpu: run }, parity: [{ spot, ssim, diffShare, pass, reasons,
 *   poseApart }] }], run: { error } | { renderer: { chosen, adapter, reason }, boot, frameMs, shots: [{ spot, scene }] }.
 * thresholds: { perfTolerance, perfGate, maxPoseApart }.
 * Fails on: a run that errored or ran the other renderer, a run's own problems (run.problems:
 * the hour, the forced weather, the camera), a client whose engine is not drawing (run.dead,
 * deadClient: one line, its shots and frames not judged and left out of the perf rows), a view
 * whose pose was not reached (shot.error), a screenshot that is not a rendered
 * scene, a parity pair outside the thresholds, two runs that stood too far apart for their views
 * to be the same picture, two shots taken at different view distances (OT3-1008: p.viewDist
 * { webgl2, webgpu }); and, only with perfGate, a measurement where WebGPU is worse.
 */
export function abVerdict({ machine, scenes, thresholds = {} }) {
  const { perfTolerance = 0.05, perfGate = false, maxPoseApart = 64 } = thresholds;
  const failures = [];
  for (const sc of scenes) {
    for (const [asked, run] of Object.entries(sc.runs ?? {})) {
      if (!run) { failures.push(`${sc.scene} ${asked}: no run`); continue; }
      if (run.error) { failures.push(`${sc.scene} ${asked}: ${String(run.error).split('\n')[0]}`); continue; }
      if (run.renderer?.chosen !== asked) failures.push(`${sc.scene} ${asked}: the client ran ${run.renderer?.chosen ?? 'unknown'}`);
      for (const p of run.problems ?? []) failures.push(`${sc.scene} ${asked}: ${p}`);
      // Its pictures and frame times are of a page with no engine behind it: one plain line.
      if (run.dead) { failures.push(`${sc.scene} ${asked}: ${run.dead}`); continue; }
      for (const s of run.shots ?? []) if (s.error) failures.push(`${sc.scene} ${asked} ${s.spot}: ${s.error}`);
      for (const s of run.shots ?? []) if (s.scene && !s.scene.scene) failures.push(`${sc.scene} ${asked} ${s.spot}: not a rendered scene (${s.scene.colours} colours, ${Math.round(s.scene.dominant * 100)}% one colour, lum ${s.scene.meanLum})`);
      // OT3-811: land drawn pure black (image-diff.mjs blackLand), with what the engine's
      // composite-map checks counted by then (globalThis.__omwCompositeStats, s989 terraindiag).
      for (const s of run.shots ?? []) {
        if (!s.blackLand?.black) continue;
        const cs = s.composite;
        const said = cs ? `; composite maps: ${cs.compiled} rendered, ${cs.black} read black, ${cs.blackMips} with black mips, ${cs.lost} lost, ${cs.drawnUnrendered} drawn unrendered, ${cs.skipped} skipped, ${cs.fboIncomplete} incomplete` : '; no composite-map counts from the engine';
        failures.push(`${sc.scene} ${asked} ${s.spot}: black land (OT3-811): ${Math.round(s.blackLand.share * 1000) / 10}% of the frame above the HUD is pure black${said}`);
      }
    }
    for (const p of sc.parity ?? []) {
      if (p.error) { failures.push(`${sc.scene} ${p.spot}: parity not measured: ${p.error}`); continue; }
      if (Number.isFinite(p.poseApart) && p.poseApart > maxPoseApart) failures.push(`${sc.scene} ${p.spot}: the two runs stood ${Math.round(p.poseApart)} u apart (max ${maxPoseApart}): not the same view`);
      else if (Number.isFinite(p.viewDist?.webgl2) && Number.isFinite(p.viewDist?.webgpu) && p.viewDist.webgl2 !== p.viewDist.webgpu) {
        failures.push(`${sc.scene} ${p.spot}: the two shots were taken at view distances ${p.viewDist.webgl2} (webgl2) and ${p.viewDist.webgpu} (webgpu): not the same picture`);
      } else if (!p.pass) failures.push(`${sc.scene} ${p.spot}: parity ${p.reasons.join(', ')}`);
    }
  }
  const rows = perfRows(machine, scenes);
  const perf = perfVerdict(rows, perfTolerance);
  if (perfGate) for (const w of perf.worse) failures.push(`perf: WebGPU worse: ${w}`);
  const pairs = scenes.flatMap((sc) => (sc.parity ?? []).filter((p) => !p.error).map((p) => ({ scene: sc.scene, ...p })));
  const worst = pairs.length ? pairs.reduce((a, b) => (b.ssim < a.ssim ? b : a)) : null;
  return { pass: failures.length === 0, failures, rows,
    perf: { table: perf.table, worse: perf.worse, unpaired: perf.unpaired, fallbacks: perf.fallbacks, verdict: perf.verdict },
    parity: { pairs: pairs.length, passed: pairs.filter((p) => p.pass).length, worst: worst && { scene: worst.scene, spot: worst.spot, ssim: worst.ssim, diffShare: worst.diffShare } } };
}

/**
 * OT3-960 (4): one row per (scene, renderer) of where the frame time went, from each run's
 * cpuUsage() over the whole run (wasm-build/gpu-memory.mjs): { scene, renderer, adapter,
 * frameMsP50, gpuProcessCores, gpuMainCores, rendererCores, rendererMainCores, browserCores,
 * gpuBusy } (null where the box could not say). Numbers only; no verdict.
 */
export function cpuTable(scenes) {
  const rows = [];
  for (const sc of scenes ?? []) {
    for (const [asked, run] of Object.entries(sc.runs ?? {})) {
      if (!run || run.error) continue;
      const u = run.cpu && !run.cpu.error ? run.cpu : null;
      const type = (t) => (u && u.byType[t] ? u.byType[t].cores : null);
      const thread = (t, comm) => { const x = u ? u.threads.find((y) => y.type === t && y.comm === comm) : null; return x ? x.cores : (u ? 0 : null); };
      rows.push({ scene: sc.scene, renderer: run.renderer?.chosen ?? asked, adapter: run.renderer?.adapter ?? null,
        frameMsP50: run.frame?.p50 ?? null, gpuProcessCores: type('gpu-process'), gpuMainCores: thread('gpu-process', 'CrGpuMain'),
        rendererCores: type('renderer'), rendererMainCores: thread('renderer', 'CrRendererMain'), browserCores: type('browser'),
        gpuBusy: u ? u.gpuBusy : null, error: run.cpu && run.cpu.error ? run.cpu.error : undefined });
    }
  }
  return rows;
}

// OT3-983: globalThis.__omwWgpuPerf (per-frame averages over the engine's last 5 s window).
export function wgpuPerfLine(p) {
  const r = (v, d = 1) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : '?');
  return `draws ${r(p.draws)}, recording ${r(p.drawMs, 2)} of ${r(p.frameMs, 2)} ms (max ${r(p.maxFrameMs, 2)}), submit ${r(p.submitMs, 2)} ms, `
    + `uniform lookups ${r(p.lookups)}, encoder calls ${r(p.encoder)} (${r(p.skipped)} skipped), uniform ${r(p.uniformKiB)} KiB `
    + `(${r(p.reused)} blocks reused), writeBuffer ${r(p.writeBuffers)} / ${r(p.writeBufferKiB)} KiB, created: pipelines ${r(p.pipelines, 2)}, bind groups ${r(p.bindGroups, 2)}`
    // OT3-1017: the scene pass's recorded calls, replayed by one JS call each (absent before it, off with ?wgbatch=0).
    + (p.batching === undefined ? '' : `, pass replays ${r(p.replays)} (${r(p.batched)} calls${p.batching === 1 ? '' : ', batching off'})`)
    // OT3-1020: the geometry arenas (draws from them, MiB in use; off with ?wgarena=0) and where the recorded
    // frame goes beside the recording: the bridge's gathering, bindResources, the replays' Blink calls.
    + (p.arena === undefined ? '' : `, arena ${p.arena === 1 ? `${r(p.arenaDraws)} draws / ${r(p.arenaMiB)} MiB` : 'off'}`
      + `, gather ${r(p.gatherMs, 2)} ms, bind ${r(p.bindMs, 2)} ms, replay ${r(p.replayMs, 2)} ms`)
    // OT3-1025: uniform block members whose answer carried their last write's value token (not
    // compared), and of those the answers the bridge kept without asking.
    + (p.same === undefined ? '' : `, uniforms unchanged ${r(p.same)} (${r(p.kept)} not asked)`)
    // OT3-1029: leaves the WebGPU leaf drew; round 7: texture groups bound from TextureBindMemo, uniform
    // blocks gone through at their kept batch's answered asks only.
    + (p.leaves === undefined ? '' : `, WebGPU leaves ${r(p.leaves)}`)
    + (p.texMemo === undefined ? '' : `, texture groups kept ${r(p.texMemo)}`)
    + (p.sparse === undefined ? '' : `, sparse blocks ${r(p.sparse)}`);
}

/** OT3-2635: why draws of a view were not kept from the frame before (docs/graphics-overhaul/perf-kept-draws-what-moves.md), from the engine's
 *  globalThis.__omwWgpuPerf and its "[gpu] perf frame" lines (the only place that counts the re-skinned meshes). null on WebGL2 and before the first
 *  window of 5 s. `moved` goes with the re-skinned meshes, one draw a camera, about two each outdoors; far more means still things are refused. */
export function keptNote(p, lines = []) {
  if (!(p?.leaves > 0) || p.keptDraws === undefined) return null;
  const n = (v) => Math.round((v ?? 0) * 10) / 10, not = Math.max(0, p.leaves - p.keptDraws);
  const why = Object.fromEntries([...String(p.unkept ?? '').matchAll(/(\w+)=([\d.]+)/g)].map((m) => [m[1], Number(m[2])]));
  const named = Object.values(why).reduce((a, b) => a + b, 0), share = not < 0.05 ? 1 : Math.min(1, named / not);
  const line = lines.find((l) => l.includes(`[gpu] perf frame ${p.frame} `)), skinned = Number(/geometryUploads=([\d.]+)/.exec(line ?? '')?.[1] ?? NaN);
  return `${n(p.keptDraws)} of ${n(p.leaves)} kept, ${n(not)} not${p.unkept === undefined ? ' (this build gives no reasons)' : `, ${Math.round(share * 100)}% of them with a reason: ${p.unkept || 'none'}`}`
    + `; refused a frame ${n(p.keepMiss)}: geometry ${n(p.keepGeometry)}, chain ${n(p.keepChain)}, texture ${n(p.keepTexture)}, uniform ${n(p.keepUniform)}, scene ${n(p.keepScene)}`
    + `; new records ${n(p.keepRecords)}, kept after a look ${n(p.keptHeld)}${p.graphNodes === undefined ? '' : `; state nodes made anew ${n(p.graphMade)} of ${n(p.graphNodes)}`}`
    + (skinned >= 0 ? `; re-skinned meshes ${n(skinned)}${skinned > 0 && why.moved ? `, moved ${n(why.moved / skinned)} for each` : ''}` : '');
}

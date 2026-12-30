// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1010 (OT3-252, WG10 acceptance): POST-PROCESSING ON WEBGPU AGAINST WEBGL2, SAME ENGINE, SAME
// VIEWS. Every shipped omwfx technique, MSAA and post together, and the chain toggled live.
// Retail Seyda Neen at noon in Clear on a frozen clock (look-ab.mjs SERVER_RULES), first person
// with the vanity orbit off, each view a fixed absolute pose read back from the pose mirror
// (webgpu-accept.mjs VIEWS: inland = the horizon, street = the Seyda Neen street). One client at a
// time, WebGL2 then WebGPU (launchClient opts.renderer, s989's way); the plan is POST_PLAN.
//   live  the chain adjustments (ssao, god rays, bloom and HDR off). At each view the chain is TOGGLED with no reload,
//         through the calls the in-game post-processor HUD makes (pp: -> pptoggle.lua ->
//         openmw.postprocessing Shader:enable/disable -> PostProcessor::enableTechnique /
//         disableTechnique; the HUD window itself is not clicked): adjustments -> bloomlinear,
//         adjustments -> debug (the depth view) -> none (internal_distortion alone) -> adjustments
//         again, a shot after each once the engine's chain reads back as asked (pp:chain).
//         The chain read at boot must be the URL's (adjustments).
//   msaa  ?aa=4&ppchain=bloomlinear,adjustments: MSAA and post on together from the URL.
// FAILS on: a client on the other renderer; a view not reached or not held; a shot that is not a
// rendered scene (the debug depth view: one that does not separate sky from ground, s1012's
// depthViewProblems); a chain that does not read back as asked; per renderer, a toggle that did not
// change the picture (webgpu-accept.mjs toggleChanged) or a return to adjustments that is not the
// first picture (toggleSame: the toggle undid itself, judged on the picture's tone so a walking
// NPC or drifting clouds do not count); per renderer, bloomlinear that moves the plain noon sky
// (OT3-2522) or adds no light to the ground when it is strong (bloomVerdict: a chain that ran and added nothing); per shot, the WebGL2/WebGPU pair outside
// ssim >= 0.80 and <= 10 % differ (PAIR, provisional: s989's) or the two clients more than 64 u
// apart; on WebGPU, no "[gpu] post: the scene renders into the post targets", post targets not at
// samples=1 (live) / samples=4 (msaa), any "[gpu] post: an omwfx pass has no WGSL module" (the
// chain fell back to a copy), and any validation error, "not recorded" or device-lost line.
// REPORTED, not judged: WebGL2's own MSAA rule (single-sample under post; the page drives SSAA).
// NOT COVERED: the normals target (not available on the web; docs/WEBGPU.md WG10 "Normals").
// Out: wasm-build/harness-out/s1010/ (<renderer>-<boot>-<shot>-<view>.png, diff-*.png, index.json,
// index.html: the contact sheet, WebGL2 | WebGPU | heat map per pair).
//
// Needs an engine baked with OMW_WEBGPU=1 TEST_HOOKS=1 (one engine, both renderers; the pp: hook
// is client Lua) and the tier2 peer; HARNESS_RENDERER=webgpu builds the WEBGPU=1 harness image
// (a webgl2-only container SKIPS this scenario):
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
//     HARNESS_RENDERER=webgpu HARNESS_GPU=intel SCENARIOS="s1010" LOG=<file> bash ci/jenkins/run-harness.sh
//
// TWO SHORT FORMS FOR A CRASH (25 December: the WebGPU client died with "memory access out of bounds" within a second of adjustments
// coming on again after an empty chain, once). Neither replaces the whole run, and neither judges a pair of renderers:
//   S1010_ONLY=webgpu-live   the WebGPU client's live boot alone, as in the whole run: its shots, toggles and faults
//   S1010_TOGGLES=40         one WebGPU client at inland: adjustments off and on 40 times, 1 to 2 s after every switch; it says how many came
//                            through. FAILS on a switch that does not read back, a client that is gone, an engine trap, a WebGPU fault, a last picture that is no scene
//   S1010_QUERY=wgrealgl=1   with either: this goes on the page's address too (every shader really linked in the hidden WebGL2: the comparison, OT3-2219)
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../image-diff.mjs';
import { SERVER_RULES } from '../look-ab.mjs';
import { inBrowserDir } from '../firefox-cdp.mjs';
import { CHAINS, CLEAR, HOUR, PAIR, POST_PLAN, SEYDA_REGIONS, BLOOM, bloomVerdict, depthViewProblems, depthViewStats, postProblems, shotFile, toggleChanged, toggleSame,
  viewOf } from '../webgpu-accept.mjs';
import { RENDERERS, acceptSkip, apart, atPose, bootClient, chainNow, comparePngs, errMsg, faultLines, pairRow, poseHolds, sameWorld, setChain,
  shoot, TOGGLE_S, writeReport } from './_abrun.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', inBrowserDir('s1010'));
const BOOTS = [POST_PLAN.live, POST_PLAN.msaa];

export const windowSize = process.env.S1010_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 80 * 60_000; // 4 boots of ~12 min, one at a time
export const serverRules = SERVER_RULES; // the clock frozen, a rest kept whole (OT3-979)

const ONLY = process.env.S1010_ONLY || '', TOGGLES = Number(process.env.S1010_TOGGLES || 0);
const EXTRA = process.env.S1010_QUERY ? `&${process.env.S1010_QUERY}` : '';
const TRAP = /frame threw|RuntimeError|memory access out of bounds|engine crashed|attempt to index a boolean value/i;

/** S1010_TOGGLES: the chain switched on and off again and again in one client, nothing else. */
async function toggleMany(ctx, times) {
  const problems = [], boot = POST_PLAN.live, t0 = Date.now();
  let c = null, on = 0, off = 0, other = 0, sized = 0;
  const size = (width, height) => c.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height });
  try {
    c = await bootClient(ctx, 'webgpu', 'pp-many', boot.query + EXTRA);
    problems.push(...await sameWorld(ctx, c, { hour: HOUR, regions: SEYDA_REGIONS, weather: CLEAR }));
    await atPose(ctx, c, viewOf('inland'), { snap: true });
    const home = JSON.parse(String(await c.eval('JSON.stringify([innerWidth, innerHeight])')));
    for (let i = 0; i < times; i++) {
      // every fourth round bloom's four passes come and go too; every fifth the window changes its size while the chain is on (both build the passes anew)
      for (const want of i % 4 === 3 ? ['none', 'bloom', 'adjustments'] : ['none', 'adjustments']) {
        await setChain(ctx, c, CHAINS[want]); // throws when the chain does not read back, or nobody answers
        if (want === 'none') off++; else if (want === 'adjustments') on++; else other++;
        await ctx.sleep(1_000 + (i * 370) % 1_000); // not always at the same place of the engine's own rhythms
      }
      if (i % 5 === 4) {
        await size(...(sized % 2 ? home : [1100, 700]));
        sized++;
        await ctx.sleep(1_500);
      }
      const trap = c.logMatches(TRAP);
      if (trap.length) { problems.push(`an engine trap after ${off} off, ${on} on: ${trap[0].trim().slice(0, 300)}`); break; }
      if ((i + 1) % 10 === 0) ctx.log(`  switched off ${off} and on ${on} times, ${Math.round((Date.now() - t0) / 1000)} s`);
    }
    const stats = await shoot(c, join(OUT, 'many-last.png'));
    if (!stats.scene) problems.push(`the last picture is no rendered scene (${stats.colours} colours, lum ${stats.meanLum})`);
    problems.push(...faultLines(c));
  } catch (e) {
    problems.push(`after ${off} off, ${on} on: ${errMsg(e)}`);
    const trap = c?.logMatches?.(TRAP) ?? [];
    if (trap.length) problems.push(`the client said: ${trap[0].trim().slice(0, 300)}`);
  } finally {
    await c?.close?.();
  }
  for (const p of problems) ctx.log(`FAIL: ${p}`);
  ctx.log(`SWITCHED: adjustments off ${off} and on ${on} of ${times} times on WebGPU; bloom in between ${other} times, the window resized ${sized} times`);
  ctx.log(`RESULT: ${problems.length || on !== times ? 'FAIL' : 'PASS'}: the short form S1010_TOGGLES=${times}, no pairs${EXTRA ? `, with ${EXTRA}` : ''}`);
  assert.equal(problems.length, 0, problems.join('; '));
  assert.equal(on, times, 'not every switch was made');
}

/** S1010_ONLY=webgpu-live: this boot alone, its toggles against each other. No pair, no verdict on the other renderer. */
async function webgpuLive(ctx) {
  const run = await runBoot(ctx, 'webgpu', { ...POST_PLAN.live, query: POST_PLAN.live.query + EXTRA }), failures = run.problems.map((p) => `webgpu live: ${p}`), steps = POST_PLAN.live.steps;
  const file = (shot, view) => run.shots.find((s) => s.shot === shot && s.view === view)?.file;
  for (const view of POST_PLAN.views) {
    for (let i = 1; i < steps.length; i++) {
      const a = file(steps[i - 1].shot, view), b = file(steps[i].shot, view), first = steps[i].same && file(steps[i].same, view);
      if (!a || !b) { failures.push(`${view}: no picture of ${steps[i - 1].shot} or ${steps[i].shot}`); continue; }
      const ch = toggleChanged(comparePngs(join(OUT, a), join(OUT, b)));
      if (!ch.changed) failures.push(`${view}: the toggle ${steps[i - 1].shot} -> ${steps[i].shot} did not reach the frame: ${ch.reason}`);
      const same = first ? toggleSame(comparePngs(join(OUT, first), join(OUT, b))) : { same: true };
      if (!same.same) failures.push(`${view}: back on ${steps[i].chain}, the picture is not the first one: ${same.reason}`);
    }
  }
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT: ${failures.length ? 'FAIL' : 'PASS'}: the short form S1010_ONLY=webgpu-live, ${run.shots.length} shots, no pairs${EXTRA ? `, with ${EXTRA}` : ''}`);
  assert.equal(failures.length, 0, failures.join('; '));
}

/** bloomlinear's own values, through the test hook (they stay for the session, so they are put back). */
async function bloomValues(c, values) {
  for (const [k, v] of Object.entries(values)) {
    await c.cmd(`pp:float:bloomlinear:${k}:${v}`);
    const res = JSON.parse(String(await c.eval('window.omw.state.ppResult||"null"')) || 'null');
    assert.ok(res?.ok, `${c.name}: bloomlinear ${k} = ${v} failed: ${res?.err ?? 'no ppResult'}`);
  }
}

async function runBoot(ctx, renderer, boot) {
  const out = { renderer, boot: boot.name, problems: [], shots: [] };
  let c = null;
  try {
    c = await bootClient(ctx, renderer, `pp-${renderer === 'webgpu' ? 'gpu' : 'gl2'}-${boot.name}`, boot.query);
    out.tag = c.renderer?.tag;
    out.problems.push(...await sameWorld(ctx, c, { hour: HOUR, regions: SEYDA_REGIONS, weather: CLEAR }));
    // The chain the page wrote (settings.cfg [Post Processing] chain) is what the engine loaded.
    const atBoot = await chainNow(c);
    out.chainAtBoot = atBoot;
    if (atBoot.join(',') !== CHAINS[boot.start].join(',')) out.problems.push(`the chain at boot is ${JSON.stringify(atBoot)}, wanted ${JSON.stringify(CHAINS[boot.start])} (the URL's)`);
    for (const [i, name] of POST_PLAN.views.entries()) {
      const v = viewOf(name);
      let at;
      try { at = await atPose(ctx, c, v, { snap: true }); } catch (e) {
        out.problems.push(`${name}: pose: ${errMsg(e)}`);
        continue;
      }
      if (i === 0) out.pose = at.pose;
      for (const step of boot.steps) {
        try {
          const ch = await setChain(ctx, c, CHAINS[step.chain]);
          await ctx.sleep(TOGGLE_S * 1000);
          const drift = await poseHolds(c, v);
          if (drift) out.problems.push(`${name} ${step.shot}: ${drift}`);
          const file = shotFile(renderer, boot.name, step.shot, name);
          const stats = await shoot(c, join(OUT, file));
          const shot = { view: name, shot: step.shot, chain: step.chain, file, stats, pose: at.pose, toggled: ch.commands, toggleMs: ch.ms, settled: at.settled };
          // The depth view is a grey ramp, not a lit scene (176 colours, 37-62 % in one bucket on
          // WebGL2, webgpu-b7c6786): it is judged as s1012 judges it, by its sky and its ground.
          if (step.depthView) {
            shot.depth = depthViewStats(decodePng(readFileSync(join(OUT, file))));
            for (const p of depthViewProblems(shot.depth)) out.problems.push(`${name} ${step.shot}: ${p}`);
          } else if (!stats.scene) out.problems.push(`${name} ${step.shot}: not a rendered scene (${stats.colours} colours, ${Math.round(stats.dominant * 100)}% one colour, lum ${stats.meanLum})`);
          out.shots.push(shot);
          ctx.log(`  ${c.name} ${name} ${step.shot}: chain ${JSON.stringify(ch.to)} (${ch.commands.join(' ') || 'as it was'}, ${ch.ms} ms), ${stats.colours} colours lum ${stats.meanLum}${shot.depth ? `, far ${Math.round(shot.depth.farShare * 1000) / 10}% bottom ${shot.depth.bottomLum}` : ''} -> ${file}`);
          // Once more with every lit surface glowing at full strength (bloomVerdict): a picture for the numbers, in no pair and no toggle.
          if (boot.name === 'live' && step.shot === 'bloom' && name === POST_PLAN.bloomView) {
            await bloomValues(c, BLOOM.strong);
            await ctx.sleep(TOGGLE_S * 1000);
            const strong = shotFile(renderer, boot.name, 'bloom-strong', name);
            const s2 = await shoot(c, join(OUT, strong));
            await bloomValues(c, BLOOM.shipped);
            out.shots.push({ view: name, shot: 'bloom-strong', chain: step.chain, file: strong, stats: s2, pose: at.pose });
          }
        } catch (e) {
          out.problems.push(`${name} ${step.shot}: ${errMsg(e)}`);
        }
      }
    }
    if (renderer === 'webgpu') {
      const lines = c.logMatches(/\[gpu\]/);
      for (const p of postProblems(lines, { samples: boot.samples ?? 1 })) out.problems.push(p);
      out.problems.push(...faultLines(c));
      out.postLines = [...new Set(lines.filter((l) => /\[gpu\] post/.test(l)).map((l) => l.trim().slice(0, 200)))].slice(0, 12);
    }
  } catch (e) {
    out.problems.push(`ERROR ${errMsg(e)}`);
  } finally {
    await c?.close?.();
  }
  for (const p of out.problems) ctx.log(`  ${renderer} ${boot.name}: PROBLEM ${p}`);
  return out;
}

export default async function run(ctx) {
  const skip = acceptSkip(ctx);
  if (skip) { ctx.log(`SKIP: ${skip}`); return; }
  mkdirSync(OUT, { recursive: true });
  assert.ok(!ONLY || ONLY === 'webgpu-live', `S1010_ONLY=${ONLY}: only webgpu-live is known`);
  assert.ok(!EXTRA || ONLY || TOGGLES > 0, 'S1010_QUERY goes with S1010_ONLY or S1010_TOGGLES, not with the whole run');
  if (TOGGLES > 0) return toggleMany(ctx, TOGGLES);
  if (ONLY) return webgpuLive(ctx);
  ctx.log(`boots ${BOOTS.map((b) => `${b.name} (${b.query})`).join(', ')}; views ${POST_PLAN.views.join(', ')}; renderers ${RENDERERS.join(', ')}; budget ${timeoutMs / 60_000} min`);
  const runs = [];
  for (const boot of BOOTS) for (const r of RENDERERS) runs.push(await runBoot(ctx, r, boot));
  const failures = runs.flatMap((r) => r.problems.map((p) => `${r.renderer} ${r.boot}: ${p}`));
  const rows = [];
  const find = (renderer, boot, shot, view) => runs.find((r) => r.renderer === renderer && r.boot === boot)?.shots.find((s) => s.shot === shot && s.view === view);

  // The live toggles, per renderer: every step changed the picture, the return is the first one.
  for (const r of RENDERERS) {
    for (const view of POST_PLAN.views) {
      const steps = POST_PLAN.live.steps;
      for (let i = 1; i < steps.length; i++) {
        const a = find(r, 'live', steps[i - 1].shot, view), b = find(r, 'live', steps[i].shot, view);
        if (!a || !b) continue; // the missing shot has its own line
        const cmp = comparePngs(join(OUT, a.file), join(OUT, b.file));
        const ch = toggleChanged(cmp);
        ctx.log(`toggle ${r} ${view}: ${steps[i - 1].shot} -> ${steps[i].shot}: ssim ${cmp.ssim}, ${Math.round((cmp.diffShare ?? 0) * 1000) / 10}% differ${ch.changed ? '' : ' NOT CHANGED'}`);
        if (!ch.changed) failures.push(`${r} ${view}: the toggle ${steps[i - 1].shot} -> ${steps[i].shot} did not reach the frame: ${ch.reason}`);
        const first = steps[i].same ? find(r, 'live', steps[i].same, view) : null;
        if (first) {
          const back = comparePngs(join(OUT, first.file), join(OUT, b.file));
          const s = toggleSame(back);
          ctx.log(`toggle ${r} ${view}: ${steps[i].shot} against ${steps[i].same}: ssim ${back.ssim}, ${Math.round((back.diffShare ?? 0) * 1000) / 10}% differ, tone ${back.lumShift}${s.same ? '' : ' NOT THE SAME'}`);
          if (!s.same) failures.push(`${r} ${view}: back on ${steps[i].chain}, the picture is not the first one: ${s.reason}`);
        }
      }
    }
  }
  // bloomlinear: the plain sky stays as it is (OT3-2522), and the pass does add light (it ran and reached the picture).
  for (const r of RENDERERS) {
    const img = (shot) => { const s = find(r, 'live', shot, POST_PLAN.bloomView); return s ? decodePng(readFileSync(join(OUT, s.file))) : null; };
    const v = bloomVerdict(img('adjustments'), img('bloom'), img('bloom-strong'));
    ctx.log(`bloom ${r} ${POST_PLAN.bloomView}: the sky band's median moved ${v.sky}, strong bloom lifted the ground by ${v.ground}${v.ok ? '' : ' NOT RIGHT'}`);
    if (!v.ok) failures.push(`${r} ${POST_PLAN.bloomView}: ${v.reason}`);
  }
  // Each shot side by side.
  for (const boot of BOOTS) {
    for (const view of POST_PLAN.views) {
      for (const step of boot.steps) {
        const gl = find('webgl2', boot.name, step.shot, view), gpu = find('webgpu', boot.name, step.shot, view);
        if (!gl && !gpu) continue;
        const row = pairRow(OUT, `${boot.name}-${step.shot}-${view}`, `${step.what}; ${viewOf(view).what}`, gl?.file, gpu?.file,
          { t: PAIR, poseApart: apart(gl?.pose, gpu?.pose) });
        rows.push(row);
        ctx.log(`pair ${row.name}: ${Number.isFinite(row.ssim) ? `ssim ${row.ssim}, ${Math.round(row.diffShare * 1000) / 10}% differ` : 'not compared'} -> ${row.pass ? 'ok' : row.reasons.join('; ')}`);
        if (!row.pass) failures.push(`pair ${row.name}: ${row.reasons.join('; ')}`);
      }
    }
  }
  const gpuMsaa = runs.find((r) => r.renderer === 'webgpu' && r.boot === 'msaa');
  writeReport(OUT, { title: 's1010 WebGPU post-processing', intro: 'OT3-252 (WG10) acceptance: every shipped omwfx technique, toggled live through the HUD\'s calls, '
    + 'and MSAA 4x with post on together. Judge by eye too: bloom halos, the depth view, the gamma.', rows,
  extra: { runs: runs.map(({ shots, ...r }) => ({ ...r, shots: shots.map(({ stats, ...s }) => ({ ...s, colours: stats.colours, meanLum: stats.meanLum })) })),
    webgpuMsaaLines: gpuMsaa?.postLines ?? [], pass: failures.length === 0, failures } });
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT: ${failures.length ? 'FAIL' : 'PASS'}: ${rows.filter((r) => r.pass).length}/${rows.length} pairs -> ${join(OUT, 'index.html')}`);
  assert.equal(failures.length, 0, failures.slice(0, 12).join('; '));
}

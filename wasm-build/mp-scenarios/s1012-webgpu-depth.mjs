// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1012 (OT3-962): THE OPAQUE DEPTH ON BOTH RENDERERS -- bloomlinear's sky test, the depth view it
// reads, and the soft-particle fade, side by side on WebGL2 and WebGPU. Before OT3-962 WebGL2 never
// wrote Tex_OpaqueDepth (the depth blit was skipped on the web) and sampled its depth targets
// LINEAR (incomplete in GLES 3.0, so 0: the far plane under reverse-Z): omw_GetLinearDepth read far
// at every pixel, bloomlinear bloomed the land as sky, and soft particles never faded; WebGPU bound
// the real scene depth, so the two renderers differed. One retail client per renderer on one
// engine, one after the other (launchClient opts.renderer, s989's way), Seyda Neen at noon in Clear
// on a frozen clock, first person, fixed poses read back (webgpu-accept.mjs VIEWS inland, chimney),
// the chain toggled live through pp: (s1010's hook). The plan is DEPTH_PLAN:
//   inland   depth (debug alone: linear depth / far, white = far), bloom (bloomlinear, adjustments),
//            base (adjustments)
//   chimney  soft (adjustments: the chimney smoke where it leaves the stack and crosses the roof;
//            soft particles are on by default), soft-depth (debug: the roof against the sky)
// FAILS on: a client on the other renderer; a view not reached or not held; a shot that is not a
// rendered scene (the depth views excepted: they are grey by design); per renderer, a depth view
// that does not separate sky from geometry (depthViewProblems: no far pixel, nearly every pixel
// far -- the pre-OT3-962 WebGL2 picture -- or the ground near the camera reading far); the two
// renderers' depth views disagreeing on the sky's share by more than 5 % (skyAgree); a
// WebGL2/WebGPU pair outside ssim >= 0.80 / <= 10 % differ (PAIR, provisional; the smoke moves
// between the two runs, a small part of the frame) or more than 64 u apart; on WebGL2 the opaque
// depth copy failing or never running (glDepthProblems: transparentpass.cpp's "Opaque depth copy:
// WebGL2 depth blit WxH ok" line); on WebGPU any validation error, not-recorded or device-lost line,
// and the post lines (postProblems: the scene into the post targets, samples=1, and no "[gpu] post:
// an omwfx pass has no WGSL module" -- on webgpu-b7c6786 the debug pass had none, the chain fell
// back to a copy and the WebGPU depth views were the plain scene, read as "0 % far"); per renderer,
// bloomlinear not lighting the sky band (bloomSkyLift: the median luminance of the top fifth up by
// >= 1.5 from base to bloom; WebGL2 6.65, WebGPU 0 on b7c6786, OT3-252's render-target clone).
// REPORTED: per renderer the mean luminance the bloom adds to the top (sky) and bottom (ground)
// fifth of the horizon view. Out: wasm-build/harness-out/s1012/ (PNGs, diffs, index.json, index.html).
// The smoke/steam side by side with WebGPU's own opaque-depth copy asserted is s1013 (OT3-984).
//
// Needs an engine baked with OMW_WEBGPU=1 TEST_HOOKS=1 (the pp: hook, OT3-962's transparentpass.cpp)
// and the tier2 peer; HARNESS_RENDERER=webgpu builds the WEBGPU=1 harness image (a webgl2-only
// container SKIPS this scenario):
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
//     HARNESS_RENDERER=webgpu HARNESS_GPU=intel SCENARIOS="s1012" LOG=<file> bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../image-diff.mjs';
import { SERVER_RULES } from '../look-ab.mjs';
import { inBrowserDir } from '../firefox-cdp.mjs';
import { CHAINS, CLEAR, DEPTH_PLAN, HOUR, PAIR, SEYDA_REGIONS, bandLum, bloomSkyLift, depthViewProblems, depthViewStats, glDepthProblems, postProblems, shotFile,
  skyAgree, viewOf } from '../webgpu-accept.mjs';
import { RENDERERS, acceptSkip, apart, atPose, bootClient, errMsg, faultLines, pairRow, poseHolds, sameWorld, setChain, shoot, TOGGLE_S, writeReport } from './_abrun.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', inBrowserDir('s1012'));

export const windowSize = process.env.S1012_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const serverRules = SERVER_RULES;

async function runClient(ctx, renderer) {
  const out = { renderer, problems: [], shots: [] };
  let c = null;
  try {
    c = await bootClient(ctx, renderer, `depth-${renderer === 'webgpu' ? 'gpu' : 'gl2'}`, DEPTH_PLAN.query);
    out.tag = c.renderer?.tag;
    out.problems.push(...await sameWorld(ctx, c, { hour: HOUR, regions: SEYDA_REGIONS, weather: CLEAR }));
    let at = null, here = null;
    for (const s of DEPTH_PLAN.shots) {
      const v = viewOf(s.view);
      try {
        if (here !== s.view) { at = await atPose(ctx, c, v, { snap: true }); here = s.view; }
        const ch = await setChain(ctx, c, CHAINS[s.chain]);
        await ctx.sleep(TOGGLE_S * 1000);
        const drift = await poseHolds(c, v);
        if (drift) out.problems.push(`${s.shot}: ${drift}`);
        const file = shotFile(renderer, 'depth', s.shot, s.view);
        const stats = await shoot(c, join(OUT, file));
        const img = decodePng(readFileSync(join(OUT, file)));
        const shot = { ...s, file, pose: at.pose, stats, chainNow: ch.to, img };
        if (s.depthView) {
          shot.depth = depthViewStats(img);
          for (const p of depthViewProblems(shot.depth)) out.problems.push(`${s.shot}: ${p}`);
        } else if (!stats.scene) out.problems.push(`${s.shot}: not a rendered scene (${stats.colours} colours, ${Math.round(stats.dominant * 100)}% one colour, lum ${stats.meanLum})`);
        const fifth = Math.round(img.height / 5);
        shot.bands = { top: bandLum(img, 0, fifth), bottom: bandLum(img, img.height - fifth, img.height) };
        out.shots.push(shot);
        ctx.log(`  ${c.name} ${s.shot} at ${s.view}: chain ${JSON.stringify(ch.to)}, ${stats.colours} colours lum ${stats.meanLum}${shot.depth ? `, far ${Math.round(shot.depth.farShare * 1000) / 10}% top ${shot.depth.topLum} bottom ${shot.depth.bottomLum}` : ''} -> ${file}`);
      } catch (e) {
        out.problems.push(`${s.shot}: ${errMsg(e)}`);
        here = null;
      }
    }
    if (renderer === 'webgl2') out.problems.push(...glDepthProblems(c.logMatches(/Opaque depth copy/)));
    else out.problems.push(...postProblems(c.logMatches(/\[gpu\]/), { samples: 1 }), ...faultLines(c));
    out.depthLines = [...new Set(c.logMatches(/Opaque depth copy|\[gpu\] opaque depth/).map((l) => l.trim().slice(0, 200)))].slice(0, 6);
  } catch (e) {
    out.problems.push(`ERROR ${errMsg(e)}`);
  } finally {
    await c?.close?.();
  }
  for (const p of out.problems) ctx.log(`  ${renderer}: PROBLEM ${p}`);
  return out;
}

export default async function run(ctx) {
  const skip = acceptSkip(ctx);
  if (skip) { ctx.log(`SKIP: ${skip}`); return; }
  mkdirSync(OUT, { recursive: true });
  ctx.log(`shots ${DEPTH_PLAN.shots.map((s) => `${s.shot}@${s.view}`).join(', ')}; renderers ${RENDERERS.join(', ')}`);
  const runs = [];
  for (const r of RENDERERS) runs.push(await runClient(ctx, r));
  const failures = runs.flatMap((r) => r.problems.map((p) => `${r.renderer}: ${p}`));
  const [gl, gpu] = runs;
  const of = (run, shot) => run.shots.find((s) => s.shot === shot);
  // The bloom's lift over the base, sky band and ground band: reported, not judged.
  const lift = {};
  for (const r of runs) {
    const b = of(r, 'bloom'), a = of(r, 'base');
    if (a && b) lift[r.renderer] = { sky: Math.round((b.bands.top - a.bands.top) * 10) / 10, ground: Math.round((b.bands.bottom - a.bands.bottom) * 10) / 10 };
  }
  ctx.log(`bloom lift (sky / ground band lum): ${Object.entries(lift).map(([r, l]) => `${r} ${l.sky} / ${l.ground}`).join('; ') || 'not measured'}`);
  // Judged: bloomlinear lights the sky band on each renderer (the median, which drifting clouds
  // between the two shots do not move).
  for (const r of runs) {
    const b = of(r, 'bloom'), a = of(r, 'base');
    if (!a || !b) continue; // the missing shot has its own line
    const sky = bloomSkyLift(a.img, b.img);
    lift[r.renderer] = { ...lift[r.renderer], skyMedian: sky.lift };
    ctx.log(`bloom ${r.renderer}: the sky band's median rose ${sky.lift}${sky.ok ? '' : ' NOT LIT'}`);
    if (!sky.ok) failures.push(`${r.renderer}: bloom: ${sky.reason}`);
  }
  const rows = DEPTH_PLAN.shots.map((s) => {
    const a = of(gl, s.shot), b = of(gpu, s.shot);
    const notes = [];
    if (s.depthView) {
      const agree = skyAgree(a?.depth, b?.depth);
      notes.push(`far: webgl2 ${a?.depth ? `${Math.round(a.depth.farShare * 1000) / 10}%` : '-'}, webgpu ${b?.depth ? `${Math.round(b.depth.farShare * 1000) / 10}%` : '-'}`);
      if (a?.depth && b?.depth && !agree.agree) failures.push(`${s.shot}: ${agree.reason}`);
    }
    if (s.shot === 'bloom' && Object.keys(lift).length) notes.push(`bloom lift sky/ground: ${Object.entries(lift).map(([r, l]) => `${r} ${l.sky}/${l.ground}`).join(', ')}`);
    const row = pairRow(OUT, s.shot, `${s.what}; ${viewOf(s.view).what}`, a?.file, b?.file, { t: PAIR, poseApart: apart(a?.pose, b?.pose), notes });
    ctx.log(`pair ${s.shot}: ${Number.isFinite(row.ssim) ? `ssim ${row.ssim}, ${Math.round(row.diffShare * 1000) / 10}% differ` : 'not compared'} -> ${row.pass ? 'ok' : row.reasons.join('; ')}`);
    if ((a || b) && !row.pass) failures.push(`pair ${s.shot}: ${row.reasons.join('; ')}`);
    return row;
  });
  writeReport(OUT, { title: 's1012 opaque depth on both renderers', intro: 'OT3-962 acceptance: the depth bloomlinear\'s sky test reads, the bloom itself and the chimney smoke\'s soft-particle fade, '
    + 'WebGL2 against WebGPU. Judge by eye too: the land must not bloom like the sky; the smoke must not end in a hard seam on the roof.', rows,
  extra: { lift, runs: runs.map(({ shots, ...r }) => ({ ...r, shots: shots.map(({ stats, img, ...x }) => ({ ...x, colours: stats.colours, meanLum: stats.meanLum })) })), pass: failures.length === 0, failures } });
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT: ${failures.length ? 'FAIL' : 'PASS'}: ${rows.filter((r) => r.pass).length}/${rows.length} pairs -> ${join(OUT, 'index.html')}`);
  assert.equal(failures.length, 0, failures.slice(0, 12).join('; '));
}

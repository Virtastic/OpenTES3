// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1013 (OT3-984): SMOKE AND FIRE AGAINST GEOMETRY ON WEBGPU AGAINST WEBGL2 -- WebGPU's own opaque
// depth. Soft particles (the opaqueDepthTex uniform shadervisitor.cpp puts on a particle system)
// and the distortion bin sample Tex_OpaqueDepth, the scene depth copied before the transparent bin.
// WebGL2 writes it with a depth blit since OT3-962; on WebGPU that blit is raw GL the recording
// never sees, so Tex_OpaqueDepth was a zero-filled target, the far plane under reverse-Z, and soft
// particles never faded into geometry. OT3-984 copies it in the WebGPU recording (single-sample:
// copyTextureToTexture; MSAA: the nearest-sample resolve pass). This is the scenario half; the
// engine half is OT3-984's own commits.
// One retail client per renderer per boot on one engine, one after the other (launchClient
// opts.renderer, s989's way), first person, a fixed pose read back (webgpu-accept.mjs SOFT_PLAN):
//   smoke       Seyda Neen at noon in Clear on a frozen clock, up at the chimney smoke over the roof
//               east of the street (VIEWS.chimney: Morrowind.esm active_chimney_smoke02)
//   smoke-msaa  the same with ?aa=4 (MSAA 4x: the resolve path)
//   fire        Eldafire's House (an interior), the hearth fire from the open floor (FIRE_VIEW)
// S1013_BOOTS=smoke,fire picks boots. At each: settled (at least 15 s, so the engine's 5 s perf
// window is the view's), a shot, the pair diffed.
// FAILS on: a client on the other renderer; the pose not reached or not held; a shot that is not
// a rendered scene; the WebGL2/WebGPU pair outside ssim >= 0.80 / <= 10 % differ (PAIR,
// provisional; smoke and flames move between the two runs, a small part of the frame) or more than
// 64 u apart; on WebGPU (opaqueDepthProblems): no "[gpu] opaque depth WxH (copy)" -- "(msaa
// resolve)" on smoke-msaa -- no "[gpu] opaque depth written before the transparent bin", a refused
// write, __omwWgpuPerf.opaqueDepth not above 0 at the view; smoke-msaa's post targets not at
// samples=4; any validation error, not-recorded or device-lost line; on WebGL2 the opaque depth
// copy failing or never running (glDepthProblems). Out: wasm-build/harness-out/s1013/ (PNGs,
// diffs, index.json, index.html: judge the fade by eye -- no hard seam where smoke meets the roof,
// or flames meet the hearth -- on both renderers alike).
//
// Needs an engine baked with OMW_WEBGPU=1 TEST_HOOKS=1 with OT3-984's engine side (transparentpass.cpp
// copyOpaqueDepth, the bridge and wgpu_scene.cpp) and the tier2 peer; HARNESS_RENDERER=webgpu
// builds the WEBGPU=1 harness image (a webgl2-only container SKIPS this scenario):
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
//     HARNESS_RENDERER=webgpu HARNESS_GPU=intel SCENARIOS="s1013" LOG=<file> bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SERVER_RULES } from '../look-ab.mjs';
import { inBrowserDir } from '../firefox-cdp.mjs';
import { CLEAR, HOUR, PAIR, SEYDA_REGIONS, SOFT_PLAN, glDepthProblems, opaqueDepthProblems, postTargets, shotFile, softView } from '../webgpu-accept.mjs';
import { RENDERERS, acceptSkip, apart, atPose, bootClient, errMsg, faultLines, pairRow, poseHolds, sameWorld, shoot, writeReport } from './_abrun.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', inBrowserDir('s1013'));
const PICK = (process.env.S1013_BOOTS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const BOOTS = SOFT_PLAN.filter((b) => !PICK.length || PICK.includes(b.name));

export const windowSize = process.env.S1013_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = (BOOTS.length * RENDERERS.length * 11 + 10) * 60_000;
export const serverRules = SERVER_RULES;

async function runBoot(ctx, renderer, boot) {
  const out = { renderer, boot: boot.name, problems: [] };
  const v = softView(boot);
  let c = null;
  try {
    c = await bootClient(ctx, renderer, `soft-${renderer === 'webgpu' ? 'gpu' : 'gl2'}-${boot.name}`, boot.query, { startCell: boot.cell });
    out.tag = c.renderer?.tag;
    const rec = boot.rec ?? 'fargoth';
    out.problems.push(...await sameWorld(ctx, c, boot.cell ? { rec } : { hour: HOUR, regions: SEYDA_REGIONS, weather: CLEAR, rec }));
    const at = await atPose(ctx, c, v, { snap: true, rec });
    out.pose = at.pose;
    out.settled = at.settled;
    const drift = await poseHolds(c, v);
    if (drift) out.problems.push(drift);
    out.file = shotFile(renderer, boot.name, 'shot', boot.view);
    out.stats = await shoot(c, join(OUT, out.file));
    if (!out.stats.scene) out.problems.push(`not a rendered scene (${out.stats.colours} colours, ${Math.round(out.stats.dominant * 100)}% one colour, lum ${out.stats.meanLum})`);
    if (renderer === 'webgpu') {
      out.perf = JSON.parse(await c.eval('JSON.stringify(globalThis.__omwWgpuPerf || null)').catch(() => 'null'));
      const lines = c.logMatches(/\[gpu\]/);
      out.problems.push(...opaqueDepthProblems(lines, { samples: boot.samples, perf: out.perf ?? {} }));
      const t = postTargets(lines);
      if (boot.samples > 1 && t?.samples !== boot.samples) out.problems.push(`post targets ${t ? `${t.w}x${t.h} samples=${t.samples}` : 'never made'}, wanted samples=${boot.samples}`);
      out.problems.push(...faultLines(c));
      out.depthLines = [...new Set(lines.filter((l) => /opaque depth|post targets/.test(l)).map((l) => l.trim().slice(0, 200)))].slice(0, 8);
    } else {
      out.problems.push(...glDepthProblems(c.logMatches(/Opaque depth copy/)));
    }
    ctx.log(`  ${c.name} ${boot.name}: ${out.stats.colours} colours lum ${out.stats.meanLum}${out.perf ? `, opaqueDepth ${out.perf.opaqueDepth} a frame` : ''} -> ${out.file}`);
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
  assert.ok(BOOTS.length, `S1013_BOOTS=${PICK.join(',')} names no boot (${SOFT_PLAN.map((b) => b.name).join(', ')})`);
  mkdirSync(OUT, { recursive: true });
  ctx.log(`boots ${BOOTS.map((b) => `${b.name} (${b.query || 'default page'}${b.cell ? `, ${b.cell}` : ''})`).join(', ')}; renderers ${RENDERERS.join(', ')}; budget ${timeoutMs / 60_000} min`);
  const runs = [];
  for (const boot of BOOTS) for (const r of RENDERERS) runs.push(await runBoot(ctx, r, boot));
  const failures = runs.flatMap((r) => r.problems.map((p) => `${r.renderer} ${r.boot}: ${p}`));
  const rows = BOOTS.map((boot) => {
    const gl = runs.find((r) => r.renderer === 'webgl2' && r.boot === boot.name), gpu = runs.find((r) => r.renderer === 'webgpu' && r.boot === boot.name);
    const row = pairRow(OUT, boot.name, boot.what, gl?.stats ? gl.file : null, gpu?.stats ? gpu.file : null,
      { t: PAIR, poseApart: apart(gl?.pose, gpu?.pose), notes: gpu?.perf ? [`WebGPU opaque depth copies a frame: ${gpu.perf.opaqueDepth}`] : [] });
    ctx.log(`pair ${boot.name}: ${Number.isFinite(row.ssim) ? `ssim ${row.ssim}, ${Math.round(row.diffShare * 1000) / 10}% differ` : 'not compared'} -> ${row.pass ? 'ok' : row.reasons.join('; ')}`);
    if (!row.pass) failures.push(`pair ${boot.name}: ${row.reasons.join('; ')}`);
    return row;
  });
  writeReport(OUT, { title: 's1013 WebGPU soft particles', intro: 'OT3-984 acceptance: smoke and fire against geometry on WebGL2 and WebGPU, WebGPU\'s own opaque depth asserted from its log and perf. '
    + 'Judge by eye too: no hard seam where the smoke meets the roof or the flames the hearth, on both renderers alike.', rows,
  extra: { runs: runs.map(({ stats, ...r }) => ({ ...r, colours: stats?.colours, meanLum: stats?.meanLum })), pass: failures.length === 0, failures } });
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT: ${failures.length ? 'FAIL' : 'PASS'}: ${rows.filter((r) => r.pass).length}/${rows.length} pairs -> ${join(OUT, 'index.html')}`);
  assert.equal(failures.length, 0, failures.slice(0, 12).join('; '));
}

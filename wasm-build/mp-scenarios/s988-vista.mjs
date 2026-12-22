// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s988 (OT3-917, visual): THE DISTANT LAND, per quality tier. Boots retail in Seyda Neen once per
// tier (?tier=low, ?tier=high), turns the camera (face:) to three fixed views from where the
// character stands -- inland to the horizon, down onto the land a cell or two away (the
// composite-mapped terrain chunks, seen at a grazing angle), and west along the Bitter Coast --
// and keeps a PNG of each: harness-out/s988/<tier>-<view>.png.
//
// OT3-2453: the view distance is held at the tier's own. A slow machine draws less far (viewdistctl.lua), and the
// low pictures of 8093645c, taken on a busy one, show no land past some 4,100 units of low's 8,192.
//
// Asserted: each frame is a rendered scene (notScene: some colours, none dominating, neither
// black nor white) and the GL layer raised no framebuffer error. NOT asserted: whether the land
// looks right. Each view also logs the mean luminance of the band below the horizon
// ("band lum N"): before OT3-917's composite-map fix that band went dark toward black at the
// composite chunks' square edges, so on one view the number goes UP between a pre-fix and a
// post-fix bake. Compare the PNGs side by side; a pixel verdict on beauty would be a guess.
//
// OT3-960: also the proof that WebGPU runs on the box's GPU. Each client logs the renderer and
// adapter it ran on; on a WebGPU run (HARNESS_RENDERER=webgpu) the adapter must not be a software
// one, and with HARNESS_GPU=intel (run-harness.sh sets HARNESS_GPU_VENDOR=intel) it must be
// Intel's -- the laptop's Arc A750, adapter intel/gen-12hp. The harness fails such a client at
// boot already (gpu-modes.mjs rendererVerdict); this asserts it once more where it is the point:
//   HARNESS_RENDERER=webgpu HARNESS_GPU=intel ENGINE_TAG=morrowind:webgpu SCENARIOS="s988" bash ci/jenkins/run-harness.sh
// On a WebGPU client (HARNESS_RENDERER=webgpu, OT3-248 WG6) it also asserts that WebGPU raised no
// validation error while drawing the vista ("[gpu] error type=": an invalid view or bind group
// throws the frame's whole command buffer away, which the frame checks above cannot see when most
// frames still land), and logs the draws of the last frame and the pipelines created after the
// settle (_omw_wgpu_mark_warm, then _omw_wgpu_pipelines_after_warmup: WG6's acceptance is 0; NOT
// asserted, a turn may bring a material into view for the first time).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOFTWARE_ADAPTER } from '../gpu-modes.mjs';
import { pinViewDistance } from './_fixedpose.mjs';
import { KEEP_PAGE_LINES, notScene, pageLines } from './_wgproof.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's988');
export const bootTimeoutMs = 420_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const TIERS = (process.env.S988_TIERS || 'low,high').split(',').map((t) => t.trim()).filter(Boolean);

// Offsets from the character's own pose (world units; +y is north, inland from Seyda Neen).
const VIEWS = [
  { name: 'inland', dx: 400, dy: 9000, dz: 250 },    // the horizon: distant terrain and the fog edge
  { name: 'grazing', dx: 2500, dy: 5000, dz: -700 }, // down onto land 1-2 cells out (composite chunks)
  { name: 'coast', dx: -9000, dy: 1500, dz: 100 },   // west along the Bitter Coast
];

// Natural hour and weather: a night or a fog has few colours (notScene).
const scene = (what, f) => {
  const why = notScene(f);
  assert.ok(!why, `${what}: ${why}`);
};

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  mkdirSync(OUT, { recursive: true });
  const NL = new RegExp(String.fromCharCode(92) + 'r?' + String.fromCharCode(92) + 'n');
  for (const tier of TIERS) {
    const c = await ctx.launchClient(`vista-${tier}`, `&tier=${tier}`, { ...BOOT, newDocScript: KEEP_PAGE_LINES });
    await c.dismissTour();
    const r = c.renderer ?? {};
    const ai = r.adapterInfo ?? {};
    ctx.log(`${tier}: renderer ${r.tag ?? '?'}${ai.description ? ` (${ai.description})` : ''}`);
    if (r.chosen === 'webgpu') {
      assert.ok(!r.software && !ai.fallback && !SOFTWARE_ADAPTER.test(`${r.adapter} ${ai.vendor} ${ai.architecture} ${ai.description}`)
        || process.env.SMOKE_GL === 'webgpu-swiftshader', `${tier}: WebGPU runs on a software adapter (${r.adapter} ${ai.description ?? ''})`);
      const vendor = String(process.env.HARNESS_GPU_VENDOR || '').toLowerCase();
      if (vendor) {
        assert.ok(`${r.adapter} ${ai.vendor} ${ai.description}`.toLowerCase().includes(vendor),
          `${tier}: HARNESS_GPU=${vendor} but WebGPU runs on ${r.adapter} (${ai.description ?? ''})`);
        ctx.log(`${tier}: WebGPU is on the ${vendor} GPU: ${r.adapter}${ai.description ? ` (${ai.description})` : ''}`);
      }
    }
    const vd = await pinViewDistance(ctx, c);
    assert.ok(vd.ok, `${tier}: ${vd.problem}`);
    ctx.log(`${tier}: view distance held at ${vd.pinned.raw ?? vd.pinned} (it was ${vd.free.raw ?? vd.free})`);
    await ctx.sleep(8000); // let the distant chunks and their composite maps build
    const onWebGpu = c.renderer?.chosen === 'webgpu';
    if (onWebGpu) await c.eval('(window.Module && Module._omw_wgpu_mark_warm) ? (Module._omw_wgpu_mark_warm(), 1) : 0');
    ctx.log(`${tier}: ${((await pageLines(c)).filter((l) => /^\[tier\] /.test(l)).pop() ?? 'no [tier] line on the page').trim().slice(0, 160)}`);
    const pose = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
    assert.ok(pose, `${tier}: the client has a pose`);
    for (const v of VIEWS) {
      await c.eval(`window.omw.send('face:${Math.round(pose.x + v.dx)},${Math.round(pose.y + v.dy)},${Math.round(pose.z + v.dz)}'); 1`);
      await ctx.sleep(4000); // the turn, then the newly visible chunks and their composite maps
      const path = join(OUT, `${tier}-${v.name}.png`);
      const f = await c.frameStats(undefined, path);
      // The band just below the middle of the frame: where the distant land sits.
      const band = await c.frameStats({ x: 0.1, y: 0.5, w: 0.8, h: 0.15 });
      ctx.log(`${tier} ${v.name}: ${f.colours} colours, mean lum ${Math.round(f.meanLum)}, band lum ${Math.round(band.meanLum)} -> ${path}`);
      scene(`${tier} ${v.name}`, f);
    }
    const gl = [...new Set((c.logTail?.(1000000) ?? '').split(NL)
      .filter((l) => /framebuffer incomplete|GL_INVALID_FRAMEBUFFER|Error attaching FBO|glCompileShader|glLinkProgram/i.test(l)).map((l) => l.trim()))];
    for (const l of gl.slice(0, 10)) ctx.log(`  GL: ${l.slice(0, 200)}`);
    assert.equal(gl.length, 0, `${tier}: the GL layer reported an error while drawing the vista`);
    if (onWebGpu) {
      const probe = async (fn) => Number(await c.eval(`(window.Module && Module.${fn}) ? Module.${fn}() : -1`));
      const draws = await probe('_omw_wgpu_last_draws');
      const after = await probe('_omw_wgpu_pipelines_after_warmup');
      ctx.log(`${tier} webgpu: ${draws} draws in the last frame, ${after} pipelines created after warm-up (WG6 acceptance 0; NOT ASSERTED)`);
      const gpu = [...new Set((c.logTail?.(1000000) ?? '').split(NL)
        .filter((l) => /\[gpu\] error type=/.test(l)).map((l) => l.trim()))];
      for (const l of gpu.slice(0, 10)) ctx.log(`  WebGPU: ${l.slice(0, 240)}`);
      assert.equal(gpu.length, 0, `${tier}: WebGPU reported a validation error while drawing the vista`);
    }
    await c.close?.();
  }
  ctx.log('NOT ASSERTED: how the land looks. Read harness-out/s988/*.png (low vs high, and against a pre-OT3-917 bake).');
}

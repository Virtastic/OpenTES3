// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1281 (OT3-1070, OT3-1075): AN ARMOURED NPC AT RANGE, WITH AND WITHOUT THE MISSING MIPS, AND A
// REMAPPED MESH. A measurement with two engine checks: it SKIPS unless MEASURE_ON=1
// (docs/MEASUREMENTS.md), like s990; one retail WebGL2 client per pass, one after the other.
//
// OT3-1070: 31 retail world textures are stored block-compressed with ONE level (the Bloodmoon
// bear armour a_bear_*, the Mournhold sewer walls, the waterfalls, ...: server/test/texmipsplan.test.ts).
// WebGL2 cannot build mips on compressed data, so they were sampled LINEAR at one level and
// sparkled at range. ImageManager now decodes them at load so the renderer builds the chain;
// [General] build missing mipmaps, the page's ?mipgen=0|1, is the before/after.
// Per pass (S1281_PASSES, default "0,1": ?mipgen=0 then ?mipgen=1, both &tier=high):
//   - the world clock frozen (look-ab.mjs SERVER_RULES), rested to noon (pinHour), Clear forced in
//     the Bitter Coast (ChangeWeather on Fargoth, mwscript:), first person with the vanity orbit off;
//   - the s990 `street` pose at the Seyda Neen start (snapto: + face:, read back: reachPose);
//   - `PlaceAtPC "<S1281_NPC>" 1 <S1281_RANGE> 0` on Fargoth: a Skaal in the full bear set (default
//     "olfeigr the fair": cuirass, helmet, pauldrons, gauntlets, greaves, boots) S1281_RANGE (1000)
//     units in front, ~14 m; a runtime spawn the holder names (s107);
//   - a still sequence of S1281_FRAMES (12) screenshots every S1281_CADENCE_MS (250) once the scene
//     settled (settleScene): per frame the NPC box's fine detail (mean |Laplacian|: aliasing raises
//     it) and per pair its change (meanAbsDiff: shimmer raises it while the NPC idles); PNGs
//     harness-out/s1281/mip<v>-fNN.png;
//   - window.__omwTexStats read back: mipGen (the switch as the engine took it), mipsBuilt (textures
//     given a chain), mipBuildMs (their decode time in this browser: the load-time cost),
//     compressedNoMips (what is left one level).
// OT3-1075: 58 vanilla meshes name a texture no BSA holds and drew the engine's magenta checker;
// the mesh fix list now remaps each name to a vanilla texture. None of the 58 is placed in the
// vanilla game; ex_cave_ash00 has a STAT record, so on the last pass the scenario turns to the
// s990 `inland` pose, places it S1281_CAVE_RANGE (900) units in front and shoots it
// (harness-out/s1281/cave.png). Its missing slot is Tx_ashlands_01.tga, now tx_ashlands_08.dds.
//
// FAILS: a pass whose engine did not take the switch (mipGen != the URL's: an engine without
// OT3-1070, rebake), the ?mipgen=1 pass with no texture given a chain once the bear set is in view,
// the ?mipgen=0 pass with any, a pose not reached, a frame that is not a rendered scene, and warning
// magenta in the cave shot (warningMagenta over the frame above the HUD: the checker texture is
// back, an engine or list without OT3-1075). NOT judged: whether the NPC looks better -- the
// detail and change numbers, both passes side by side, and the PNGs are for a person.
//
//   MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS="s1281" SRC=<wt> HOST_SRC=<wt> \
//     ENGINE_TAG=<engine> PEER_TAG=<peer> LOG=<file> bash ci/jenkins/run-harness.sh
//
// RETAIL DATA REQUIRED (Morrowind + Bloodmoon); a TEST_HOOKS engine (snapto:, face:, rest:, mwscript:).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num } from './_measure.mjs';
import { runLine } from './_trib.mjs';
import { forceWeather, pinHour, reachPose, settleScene, setupCamera } from './_fixedpose.mjs';
import { decodePng, sceneStats, warningMagenta } from '../image-diff.mjs';
import { meanAbsDiff } from '../drawup.mjs';
import { REGIONS, SERVER_RULES, WEATHER, poseOf } from '../look-ab.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's1281');
export const bootTimeoutMs = 420_000;
export const serverRules = SERVER_RULES; // [rules] restSky = "personal", [time] scale = 0 (as s990)
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const PASSES = (process.env.S1281_PASSES || '0,1').split(',').map((s) => s.trim()).filter((s) => s === '0' || s === '1');
const NPC = process.env.S1281_NPC || 'olfeigr the fair';
const RANGE = num('S1281_RANGE', 1000);
const CAVE_RANGE = num('S1281_CAVE_RANGE', 900);
const FRAMES = num('S1281_FRAMES', 12);
const CADENCE_MS = num('S1281_CADENCE_MS', 250);
const HOUR = num('S1281_HOUR', 12);
const EYE = 110; // the first-person eye over the feet, units
const FOV = 60; // [Camera] field of view, vertical degrees (the page's default)

/**
 * Where an NPC `range` units straight ahead stands on screen (fractions of the frame), with a
 * margin: feet below the centre by EYE/range, the head about 130 u up, the shoulders +-50 u.
 * Pure (approximate at a pitch of a few degrees; the box is twice the body).
 */
export function npcBox(range, { aspect = 16 / 9, fov = FOV } = {}) {
  const k = 1 / (2 * Math.tan((fov / 2) * Math.PI / 180)); // screen heights per unit at range 1
  const feet = 0.5 + (EYE / range) * k, head = 0.5 + ((EYE - 140) / range) * k;
  const half = (60 / range) * k / aspect;
  const h = feet - head;
  return { fx: Math.max(0, 0.5 - 2 * half), fy: Math.max(0, head - 0.25 * h), fw: Math.min(1, 4 * half), fh: Math.min(1, 1.5 * h) };
}

/** Mean |4-neighbour Laplacian| of the luminance inside a box: the fine detail (aliasing raises it). */
export function boxDetail(img, { fx, fy, fw, fh }) {
  const x0 = Math.max(1, Math.floor(fx * img.width)), y0 = Math.max(1, Math.floor(fy * img.height));
  const x1 = Math.min(img.width - 1, Math.ceil((fx + fw) * img.width)), y1 = Math.min(img.height - 1, Math.ceil((fy + fh) * img.height));
  const lum = (x, y) => { const o = (y * img.width + x) * 4; return 0.2126 * img.data[o] + 0.7152 * img.data[o + 1] + 0.0722 * img.data[o + 2]; };
  let s = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    s += Math.abs(4 * lum(x, y) - lum(x - 1, y) - lum(x + 1, y) - lum(x, y - 1) - lum(x, y + 1));
    n++;
  }
  return n ? Math.round((s / n) * 100) / 100 : null;
}

const median = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const texStats = async (c) => JSON.parse(String(await c.eval('JSON.stringify(globalThis.__omwTexStats||null)').catch(() => 'null')) || 'null');

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement (MEASURE_ON=1, docs/MEASUREMENTS.md)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm')) || !existsSync(join(ROOT, 'play', 'mwdata', 'Bloodmoon.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm or Bloodmoon.esm absent (retail data required: the bear armour is Bloodmoon\'s)');
    return;
  }
  assert.ok(PASSES.length > 0, 'S1281_PASSES names no pass (0 and/or 1)');
  mkdirSync(OUT, { recursive: true });
  const box = npcBox(RANGE);
  ctx.log(`npc "${NPC}" at ${RANGE} u, box ${JSON.stringify(box)}; passes ?mipgen=${PASSES.join(', ?mipgen=')}`);
  const failures = [];
  const results = {};

  for (const [i, v] of PASSES.entries()) {
    const out = { mipgen: Number(v), frames: [], problems: [] };
    results[`mip${v}`] = out;
    const c = await ctx.launchClient(`mip${v}`, `&tier=high&mipgen=${v}`, BOOT);
    try {
      await c.dismissTour();
      await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
      const hour = await pinHour(ctx, c, HOUR);
      if (hour.problem) out.problems.push(hour.problem);
      const filed = await forceWeather(ctx, c, REGIONS.slice(0, 1), WEATHER.clear);
      if (!filed.length) out.problems.push(`weather Clear not filed in ${REGIONS[0]}`);
      out.camera = await setupCamera(ctx, c);
      const before = await texStats(c);

      // The armoured NPC at range, down the street.
      out.pose = await reachPose(ctx, c, poseOf('street'));
      await runLine(ctx, c, 'fargoth', `PlaceAtPC "${NPC}" 1 ${RANGE} 0`);
      out.settle = (await settleScene(ctx, c, { minS: 8, quietS: 4, capS: 90 })).verdict;
      let prev = null;
      for (let k = 0; k < FRAMES; k++) {
        const path = join(OUT, `mip${v}-f${String(k).padStart(2, '0')}.png`);
        await c.screenshot(path);
        const img = decodePng(readFileSync(path));
        const f = { k, path, detail: boxDetail(img, box), change: prev ? meanAbsDiff(prev, img, box) : null };
        if (k === 0) {
          const scene = sceneStats(img);
          f.scene = scene;
          if (!scene.scene) out.problems.push(`frame 0 is not a rendered scene (${JSON.stringify(scene)})`);
        }
        out.frames.push(f);
        prev = img;
        if (k < FRAMES - 1) await ctx.sleep(CADENCE_MS);
      }
      out.detail = median(out.frames.map((f) => f.detail));
      out.change = median(out.frames.map((f) => f.change));
      out.tex = await texStats(c);
      out.texBefore = before;
      ctx.log(`  mip${v}: npc box detail p50 ${out.detail}, frame-to-frame change p50 ${out.change}; `
        + `__omwTexStats ${JSON.stringify(out.tex)} (before the NPC: mipsBuilt ${before?.mipsBuilt ?? '?'})`);

      // The engine took the switch, and built chains exactly when asked to.
      if (!out.tex || out.tex.mipGen === undefined) failures.push(`mip${v}: __omwTexStats has no mipGen: an engine without OT3-1070, rebake`);
      else {
        if (out.tex.mipGen !== Number(v)) failures.push(`mip${v}: the engine says mipGen ${out.tex.mipGen}, the URL ?mipgen=${v}: the switch did not reach it`);
        if (v === '1' && !(out.tex.mipsBuilt > 0)) failures.push(`mip1: no texture given a mip chain with ${NPC} in view (mipsBuilt ${out.tex.mipsBuilt}): the bear set's a_bear_* should be`);
        if (v === '0' && out.tex.mipsBuilt !== 0) failures.push(`mip0: ${out.tex.mipsBuilt} textures given a chain with ?mipgen=0`);
        if (v === '1') ctx.log(`  mip1: load-time cost ${out.tex.mipBuildMs} ms for ${out.tex.mipsBuilt} textures in this browser`);
      }

      // OT3-1075 on the last pass: the remapped cave mouth, placed in front of the inland view.
      if (i === PASSES.length - 1) {
        out.cavePose = await reachPose(ctx, c, poseOf('inland'));
        await runLine(ctx, c, 'fargoth', `PlaceAtPC "ex_cave_ash00" 1 ${CAVE_RANGE} 0`);
        await settleScene(ctx, c, { minS: 6, quietS: 4, capS: 60 });
        const cave = join(OUT, 'cave.png');
        await c.screenshot(cave);
        const img = decodePng(readFileSync(cave));
        out.caveMagenta = warningMagenta(img);
        out.caveScene = sceneStats(img);
        ctx.log(`  cave: ex_cave_ash00 at ${CAVE_RANGE} u -> ${cave}; warning magenta ${JSON.stringify(out.caveMagenta)}`);
        if (!out.caveScene.scene) out.problems.push('the cave shot is not a rendered scene');
        if (out.caveMagenta.pixels > 0) failures.push(`cave: ${out.caveMagenta.pixels} warning-magenta pixels (share ${out.caveMagenta.share}) where ex_cave_ash00 stands: the checker texture -- an engine or fix list without OT3-1075's remap, rebake`);
      }
    } catch (e) {
      out.problems.push(String(e?.message ?? e).split('\n')[0]);
    } finally {
      await c.close?.();
    }
    for (const p of out.problems) failures.push(`mip${v}: ${p}`);
  }

  if (results.mip0 && results.mip1) {
    const r = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b ? Math.round((a / b) * 100) / 100 : null);
    ctx.log(`npc at ${RANGE} u, ?mipgen=1 against ?mipgen=0: detail x${r(results.mip1.detail, results.mip0.detail)}, `
      + `frame-to-frame change x${r(results.mip1.change, results.mip0.change)} (under 1: less aliasing / shimmer; the NPC idles, so read the PNGs)`);
  }
  writeFileSync(join(OUT, 'index.json'), JSON.stringify({ npc: NPC, range: RANGE, box, results }, null, 1));
  ctx.log(`-> ${join(OUT, 'index.json')}`);
  if (failures.length) assert.fail(failures.join('\n'));
}

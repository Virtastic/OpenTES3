// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1716 (OT3-1065 passes 305-307, the permutation batch; hotfix 15 WebGPU proof plan section 3):
// THE PERMUTATIONS THE BAKE LACKED, EACH IN VIEW. docs/graphics-overhaul/webgpu-permutation-scan.md
// (pass 306) scanned every retail .nif against the WGSL permutation list and found ten material keys
// with no module; webgpu-coverage-nonobject.md (pass 307) tied the spell-VFX ones to named spells.
// Each is a '[gpu] wgsl miss' and an invisible mesh on WebGPU until the permutation batch lands.
// THIS SCENARIO ONLY PASSES ONCE THAT BATCH IS IN THE BAKE: on hotfix 15 without it, it FAILS on the
// views below by design (it is the proof of that batch, not of hotfix 15 alone).
//
// One retail client, Seyda Neen, the clock frozen and rested to noon, Clear forced, first person.
// Views (the exact records of the scan's exemplar meshes, placed 600 u in front of the s990 street
// pose with `PlaceAtPC "<id>" 1 600 0` on Fargoth, mwscript:, as s1281 places its NPC):
//   isles-trees         look-ab VIEWS 'isles-trees': Ascadian Isles hillside flora in place
//   tree-gequal         Flora_treedead_MH_01 (Tribunal STAT, f\flora_treedead_mh_01.nif): blend + test GEQUAL (key 1)
//   dormer-env3         ex_common_dormer_round (x\ex_common_dormer_round.nif): diffuse + env on unit 3 (key 2)
//   portal-env3-blend   in_strong_platform (ACTI, i\in_strong_portal_chamber.nif): env(3), blend (key 6)
//   troll-glow1         BM_ice_troll (Bloodmoon CREA, r\ice troll.nif): diffuse + glow on unit 1, blend (key 4;
//                       hostile: the last view, shot as soon as it is in, S1716_TROLL=0 leaves it out)
//   frost-shield        VFX_FrostShield (e\frost_shield.nif): additive + dark(1), UV anim 0,1 (key 9, pass 307 A)
//   lightning-shield    VFX_LightningShield (e\lightning_shield.nif): the same key (pass 307 A)
//   alteration-area     VFX_AlterationArea (e\magic_area_alt.nif): env(3), UV anim 0, additive (key 5, pass 307 B)
//   mysticism-area      VFX_MysticismArea (e\magic_area_myst.nif): diffuse + dark(1), additive (key 8, pass 307 C)
//   cast-frost-shield   a real cast of retail 'frost shield' (learnspell + spell stance + use key, _spell.mjs)
//   cast-lightning-shield  the same with 'lightning shield'
// (Retail has no Alteration or Mysticism spell with an area, so the area meshes are shown by their
// VFX_ statics, the records the magic effects name.)
// Per view, after settleScene and two 5 s telemetry windows: a PNG harness-out/s1716/<renderer>-<view>.png
// (with HARNESS_RENDERER=both the two passes are a parity pair for review), a rendered scene, and on
// WebGPU: Module._omw_wgpu_last_draws() > 0, missModules = 0 in both windows, and no new
// '[gpu] wgsl miss' console line since the view began. At the end on WebGPU: no '[gpu] wgsl miss'
// line at all and no '[gpu] error type=' line. On WebGL2 the WebGPU checks are skipped (NOTE).
//   S1716_VIEWS=glass-armour,hopesfire [S1716_QUERY=pbr=0]: some views, or the things of January (MORE), and more page switches.
//   HARNESS_RENDERER=both HARNESS_LANES=1 SCENARIOS=s1716 ... bash ci/jenkins/run-harness.sh
// RETAIL DATA REQUIRED (Morrowind, Tribunal, Bloodmoon); a TEST_HOOKS engine (snapto:, face:, rest:,
// mwscript:, learnspell:). WRITTEN, NOT RUN (2026-12-13).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLine } from './_trib.mjs';
import { prepareCast } from './_spell.mjs';
import { forceWeather, pinHour, reachPose, settleScene, setupCamera } from './_fixedpose.mjs';
import { REGIONS, SERVER_RULES, WEATHER, poseOf } from '../look-ab.mjs';
import { RETAIL, WGSL_GAP, decision, gpuErrors, healthWindows, lastDraws, lines, notScene, wgslMisses } from './_wgproof.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's1716');
export const bootTimeoutMs = 420_000;
export const serverRules = SERVER_RULES; // frozen clock, personal rest sky (s990, s1281)
export const windowSize = '1280,720';
export const RANGE = 600;
export const VIEWS = [
  { name: 'isles-trees', pose: 'isles-trees' },
  { name: 'tree-gequal', place: 'Flora_treedead_MH_01', needs: 'Tribunal.esm' },
  { name: 'dormer-env3', place: 'ex_common_dormer_round' },
  { name: 'portal-env3-blend', place: 'in_strong_platform' },
  { name: 'frost-shield', place: 'VFX_FrostShield' },
  { name: 'lightning-shield', place: 'VFX_LightningShield' },
  { name: 'alteration-area', place: 'VFX_AlterationArea' },
  { name: 'mysticism-area', place: 'VFX_MysticismArea' },
  { name: 'cast-frost-shield', cast: 'frost shield' },
  { name: 'cast-lightning-shield', cast: 'lightning shield' },
  // LAST: a level 1 character is dead seconds after it, and every later view would show the death screen.
  { name: 'troll-glow1', place: 'BM_ice_troll', actor: true, needs: 'Bloodmoon.esm', optional: 'S1716_TROLL' },
];

/** Things of January, only when S1716_VIEWS names them: `at` = the yaw one looks (each has a direction of its own: what was placed stays), `down` = the pitch, `range`.
 *  The pair of a look is two runs, the second with S1716_QUERY=name=0: its pictures carry that name. */
export const MORE = [
  { name: 'glass-armour', place: 'glass_cuirass', at: 40, down: 38, range: 110 }, // OT3-1313, S1716_QUERY=pbr=0
  { name: 'hopesfire', place: 'sword of almalexia', at: 90, down: 38, range: 110, needs: 'Tribunal.esm' }, // OT3-1844: the glow on the flame; the record keeps the name of its first owner
  { name: 'aevar-mace', place: 'bm_mace_aevar_uni', at: 140, down: 38, range: 110, needs: 'Bloodmoon.esm' }, // OT3-1844: the glow on the steam
  { name: 'grotto-bubbles', place: 'active_bubbles00', at: 190, down: 30, range: 160 }, // OT3-3309: no magenta cube; S1716_QUERY=noassets=1
  { name: 'daedric-ruin', place: 'ex_dae_ruin_03', at: 240, down: 0, range: 900 }, // OT3-3309: no streaks
  { name: 'daedric-buttress', place: 'ex_dae_buttress_ruin_01', at: 340, down: 0, range: 900 },
];
/** The views of a run and the name its pictures carry. */
export function viewsOf(env) {
  const names = (env.S1716_VIEWS ?? '').split(',').map((s) => s.trim()).filter(Boolean), all = [...MORE, ...VIEWS], q = (env.S1716_QUERY ?? '').replace(/^[?&]+/, '');
  for (const n of names) if (!all.some((v) => v.name === n)) throw new Error(`S1716_VIEWS: ${n} is none of ${all.map((v) => v.name).join(', ')}`);
  if (q && !/^[a-z0-9]+=[\w.]+(&[a-z0-9]+=[\w.]+)*$/.test(q)) throw new Error(`S1716_QUERY: ${q}`);
  return { asked: names.length > 0, views: names.length ? all.filter((v) => names.includes(v.name)) : VIEWS, query: `&tier=high${q ? `&${q}` : ''}`, mark: q ? `-${q.replace(/[^a-z0-9]+/g, '')}` : '' };
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  mkdirSync(OUT, { recursive: true });
  const plan = viewsOf(process.env);
  const c = await ctx.launchClient('perm', plan.query, RETAIL);
  const d = await decision(c);
  const webgpu = d?.chosen === 'webgpu';
  const tag = (webgpu ? 'webgpu' : 'webgl2') + plan.mark;
  ctx.log(`renderer ${tag}${webgpu ? '' : ' (NOTE: the WebGPU checks are skipped; this pass is the parity half)'}`);
  const failures = [];
  await c.dismissTour?.();
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
  const hour = await pinHour(ctx, c, 12);
  if (hour.problem) failures.push(hour.problem);
  await forceWeather(ctx, c, REGIONS.slice(0, 2), WEATHER.clear);
  await setupCamera(ctx, c);
  let castReady = false, taken = 0;
  const skipped = (why) => (plan.asked ? failures.push(`${why}, though it was asked for`) : ctx.log(`NOTE: ${why}`));

  for (const v of plan.views) {
    if (v.needs && !existsSync(join(ROOT, 'play', 'mwdata', v.needs))) { skipped(`${v.name} skipped: ${v.needs} absent`); continue; }
    if (v.optional && process.env[v.optional] === '0') { skipped(`${v.name} skipped (${v.optional}=0)`); continue; }
    try {
      const n0 = lines(c).length;
      if (v.pose) await reachPose(ctx, c, poseOf(v.pose));
      else {
        const street = poseOf('street');
        await reachPose(ctx, c, { ...street, yaw: v.at ?? street.yaw, pitch: v.down ?? street.pitch });
        if (v.place) await runLine(ctx, c, 'fargoth', `PlaceAtPC "${v.place}" 1 ${v.range ?? RANGE} 0`);
        if (v.actor) await c.waitFor(`Object.keys(JSON.parse(window.omw.state.actorProbe||"{}")).some((k) => k.toLowerCase() === ${JSON.stringify(v.place.toLowerCase())})`, 30_000, `${v.place} stands in the cell (no peer here: this engine places it itself)`);
        if (v.cast) {
          if (!castReady) { await prepareCast(c, ctx, v.cast, 'alteration'); castReady = true; }
          else { await c.cmd(`learnspell:${v.cast}`); await ctx.sleep(1_500); }
          if (c.mpPool) await c.cmd(`setmp:${c.mpPool}`);
          await c.cmd('press:500');
          await ctx.sleep(1_200); // the cast animation; the shield shell is on the body for its duration
        }
      }
      if (v.actor) await ctx.sleep(2_000); // its mesh; no settling, it attacks
      else await settleScene(ctx, c, { minS: 4, quietS: 3, capS: 45 });
      const path = join(OUT, `${tag}-${v.name}.png`);
      const f = await c.frameStats(undefined, path);
      const why = notScene(f);
      if (why) failures.push(`${v.name}: ${why}`); else taken++;
      let note = `${f?.colours ?? '?'} colours -> ${path}`;
      if (webgpu) {
        const h = await healthWindows(ctx, c, 2);
        const draws = await lastDraws(c);
        const newMiss = lines(c).slice(n0).filter((l) => WGSL_GAP.test(l));
        note += `; draws ${draws}, missModules ${h?.missModules ?? '?'}, missTextures ${h?.missTextures ?? '?'}, new wgsl misses ${newMiss.length}`;
        if (!(draws > 0)) failures.push(`${v.name}: ${draws} WebGPU draws in the last frame`);
        if (!h) failures.push(`${v.name}: no WebGPU health telemetry (an engine without OT3-1793)`);
        else if (h.missModules !== 0) failures.push(`${v.name}: missModules=${h.missModules} (a WGSL module the bake lacks: the permutation batch is not in this bake)`);
        for (const l of [...new Set(newMiss)].slice(0, 4)) failures.push(`${v.name}: ${l.trim().slice(0, 200)}`);
      }
      ctx.log(`VIEW ${v.name} [${tag}]: ${note}`);
    } catch (e) {
      failures.push(`${v.name}: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`);
    }
  }

  if (webgpu) {
    const all = [...new Set(wgslMisses(c).map((l) => l.trim()))];
    const errs = [...new Set(gpuErrors(c).map((l) => l.trim()))];
    for (const l of all.slice(0, 10)) ctx.log(`  wgsl miss: ${l.slice(0, 200)}`);
    for (const l of errs.slice(0, 10)) ctx.log(`  WebGPU: ${l.slice(0, 240)}`);
    if (all.length) failures.push(`${all.length} distinct '[gpu] wgsl miss' line(s) in the run`);
    if (errs.length) failures.push(`${errs.length} distinct '[gpu] error type=' line(s) in the run`);
  }
  c.close();
  if (!taken) failures.push('no picture was taken');
  if (failures.length) assert.fail(failures.join('\n'));
  ctx.log(`PASS: permutation views on ${tag} (${taken} of ${plan.views.length} views taken${webgpu ? ', missModules=0, no wgsl miss' : ''})`);
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2469 (OT3-3706, ?cityfog=1): MOURNHOLD'S SQUARES WITHOUT AND WITH THE ORIGINAL'S OWN FOG, at noon in clear weather, in the ash storm of
// A Show of Power and in fog: down the street of Godsreach, from the plaza's gate to the statue, and in the Temple Courtyard.
// A measurement: it SKIPS unless MEASURE_ON=1. Retail with Tribunal, managed peer, TEST_HOOKS, one client after the other.
// JUDGED: the switch's line, the pose, the weather, shader errors, WebGPU faults, and where the picture ends (the far plane in effect,
// which follows the fog): that tells whether the switch works. How many pixels of a pair differ is printed only: clouds and people do that alone.
// NOT judged: whether it looks good, and whether the storm is still one. Out, in wasm-build/harness-out/mournhold-fog/: index.html, index.json, the pictures.
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS="s2469" ... bash ci/jenkins/run-harness.sh   # about 15 min a tier, a guess
//   S2469_TIERS=mid,low (mid alone when unset; not high: it has mid's fog), S2469_RENDERER=webgl2
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: ChangeWeather runs on a gate, and a sky turns in place within awaitSky's time.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { measuring } from './_measure.mjs';
import { RETAIL, ROOT } from './_phase.mjs';
import { atPose, bootClient, comparePngs, errMsg, faultLines, poseHolds, shoot } from './_abrun.mjs';
import { forceWeather, pinHour, pinViewDistance, setupCamera } from './_fixedpose.mjs';
import { awaitSky } from './_webgpuab.mjs';
import { jump } from './_trib.mjs';
import { SERVER_RULES, SHADER_ERROR_RE, WEATHER, shaderErrors } from '../look-ab.mjs';
import { HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';
import { FRAMES, LINE, NEAR_BY, REGION, START, VIEWS, WEATHERS, farWrong, queryOf, sheet, shotName } from '../city-looks.mjs';

const OUT = join(ROOT, 'wasm-build', 'harness-out', 'mournhold-fog');
const RENDERER = process.env.S2469_RENDERER === 'webgl2' ? 'webgl2' : 'webgpu';
const TIERS = (process.env.S2469_TIERS || 'mid').split(',').map((s) => s.trim()).filter((s) => /^(low|mid|high)$/.test(s));
const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";

export const windowSize = process.env.MEASURE_WINDOW || '1920,1080';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = (10 + 40 * Math.max(1, TIERS.length)) * 60_000;
export const serverRules = SERVER_RULES;

async function side(ctx, tier, on) {
  const name = `${tier} ${on ? 'on' : 'off'}`, problems = [], say = (m) => { problems.push(`${name}: ${m}`); ctx.log(`  ${name}: PROBLEM ${m}`); };
  let c = null;
  try {
    c = await bootClient(ctx, RENDERER, `fog-${tier}-${on ? 'on' : 'off'}`, queryOf(tier, on), { startCell: START });
    await c.eval(HIDE_PAGE_NOTES);
    if (String(await c.eval(READ_CFG).catch(() => '')).split('\n').includes(LINE) !== on) say(`settings.cfg ${on ? 'lacks' : 'has'} "${LINE}"`);
    const clock = await pinHour(ctx, c, 12);
    if (clock.problem) say(clock.problem);
    await setupCamera(ctx, c, NEAR_BY);
    const pin = await pinViewDistance(ctx, c, { to: 'max' });
    if (!pin.ok) say(pin.problem);
    let cell = START;
    for (const w of WEATHERS) {
      if (!(await forceWeather(ctx, c, [REGION], WEATHER[w.name], NEAR_BY)).length) say(`${w.name} was not filed`);
      const sky = await awaitSky(ctx, c, WEATHER[w.name]);
      if (!sky.arrived) say(`${w.name}: ${sky.reason} after ${sky.waitedS} s`);
      for (const v of VIEWS) try {
        if (v.cell !== cell) { await jump(ctx, c, NEAR_BY, v.cell, v, 'the next picture'); cell = v.cell; }
        await atPose(ctx, c, v, { rec: NEAR_BY });
        for (let i = 0; i < FRAMES; i++) {
          if (i) await ctx.sleep(4000);
          const scene = await shoot(c, join(OUT, shotName(tier, v.name, w.name, on, i)), { maxDominant: 0.98 });
          if (!i && !(scene.colours > 60)) say(`${v.name} ${w.name}: not a rendered scene (${scene.colours} colours)`);
        }
        const far = await c.eval('(globalThis.__omwUw||{}).far').catch(() => null), wrong = farWrong(w.name, on, far === null || far === '' ? null : Number(far));
        ctx.log(`  ${name} ${v.name} ${w.name}: the picture ends at ${far}`);
        if (wrong) say(`${v.name} ${w.name}: ${wrong}`);
        const drift = await poseHolds(c, v), held = await awaitSky(ctx, c, WEATHER[w.name], { timeoutS: 0 });
        if (drift) say(`${v.name} ${w.name}: ${drift}`);
        if (sky.arrived && !held.arrived) say(`${v.name} ${w.name}: the sky did not hold: ${held.reason}`);
      } catch (e) { say(`${v.name} ${w.name}: ${errMsg(e)}`); }
    }
    for (const l of shaderErrors(c.logMatches(SHADER_ERROR_RE)).slice(0, 3)) say(`shader: ${l.slice(0, 200)}`);
    if (RENDERER === 'webgpu') for (const l of faultLines(c)) say(l);
  } catch (e) { say(`ERROR ${errMsg(e)}`); } finally { await c?.close?.(); }
  return problems;
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1)'); return; }
  if (!RETAIL || !existsSync(join(ROOT, 'play', 'mwdata', 'Tribunal.esm'))) { ctx.log('SKIP: Morrowind and Tribunal required in play/mwdata'); return; }
  if (!ctx.startSimPeer('2,-13')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(TIERS.length, 'S2469_TIERS names no tier');
  mkdirSync(OUT, { recursive: true });
  const problems = [], rows = [];
  for (const tier of TIERS) {
    problems.push(...await side(ctx, tier, false), ...await side(ctx, tier, true));
    for (const w of WEATHERS) for (const v of VIEWS) {
      const at = (on) => join(OUT, shotName(tier, v.name, w.name, on)), row = { tier, view: v.name, weather: w.name, differs: null };
      rows.push(row);
      if (existsSync(at(false)) && existsSync(at(true))) row.differs = comparePngs(at(false), at(true), at(true).replace(/\.png$/, '-diff.png')).diffShare ?? null;
      if (row.differs === null) problems.push(`${tier} ${v.name} ${w.name}: no pair`);
      ctx.log(`  ${tier} ${v.name} ${w.name}: ${row.differs === null ? 'no pair' : `${(100 * row.differs).toFixed(1)}% of the pixels differ`}`);
    }
  }
  writeFileSync(join(OUT, 'index.json'), `${JSON.stringify({ renderer: RENDERER, rows, problems }, null, 1)}\n`);
  writeFileSync(join(OUT, 'index.html'), sheet(rows, RENDERER));
  assert.equal(problems.length, 0, problems.join('; ').slice(0, 1500));
  ctx.log('PASS: every square, every weather, a pair each; the look is for the eye');
}

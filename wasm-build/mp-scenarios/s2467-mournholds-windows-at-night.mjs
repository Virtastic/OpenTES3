// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2467 (OT3-1245, ?windowlight=1): MOURNHOLD'S WINDOWS AT NOON, AT DUSK, AT 23:00 AND AT 2:00, from the street and from the city wall.
// Mournhold's streets are an interior with a sky: their windows go through Objects (apps/openmw/mwrender/objects.cpp), a way of its own
// that no picture of s2009 shows. A measurement: it SKIPS unless MEASURE_ON=1. Retail, managed peer, one client after the other: first
// everything with the switch off, then on, five frames each.
// JUDGED (wasm-build/window-looks.mjs): at noon no window is brighter; at dusk, 23:00 and 2:00 about as much of the picture shines as the glass
// of the windows that burn by the game's own rules at the clock's true hour takes, traced through the player's files (server/tools/window-view.mjs),
// so a wall that shines fails too; at 2:00 clearly less than at 23:00. Only what is brighter in all
// frames counts, so nobody who walks past does, and the sky is left out: its clouds are not the same in two boots. Whether a lamp burns is
// asked at the glass alone: somebody who stood still through all five frames in one boot only is no lamp. Also: the switch's line, pose, hour, sky, shader errors, WebGPU faults, and the list of windows was found.
// NOT judged: whether it looks good. Out, in wasm-build/harness-out/mournhold-windows/: index.html, index.json, <view>-<hour>-<off|on>.png
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS="s2467" ... bash ci/jenkins/run-harness.sh   # about 40 min; S2467_RENDERER=webgl2 for the other
//   S2467_ALSO=cityfog=1 (OT3-3706): the same with another look on in both sides, in a folder of its own beside the first
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: the player can stand on the city wall; a rest works in this cell; an ordinator is there for the script lines.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { measuring } from './_measure.mjs';
import { RETAIL, ROOT } from './_phase.mjs';
import { atPose, bootClient, errMsg, faultLines, poseHolds, shoot } from './_abrun.mjs';
import { forceWeather, pinHour, pinViewDistance, setupCamera } from './_fixedpose.mjs';
import { awaitSky } from './_webgpuab.mjs';
import { SERVER_RULES, SHADER_ERROR_RE, WEATHER, shaderErrors } from '../look-ab.mjs';
import { decodePng } from '../image-diff.mjs';
import { HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';
import { CELL, FRAMES, HOURS, LINE, NEAR_BY, REGION, STRONG, VIEWS, judge, queryOf, sheet, shotName, warmShare } from '../window-looks.mjs';

const ALSO = (process.env.S2467_ALSO || '').replace(/[^\w=&.]/g, '').replace(/^&+/, ''); // another look, on in both sides
// The page's own row says which line that look writes; without a row the tree does not have the look, and the pictures would show nothing new.
const PAGE = ALSO && readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
const ALSO_LINES = ALSO.split('&').filter(Boolean).map((kv) => {
  const [key, value] = kv.split('='), row = PAGE.match(new RegExp(`^ *${key}: +\\{ q: .*?cfg: /(.+?)/m \\}`, 'm'));
  return { kv, on: value === '1', re: row && new RegExp(row[1], 'm') };
});
const OUT = join(ROOT, 'wasm-build', 'harness-out', `mournhold-windows${ALSO && '-'}${ALSO.replace(/\W+/g, '-')}`), DATA = join(ROOT, 'play', 'mwdata');
const RENDERER = process.env.S2467_RENDERER === 'webgl2' ? 'webgl2' : 'webgpu';
const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";

export const windowSize = process.env.MEASURE_WINDOW || '1920,1080';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 80 * 60_000;
export const serverRules = SERVER_RULES;

/** One side: every hour, every view. Returns { clocks: { hour name: hour }, problems }. */
async function side(ctx, on) {
  const problems = [], clocks = {}, say = (m) => { problems.push(`${on ? 'on' : 'off'}: ${m}`); ctx.log(`  ${on ? 'on' : 'off'}: PROBLEM ${m}`); };
  let c = null;
  try {
    c = await bootClient(ctx, RENDERER, on ? 'windows-on' : 'windows-off', queryOf(on) + (ALSO && `&${ALSO}`), { startCell: CELL });
    await c.eval(HIDE_PAGE_NOTES);
    const cfg = String(await c.eval(READ_CFG).catch(() => ''));
    if (cfg.split('\n').includes(LINE) !== on) say(`settings.cfg ${on ? 'lacks' : 'has'} "${LINE}"`);
    for (const l of ALSO_LINES) if (l.re.test(cfg) !== l.on) say(`settings.cfg does not follow ${l.kv}`);
    for (const h of HOURS) {
      const clock = await pinHour(ctx, c, h.hour);
      if (clock.problem) say(`${h.name}: ${clock.problem}`);
      clocks[h.name] = clock.hour;
      if (!(await forceWeather(ctx, c, [REGION], WEATHER.clear, NEAR_BY)).length) say(`${h.name}: a clear sky was not filed`);
      await setupCamera(ctx, c, NEAR_BY);
      const pin = await pinViewDistance(ctx, c, { to: 'max' });
      if (!pin.ok) say(`${h.name}: ${pin.problem}`);
      const sky = await awaitSky(ctx, c, WEATHER.clear);
      if (!sky.arrived) say(`${h.name}: ${sky.reason} after ${sky.waitedS} s`);
      for (const v of VIEWS) try {
        await atPose(ctx, c, v, { rec: NEAR_BY });
        for (let i = 0; i < FRAMES; i++) {
          if (i) await ctx.sleep(4000); // who walks past is somewhere else by then
          const scene = await shoot(c, join(OUT, shotName(v.name, h.name, on, i)), { maxDominant: 0.98 });
          if (!i && !(scene.colours > 60)) say(`${v.name} ${h.name}: not a rendered scene (${scene.colours} colours)`);
        }
        const drift = await poseHolds(c, v);
        if (drift) say(`${v.name} ${h.name}: ${drift}`);
      } catch (e) { say(`${v.name} ${h.name}: ${errMsg(e)}`); }
    }
    for (const l of c.logMatches(/windowglow\.yaml/).slice(0, 2)) say(l.slice(0, 200)); // the engine names its list only when it is missing or broken
    for (const l of shaderErrors(c.logMatches(SHADER_ERROR_RE)).slice(0, 3)) say(`shader: ${l.slice(0, 200)}`);
    if (RENDERER === 'webgpu') for (const l of faultLines(c)) say(l);
  } catch (e) { say(`ERROR ${errMsg(e)}`); } finally { await c?.close?.(); }
  return { clocks, problems };
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1)'); return; }
  if (!RETAIL || !existsSync(join(DATA, 'Tribunal.esm')) || !existsSync(join(DATA, 'Bloodmoon.esm'))) { ctx.log('SKIP: Morrowind, Tribunal and Bloodmoon required in play/mwdata'); return; }
  const { fromFiles, litAt } = await import('../../server/tools/window-glow.mjs'), { burning, seenFrom } = await import('../../server/tools/window-view.mjs');
  for (const l of ALSO_LINES) assert.ok(l.re, `S2467_ALSO: the page of this tree has no look "${l.kv}"`);
  rmSync(OUT, { recursive: true, force: true }); // no picture of an earlier run is taken for one of this
  mkdirSync(OUT, { recursive: true });
  const off = await side(ctx, false), on = await side(ctx, true), problems = [...off.problems, ...on.problems], rows = [];
  // The glass and the sky as the camera should have seen them, in the pictures' own shape.
  const first = VIEWS.flatMap((v) => HOURS.map((h) => join(OUT, shotName(v.name, h.name, true, 0)))).find((f) => existsSync(f));
  assert.ok(first, `no picture at all: ${problems.join('; ').slice(0, 1500)}`);
  const size = decodePng(readFileSync(first)), traced = seenFrom(DATA, CELL, fromFiles(DATA).filter((w) => w.where === CELL && w.lit), VIEWS, size.width / size.height);
  const views = Object.fromEntries(VIEWS.map((v, i) => [v.name, traced[i]]));
  for (const v of VIEWS) ctx.log(`  ${v.name}: windows in the picture: ${[...views[v.name].seen].map(([w, n]) => `${w.house} ${w.lit.map((t) => (t % 24).toFixed(1)).join('-')} ${(100 * n).toFixed(2)}%`).join('; ')}`);
  for (const h of HOURS) {
    if (!(Math.abs(off.clocks[h.name] - on.clocks[h.name]) < 0.05)) problems.push(`${h.name}: not one hour, ${off.clocks[h.name]} off and ${on.clocks[h.name]} on`);
    for (const v of VIEWS) {
      const read = (o) => Array.from({ length: FRAMES }, (_, i) => decodePng(readFileSync(join(OUT, shotName(v.name, h.name, o, i)))));
      let share = null, strong = null;
      try {
        const [a, b] = [read(false), read(true)], { solid, panes } = views[v.name];
        share = warmShare(a, b, { where: panes });
        strong = warmShare(a, b, { where: solid, rise: STRONG });
      } catch (e) { problems.push(`${v.name} ${h.name}: ${errMsg(e)}`); }
      const row = { view: v.name, name: h.name, clock: on.clocks[h.name] ?? null, ...burning(views[v.name].seen, on.clocks[h.name] ?? h.hour, litAt), share, strong };
      rows.push(row);
      ctx.log(`  ${v.name} ${h.name} (${row.clock}): ${row.lit} windows burn, ${(100 * row.glass).toFixed(3)}% of the picture; ${share === null ? 'no pair' : `${(100 * share).toFixed(3)}% shines at the windows, ${(100 * strong).toFixed(3)}% strongly anywhere but in the sky`}`);
    }
  }
  writeFileSync(join(OUT, 'index.json'), `${JSON.stringify({ renderer: RENDERER, also: ALSO, rows, problems }, null, 1)}\n`);
  writeFileSync(join(OUT, 'index.html'), sheet(rows, RENDERER));
  problems.push(...judge(rows));
  assert.equal(problems.length, 0, problems.join('; ').slice(0, 1500));
  ctx.log('PASS: dark at noon, lit in the evening, fewer at 2:00, from the street and from the wall');
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2009 (OT3-1065): THE OUTDOOR LOOKS, BEFORE AND AFTER, for the maintainer to choose from. A measurement,
// not a gate: it SKIPS unless MEASURE_ON=1. Retail, the managed sim peer, one client at a time.
//
// The plan is wasm-build/outdoor-looks.mjs (exact places, views, hours, weathers), pinned by
// server/test/outdoorplan.test.ts. The first nine looks are off by default until the maintainer says yes:
//   seastate (?seastate=)    the sea follows the wind
//   grasstint (?grasstint=)  grass as dark as its ground (with ?grass=1)
//   wind (?wind=)            plants bend in the wind
//   todease (?todease=)      dawn and dusk without bends
//   mirror (?mirror=)        the banks, houses and trees in the water, not the sky alone
//   farlamps (?farlamps=)    a town's lamp posts from afar
//   farpose (?farpose=)      distant banners hang instead of lying flat, distant striders have the arms under their head
//   swapease (?swapease=)    banners and striders do not jump when their cell comes in (a film while running)
//   calmleaves (?calmleaves=) distant leaves and ropes flicker less, low and mid (films while running)
//   farbeasts (?farbeasts=)  low shows creatures as far as medium does
//   smallfar (?smallfar=)    small things in the far land do not pop up as one walks
//   sharpland (?sharpland=)  medium: hillsides from 117 m on in their real textures
//   farhills (?farhills=)    distant hills with their true shape
//   meshround (?meshround=)  rounder pots, barrels, stalks and trunks
//   meshflat (?meshflat=)    walls that shade flat, edges that catch the light
//   watercull (?watercull=)  the water's pictures are not drawn while no water is in view (a saving: must look alike)
//   groundpass (?groundpass=) the near ground drawn once, not once per texture (a saving: must look alike)
//   refrdist (?refrdist=)    the sea floor is drawn to 8192 units only (a saving: must look alike)
//   waterhue (?waterhue=)    no teal shallows in the red light of a storm or a sunset, mid and high
//   shore (?shore=)          lighter shallows, a soft waterline
//   windowlight (?windowlight=)  windows of lived-in houses lit at night
//   bodysplash (?bodysplash=)  drops and foam where somebody falls into the water (`fall` scenes)
//   wakefoam (?wakefoam=)    foam behind who wades (`wade` scenes)
//   blizzard (?blizzard=)    a blizzard's flakes hold their place while the player runs (`run` scenes)
//   snoweye (?snoweye=)      open snow at noon is not dimmed to evening, mid and high on a card of its own
//   ripplebody (?ripplebody=)  rings in the water that fit the body and its speed (`wade` scenes)
//   whitewater (?whitewater=)  waterfalls lit as water: brighter in the shade, glints on the streaks
//   fallfoam (?fallfoam=)  white churn on the water where a waterfall lands
//   fallripple (?fallripple=)  rings go out on the water where a waterfall lands
//   fallspeed (?fallspeed=)  waterfalls leave the lip slowly and gather speed as they fall (a film)
//   starlite (?starlite=)    the small stars as one light mesh; on low it brings them along (OUTDOOR_TIERS=low)
//   worldedge (?worldedge=)  a smaller world's edges smoothed before it is enlarged (with ?rs=0.75)
//   lownight (?lowsky=1&lownight=)  clear nights as dim as in the original
//   lowsky (?lowsky=)        evenings under clouds as dim as in the original
//   stormsight (?stormsight=) fog, ash, blight and blizzard that hide the land where the original's do
// then what ships on: stars, distland, smaa, ownstage, plume, grain, relief (and what the plan lists after them). Clients are shared:
// one with every look of the run off takes all the before pictures (one more with ?grass=1 for grasstint), an
// after client has one look on, or two that no scene of the other shows (SHARE in the plan): each row of the
// page is one look's change. The clock is frozen and rested to the scene's hour, the weather forced, first
// person, the view distance pinned at the tier's ceiling, each pose and each sky read back.
//
// FAILS when a switch did not reach the engine (its settings.cfg line), a pose was not reached, a frame is
// no rendered scene, the console has a shader error or a WebGPU fault, or an hour or a weather did not take.
// NOT judged: which picture is better. Out, in wasm-build/harness-out/outdoor-looks/: index.html (the page to
// show), <look>-<tier>-<scene>-<before|after>.png, -diff.png, .webm (six seconds of the scenes with
// `clip`: motion cannot be judged from stills), index.json (frame p50/p95, engine ms, draws).
//
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS="s2009" ENGINE_TAG=... PEER_TAG=... \
//     bash ci/jenkins/run-harness.sh
//   OUTDOOR_LOOKS=seastate,grasstint   only these; OUTDOOR_TIERS=high,mid,low (default high)
//   OUTDOOR_SCENES=sea-storm,wind-fog  only these scenes, taken again: the page keeps the other rows it has
//   OUTDOOR_COST=off,on,on,off         what one look costs in one scene on one tier: "COST RUN" and "COST PAIR" lines, no pictures (costRun)
//   OUTDOOR_RENDERER=webgl2            the same pairs on WebGL2 (HARNESS_RENDERER=webgl2)
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num } from './_measure.mjs';
import { RETAIL } from './_phase.mjs';
import { atPose, bootClient, comparePngs, errMsg, faultLines, poseHolds, shoot } from './_abrun.mjs';
import { forceWeather, pinHour, pinViewDistance, poseNow, settleScene, setupCamera, snapToSpot, standBeforeNpc } from './_fixedpose.mjs';
import { awaitSky } from './_webgpuab.mjs';
import { runLine } from './_trib.mjs';
import { SERVER_RULES, SHADER_ERROR_RE, WEATHER, shaderErrors } from '../look-ab.mjs';
import { RENDERER_EXPR } from '../gpu-modes.mjs';
import { decodePng } from '../image-diff.mjs';
import { STRIKE_RE, strikesOf } from './s1611-shared-lightning.mjs';
import { frameSummary, keptNote } from '../renderer-ab.mjs';
import { HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';
import { clipName, clipScript, HOP, LOOKS, SPAWN, SPAWN_REGION, mergeRows, outdoorExpected, outdoorMinutes, outdoorPlan, outdoorSheet, partsPerFrame, rendererLeft, seaDrawn, SEA_SLIP, seasAlike, shotName, slowerBy, skyCovered, strikeFilmed } from '../outdoor-looks.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 'outdoor-looks');
const list = (name) => (process.env[name] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const RENDERER = process.env.OUTDOOR_RENDERER === 'webgl2' ? 'webgl2' : 'webgpu';
const BUDGET_RE = /Generated maps: budget of/;
const SAMPLE_S = num('MEASURE_SAMPLE_S', 5);
let PLAN = [], PLAN_ERROR = null;
try { PLAN = outdoorPlan({ looks: list('OUTDOOR_LOOKS'), scenes: list('OUTDOOR_SCENES'), tiers: list('OUTDOOR_TIERS').length ? list('OUTDOOR_TIERS') : ['high'], renderer: RENDERER }); } catch (e) { PLAN_ERROR = String(e?.message ?? e); }

export const windowSize = process.env.MEASURE_WINDOW || '1920,1080';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = outdoorMinutes(PLAN) * 60_000;
export const serverRules = SERVER_RULES;

const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";
const sampleFrames = (ms) => `new Promise(function(r){var d=[],last=null,end=performance.now()+${ms};`
  + 'function f(t){if(last!==null)d.push(+(t-last).toFixed(3));last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify(d));}requestAnimationFrame(f);})';

async function cost(c) {
  const f = frameSummary(JSON.parse(await c.evalAsync(sampleFrames(SAMPLE_S * 1000))));
  const perf = JSON.parse(String(await c.eval(RENDERER === 'webgpu' ? 'JSON.stringify(globalThis.__omwWgpuPerf||null)' : 'JSON.stringify(window.__omwGlPerf||null)').catch(() => 'null')) || 'null');
  return { p50: f.p50, p95: f.p95, engineMs: Number(await c.eval('window.__frameMs||0').catch(() => 0)) || null, draws: Math.round(perf?.draws ?? 0) || null, perf };
}

/** The hour and the weather of a group; the camera and the view distance. Fargoth, whose script line sets the
 *  weather, stands at SPAWN. A teleport into another region sets its weather at once, so the spawn's own region
 *  is entered again from HOP instead of waiting for its sky to turn (67 s and more). */
async function enterGroup(ctx, c, g) {
  const problems = [], want = WEATHER[g.weather];
  await snapToSpot(ctx, c, SPAWN);
  const clock = await pinHour(ctx, c, g.hour);
  if (clock.problem) problems.push(clock.problem);
  const regions = [...new Set([HOP.region, ...g.scenes.map((s) => s.region)])];
  const filed = await forceWeather(ctx, c, regions, want);
  for (const r of regions) if (!filed.includes(r)) problems.push(`weather ${g.weather} not filed in ${r}`);
  await setupCamera(ctx, c);
  const pin = await pinViewDistance(ctx, c, { to: 'max' });
  if (!pin.ok) problems.push(pin.problem);
  if (g.scenes[0].region === SPAWN_REGION) {
    await snapToSpot(ctx, c, HOP);
    await awaitSky(ctx, c, want);
  }
  g.clock = clock.hour; // a pair must stand at one hour: at dusk the colours turn fast
  ctx.log(`  ${c.name}: hour ${clock.h0} -> ${clock.hour} (want ${g.hour}), ${g.weather} filed in ${filed.length}/${regions.length} regions, view distance ${pin.pinned?.vd ?? 'NOT PINNED'}`);
  return problems;
}

const genMaps = async (c) => JSON.parse(String(await c.eval('JSON.stringify(window.__omwGenMaps||null)').catch(() => 'null')) || 'null');
/** Waits until no generated map is queued and none is added: three reads 6 s apart (the counter is written every 120 frames). */
async function mapsQuiet(ctx, c, capS) {
  let now = null, quiet = 0;
  for (const end = Date.now() + capS * 1000; Date.now() < end && quiet < 3;) {
    await ctx.sleep(6000);
    const g = await genMaps(c);
    quiet = g && g.queued === 0 && g.maps > 0 && g.maps === now?.maps ? quiet + 1 : 0;
    now = g;
  }
  return { ok: quiet >= 3, ...now };
}

/** A generated map is used when its wall loads the second time (generatedmaps.hpp): stand there until all are made, then go
 *  far away until the cells and meshes are dropped (two expiries of 5 s, one after the other); the caller comes back.
 *  Returns { maps, problem }: how many maps are held before the second entry. */
async function makeMaps(ctx, c, s) {
  const t0 = Date.now(), why = [], full = c.logMatches(BUDGET_RE).length;
  await snapToSpot(ctx, c, s);
  await settleScene(ctx, c, { minS: 15 });
  const here = await mapsQuiet(ctx, c, 330);
  if (!here.ok) why.push(`not all made: ${JSON.stringify(here)}`);
  await snapToSpot(ctx, c, HOP);
  await ctx.sleep(20_000);
  const away = await mapsQuiet(ctx, c, 90); // the place in between makes maps of its own
  if (!away.ok) why.push(`still at work at the place in between: ${JSON.stringify(away)}`);
  // a full budget empties the queue, which reads like "all made"
  if (c.logMatches(BUDGET_RE).length > full) why.push('the memory for the maps is full, so some were never made');
  ctx.log(`  ${s.name}: ${here.maps ?? 'no'} maps, ${away.maps ?? 'no'} after the place in between, ${Math.round((away.bytes ?? 0) / 1048576)} MB, level ${away.level ?? '?'}, ${Math.round((Date.now() - t0) / 1000)} s`);
  return { maps: away.maps ?? 0, problem: why.length ? `${s.name}: the generated maps: ${why.join('; ')}` : null };
}
/** After the second entry: a map made now is one its wall does not show yet. */
async function mapsHeld(ctx, c, s, before) {
  const g = await mapsQuiet(ctx, c, 60);
  return g.ok && g.maps <= before ? null : `${s.name}: ${g.maps - before} generated maps were made after the second entry (${g.queued} waiting): the picture lacks them`;
}

const CARRIED_LEFT = 17; // MWWorld::InventoryStore::Slot_CarriedLeft
const STRIKE_WAIT_S = 300; // one strike in four is of the closest kind, about one a minute: none in five minutes once in 150
/** `strike` scenes: films one after the other until one shows a strike of the closest kind; else the one with the closest. */
async function strikeFilm(c, s) {
  let best = { webm: null, dist: null }, films = 0;
  for (const end = Date.now() + STRIKE_WAIT_S * 1000; best.dist !== 0 && Date.now() < end; films++) {
    const from = Date.now(), webm = await c.evalAsync(clipScript(s.clip));
    const dist = strikeFilmed(strikesOf(c.logMatches(STRIKE_RE)), from, s.clip);
    if (dist !== null && (best.dist === null || dist < best.dist)) best = { webm, dist };
  }
  return { ...best, films };
}

/** `fall` scenes: the player is set `fall` units over the sea one second into the film. */
async function fallFilm(ctx, c, s) {
  const film = c.evalAsync(clipScript(s.clip));
  await ctx.sleep(1000);
  await runLine(ctx, c, 'fargoth', `Player->SetPos Z, ${s.fall}`);
  return { webm: await film };
}

async function shootBoot(ctx, b, n) {
  const out = { ...b, groups: undefined, problems: [], shots: {}, minutes: null };
  const t0 = Date.now();
  let c = null;
  try {
    c = await bootClient(ctx, RENDERER, `outdoor${String(n).padStart(2, '0')}`, b.query, { chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
    await c.eval(HIDE_PAGE_NOTES);
    const cfg = String(await c.eval(READ_CFG).catch(() => '')).split('\n');
    for (const l of b.lines) if (cfg.includes(l.line) !== l.wants) out.problems.push(`the ${l.look} switch did not reach the engine: settings.cfg ${l.wants ? 'lacks' : 'has'} "${l.line}"`);
    for (const g of b.groups) {
      out.problems.push(...await enterGroup(ctx, c, g));
      for (const s of g.scenes) {
        try {
          let made = s.made ? await makeMaps(ctx, c, s) : null;
          await snapToSpot(ctx, c, s);
          const sky = await awaitSky(ctx, c, WEATHER[s.weather]);
          if (!sky.arrived) out.problems.push(`${s.name}: ${sky.reason} after ${sky.waitedS} s`);
          let at = await atPose(ctx, c, s, { snap: false });
          if (made) {
            let lacks = await mapsHeld(ctx, c, s, made.maps);
            if (lacks && !made.problem) { // dropped in between: once more
              ctx.log(`  ${lacks}; entered once more`);
              made = await makeMaps(ctx, c, s);
              await snapToSpot(ctx, c, s);
              await awaitSky(ctx, c, WEATHER[s.weather]);
              at = await atPose(ctx, c, s, { snap: false });
              lacks = await mapsHeld(ctx, c, s, made.maps);
            }
            out.problems.push(...[made.problem, lacks].filter(Boolean));
          }
          if (s.holds) { // OT3-1232: a light in the left hand, as s2005 does it
            await c.cmd(`equip:${s.holds}:${CARRIED_LEFT}`);
            await c.waitFor(`String(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(s.holds)}) >= 0`, 30_000, `the ${s.holds} in the hand`);
            await ctx.sleep(2000); // the arm comes up
          }
          if (s.run) { // pictures on the way: the run is started, then the frames are taken
            await c.cmd(`walk:0,1,${s.run}${s.stroll ? '' : ':run'}`); // stroll: at a walk
            await ctx.sleep(1500);
          }
          if (s.wade) { // out into the water and back, then the pictures at once: the wake lies ahead
            for (const way of [1, -1]) {
              await c.cmd(`walk:0,${way},${s.wade}:run`);
              await ctx.sleep(s.wade + 150);
            }
          }
          if (s.npc) {
            const [, q] = await standBeforeNpc(ctx, c, s);
            ctx.log(`  ${s.name}: ${s.npc.distance} units before ${s.npc.rec}, at ${Math.round(q?.x)},${Math.round(q?.y)}`);
          }
          if (s.fists) { // the raised fists: does the storm lie on one's own arms
            await c.cmd('stance:weapon');
            await ctx.sleep(3000);
          }
          const files = [];
          let scene = null;
          for (let i = 0; i < (s.frames ?? 1); i++) {
            if (i) await ctx.sleep(1000 * (s.gap ?? 0.7));
            files.push(shotName({ ...b, look: s.look }, s, i));
            const st = await shoot(c, join(OUT, files[i]), { maxDominant: s.sky ? 0.98 : 0.85 });
            scene ??= st;
          }
          if (s.swapAt) { // what the film is for happens so many units on: it has to begin before
            const now = await poseNow(c), begun = Math.round(Math.hypot(now.x - s.x, now.y - s.y));
            ctx.log(`  ${s.name}: the film begins ${begun} units on, the swap comes at ${s.swapAt}`);
            if (!(begun < s.swapAt - 100)) out.problems.push(`${s.name}: the film began too late to show the swap (${begun} units on)`);
          }
          if (s.fists) await c.cmd('stance:none');
          let clip = null;
          if (s.clip) try { // no clip is a note, not a failure: the pictures stand
            const film = s.strike ? await strikeFilm(c, s) : s.fall !== undefined ? await fallFilm(ctx, c, s) : { webm: await c.evalAsync(clipScript(s.clip)) };
            if (s.strike) ctx.log(`  ${s.name}: ${film.films} films, the closest strike in one is of kind ${film.dist ?? 'NONE'} (0 is the closest)`);
            if (!film.webm) throw new Error(`no strike of lightning in ${STRIKE_WAIT_S} s`);
            if (film.dist > 0) out.problems.push(`${s.name}: the closest strike filmed in ${STRIKE_WAIT_S} s is of kind ${film.dist}: the pair cannot be compared`);
            const webm = Buffer.from(film.webm, 'base64');
            if (webm.length < 20_000) throw new Error(`only ${webm.length} bytes`);
            writeFileSync(join(OUT, clip = clipName({ ...b, look: s.look }, s)), webm);
          } catch (e) { clip = null; ctx.log(`  ${s.name}: NO CLIP: ${errMsg(e)}`); if (s.strike) out.problems.push(`${s.name}: no film: ${errMsg(e)}`); }
          let drift = null;
          if (s.run) {
            const now = await poseNow(c), went = Math.round(Math.hypot(now.x - s.x, now.y - s.y));
            ctx.log(`  ${s.name}: ran ${went} units`);
            if (!(went > (s.least ?? 300))) drift = `the player did not run far enough (${went} units)`;
            await c.cmd('walk:0,1,1');
          } else if (s.wade) { // the two ways are not of one length to the unit
            const now = await poseNow(c), off = Math.round(Math.hypot(now.x - s.x, now.y - s.y));
            if (off > 120) drift = `${off} units from the place after the run in the water`;
          } else if (!s.npc) {
            drift = await poseHolds(c, s);
            if (drift && s.sea) { // the rock at the point is steep: one slips a little, on both sides alike
              const now = await poseNow(c);
              if (Math.hypot(now.x - s.x, now.y - s.y) <= SEA_SLIP) drift = await poseHolds(c, { ...s, x: now.x, y: now.y });
            }
          }
          if (drift) out.problems.push(`${s.name}: ${drift}`);
          const held = await awaitSky(ctx, c, WEATHER[s.weather], { timeoutS: 0 });
          if (sky.arrived && !held.arrived) out.problems.push(`${s.name}: the sky did not hold for the picture: ${held.reason}`);
          // a night sky is dark and of few colours by itself: there the frame only must not be empty. One wall or floor that
          // fills the picture (`close`) has 18 to 79 colours by itself (counted on the retail textures): not empty, not black.
          const drawn = s.sky ? scene.colours > 60 : s.close ? scene.colours > 12 && scene.dominant < 0.85 && scene.meanLum > 8 && scene.meanLum < 245 : s.sea ? seaDrawn(scene) : scene.scene;
          if (!drawn) out.problems.push(`${s.name}: not a rendered scene (${scene.colours} colours, ${Math.round(scene.dominant * 100)}% one colour)`);
          const left = rendererLeft(RENDERER, JSON.parse(String(await c.eval(RENDERER_EXPR).catch(() => 'null')) || 'null'),
            RENDERER === 'webgpu' ? c.logMatches(/\[gpu\] wgsl miss: \S*(objects|terrain|groundcover)\.(vert|frag)/) : []);
          if (left) out.problems.push(`${s.name}: ${left}`);
          if (s.openSky) {
            const share = skyCovered(decodePng(readFileSync(join(OUT, files[0]))));
            if (share > s.openSky) out.problems.push(`${s.name}: something stands in the open sky (${Math.round(share * 1000) / 10}% of it, at most ${s.openSky * 100}%)`);
          }
          out.shots[s.name] = { files, file: files[0], clip, clock: g.clock, pose: at.pose, settled: at.settled, scene, ...await cost(c) };
          const o = out.shots[s.name];
          ctx.log(`  ${b.side} ${b.tier} ${s.name}: ${o.p50} ms p50, ${o.p95} p95, engine ${o.engineMs} ms, draws ${o.draws ?? '?'}${at.settled ? '' : ` NOT SETTLED ${at.reason}`}, sky after ${sky.waitedS} s -> ${files.join(', ')}`);
          const kept = keptNote(o.perf, c.logMatches(/\[gpu\] perf frame /));
          if (kept) ctx.log(`  KEPT ${b.side} ${b.tier} ${s.name}: ${kept}`);
        } catch (e) {
          out.problems.push(`${s.name}: ${errMsg(e)}`);
          ctx.log(`  ${b.side} ${s.name}: FAILED ${errMsg(e)}`);
          if (s.fists) await c.cmd('stance:none').catch(() => {});
        }
        if (s.holds) { // left in the hand it would light every later picture, so without this the boot ends here
          await c.cmd(`unequip:${CARRIED_LEFT}`);
          await c.waitFor(`String(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(s.holds)}) < 0`, 30_000, `${s.name}: the ${s.holds} put away; the scenes after it are not taken`);
        }
      }
    }
    out.problems.push(...shaderErrors(c.logMatches(SHADER_ERROR_RE)).slice(0, 5).map((l) => `shader: ${l.slice(0, 200)}`));
    if (RENDERER === 'webgpu') out.problems.push(...faultLines(c));
    out.memory = JSON.parse(String(await c.eval('JSON.stringify(window.__omwMem||null)').catch(() => 'null')) || 'null');
  } catch (e) {
    out.problems.push(`ERROR ${errMsg(e)}`);
  } finally {
    await c?.close?.();
  }
  out.minutes = Math.round((Date.now() - t0) / 6000) / 10;
  ctx.log(`  ${b.name} ${b.tier}: ${out.minutes} min`);
  for (const p of out.problems) ctx.log(`  ${b.name} ${b.tier}: PROBLEM ${p}`);
  return out;
}

/** OUTDOOR_COST=off,on,on,off: what one look costs. A client per word, the same place and weather, no pictures: frame time, the engine's own time by part,
 *  draws and the GPU's time over MEASURE_SAMPLE_S (30 here). The first two are one pair, the next two the other, so either side goes first once. */
async function costRun(ctx, turns) {
  const runs = [], bad = [], sample = num('MEASURE_SAMPLE_S', 30);
  for (const [i, turn] of turns.entries()) {
    const b = PLAN[turn === 'on' ? 1 : 0], g = b.groups[0], s = g.scenes[0], say = (m) => { bad.push(`run ${i + 1} ${turn}: ${m}`); ctx.log(`  run ${i + 1} ${turn}: PROBLEM ${m}`); };
    let c = null;
    try {
      c = await bootClient(ctx, RENDERER, `cost${i + 1}${turn}`, b.query, { chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
      await c.eval(HIDE_PAGE_NOTES);
      const cfg = String(await c.eval(READ_CFG).catch(() => '')).split('\n');
      for (const l of b.lines) if (cfg.includes(l.line) !== l.wants) say(`settings.cfg ${l.wants ? 'lacks' : 'has'} "${l.line}"`);
      for (const m of await enterGroup(ctx, c, g)) say(m);
      await snapToSpot(ctx, c, s);
      const sky = await awaitSky(ctx, c, WEATHER[s.weather]);
      if (!sky.arrived) say(`${sky.reason} after ${sky.waitedS} s`);
      await atPose(ctx, c, s, { snap: false });
      await ctx.sleep(8000); // the longest stops of a new place are over
      if (s.run) await c.cmd(`walk:0,1,${sample * 1000 + 2000}${s.stroll ? '' : ':run'}`); // what comes in, or is drawn anew, on the way: the longest frame says
      const phases = async () => JSON.parse(String(await c.eval('JSON.stringify(globalThis.__omwPhases||null)').catch(() => 'null')) || 'null');
      const p0 = await phases(), f = frameSummary(JSON.parse(await c.evalAsync(sampleFrames(sample * 1000)))), parts = partsPerFrame(p0, await phases());
      const perf = JSON.parse(String(await c.eval(RENDERER === 'webgpu' ? 'JSON.stringify(globalThis.__omwWgpuPerf||null)' : 'JSON.stringify(window.__omwGlPerf||null)').catch(() => 'null')) || 'null');
      const one = { turn, p50: f.p50, p95: f.p95, max: f.max, frames: f.frames, engine: Number(await c.eval('window.__frameMs||0').catch(() => 0)) || null, parts, draws: Math.round(perf?.draws ?? 0) || null, gpu: perf?.gpuMs ?? null };
      runs.push(one);
      if (!parts) say('no window.__omwPhases: the time by part is not known');
      const drift = s.run ? null : await poseHolds(c, s);
      if (drift) say(drift);
      ctx.log(`COST RUN ${i + 1} ${s.look} ${turn} ${b.tier} ${s.name}: frame p50 ${f.p50} p95 ${f.p95} longest ${f.max} ms over ${f.frames} frames; engine ${one.engine} ms; by part ${Object.entries(parts ?? {}).map(([k, v]) => `${k} ${v}`).join(', ') || '?'}; `
        + `draws ${one.draws ?? '?'}; GPU ${one.gpu?.toFixed?.(2) ?? '?'} ms`);
    } catch (e) { say(errMsg(e)); runs.push(null); } finally { await c?.close?.(); }
  }
  for (let i = 0; i + 1 < runs.length; i += 2) {
    const d = slowerBy(runs[i], runs[i + 1]);
    ctx.log(`COST PAIR ${i / 2 + 1} (${turns[i]} first): ${d ? `on is ${d.p50 >= 0 ? 'slower' : 'faster'}: p50 ${d.p50} ms, engine ${d.engine} ms, lua ${d.lua} ms, drawing ${d.rend} ms, GPU ${d.gpu} ms, draws ${d.draws}` : 'NOT JUDGED, a run is missing'}`);
  }
  assert.equal(bad.length, 0, bad.join('; ').slice(0, 1500));
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.equal(PLAN_ERROR, null, `the plan: ${PLAN_ERROR}`);
  const turns = list('OUTDOOR_COST');
  if (turns.length) {
    assert.ok(turns.length % 2 === 0 && turns.every((t) => /^(on|off)$/.test(t)) && PLAN.length === 2 && PLAN[0].groups.length === 1 && PLAN[0].groups[0].scenes.length === 1, 'OUTDOOR_COST=off,on,on,off wants one look, one tier and one scene');
    return costRun(ctx, turns);
  }
  mkdirSync(OUT, { recursive: true });
  ctx.log(`${PLAN.length} clients on ${RENDERER}: ${PLAN.map((b) => `${b.name} (${b.tier})`).join(', ')}; about ${outdoorExpected(PLAN)} min, stopped at ${outdoorMinutes(PLAN)}`);
  // only some scenes taken again: the rows of the last run stay on the page beside the new ones
  let old = [];
  if (list('OUTDOOR_SCENES').length) try { const j = JSON.parse(readFileSync(join(OUT, 'index.json'), 'utf8')); if (j.renderer === RENDERER) old = j.rows; } catch { /* no earlier run */ }
  const boots = [];
  const report = () => {
    const rows = [];
    for (const b of boots.filter((x) => x.side === 'after')) {
      const a = boots.find((x) => x.side === 'before' && x.tier === b.tier && x.base === b.base);
      for (const s of PLAN.find((x) => x.name === b.name && x.tier === b.tier).groups.flatMap((g) => g.scenes)) {
        const l = LOOKS[s.look], before = a?.shots[s.name] ?? null, after = b.shots[s.name] ?? null, diff = shotName({ ...b, look: s.look }, s).replace(/-after\.png$/, '-diff.png');
        const cmp = before && after ? comparePngs(join(OUT, before.file), join(OUT, after.file), join(OUT, diff)) : { error: 'a picture is missing' };
        if (before && after && !(Math.abs(before.clock - after.clock) < 0.03)) cmp.error ??= `not one hour: ${before.clock} before, ${after.clock} after`;
        if (s.sea && !cmp.error && !seasAlike(before.scene, after.scene)) cmp.error = `one of the two seas is hardly there (${before.scene.colours} colours before, ${after.scene.colours} after)`;
        if (s.differs && !cmp.error && !(cmp.diffShare >= s.differs)) cmp.error = `both pictures are alike (${cmp.diffShare} of the pixels differ, at least ${s.differs} expected): the look did not reach the walls`;
        rows.push({ look: s.look, ticket: l.ticket, decides: l.decides ?? false, lookWhat: l.what, scene: s.name, what: s.what, tier: b.tier, hour: s.hour, weather: s.weather,
          before, after, diff: existsSync(join(OUT, diff)) ? diff : null, ssim: cmp.ssim ?? null, diffShare: cmp.diffShare ?? null, problem: cmp.error ?? null });
      }
    }
    const page = mergeRows(old, rows);
    writeFileSync(join(OUT, 'index.json'), JSON.stringify({ renderer: RENDERER, window: windowSize, rows: page, boots }, null, 1) + '\n');
    writeFileSync(join(OUT, 'index.html'), outdoorSheet(page, RENDERER));
    return rows;
  };
  let rows = [];
  for (const [i, b] of PLAN.entries()) {
    boots.push(await shootBoot(ctx, b, i + 1));
    if (b.side === 'after') rows = report(); // a run cut short keeps the pairs it has
  }
  for (const r of rows) ctx.log(`${r.look} ${r.tier} ${r.scene}: ${r.problem ?? `ssim ${r.ssim}, ${Math.round(r.diffShare * 1000) / 10}% differ; ${r.before.p50} -> ${r.after.p50} ms, draws ${r.before.draws ?? '?'} -> ${r.after.draws ?? '?'}`}`);
  const failures = rows.filter((r) => /^(?:both pictures are alike|one of the two seas)/.test(r.problem ?? '')).map((r) => `${r.look} ${r.scene}: ${r.problem}`).concat(boots.flatMap((b) => b.problems.map((p) => `${b.name} ${b.tier}: ${p}`)));
  ctx.log(`the page to show: ${join(OUT, 'index.html')}`);
  assert.equal(failures.length, 0, failures.join('; ').slice(0, 2000));
}

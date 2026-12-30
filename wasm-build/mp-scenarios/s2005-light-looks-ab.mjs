// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2005 (OT3-2060): BEFORE AND AFTER OF THE LIGHT, SHADOW AND INTERIOR LOOKS, for the maintainer's eye. A MEASUREMENT:
// it SKIPS unless MEASURE_ON=1. The plan is wasm-build/light-looks.mjs (LOOKS: the pairs, the three that wait for a yes
// first; VIEWS: exact place, camera, hour; BOOTS: the page switches); server/test/lightlooks.test.ts pins it.
//
// Per renderer pass, one retail client per boot (twenty-one for everything): the settings it wrote read back; outdoors the
// clock frozen and rested to the view's hour, Clear forced and arrived; indoors in through the shop's own door; first
// person, view distance pinned, the scene settled, one shot. Then per look and view before | after | what changed on
// harness-out/s2005/light-looks.html, both renderers under each other. `index.html` beside it pairs WebGL2 with WebGPU.
//
// FAILS: a settings line the boot should have written and did not (a stale page), an hour, sky, door or pose missed, a
// frame that is no scene, a WebGPU error or a shader the bake lacks ('[gpu] wgsl miss'), and a look the engine's shadow
// counters say did nothing (light-looks.mjs shadowProblem: the moon's direction, no pass without him, the lamps' turn).
// THE REPAIRED MESHES (OT3-2480): S2005_LOOKS=...,meshes adds three single pictures to the boots `after` and `grainon` (light-looks.mjs
// MESH_STOPS): a brace upstairs at Arrille's, the stair wall of the Balmora Mages Guild, the vault of Eddard Barrow. Every boot fails when
// its engine refused the mesh fix list, has another one than this checkout, or an entry did not fit its file.
// SPELLS (OT3-2749): S2005_LOOKS=...,spells has the boot `after` cast a fire shield (seen from behind) and Firebloom on the ground ahead at the
// docks at noon and in the dark barrow, for real (_spell.mjs), several pictures each: spells-<renderer>-<view>-<shield|area>-<n>.png. Fire must
// be orange, not yellow. FAILS when no magicka was spent.
// ROOMS WITH FOES (light-looks.mjs `foes`): the player gets 180 more health for the boot, the bar is filled before each such room, and a view whose
// player is no longer in the room when the sample ends (dead, back in Seyda Neen) is taken once more; after that it FAILS, never a picture of the docks.
// And no jump: a 6 s walk in the waistworks with the lamp shadows on; the shadow light may not turn faster than its own
// ease (light-looks.mjs turnAllowed). How good it looks is for the eye.
//
//   MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_RENDERER=both [S2005_LOOKS=moonlight,indoorshadow] [S2005_QUERY=gputime=0] \
//     SCENARIOS=s2005 ENGINE_TAG=... PEER_TAG=... bash ci/jenkins/run-harness.sh
//
// S2005_LOOKS=farflame (OT3-1195, only when asked for): eight frames more a side of a hall with small flames near and far: do the far ones crawl and wink?
// S2005_LOOKS=cleanhair (OT3-1190, only when asked for): the 16 repaired hair models on one's own head, from before and from behind, 32 pictures a side.
// S2005_SCREEN=1440x790x2 with S2005_LOOKS=fullres: a dense screen (OT3-1521); without it the pair is refused.
// S2005_UP=x,y,z with fromroom or midfromroom: the height to look up from, when the run says "not shown" (OT3-3500; z = where the fall to the ground starts).
// S2005_QUERY=gputime=0 on an engine without finding 831 (OT3-2457): there the reading of the GPU's time breaks WebGPU frames.
// WHAT MOONLIGHT COSTS: S2005_LOOKS=moonlight (high) or lowmoonlight (low, where it is off) on an idle machine, the "LOOK moonlight <view> [webgpu]" lines: frame p50 and the
// GPU's own ms, the shadow pass by itself. At balmora-moonless the pass must fall to 0; at the three -moon views it is the
// same pass from another side. Run it twice, the second
// time with S2005_REVERSE=1 (the after boot first): what stays on one side is the look, what moves with the order is not.
// THE SLOW FRAMES after a jump or a rest (p95 164 to 281 ms on fa9f1157 and e737b718, finding 1321's fix 939579782 in neither): each
// view logs its frames over twice p50, when they came, and the parts of the engine's longest. S2005_QUERY=wgkeepnames=0 is the old way.
//
// WHAT ALL LOOKS COST TOGETHER: S2005_LOOKS=all-high,all-mid[,all-low] on an idle machine, the "COST" lines: the release's defaults against the
// live build's looks on the same engine, at three places. About 3 min a boot, two boots a tier (a guess).
// WHAT THE ASSET PACK IS WORTH: S2005_LOOKS=pack-mid,pack-low (WebGPU, idle machine, about 15 min): without it -> with it in Balmora, before Vivec and in
// the Eight Plates: the COST lines (frame time, GPU, draws, triangles) and one BOOT NUMBERS line a boot (loading time, memory). Needs play/moddata.
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine baked with this branch (contact shadows need its WGSL bake too).
// Run on e737b718 and fa9f1157 (2026-12-22), WebGPU only, on a loaded machine.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, RETAIL } from './_phase.mjs';
import { measuring } from './_measure.mjs';
import { enterDoor, toughen } from './_journey.mjs';
import { comparePngs, errMsg } from './_abrun.mjs';
import { forceWeather, pinHour, poseNow, reachPose, setupCamera } from './_fixedpose.mjs';
import { awaitSky, envNum, openPass } from './_webgpuab.mjs';
import { wgslMisses } from './_wgproof.mjs';
import { SERVER_RULES, snapCommand } from '../look-ab.mjs';
import { CLEAR, placeNamed, settingsSections } from '../drawup.mjs';
import { HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';
import { castAt, prepareCast } from './_spell.mjs';
import { gpuProcessMemory } from '../gpu-memory.mjs';
import { bootSummary, keptNote } from '../renderer-ab.mjs';
import { SPELLS, VIEWS, castsNow, cfgProblems, costNote, countTriangles, lightMinutes, lightPlan, longestNote, lookSheet, lookUpProblem, medianPerf, meshListProblem, nightAmbProblem, opposite, packProblem, partsNote, roomOf, shadowProblem, slowFrames, turnsOf } from '../light-looks.mjs';

let PLAN = null, PLAN_ERROR = null;
try { PLAN = lightPlan((process.env.S2005_LOOKS ?? '').split(',').map((s) => s.trim()).filter(Boolean)); } catch (e) { PLAN_ERROR = errMsg(e); }
if (PLAN && process.env.S2005_REVERSE === '1') PLAN.boots.reverse(); // the pairs stay before | after

export const windowSize = process.env.S2005_WINDOW || '1920,1080';
/** S2005_SCREEN=1440x790x2: the page as on a screen of that size and pixel ratio (the look fullres, OT3-1521). null = the window as it is. */
export const screenOf = (s) => { const m = /^(\d+)x(\d+)x([\d.]+)$/.exec(s ?? ''); return m ? { width: +m[1], height: +m[2], dpr: +m[3] } : null; };
const SCREEN = screenOf(process.env.S2005_SCREEN);
/** S2005_UP=x,y,z: another height for the look up of OT3-3500, when balmora-over says "not shown". null = balmora-over. */
export const upOf = (s) => { const m = /^(-?\d+),(-?\d+),(-?\d+)$/.exec(s ?? ''); return m ? { x: +m[1], y: +m[2], z: +m[3], slip: 60 } : null; };
const UP = upOf(process.env.S2005_UP);
const CANVAS = '(function(){var k=document.getElementById("canvas");return k.width+"x"+k.height;})()';
export const managedPeer = true; // the peer follows the client to Balmora and Vivec
export const bootTimeoutMs = 420_000;
export const timeoutMs = (PLAN ? lightMinutes(PLAN) : 10) * 60_000;
export const serverRules = SERVER_RULES; // frozen clock, personal rest sky

const EXTRA = (process.env.S2005_QUERY ?? '').trim().replace(/^[?&]+/, '');
const EXTRA_QUERY = EXTRA ? `&${EXTRA}` : ''; // more page switches for every boot
const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";
const CARRIED_LEFT = 17; // MWWorld::InventoryStore::Slot_CarriedLeft
const OUTDOORS = '/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))';
const STATS = 'JSON.stringify(globalThis.__omwShadowStats||null)';
const stats = async (c) => JSON.parse(await c.eval(STATS).catch(() => 'null') || 'null');
// The shadow light's direction on every new reading of the counters, for `ms`.
const samplesFor = (ms) => `new Promise(function(done){var out=[],last=-1,end=performance.now()+${ms};(function f(){var s=globalThis.__omwShadowStats;`
  + 'if(s&&s.light&&s.frame!==last){last=s.frame;out.push({t:performance.now(),dx:s.dx,dy:s.dy,dz:s.dz});}if(performance.now()<end)requestAnimationFrame(f);else done(JSON.stringify(out));})();})';

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(PLAN, `the plan: ${PLAN_ERROR}`);
  const pass = openPass(ctx, { dir: 's2005', title: 's2005 light looks: WebGL2 beside WebGPU', ticket: 'OT3-2060', sampleS: 5,
    intro: 'The same boot and view on both renderers. The before and after pairs are on light-looks.html.' });
  const { failures, out: OUT, renderer: R } = pass;
  ctx.log(`pass ${R}: ${[...PLAN.looks.map((l) => l.name), ...(PLAN.stops.length ? ['meshes'] : []), ...(PLAN.spells.length ? ['spells'] : [])].join(', ')}; ${PLAN.boots.length} boots; budget ${Math.round(timeoutMs / 60_000)} min${EXTRA ? `; every page with ${EXTRA_QUERY}` : ''}`);
  const MESH_LIST = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../openmw/files/data/meshfixes/meshfixes.yaml'), 'utf8');
  assert.ok(!PLAN.looks.some((l) => l.name === 'cleanhair') || /^ .*switch: hair\}/m.test(MESH_LIST), 'cleanhair: the mesh fix list has no hair entry yet (OT3-1190): both sides would be the same');
  const got = {}, drawn = {}; // got[boot][view] = { file, casts, stats }; drawn[boot] = '1920x1080'

  // A room behind a room (the council hall behind its entrance): the nearest door leads from the one to the other and back
  // again, never outdoors. So out by the doors one came in by, from the place each of them put one.
  const wayIn = new Map(); // client -> [{ cell, at }], the outer room first
  const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""').catch(() => '')).toLowerCase();
  const cameIn = async (c) => { await ctx.sleep(1500); wayIn.get(c).push({ cell: await cellOf(c), at: await poseNow(c) }); };
  async function toOutdoors(c) {
    const rooms = wayIn.get(c) ?? [];
    wayIn.set(c, []);
    for (let i = rooms.length - 1; i > 0; i--) {
      if (await cellOf(c) !== rooms[i].cell) continue;
      await c.cmd(snapCommand(rooms[i].at));
      await ctx.sleep(1500);
      await c.cmd('door:enter');
      await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(rooms[i - 1].cell)}`, 60_000, `${c.name} back in ${rooms[i - 1].cell}`);
      await ctx.sleep(1500);
      await c.cmd(snapCommand(rooms[i - 1].at));
      await ctx.sleep(1500);
    }
    if (await c.eval(OUTDOORS).catch(() => false)) return;
    await c.cmd('door:enter');
    await c.waitFor(OUTDOORS, 60_000, `${c.name} back outdoors`);
    await ctx.sleep(1500);
  }

  /** The two spells, cast here (light-looks.mjs SPELLS), with pictures on the way. */
  async function castHere(c, name, fail) {
    const magicka = async () => Number(String(await c.eval('window.omw.state.selfMagicka||""')).split('/')[0]);
    let until = 0;
    for (const s of SPELLS) {
      await prepareCast(c, ctx, s.spell, s.skill);
      const p = await poseNow(c), files = [];
      if (s.third) { await c.cmd('cam:3p'); await ctx.sleep(1500); }
      const yaw = (VIEWS[name].pose?.yaw ?? VIEWS[name].yaw) * Math.PI / 180, far = s.ahead ?? 400; // the shield needs no mark: level ahead
      const mark = { x: p.x + far * Math.sin(yaw), y: p.y + far * Math.cos(yaw), z: s.ahead ? p.z - 60 : p.z + 60 };
      const cast = castAt(c, ctx, mark), t0 = Date.now() + 400; // castAt turns for 400 ms, then presses
      let least = Infinity;
      for (const [i, ms] of s.at.entries()) {
        await ctx.sleep(Math.max(0, t0 + ms - Date.now()));
        files.push(`spells-${R}-${name}-${s.name}-${i}.png`);
        await c.screenshot(join(OUT, files[i]));
        least = Math.min(least, await magicka());
      }
      await cast;
      least = Math.min(least, await magicka());
      if (s.lasts) until = Date.now() + s.lasts * 1000;
      if (!(least < c.mpPool)) fail(`${name}: ${s.spell} was not cast (magicka ${least} of ${c.mpPool})`);
      (got.spells ??= []).push({ look: 'spells', view: name, renderer: R, a: null, b: null, diff: null, notes: [], what: s.what, files });
      ctx.log(`SPELL ${s.spell} at ${name} [${R}]: magicka ${least} of ${c.mpPool}, ${files.length} pictures from ${files[0]}`);
      if (s.third && !VIEWS[name].interior) await setupCamera(ctx, c);
    }
    await c.cmd('stance:none');
    if (!VIEWS[name].interior) await ctx.sleep(Math.max(0, until - Date.now()) + 1000); // the shield is off the next picture
  }

  /** The doors after the first (OT3-1195): to a place beside each, and through. */
  async function goThrough(c, doors = []) {
    wayIn.set(c, []);
    if (doors.length) await cameIn(c);
    for (const d of doors) {
      await c.cmd(snapCommand(d.at));
      await ctx.sleep(1500);
      await c.cmd('door:enter');
      await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(d.cell.toLowerCase())}`, 60_000, `through the door to ${d.cell}`);
      await cameIn(c);
    }
  }

  /** One's own body with each head and hair in turn (OT3-1190), from before and from behind. The look is this engine's only: the server keeps its own. */
  async function figuresHere(c, name, boot) {
    const v = VIEWS[name];
    for (const [i, f] of v.figures.entries()) {
      await c.cmd(`applyrace:${f.race}:${f.head}:${f.hair}`);
      await ctx.sleep(3000);
      const yaw = [];
      for (const [side, turn] of [['before', 180], ['behind', 0]]) {
        await c.cmd(`cam:round:${turn}:${v.far}`);
        await ctx.sleep(1500);
        await c.screenshot(join(OUT, `${R}-${boot}-${name}-${side}-${i}.png`));
        yaw.push((await poseNow(c))?.cam?.yaw);
      }
      if (!opposite(...yaw)) throw new Error(`the camera did not go round ${f.hair}: it looks along ${yaw.join(' and ')}, so before and behind are the same side`);
    }
    const mode = (await poseNow(c))?.cam?.mode;
    if (mode !== 'Preview') throw new Error(`the camera is ${mode}, not beside the body: these are no pictures of hair (an engine without cam:round:)`);
    const lost = c.logMatches(/Error adding NPC part|unknown race|Failed to load body part|Mesh fixes meshes\/b\/.*(did not match|hash differs)/);
    if (lost.length) throw new Error(`a figure is not what it should be: ${lost[0].trim().slice(0, 200)}`);
    ctx.log(`FIGURES ${boot} ${name} [${R}]: ${v.figures.map((f, i) => `${i} ${f.hair}`).join(', ')}`);
  }

  /** Three windows of the engine's clocks: each is a new object, five seconds after the last. */
  async function perfWindows(c) {
    const out = [];
    let last = null;
    for (const end = Date.now() + 40_000; Date.now() < end && out.length < 4;) {
      const p = JSON.parse(String(await c.eval('JSON.stringify(globalThis.__omwWgpuPerf||null)').catch(() => 'null')) || 'null');
      if (p && p.frame !== last) { last = p.frame; out.push(p); }
      await ctx.sleep(500);
    }
    return out.slice(1); // the first one began before the camera stood still
  }

  async function bootOnce(boot) {
    const fail = (m) => { failures.push(`${boot.name}: ${m}`); ctx.log(`  ${boot.name}: FAIL ${m}`); };
    const t0 = Date.now(), priced = PLAN.looks.some((l) => l.cost && (l.a === boot.name || l.b === boot.name));
    const c = await ctx.launchClient(`look${boot.name}`, boot.query + EXTRA_QUERY, { ...BOOT, chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
    const joinS = (Date.now() - t0) / 1000;
    try {
      pass.client(c);
      await c.dismissTour().catch(() => {});
      await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
      const off = await c.eval('JSON.stringify((window.__omwFx && window.__omwFx.off) || [])').then(JSON.parse).catch(() => []);
      if (off.length) ctx.log(`  ${boot.name}: the server has switched off ${off.join(', ')} ([fx] off)`);
      for (const p of cfgProblems(boot, settingsSections(await c.eval(READ_CFG).catch(() => '')), off)) fail(p);
      await c.eval(HIDE_PAGE_NOTES).catch(() => {});
      if (SCREEN) {
        await c.cdp('Emulation.setDeviceMetricsOverride', { width: SCREEN.width, height: SCREEN.height, deviceScaleFactor: SCREEN.dpr, mobile: false, screenWidth: SCREEN.width, screenHeight: SCREEN.height });
        await ctx.sleep(4000); // the page's own resize
      }
      drawn[boot.name] = await c.eval(CANVAS).catch(() => null);
      ctx.log(`  ${boot.name}: the picture is ${drawn[boot.name]} pixels${SCREEN ? ` on a screen of ${SCREEN.width}x${SCREEN.height} at ${SCREEN.dpr}` : ''}`);
      await setupCamera(ctx, c);
      if (boot.via) { // OT3-3500: the shadows of a small room first
        const r = VIEWS[boot.via];
        await enterDoor(ctx, c, r.interior);
        const at = await poseNow(c);
        await reachPose(ctx, c, { x: at.x, y: at.y, z: at.z, yaw: r.yaw, pitch: r.pitch }, { snap: false });
        const first = await stats(c);
        await ctx.sleep(5000);
        if (!castsNow(first, await stats(c))) fail(`no shadow map was drawn in ${r.interior.cell}: the pair would prove nothing`);
      }
      const start = placeNamed('seyda-street');
      let hour = null, home = null; // home: where the last door put one
      const health = boot.views.some((n) => VIEWS[n].foes) ? await toughen(ctx, c, 3) : 0;
      for (const name of boot.views) {
        const v = VIEWS[name];
        for (let go = 1; go <= 2; go++) try {
          // A stop with a place of its own needs no second way in when the view before it was in the same room.
          const here = v.stand && home && String(await c.eval('window.omw.state.cell||""').catch(() => '')).toLowerCase() === roomOf(v).toLowerCase();
          if (!here) await toOutdoors(c);
          if (v.foes) {
            await c.cmd(`sethp:${health}`);
            // A death leaves the camera behind the player, and the line that puts it back runs on Fargoth: before the door, not in the room.
            if ((await poseNow(c))?.cam?.mode !== 'FirstPerson') { await reachPose(ctx, c, { ...start.spot, yaw: start.yaw, pitch: start.pitch }, { snap: true }); await setupCamera(ctx, c); }
          }
          let want;
          if (v.interior) {
            // The shadow light eases to the lamps in these 3 s; a stop with a place of its own waits there, not at the door (Eddard Barrow's
            // burial by the door can wake a wolf skeleton, spawned from a list, so no mwscript: line finds it to calm it).
            if (!here) { await enterDoor(ctx, c, v.interior); await goThrough(c, v.through); await ctx.sleep(v.stand ? 500 : 3000); home = await poseNow(c); }
            want = { ...(v.stand ?? { x: home.x, y: home.y, z: home.z }), yaw: v.yaw, pitch: v.pitch };
            await reachPose(ctx, c, want, { snap: !!v.stand });
            if (!here && v.stand) await ctx.sleep(3000);
          } else {
            if (v.hour !== hour) {
              await reachPose(ctx, c, { ...start.spot, yaw: start.yaw, pitch: start.pitch }, { snap: true }); // Fargoth is here (ChangeWeather runs on him)
              const h = await pinHour(ctx, c, v.hour);
              if (h.problem) fail(`${name}: ${h.problem}`);
              hour = v.hour;
              const regions = [...new Set(boot.views.map((x) => VIEWS[x].region).filter(Boolean))];
              const filed = await forceWeather(ctx, c, regions, CLEAR);
              for (const r of regions) if (!filed.includes(r)) fail(`${name}: Clear not filed in ${r}`);
            }
            want = v.pose;
            await reachPose(ctx, c, want, { snap: true });
            const sky = await awaitSky(ctx, c, CLEAR, { timeoutS: 180 });
            if (sky.mirror && !sky.arrived) fail(`${name}: the sky is not Clear after ${sky.waitedS} s: ${sky.reason}`);
          }
          if (v.holds) {
            await c.cmd(`equip:${v.holds}:${CARRIED_LEFT}`);
            await c.waitFor(`String(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(v.holds)}) >= 0`, 30_000, `the ${v.holds} in the hand`);
            await ctx.sleep(2000); // the arm comes up
          }
          const { shot } = await pass.shot(c, `${boot.name}-${name}`, { what: `${boot.query}: ${v.what}`, night: !!v.night, dim: !!v.interior });
          if (v.interior && shot.cell.toLowerCase() !== roomOf(v).toLowerCase()) throw new Error(`the player is in ${shot.cell}, not in ${roomOf(v)}: killed or moved while the picture was taken`);
          for (let i = 0; i < (v.frames ?? 0); i++) { await c.screenshot(join(OUT, `${R}-${boot.name}-${name}-${i}.png`)); await ctx.sleep(100); } // OT3-1195: what flickers
          if (v.figures) await figuresHere(c, name, boot.name);
          const first = await stats(c);
          await ctx.sleep(1500);
          const second = await stats(c);
          (got[boot.name] ??= {})[name] = { file: shot.file, casts: castsNow(first, second), stats: second, frame: shot.frame.p50, p95: shot.frame.p95,
            perf: JSON.parse(String(await c.eval('JSON.stringify(globalThis.__omwWgpuPerf||null)').catch(() => 'null')) || 'null') };
          ctx.log(`  ${boot.name} ${name}: shadow light ${castsNow(first, second) ? `from ${second.elev} degrees up, into (${second.dx}, ${second.dy}, ${second.dz}); near map ${second.width0} of ${second.width} units, ends at ${second.split}` : 'none'}`);
          const kept = keptNote(got[boot.name][name].perf, c.logMatches(/\[gpu\] perf frame /));
          if (kept) ctx.log(`  KEPT ${boot.name} ${name}: ${kept}`);
          if (priced) {
            got[boot.name][name].cost = medianPerf(await perfWindows(c));
            const n = JSON.parse(String(await c.evalAsync(countTriangles()).catch(() => 'null')) || 'null');
            ctx.log(`  ${boot.name} ${name}: ${n?.draws ? `${n.tris} triangles and ${n.draws} draws a frame, over ${n.frames} frames, every pass counted` : 'triangles not counted'}`);
            got[boot.name][name].tris = n?.draws ? n.tris : null;
          }
          const slow = slowFrames(shot.frame.times);
          ctx.log(`  ${boot.name} ${name}: ${slow.length} of ${shot.frame.frames} frames over twice p50${slow.length ? ` (${slow.map((f) => `${f.ms} ms at ${f.at} s`).join(', ')})` : ''}; `
            + longestNote(shot.frame.longest));
          if (boot.name === 'room' && name === 'waistworks') {
            const walk = c.evalAsync(samplesFor(6500));
            await c.cmd('walk:0,1,6000');
            const seen = JSON.parse(await walk), turns = turnsOf(seen);
            ctx.log(`  walk under the lamps: ${seen.length} readings, the shadow light turned at most ${turns.most.toFixed(1)} degrees between two (${Math.round(turns.ms)} ms)`);
            if (seen.length < 10) fail(`the walk gave ${seen.length} readings of the shadow light`);
            for (const j of turns.jumps) fail(`the shadow light jumped ${j.deg.toFixed(1)} degrees in ${Math.round(j.ms)} ms while walking`);
          }
          const size = PLAN.looks.find((l) => l.shadow === 'size' && l.b === boot.name && l.views.at(-1) === name);
          if (size) { // OT3-3500, the second way: up at the hills round Balmora, all four ways, so that nothing near is in view, and level again
            // Level in the street, both times: on the height medium goes a step coarser by itself.
            const over = UP ?? VIEWS['balmora-over'].pose, seen = [];
            for (const [pose, snap] of [[want, false], ...[0, 90, 180, 270].map((yaw) => [{ ...over, yaw, pitch: -32 }, yaw === 0]), [want, true]]) {
              await reachPose(ctx, c, pose, { snap });
              await ctx.sleep(2000);
              seen.push(await stats(c));
            }
            ctx.log(`  ${boot.name}: near map level, up to the north, east, south, west, level again: ${seen.map((x) => `${x?.width0} units wide, ends at ${x?.split}`).join('; ')}`);
            const wrong = lookUpProblem([seen[0], seen.at(-1)], seen.slice(1, -1), size.near);
            if (wrong) fail(`${size.name}, the look up: ${wrong}`);
          }
          if (PLAN.spells.some(([n, w]) => n === boot.name && w === name)) await castHere(c, name, fail);
          if (v.interior) { await c.cmd(snapCommand(home)).catch(() => {}); await ctx.sleep(1500); } // back at the door
          break;
        } catch (e) {
          if (!v.foes || go === 2) { fail(`${name}: ${errMsg(e)}`); break; }
          ctx.log(`  ${boot.name} ${name}: ${errMsg(e)}; once more`);
          await c.waitFor('/^[1-9]/.test(String(window.omw.state.selfStats||""))', 90_000, 'the player alive again').catch(() => {});
          await ctx.sleep(5000);
        }
        // Whatever went wrong above: a torch left in the hand would light every later picture of this boot, so without this the boot ends here.
        if (v.holds) {
          await c.cmd(`unequip:${CARRIED_LEFT}`);
          await c.waitFor(`String(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(v.holds)}) < 0`, 30_000, `${name}: the ${v.holds} put away; the views after it are not taken`);
          await ctx.sleep(1000);
        }
      }
      if (priced) {
        const b = bootSummary(JSON.parse(await c.eval('JSON.stringify(window.__omwBoot || {})').catch(() => '{}')), joinS), g = gpuProcessMemory(c.chromePid);
        const heap = await c.cdp('Runtime.getHeapUsage').catch(() => null), mem = JSON.parse(await c.eval('JSON.stringify(window.__omwMem||null)').catch(() => 'null'));
        ctx.log(`BOOT NUMBERS ${boot.name}: engine ${b.runtimeInitS} s, first picture ${b.firstFrameS} s, joined ${b.joinedS} s, screen lifted ${b.releasedS} s; memory at the end: `
          + `game ${mem?.heapMb ?? '?'} MB (most ${mem?.peakMb ?? '?'}), page ${heap ? Math.round(heap.usedSize / 1048576) : '?'} MB, card ${g?.drm ? `${g.drm.totalMb} MB` : 'not measured'}`);
      }
      const cfg = String(await c.eval(READ_CFG.replace('/settings.cfg', '/openmw.cfg')).catch(() => ''));
      if (PLAN.looks.some((l) => l.name.startsWith('pack'))) { const p = packProblem(cfg, boot.query); if (p) fail(p); }
      if (PLAN.looks.some((l) => l.name.startsWith('nightamb'))) { const p = nightAmbProblem(cfg, boot.query); if (p) fail(p); }
      await pass.endClient(c);
      const list = meshListProblem(c.logMatches(/Mesh fix/), MESH_LIST, !packProblem(cfg, ''));
      if (list) fail(`the repaired meshes: ${list.slice(0, 300)}`);
      for (const l of [...new Set(wgslMisses(c).map((x) => x.trim()))].slice(0, 5)) fail(`a shader the bake lacks: ${l.slice(0, 200)}`);
    } finally { await c.close?.(); }
  }

  for (const boot of PLAN.boots) {
    ctx.log(`BOOT ${boot.name} (${boot.query}): ${boot.views.join(', ')}`);
    try { await bootOnce(boot); } catch (e) { failures.push(`${boot.name}: ${errMsg(e)}`); ctx.log(`  ${boot.name}: FAIL ${errMsg(e)}`); }
  }

  const rows = [];
  if (process.env.S2005_UP && !UP) failures.push(`S2005_UP=${process.env.S2005_UP} is not x,y,z: the look up was at balmora-over`);
  if (PLAN.looks.some((l) => l.name === 'fullres')) {
    const all = SCREEN && `${Math.round(SCREEN.width * SCREEN.dpr)}x${Math.round(SCREEN.height * SCREEN.dpr)}`;
    if (!SCREEN || drawn.full !== all || !drawn.after || drawn.after === all) failures.push(`fullres: ${drawn.after} pixels on the left, ${drawn.full} on the right; wanted fewer on the left and ${all ?? 'the size of S2005_SCREEN, which is missing,'} on the right (is the card a strong one to the page?)`);
  }
  for (const l of PLAN.looks) for (const view of l.views) {
    const a = got[l.a]?.[view], b = got[l.b]?.[view];
    const diff = `diff-${R}-${l.name}-${view}.png`;
    const cmp = comparePngs(a && join(OUT, a.file), b && join(OUT, b.file), join(OUT, diff));
    const problem = a && b ? shadowProblem(l.shadow, view, a, b, l.near) : 'one of the two pictures is missing';
    if (problem) failures.push(`${l.name} at ${view}: ${problem}`);
    const note = cmp.error ?? `${(cmp.diffShare * 100).toFixed(1)}% of the picture changed, brightness ${cmp.lumShift >= 0 ? '+' : ''}${cmp.lumShift}; frame p50 ${a.frame} -> ${b.frame} ms, p95 ${a.p95} -> ${b.p95}; ${costNote(a.perf, b.perf)}`;
    rows.push({ look: l.name, view, renderer: R, a: a?.file ?? null, b: b?.file ?? null, diff: cmp.error ? null : diff, notes: [note, ...(problem ? [problem] : []), ...(VIEWS[view].figures ? [`the figures: ${R}-${l.a}-${view}-<before|behind>-<0 to ${VIEWS[view].figures.length - 1}>.png and ${R}-${l.b}-${view}-...`] : []), ...(VIEWS[view].frames ? [`frame by frame: ${R}-${l.a}-${view}-0 to ${VIEWS[view].frames - 1}.png and ${R}-${l.b}-${view}-0 to ${VIEWS[view].frames - 1}.png`] : [])] });
    ctx.log(`LOOK ${l.name} ${view} [${R}]: ${note}${problem ? `; ${problem}` : ''}`);
    if (l.cost) ctx.log(`COST ${l.name} ${view} [${R}]: frame p50 ${a?.frame} -> ${b?.frame} ms, p95 ${a?.p95} -> ${b?.p95}; ${partsNote(a?.cost, b?.cost)}; triangles ${a?.tris ?? '?'} -> ${b?.tris ?? '?'}`);
    if (l.cost && !(a?.cost && b?.cost)) failures.push(`${l.name} at ${view}: no GPU time on one of the two sides`);
  }
  for (const [boot, view] of PLAN.stops) {
    const file = got[boot]?.[view]?.file ?? null;
    rows.push({ look: 'meshes', view, renderer: R, a: null, b: file, diff: null, notes: [] });
    ctx.log(`MESH ${view} [${R}]: ${file ?? 'no picture'}`);
    if (!file) failures.push(`meshes at ${view}: no picture`);
  }
  rows.push(...(got.spells ?? []));
  writeFileSync(join(OUT, `looks-${R}.json`), JSON.stringify(rows, null, 1) + '\n');
  const all = ['webgpu', 'webgl2'].flatMap((r) => { const f = join(OUT, `looks-${r}.json`); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : []; });
  writeFileSync(join(OUT, 'light-looks.html'), lookSheet(all, 'Lamps, moon and shadows: before and after'));
  pass.finish();
  ctx.log(`the pairs: ${join(OUT, 'light-looks.html')}`);
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  assert.equal(failures.length, 0, failures.slice(0, 20).join('; '));
}

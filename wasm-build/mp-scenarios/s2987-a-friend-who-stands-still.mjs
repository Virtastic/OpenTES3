// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2987 (OT3-2987, OT3-2988; findings 1910, 1911): A FRIEND WHO STANDS STILL, AS SOMEBODY ELSE'S SCREEN SHOWS THEM.
//   1. F stands in Arrille's Tradehouse, a sword drawn, turned to the south-east, for ten seconds: their pose was said
//      long ago. Then W walks in. On W's screen F faces the way F faces and holds the sword, within seconds and without
//      F moving. (1910: F faced north with empty hands until their next step.)
//   2. Outdoors, F stands 1,200 u from W, further than this server walks other players (lodNearRadius = 700 here: the
//      same rule that holds for everybody past the twelfth in a crowd, without needing thirteen pages). F turns round,
//      puts the sword away, draws it again, and never takes a step. W's screen shows each. (1911: it showed none.)
//   3. THE FIRST PICTURE of somebody who comes into view (OT3-3007, finding 1914), as a film for the eye. F, in a chain
//      cuirass, is far away; W looks at an empty spot; F comes to stand there. W's page runs four times slower than the
//      machine, so that one frame lasts long enough to be filmed. LOOK AT harness-out/s2987/film.html: the first picture
//      with a body in it has to show the cuirass; undressed in it is the old fault. The scenario itself judges only that
//      there is a film, that F was not in view before it, and that F's body wears the cuirass at the end. The browser may
//      leave a frame out of its film: an undressed picture proves the fault, a film without one does not quite rule it out.
// Read from W's `puppets` mirror: the body's own rotation and stance in W's engine, not the pose that came in.
// F's place is compared before and after: a verdict on somebody who did walk would prove nothing.
// NOT covered: the choice of the twelve (party first, then friends, then nearest); that takes a crowd.
// RETAIL DATA + managed peer + TEST_HOOKS, and an engine baked with both commits. WRITTEN WITHOUT A HARNESS RUN.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { film, filmSheet } from '../film.mjs';
import { setupCamera } from './_fixedpose.mjs';
import { boxOf } from './_daedric.mjs';
import { bot } from './_dialogue.mjs';
import { YURT, enterDoor, poseOf } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = '\n[limits]\nlodNearRadius = 700\n';
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
// Seyda Neen's Tradehouse (as s1066).
const SHOP = { cell: "Seyda Neen, Arrille's Tradehouse", outsideCell: '-2,-9', outside: { x: -12415, y: -70046, z: 427 } };
const SWORD = 'iron shortsword';
const CUIRASS = 'imperial_chain_cuirass';
const SHOTS = join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), 'wasm-build', 'harness-out', 's2987');
// Where W stands for the film, and F comes to: a street, open to the north-east (the first runs filmed a door and two walls).
const OPEN = { x: -10700, y: -71800, z: 200 };
const DRAWN = 1, AWAY = 0; // types.Actor.STANCE
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export default async function run(ctx) {
  const [f, w] = await Promise.all([ctx.launchClient('s2987f', '', BOOT), ctx.launchClient('s2987w', '', BOOT)]);
  for (const c of [f, w]) await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name} is settled`);
  // The welcome panel of a fresh character lies over the game, and W's screen is judged by eye.
  for (const c of [f, w]) await c.dismissTour(15_000).catch((e) => ctx.log(`${c.name}: the welcome panel may cover the pictures: ${e.message}`));
  const idF = String(await f.eval('window.omw.state.playerId'));
  const row = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idF)}]||{})`;

  /** F looks along `yaw` (0 = north, +pi/2 = east) without a step; answers the yaw F's own page has. */
  const look = async (yaw) => {
    const p = await poseOf(f);
    await f.cmd(`face:${Math.round(p.x + 500 * Math.sin(yaw))},${Math.round(p.y + 500 * Math.cos(yaw))},${Math.round(p.z + 100)}`);
    await f.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||'null');return !!p&&Math.cos(p.yaw-(${yaw}))>0.98;})()`, 15_000, `F faces ${yaw}`);
  };
  /** F's stance, asked again until F's own engine has it (a switch during another draw is dropped, s145). */
  const stance = async (cmd, want) => {
    for (let i = 0; i < 8 && (await f.eval("window.omw.state.stance||''")) !== want; i++) { await f.cmd(cmd); await ctx.sleep(1_500); }
    assert.equal(await f.eval("window.omw.state.stance||''"), want, `F's own engine never took ${cmd}`);
  };
  /** W's screen shows F along `yaw` with this stance, while F stays where F is. */
  const shows = async (yaw, st, why, ms = 10_000) => {
    const before = await poseOf(f);
    await w.waitFor(`(function(){var r=${row};return typeof r.yaw==='number'&&Math.cos(r.yaw-(${yaw}))>0.97&&Number(r.stance)===${st};})()`, ms, why)
      .catch(async (e) => { throw new Error(`${e.message}; F's page: ${JSON.stringify(await poseOf(f))}, W's body of F: ${await w.eval(`JSON.stringify(${row})`)}`); });
    const after = await poseOf(f);
    assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 2 && turn(after.yaw, before.yaw) < 0.05, `${why}: F moved meanwhile, so this proves nothing`);
    ctx.log(`ok: ${why}: ${await w.eval(`JSON.stringify(${row})`)}`);
  };
  const shot = async (name) => { try { mkdirSync(SHOTS, { recursive: true }); await w.screenshot(join(SHOTS, name)); } catch (e) { ctx.log(`no screenshot ${name}: ${e.message}`); } };

  if (process.env.S2987_FILM !== '1') { // S2987_FILM=1: the film alone
  // 1. F in the shop, long before W.
  await enterDoor(ctx, f, SHOP);
  await f.cmd(`equip:${SWORD}:16`);
  await f.cmd('walk:0,1,1200'); // off the door's own spot, where W will arrive
  await ctx.sleep(3_000);
  const SE = 2.36;
  await look(SE);
  await stance('stance:weapon', 'weapon');
  await ctx.sleep(10_000);
  assert.equal(await w.eval(`${row}.x === undefined`), true, 'W, outdoors, already has a body of F: the way in proves nothing');
  await enterDoor(ctx, w, SHOP);
  await w.waitFor(`${row}.x !== undefined`, 60_000, 'W has a body of F');
  await shot('1-w-walks-in.png');
  await shows((await poseOf(f)).yaw, DRAWN, '1. W walks in: F faces the way F faces, sword drawn');

  // 2. Outdoors, past the near tier.
  for (const c of [f, w]) {
    await c.eval('window.omw.state.doorEnter = ""; 1');
    await c.cmd('door:enter');
    await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(SHOP.outsideCell)}`, 60_000, `${c.name} is outdoors`);
  }
  const pw = await poseOf(w);
  await f.cmd(`snapto:${Math.round(pw.x + 1200)},${Math.round(pw.y)},${Math.round(pw.z + 8)}`);
  await ctx.sleep(8_000);
  const pf = await poseOf(f);
  const d = Math.hypot(pf.x - pw.x, pf.y - pw.y);
  assert.ok(d > 800 && d < 3_000, `2. F should stand past the near tier and in view, is ${d.toFixed(0)} u away`);
  await w.waitFor(`${row}.x !== undefined`, 60_000, '2. W has a body of F outdoors');
  for (const [yaw, cmd, own, st, what] of [
    [-1.57, 'stance:weapon', 'weapon', DRAWN, 'F turns to the west, sword drawn'],
    [1.57, 'stance:none', 'nothing', AWAY, 'F turns round to the east and puts it away'],
    [3.0, 'stance:weapon', 'weapon', DRAWN, 'F turns south and draws again'],
  ]) {
    await look(yaw);
    await stance(cmd, own);
    await shows((await poseOf(f)).yaw, st, `2. ${what}, ${d.toFixed(0)} u away`);
  }
  await shot('2-w-sees-f-far.png');
  }

  // 3. The first picture: F from far away onto a spot W is looking at.
  await f.cmd(`equip:${CUIRASS}:1`);
  await w.waitFor(`(${row}.eq||[]).indexOf(${JSON.stringify(CUIRASS)}) >= 0`, 30_000, "3. W's body of F wears the cuirass while F is still in view");
  await f.cmd(`snapto:${YURT.outside.x},${YURT.outside.y},${YURT.outside.z}`);
  await f.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(YURT.outsideCell)}`, 60_000, '3. F is far away');
  await w.waitFor(`${row}.x === undefined`, 60_000, '3. W has no body of F any more');
  await w.cmd(`snapto:${OPEN.x},${OPEN.y},${OPEN.z}`);
  await ctx.sleep(5_000);
  await setupCamera(ctx, w);
  for (let i = 0; i < 5 && (await boxOf(w))?.msgbox; i++) { await bot(w, 'msgbox:0', { allowFail: true }); await ctx.sleep(1_000); } // a fresh character's first message (the map) lies over the middle of the view
  const at = await poseOf(w);
  const spot = { x: Math.round(at.x + 180), y: Math.round(at.y + 180), z: Math.round(at.z + 8) };
  await w.cmd(`face:${spot.x},${spot.y},${Math.round(at.z + 100)}`);
  await ctx.sleep(3_000);
  await shot('3-the-empty-spot.png');
  assert.equal(await w.eval(`${row}.x === undefined`), true, '3. F is in view before the film: it would prove nothing');
  let reel;
  await w.cdp('Emulation.setCPUThrottlingRate', { rate: 4 });
  try {
    const take = await film(w, SHOTS, { name: 'arrival', what: 'F comes into view in a chain cuirass', look: 'The first picture with a body in it: is the cuirass on?', everyMs: 15, fromMs: -500 });
    take.zero();
    await f.cmd(`snapto:${spot.x},${spot.y},${spot.z}`);
    await w.waitFor(`${row}.x !== undefined`, 90_000, '3. W has a body of F again').catch((e) => { ctx.log(e.message); });
    await ctx.sleep(3_000);
    reel = await take.stop();
  } finally { await w.cdp('Emulation.setCPUThrottlingRate', { rate: 1 }); }
  writeFileSync(join(SHOTS, 'film.html'), filmSheet('s2987: somebody comes into view (finding 1914)', [reel]));
  await w.waitFor(`(${row}.eq||[]).indexOf(${JSON.stringify(CUIRASS)}) >= 0`, 30_000, '3. F stands there in the cuirass');
  assert.ok(reel.frames.length >= 10, `3. only ${reel.frames.length} pictures: no film to judge`);
  await shot('3-f-has-come.png');
  ctx.log(`3. FOR THE EYE: ${reel.frames.length} pictures in ${join(SHOTS, 'film.html')}: the first with a body in it has to show the cuirass`);
  ctx.log('PASS: somebody who stands still is shown as they stand, to who walks in and to who is far off; the first picture (3) is judged by eye');
}

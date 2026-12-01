// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1066 (OT3-1066): A NAMEPLATE ONLY WHERE THE OTHER PLAYER STANDS. The maintainer, live on
// 17eabffd: "the player text over people is not right, it randomly shows it when they aren't
// around, in random areas." Root causes (Lua runner OT3-1066 blocks): a player BEHIND the camera
// got a plate at the mirrored spot in front (worldToViewportVector's z is a distance, never <= 0,
// so the old cull never fired); the plate list kept a replaced body's old object; plates were
// drawn for bodies in another cell or space, and downed markers from another cell; a stale pose
// of the room just left built a body in the new one. This is the same, in an engine, from A's
// screen (player.lua mirrors the drawn plates once a second: platesTexts):
//   1. B stands 300 u east of A, A faces B: A draws B's plate (the control).
//   2. BEHIND. A turns to face west: B (still puppeted on A's screen) is behind the camera, and
//      no plate of B's is drawn for 5 s (old: drawn mirrored in front). A faces B again: back.
//   3. ANOTHER CELL. B walks into Addamasartus (door:enter) while A stays in Seyda Neen: no plate
//      of B's on A's screen for 6 s, and A stops puppeting B.
//   4. TWO INTERIORS. A walks into Arrille's Tradehouse while B is still in the cave: none for 6 s
//      (interior coordinates are local: the cave's would land anywhere in the shop).
//   5. THE SAME INTERIOR. B walks into the Tradehouse too and A, facing B, draws its plate.
//   6. B walks back out; A, still in the shop, draws none for 6 s.
//   7. TRAVEL. A walks out too; B travels far (snapto: to Bensiberib Camp, 13,3): none for 6 s,
//      and A stops puppeting B.
//   8. LOGOUT. A back at step 1's spot, B comes back beside A (A draws the plate again), then B's tab closes: once A's
//      roster drops B, no plate of B's for 6 s.
// Each "none" is sampled every 250 ms over the window, after the plates mirror's own 1 s cadence
// has passed the transition; a failure names the texts, both cells, A's puppets and both poses
// (the camera's mode and yaw included).
// THE CAMERA (release 2 proof, fb7ea79e): A's camera is first person with the idle vanity orbit
// OFF (_fixedpose.mjs setupCamera). A bot sends no input, so after fVanityDelay (30 s) the
// engine's camera.lua put A's camera in Vanity and orbited it round the body: step 8 then read
// camera yaw -2.48 with the body facing B at +1.57 (B behind the CAMERA: no plate, correctly), and
// in step 2 the orbiting camera could face B while the body faced away -- a plate over B on
// screen, correct, read as a failure. Step 2 now also checks that the camera itself looks away
// from B before it samples, so the verdict is about the plates, not about where the bot looked.
// RETAIL DATA + an engine baked with TEST_HOOKS=1 from a tree with OT3-1066's nameplates.lua and
// global.lua. WRITTEN WITHOUT A HARNESS RUN.
import assert from 'node:assert/strict';
import { CAVE, YURT, cellOf, enterDoor, poseOf } from './_journey.mjs';
import { setupCamera } from './_fixedpose.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const STEP = 30_000;
const LONG = 60_000;
const NONE_MS = 6_000;
const SETTLE_MS = 1_500; // the plates mirror (player.lua, once a second) has caught up
// Seyda Neen's Tradehouse (s434: read from Morrowind.esm).
const SHOP = { cell: "Seyda Neen, Arrille's Tradehouse", outsideCell: '-2,-9', outside: { x: -12415, y: -70046, z: 427 } };
const A_NAME = 's1066a';
const B_NAME = 's1066b';

/** Expression: A draws a plate whose first line starts with `name` (nameplates.lua nameLine). */
const plateExpr = (name) => `(JSON.parse(window.omw.state.platesTexts||'[]')).some(function(t){ return String(t).toLowerCase().indexOf(${JSON.stringify(name)}) === 0; })`;
const puppetsExpr = (id) => `JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(id))}] !== undefined`;
const face = (c, p) => c.cmd(`face:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + 100)}`);

async function what(a, b, idB) {
  const texts = String(await a.eval("window.omw.state.platesTexts||'[]'"));
  const cellB = b ? await cellOf(b).catch(() => '?') : '(closed)';
  const pa = await poseOf(a).catch(() => null);
  const pb = b ? await poseOf(b).catch(() => null) : null;
  return `A plates=${texts}, A cell "${await cellOf(a)}", B cell "${cellB}", A puppets B: ${await a.eval(puppetsExpr(idB))}`
    + `, A pose ${JSON.stringify(pa)}, B pose ${JSON.stringify(pb)}`;
}

/** A draws no plate of B's for `ms`, sampled every 250 ms. */
async function noPlate(ctx, a, b, idB, why, ms = NONE_MS) {
  await ctx.sleep(SETTLE_MS);
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await a.eval(plateExpr(B_NAME)) === true) {
      throw new Error(`${why}: A draws a plate of B's where B is not (OT3-1066). ${await what(a, b, idB)}`);
    }
    await ctx.sleep(250);
  }
  ctx.log(`ok: ${why}: no plate of B's on A's screen for ${ms / 1000} s`);
}

/** A faces B and draws B's plate (the control: plates work here). */
async function sees(ctx, a, b, idB, why) {
  await a.waitFor(puppetsExpr(idB), LONG, `${why}: A puppets B`);
  await face(a, await poseOf(b));
  await a.waitFor(plateExpr(B_NAME), STEP, `${why}: A draws B's plate`)
    .catch(async (e) => { throw new Error(`${e.message}\n${await what(a, b, idB)}`); });
  ctx.log(`ok: ${why}: A draws B's plate`);
}

export default async function run(ctx) {
  const [a, b] = await Promise.all([ctx.launchClient(A_NAME, '', BOOT), ctx.launchClient(B_NAME, '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('window.omw.state.state === "Joined"', 300_000, `${c.name} joined`);
  const idB = String(await b.eval('window.omw.state.playerId'));
  await a.waitFor(puppetsExpr(idB), STEP, 'A puppets B');
  await a.cmd('plates:on');
  // First person, the vanity orbit off: A's camera looks where A's body faces (see the header).
  ctx.log(`A's camera: ${await setupCamera(ctx, a, 'fargoth')}, vanity off`);

  // 1. The control, outdoors.
  const pa = await poseOf(a);
  await b.cmd(`snapto:${Math.round(pa.x + 300)},${Math.round(pa.y)},${Math.round(pa.z + 8)}`);
  await ctx.sleep(4_000);
  await sees(ctx, a, b, idB, '1. B 300 u east of A');

  // 2. Behind the camera.
  const pa2 = await poseOf(a);
  await face(a, { x: pa2.x - 300, y: pa2.y, z: pa2.z });
  await ctx.sleep(1_000);
  assert.equal(await a.eval(puppetsExpr(idB)), true, '2. B must still be puppeted on A\'s screen (the plate is culled, not the body)');
  // The CAMERA looks away from B (not only the body): its yaw (objects' convention: 0 = +y,
  // +pi/2 = +x) against the direction to B. Otherwise B is on screen and a plate is right.
  await a.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||'null');return !!(p&&p.cam&&p.cam.mode==='FirstPerson'&&Math.sin(p.cam.yaw)<-0.9);})()`,
    10_000, '2. A\'s camera is first person and looks west, away from B')
    .catch(async (e) => { throw new Error(`${e.message}\n${await what(a, b, idB)}`); });
  {
    const pc = await poseOf(a); const pb = await poseOf(b);
    const dot = Math.sin(pc.cam.yaw) * (pb.x - pc.x) + Math.cos(pc.cam.yaw) * (pb.y - pc.y);
    assert.ok(dot < -100, `2. B is not behind A's camera (depth ${dot.toFixed(0)} u along the camera's yaw ${pc.cam.yaw.toFixed(2)})`);
    ctx.log(`2. A's camera yaw ${pc.cam.yaw.toFixed(2)} (${pc.cam.mode}): B is ${(-dot).toFixed(0)} u behind it`);
  }
  await noPlate(ctx, a, b, idB, '2. B behind the camera', 5_000);
  await sees(ctx, a, b, idB, '2. A turns back to B');

  // 3. B in another cell (the cave), A outside.
  await enterDoor(ctx, b, CAVE);
  await noPlate(ctx, a, b, idB, '3. B in Addamasartus, A outdoors');
  await a.waitFor(`!(${puppetsExpr(idB)})`, STEP, '3. A stops puppeting B (B is in a cell A cannot see)');

  // 4. Two interiors.
  await enterDoor(ctx, a, SHOP);
  await noPlate(ctx, a, b, idB, '4. A in the Tradehouse, B in the cave');

  // 5. The same interior.
  await enterDoor(ctx, b, SHOP);
  await sees(ctx, a, b, idB, '5. both in the Tradehouse');

  // 6. B out, A in.
  await b.eval('window.omw.state.doorEnter = ""; 1');
  await b.cmd('door:enter');
  await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(SHOP.outsideCell)}`, LONG, '6. B walked out of the Tradehouse');
  await noPlate(ctx, a, b, idB, '6. B outdoors, A in the Tradehouse');

  // 7. A out, B travels far.
  await a.eval('window.omw.state.doorEnter = ""; 1');
  await a.cmd('door:enter');
  await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(SHOP.outsideCell)}`, LONG, '7. A walked out of the Tradehouse');
  await b.cmd(`snapto:${YURT.outside.x},${YURT.outside.y},${YURT.outside.z}`);
  await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(YURT.outsideCell)}`, LONG, `7. B arrived in ${YURT.outsideCell}`);
  await noPlate(ctx, a, b, idB, `7. B travelled to ${YURT.outsideCell}, A in Seyda Neen`);
  await a.waitFor(`!(${puppetsExpr(idB)})`, STEP, '7. A stops puppeting B (far away)');

  // 8. Back beside A, then the tab closes. A goes back to step 1's spot first: by the Tradehouse
  // door, B snapped 300 u east landed 138 u below A, and with A's first-person camera facing it
  // (yaw 1.57, pitch 0.43) no plate came in 30 s: the occlusion ray (terrain and statics hide a
  // head) is the one cull left on that path. Step 1's spot is where B 300 u east is in sight.
  await a.cmd(`snapto:${Math.round(pa.x)},${Math.round(pa.y)},${Math.round(pa.z + 8)}`);
  await a.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||'null');return !!p && Math.hypot(p.x-(${pa.x}),p.y-(${pa.y})) < 64;})()`,
    STEP, '8. A is back at the step 1 spot');
  await ctx.sleep(2_000);
  const pa3 = await poseOf(a);
  await b.cmd(`snapto:${Math.round(pa3.x + 300)},${Math.round(pa3.y)},${Math.round(pa3.z + 8)}`);
  await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(await cellOf(a))}`, LONG, '8. B is back in A\'s cell');
  await ctx.sleep(4_000);
  await sees(ctx, a, b, idB, '8. B back beside A');
  b.close();
  const rowB = `(JSON.parse(window.omw.state.players || '[]').find(function (p) { return String(p.id) === ${JSON.stringify(idB)}; }) || {})`;
  await a.waitFor(`${rowB}.id === undefined`, 120_000, '8. A\'s roster drops B after the tab closed');
  await noPlate(ctx, a, null, idB, '8. B logged out');
  assert.equal(await a.eval(puppetsExpr(idB)), false, '8. A still puppets B after B left the world');

  ctx.log('PASS: a plate only over a player who is there: never behind the camera, in another cell or interior, after a travel or a logout');
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2490: DO I STILL LOOK STRAIGHT AHEAD AFTER A DOOR WHEN MY HAND WAS ON THE MOUSE? (OT3-3823, finding 2900.)
//   290001. One player on a dense screen (two canvas pixels for one of the page), the pointer held by the game, looks level and goes in and out of the Council Club of Balmora six times, the mouse moving from
//           side to side all the time and never up or down. WANTED: the view is as level after each door as before it.
// RED (update 1 of 25 December): while the loading screen stands the pointer is free, and the first place of the free cursor is taken for a movement: down and to the right.
// NOT JUDGED: no movement of the mouse came while the pointer was free (nothing could go wrong then), the screen did not become dense, the pointer was never held.
// The mouse is real input (Input.dispatchMouseEvent); the way through the door is the door:enter hook. RETAIL DATA + managed peer + TEST_HOOKS. About 5 minutes, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { poseOf } from './_journey.mjs';
import { throughDoor } from './_dayone.mjs';
import { focus } from './_realfight.mjs';
import { seam } from './_trib.mjs';
import { Unjudged, players, runParts } from './_parts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const windowSize = '1280,720';
export const CLAIMS = { 290001: 'after a door I look as level as before it, the mouse moving all the while' };
export const NEEDS = {}, ORDER = [290001], EXTRA = [];
export const LIMIT_MS = { 290001: 13 * 60_000 };
export const timeoutMs = 16 * 60_000;

export const INSIDE = 'Balmora, Council Club', DENSE = 2, DOORS = 6;
/** Radians: the fault turns the view by a radian and more, a level view that settles by a hundredth. */
export const LEVEL = 0.1;
/** Side to side about the middle of the page: the x of step `i`. */
export const sweep = (i, wide = 1280, reach = 160) => Math.round(wide / 2 + reach * Math.sin(i / 4));

const WATCH = `(function () { if (window.__s2490 === undefined) { window.__s2490 = 0;
  document.addEventListener('mousemove', function () { if (!document.pointerLockElement) window.__s2490++; }, true); } return 1; })()`;

async function doors(ctx, P) {
  const { cs: [a] } = await P.setup('one player in the club', () => players(ctx, P, 's2490', INSIDE, 1));
  await P.setup('a dense screen, the pointer held', async () => {
    await a.cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: DENSE, mobile: false, screenWidth: 1280, screenHeight: 720 });
    await ctx.sleep(8_000);
    const ratio = Number(await a.eval("(function(){var c=document.getElementById('canvas');return c.width/c.getBoundingClientRect().width;})()"));
    ctx.log(`   ${ratio.toFixed(2)} canvas pixels for one of the page`);
    if (!(ratio > 1.3)) throw new Unjudged(`the canvas has ${ratio.toFixed(2)} pixels for one of the page`);
    await focus(a);
    if (!a.lockHeld) throw new Unjudged('the game does not hold the pointer');
    await a.eval(WATCH);
  });
  let on = true, i = 0;
  const hand = (async () => { while (on) { await a.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sweep(i++), y: 360, buttons: 0 }).catch(() => {}); await ctx.sleep(40); } })();
  P.stops.push(async () => { on = false; await hand; });
  seam(ctx, a, `${DOORS} times through the door by door:enter`);
  let told = 0;
  for (let n = 1; n <= DOORS; n++) {
    const before = await P.setup(`a level look before door ${n}`, async () => {
      await a.waitFor('!!document.pointerLockElement', 20_000, 'the pointer is held again').catch(async () => { await focus(a); });
      const p = await poseOf(a);
      await a.cmd(`face:${Math.round(p.x)},${Math.round(p.y + 500)},${Math.round(p.z + 100)}`); // the hook looks from 100 above the feet
      await ctx.sleep(1_500);
      const q = await poseOf(a);
      if (!(Math.abs(q.pitch) < LEVEL)) throw new Unjudged(`the look is not level: ${q.pitch}`);
      return q;
    });
    const free0 = Number(await a.eval('window.__s2490'));
    const where = await P.setup(`door ${n}`, () => throughDoor(ctx, a, /balmora|-3,-2|-3,-3|-4,-2/i, 'the other side'));
    await ctx.sleep(3_000);
    const after = await poseOf(a), free = Number(await a.eval('window.__s2490')) - free0;
    ctx.log(`   door ${n} into "${where}": pitch ${before.pitch.toFixed(3)} -> ${after.pitch.toFixed(3)}, ${free} movements while the pointer was free`);
    if (free > 0) told++;
    assert.ok(Math.abs(after.pitch - before.pitch) < LEVEL, `after door ${n} the view is turned by ${(after.pitch - before.pitch).toFixed(2)} (more than 0 is down); the mouse never moved up or down`);
  }
  if (!told) throw new Unjudged(`no movement of the mouse met a free pointer at any of ${DOORS} doors`);
  ctx.log(`   ${told} of ${DOORS} doors had the mouse moving while the pointer was free, and the view stayed level`);
}
export const PARTS = { 290001: doors };
export const LOOKS = { 290001: [[], [], /cell|teleport/i] };

export default (ctx) => runParts(ctx, INSIDE, { id: 's2490', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2490_ONLY);

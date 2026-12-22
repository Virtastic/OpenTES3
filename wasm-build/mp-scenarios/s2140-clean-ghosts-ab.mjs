// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2140 (OT3-2475): A GHOST BESIDE A REAL PERSON, BEFORE AND AFTER, for the maintainer's eye. A MEASUREMENT: it SKIPS
// unless MEASURE_ON=1. The plan is wasm-build/ghost-looks.mjs (VIEWS), pinned by server/test/cleanghosts.test.ts.
//
// One retail client, one boot. In each view (noon, fog, 23:00, a room) the test hook ghosttest: stands three of one person
// before the camera, real, ghost and chameleoned; at night a ghost of the game too. Then the same picture twice, with the
// old look and the new (ghosttest:look:). A view with twenty ghosts gives the cost: frame p50 with the old and the new look.
//
// FAILS: somebody who does not stand there, a missed hour, sky, door or pose, a frame that is no scene, a WebGPU error or
// a shader the bake lacks, and a look that changes no more than breathing people do. How good it looks is for the eye;
// open `room` first: nothing checks for a wall or a counter in the way there.
//
//   MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_RENDERER=both SCENARIOS=s2140 ENGINE_TAG=... PEER_TAG=... bash ci/jenkins/run-harness.sh
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine and the WGSL bake of this branch. WRITTEN, NOT RUN (2026-12-22).
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BOOT, RETAIL } from './_phase.mjs';
import { measuring } from './_measure.mjs';
import { enterDoor } from './_journey.mjs';
import { comparePngs, errMsg } from './_abrun.mjs';
import { forceWeather, pinHour, poseNow, reachPose, setupCamera } from './_fixedpose.mjs';
import { awaitSky, openPass } from './_webgpuab.mjs';
import { wgslMisses } from './_wgproof.mjs';
import { SERVER_RULES } from '../look-ab.mjs';
import { CLEAR } from '../drawup.mjs';
import { HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';
import { VIEWS, placeCommand, standing } from '../ghost-looks.mjs';

export const windowSize = '1920,1080';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const serverRules = SERVER_RULES; // frozen clock, personal rest sky

const REGION = 'Bitter Coast Region', FOGGY = 2;
const DUMP = 'String(window.omw.state.ghostDump||"")';

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const pass = openPass(ctx, { dir: 's2140', title: 's2140 clean ghosts: WebGL2 beside WebGPU', ticket: 'OT3-2475', sampleS: 5,
    intro: 'Left to right: the real person, the ghost, the chameleoned one. -before is the old look, -after the new.' });
  const { failures, out, renderer: R } = pass;
  const fail = (m) => { failures.push(m); ctx.log(`  FAIL ${m}`); };
  const c = await ctx.launchClient('ghosts', '&tier=high&wind=0', { ...BOOT, chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  try {
    pass.client(c);
    await c.dismissTour().catch(() => {});
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
    await c.eval(HIDE_PAGE_NOTES).catch(() => {});
    await setupCamera(ctx, c);
    let hour = null, weather = null;
    for (const v of VIEWS) {
      try {
        let at = v.pose;
        if (v.interior) {
          await enterDoor(ctx, c, v.interior);
          await ctx.sleep(3000);
          const p = await poseNow(c);
          at = { x: p.x, y: p.y, z: p.z, yaw: v.yaw, pitch: v.pitch };
          await reachPose(ctx, c, at, { snap: false });
        } else {
          await reachPose(ctx, c, at, { snap: true });
          if (v.hour !== hour) {
            const h = await pinHour(ctx, c, v.hour);
            if (h.problem) fail(`${v.name}: ${h.problem}`);
            hour = v.hour; weather = null; // a rest rolls the sky anew
          }
          if (v.weather !== weather) {
            const want = v.weather === 'foggy' ? FOGGY : CLEAR;
            if (!(await forceWeather(ctx, c, [REGION], want)).includes(REGION)) fail(`${v.name}: ${v.weather} not filed`);
            const sky = await awaitSky(ctx, c, want, { timeoutS: 180 });
            if (sky.mirror && !sky.arrived) fail(`${v.name}: the sky is not ${v.weather} after ${sky.waitedS} s: ${sky.reason}`);
            weather = v.weather;
          }
        }
        for (const who of v.people) await c.cmd(placeCommand(who, at));
        const all = await c.waitFor(`(${standing})(${DUMP}) >= ${v.people.length}`, 40_000, `${v.name}: everybody stands there`).then(() => true, () => false);
        if (!all) fail(`${v.name}: ${standing(await c.eval(DUMP))} of ${v.people.length} people stand there (${await c.eval(DUMP)})`);
        await c.cmd('ghosttest:look:0');
        await ctx.sleep(4000); // they drop to the ground: standing() only says that they have faded in
        const still = join(out, `${R}-${v.name}-still.png`); // the old look once more: what moves by itself
        await c.screenshot(still);
        const shots = {};
        for (const [side, look] of [['before', 0], ['after', 1]]) {
          await c.cmd(`ghosttest:look:${look}`);
          await ctx.sleep(1500);
          shots[side] = (await pass.shot(c, `${v.name}-${side}`, { what: `${side}: ${v.what}`, night: v.hour === 23, dim: !!v.dark })).shot;
        }
        const cmp = comparePngs(join(out, shots.before.file), join(out, shots.after.file), join(out, `diff-${R}-${v.name}.png`));
        const own = comparePngs(still, join(out, shots.before.file));
        if (cmp.error || own.error) fail(`${v.name}: not compared: ${cmp.error ?? own.error}`);
        const note = cmp.error ?? `${(cmp.diffShare * 100).toFixed(2)}% of the picture changed (${((own.diffShare ?? 0) * 100).toFixed(2)}% by itself); frame p50 ${shots.before.frame.p50} -> ${shots.after.frame.p50} ms`;
        pass.note(`${v.name}-after`, note);
        ctx.log(`GHOSTS ${v.name} [${R}]: ${v.people.filter((p) => p.kind === 'ghost').length} ghost(s), ${note}`);
        if (!cmp.error && !own.error && !(cmp.diffShare > 0.001 + 1.5 * own.diffShare)) fail(`${v.name}: the new look changes no more than what moves by itself`);
      } catch (e) { fail(`${v.name}: ${errMsg(e)}`); }
      await c.cmd('ghosttest:clear').catch(() => {});
      await c.waitFor(`${DUMP} === ""`, 20_000, 'they are gone').catch(() => fail(`${v.name}: they are not gone (${v.people.length})`));
    }
    await pass.endClient(c);
    for (const l of [...new Set(wgslMisses(c).map((x) => x.trim()))].slice(0, 5)) fail(`a shader the bake lacks: ${l.slice(0, 200)}`);
  } finally { await c.close?.(); }
  pass.finish();
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  assert.equal(failures.length, 0, failures.slice(0, 20).join('; '));
}

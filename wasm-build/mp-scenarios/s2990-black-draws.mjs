// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2990: ARE WHOLE THINGS DRAWN BLACK AFTER THE PLAYER CAME INTO A NEW CELL? (WebGL2; 26 December 2026: 2 of 5 walks of s992 on
// 3ba10a05d, once past the region line at Seyda Neen, once outside Caius Cosades' door.) s992 comes past each place once in seven
// minutes; this one goes round between them, and turns to all four sides at each, until the time is up:
//
//   over the line -2,-8 -> -2,-7 on foot, a look; to the Balmora port, a look; into the house and out by its door, a look; and back.
//
// Every S2990_ROUNDS rounds (3) a new browser starts.
// A picture with black land (image-diff.mjs blackLand) is looked into on the spot, draw by draw (wasm-build/black-probe.mjs); the log
// says which input makes the draw black (CURED BY ...). It ends early after S2990_FINDS finds (3). It fails when anything was black.
//
// The black is rare (1 look in 309), its cause is not (black-probe.mjs watchInputs): a particle system drawn before its first
// particle leaves its normal switched on, from memory. Black needs three things more in the same frame: no buffer bound just then, no
// other particle system after it, and things seen before drawn next, ahead of any moving figure. So the cause is counted too, in
// every round, and it fails when a system left its normal on: one round answers (S2990_MIN=4).
//
// A MEASUREMENT: it SKIPS unless MEASURE_ON=1. S2990_MIN: minutes of going round (25). S2990_QUERY: page switches, e.g. 'gennormals=0'.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, RETAIL } from './_phase.mjs';
import { cellOf, poseOf, snapTo, throughDoor } from './_dayone.mjs';
import { enterDoor } from './_journey.mjs';
import { pinHour, pinViewDistance, poseNow, reachPose, setupCamera } from './_fixedpose.mjs';
import { lookIntoBlack, watched, withProbe } from './_blackprobe.mjs';
import { measuring } from './_measure.mjs';
import { SERVER_RULES, faceCommand } from '../look-ab.mjs';
import { blackLand, decodePng } from '../image-diff.mjs';
import { webgpuMode } from '../gpu-modes.mjs';
import { NIGHT_HOUR, PLACES, SPOTS, viewNamed } from '../webgpu-walk.mjs';

const OUT = join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), 'wasm-build', 'harness-out', 'black-draws');
const num = (k, d) => (Number(process.env[k]) > 0 ? Number(process.env[k]) : d);
const MINUTES = num('S2990_MIN', 25), ROUNDS = num('S2990_ROUNDS', 3), FINDS = num('S2990_FINDS', 3);
const RAW_Q = (process.env.S2990_QUERY ?? '').trim().replace(/^[?&]+/, '');
const QUERY = RAW_Q ? `&${RAW_Q}` : '';
const SETTLE_MS = 2500;

export const windowSize = '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = (MINUTES + 15) * 60_000;
export const serverRules = SERVER_RULES;

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (webgpuMode(process.env.SMOKE_GL)) { ctx.log('SKIP: the probe looks into WebGL2 (HARNESS_RENDERER=webgl2)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const until = Date.now() + MINUTES * 60_000, finds = [];
  const sum = { fromMemory: 0, left: 0, leftBare: 0, tied: 0 };
  let looks = 0, rounds = 0, browsers = 0, c = null;
  const count = async () => { const w = await watched(c); assert.ok(w, 'the page has no watch on its vertex inputs'); for (const k of Object.keys(sum)) sum[k] += w[k]; };

  const look = async (what, view) => {
    for (let k = 0; k < 4; k++) {
      const yaw = view.shooter.yaw + k * 90;
      if (k === 0) await reachPose(ctx, c, view.shooter);
      else await c.cmd(faceCommand(await poseNow(c), yaw, view.shooter.pitch));
      await ctx.sleep(k === 0 ? SETTLE_MS : 700);
      const name = `r${rounds}-${what}-${k * 90}`, png = join(OUT, 'last.png');
      await c.screenshot(png);
      const image = readFileSync(png), black = blackLand(decodePng(image));
      looks++;
      if (!black.black) continue;
      ctx.log(`BLACK in ${name}, browser ${browsers}, cell ${await cellOf(c)}: ${(black.share * 100).toFixed(1)}% of the frame, look ${looks}`);
      await c.screenshot(join(OUT, `${name}.png`));
      finds.push({ name, share: black.share, probe: await lookIntoBlack(ctx, c, name, join(OUT, `${name}.json`), image) });
      return; // the other sides of this place would show the same draws
    }
  };

  const F = PLACES.foot;
  while (Date.now() < until && finds.length < FINDS) {
    if (rounds % ROUNDS === 0) {
      if (c) { await count(); c.close(); await ctx.sleep(3000); }
      c = await ctx.launchClient(`black-${++browsers}`, QUERY, withProbe({ ...BOOT, chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] }));
      await c.dismissTour().catch(() => {});
      const h = await pinHour(ctx, c, NIGHT_HOUR); // both finds were at 23 h
      if (h.problem) ctx.log(`  ${c.name}: ${h.problem}`);
      await setupCamera(ctx, c);
      const pin = await pinViewDistance(ctx, c, { to: 'max' }); // as in s992
      if (!pin.ok) ctx.log(`  ${c.name}: ${pin.problem}`);
    }
    rounds++;
    await snapTo(ctx, c, F.start, { cell: F.startCell, within: 400, what: 'the Bitter Coast side of the line' });
    await ctx.sleep(1500);
    const p = await poseOf(c);
    await c.cmd(`face:${F.north.x},${F.north.y},${Math.round(p.z + 100)}`);
    for (let i = 0; i < 4 && (await cellOf(c)) !== F.toCell; i++) { await c.cmd('walk:0,1,3000:run'); await ctx.sleep(3300); }
    await look('region', viewNamed('region-south'));
    if (finds.length >= FINDS) break;
    await snapTo(ctx, c, SPOTS.port, { cell: PLACES.strider.toCell, within: 400, what: 'the Balmora port' });
    await look('port', viewNamed('balmora-port'));
    if (finds.length >= FINDS) break;
    await enterDoor(ctx, c, PLACES.house);
    await ctx.sleep(1500);
    await throughDoor(ctx, c, /^-?\d+,-?\d+$/, 'Balmora outside the door');
    await look('street', viewNamed('balmora-street'));
    ctx.log(`round ${rounds}, browser ${browsers}: ${looks} looks, ${finds.length} black; this page: ${JSON.stringify(await watched(c))}`);
  }
  await count();
  ctx.log(`RESULT: ${looks} looks in ${rounds} rounds with ${browsers} browsers${QUERY ? ` (${QUERY})` : ''}: ${finds.length} black${finds.length ? ` (${finds.map((f) => `${f.name} ${(f.share * 100).toFixed(1)}%`).join(', ')}) -> ${OUT}` : ''}`);
  ctx.log(`RESULT: vertex inputs from memory: ${sum.fromMemory}; left on for the next thing drawn: ${sum.left}, of them with no buffer bound ${sum.leftBare}; things tied to the buffer of one byte: ${sum.tied}`);
  assert.equal(finds.length, 0, `black land in ${finds.map((f) => f.name).join(', ')}`);
  assert.equal(sum.left, 0, `${sum.left} particle systems left their normal switched on, from memory (OT3-1526)`);
  assert.equal(sum.tied, 0, `${sum.tied} things are tied to the buffer of one byte: something else leaves an input from memory on (OT3-1526)`);
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2043: THE GHOSTGATE'S GATE RISES FOR EVERYBODY (OT3-1063 finding 526).
//
// The two portcullises are raised by a switch whose script keeps "it is moving" in a global of its own; for that the
// scanner had the presser's client alone run it. Now the sim peer does. A and B stand at the south switch
// (ex_gg_gateswitch_01, Morrowind.esm 2,4 at 20736,38817,1326). A presses it: the gate (ex_gg_portcullis_01 at
// 20736,39380,1408) must be about 210 units up on both screens, and down again 21 s after the press.
// RETAIL DATA + the managed peer + the scanner's tables. NOT RUN YET.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, scriptClassesEnv, waitClasses } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;

const CELL = '2,4', GATE = 'ex_gg_portcullis_01', SWITCH = 'ex_gg_gateswitch_01', AT = '20736,38900,1340';

async function gateZ(c) {
  await c.eval("window.omw.state.objPose = null; 'cleared'");
  await c.cmd(`objpose:${GATE}`);
  await c.waitFor('typeof window.omw.state.objPose === "string"', 10_000, `${c.name}: objpose answered`);
  const p = String(await c.eval('window.omw.state.objPose')).split('|');
  assert.equal(p.length, 7, `${c.name}: no ${GATE} near the player (${p})`);
  return Number(p[6]);
}

async function both(ctx, a, b, ok, ms) {
  let z;
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(500)) {
    z = [await gateZ(a), await gateZ(b)];
    if (z.every(ok)) break;
  }
  return z;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('gg-a', '', { ...BOOT, startCell: CELL });
  const b = await ctx.launchClient('gg-b', '', { ...BOOT, startCell: CELL });
  for (const c of [a, b]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 300_000, `${c.name}: ${CELL} has a holder (the managed peer)`);
    await c.cmd(`snapto:${AT}`);
  }
  await ctx.sleep(3_000);
  const shut = [await gateZ(a), await gateZ(b)];
  assert.ok(Math.abs(shut[0] - shut[1]) < 5, `the two screens disagree about the shut gate: ${shut}`);
  await a.cmd(`activate:${SWITCH}`);
  const up = await both(ctx, a, b, (z) => z > shut[0] + 180, 15_000);
  ctx.log(`shut at ${shut}, up at ${up}`);
  assert.ok(up[0] > shut[0] + 180, `the gate never rose for A, who pressed the switch: ${up[0]} from ${shut[0]}`);
  assert.ok(up[1] > shut[1] + 180, `the gate never rose for B, who stands beside A: ${up[1]} from ${shut[1]}`);
  const down = await both(ctx, a, b, (z) => Math.abs(z - shut[0]) < 5, 40_000);
  assert.ok(down.every((z) => Math.abs(z - shut[0]) < 5), `the gate did not come down again on both screens: ${down} (shut ${shut[0]})`);
  ctx.log('ok: the Ghostgate rose and fell on both screens');
}

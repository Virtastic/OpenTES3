// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2106: THE SLAB AT SHISHI STAYS DOWN FOR THE NEXT PARTY (OT3-2468, OT3-1063 finding 817). Script classes on.
// Shishi_door runs on the sim peer: the skull lowers in_velothi_platform_Shishi once (Z -50 a second for 5 s) and
// remembers it. The server forgot the slab's place when the room had stood empty.
//   1. A, alone in Shishi, activates the skull: the slab goes down on A's screen.
//   2. A leaves the game; the room stands empty for EMPTY_MS, long enough for the sim peer to let go of it.
//   3. B, a stranger, comes into Shishi for the first time: the slab is down on B's screen too, within SLOP of where A
//      left it (FAIL before 817: it stood at its content place, and the skull did nothing).
// WHAT ONLY A REAL RUN CAN CONFIRM: that the room is let go of within EMPTY_MS. If the sim peer held it all along, step 3
// passes without the fix. RETAIL DATA + managed peer + TEST_HOOKS. Played 28 December 2026: PASS, the room let go of 2 s after A left and taken again for B.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, scriptClassesEnv, waitClasses } from './_phase.mjs';
import { PLATFORM, SKULL, lowered, poseZ, toSkull } from './s1595-shishi-platform-lowers-after-relog.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const EMPTY_MS = 60_000;
export const SLOP = 5;
const boot = { ...BOOT, startCell: 'Shishi' };

async function zOf(c) {
  await c.eval("window.omw.state.objPose = null; 'cleared'");
  await c.cmd(`objpose:${PLATFORM}`);
  await c.waitFor('typeof window.omw.state.objPose === "string"', 10_000, `${c.name}: objpose answered`);
  return poseZ(await c.eval('window.omw.state.objPose'));
}
async function enter(ctx, name) {
  const c = await ctx.launchClient(name, '', boot);
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${name}: the character is settled`);
  assert.match(String(await c.eval('window.omw.state.cell||""')), /^shishi$/i, `${name} is not in Shishi`);
  ctx.log(`${name}: ${await waitClasses(c)}`);
  await ctx.sleep(3_000);
  return c;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await enter(ctx, 'first');
  const up = await zOf(a);
  const stop = await toSkull(ctx, a);
  await a.cmd(`activate:${SKULL}`);
  await ctx.sleep(10_000); // 5 s of sinking, then the settled pose
  const down = await zOf(a);
  await stop();
  assert.equal(lowered(up, down), null, `the first player: ${lowered(up, down) ?? ''}`);
  ctx.log(`ok: the slab went down for the first player (${up} -> ${down})`);
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  a.close();
  await ctx.sleep(EMPTY_MS);

  const b = await enter(ctx, 'next');
  const found = await zOf(b);
  assert.ok(found !== null && Math.abs(found - down) <= SLOP, `the slab is not where the first player left it: ${found}, left at ${down}`);
  assert.equal(b.luaErrors().length, 0, 'Lua errors:\n' + b.luaErrors().join('\n'));
  ctx.log(`PASS: the slab at Shishi is down for the next player (${found})`);
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2499: ONE'S OWN ENCHANTED ARMOUR GLOWS ON ONE'S OWN SCREEN TOO (seen in s2021, 28 December 2026: the friend saw the glow on the wearer's chest
// and back, the wearer saw none on either renderer).
// Two players, the game's own enchanted cuirasses, no made-up record. THREE PICTURES, for somebody to look at; nothing here is judged by itself:
//   own-put-on-outside.png   A put it on while seen from outside
//                            (S2499_FIRST=1: put on in first person, then seen from outside, as s2021 has it)
//   friend-on-own-screen.png B wears one, on A's screen: the same engine, another body
//   a-on-friends-screen.png  A on B's screen
// RETAIL DATA + TEST_HOOKS.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { STEP } from './_journey.mjs';
import { BOOT, RETAIL, ROOT } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;

const OUT = join(ROOT, 'wasm-build', 'harness-out', 's2499');
const ITEM = process.env.S2499_ITEM || 'daedric_cuirass_htab'; // the ebony plate mail has a shine of its own, and no glow can be told on it
const A_AT = { x: -120, y: 0, z: -249 }, B_AT = { x: -256, y: 0, z: -248 }; // as in s2021

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const boot = { ...BOOT, startCell: 'Balmora, Guild of Mages' };
  const a = await ctx.launchClient('gl-a', process.env.S2499_URL || '', boot), b = await ctx.launchClient('gl-b', '', boot);
  const picture = async (c, name) => { await c.screenshot(join(OUT, `${name}.png`)); ctx.log(`picture: ${name}`); };
  const wear = async (c) => {
    await c.cmd(`give:${ITEM}`);
    await ctx.sleep(3_000);
    await c.cmd(`use:${ITEM}`);
    await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(ITEM)}) >= 0`, STEP, `${c.name} wears ${ITEM}`);
  };
  for (const [c, at] of [[a, A_AT], [b, B_AT]]) await c.cmd(`snapto:${at.x},${at.y},${at.z + 8}`);
  await ctx.sleep(3_000);
  await a.cmd(`face:${B_AT.x},${B_AT.y},${B_AT.z + 100}`);
  await b.cmd(`face:${A_AT.x},${A_AT.y},${A_AT.z + 85}`);
  for (const c of [a, b]) await c.dismissTour(3_000).catch(() => {});

  // S2499_FIRST=1: put on while looking through one's own eyes, then seen from outside (the body is built anew). Without it: put on outside.
  const first = process.env.S2499_FIRST === '1';
  if (first) { await wear(a); await ctx.sleep(4_000); }
  await a.cmd('cam:3p');
  await ctx.sleep(3_000);
  if (!first) await wear(a);
  await a.cmd('cam:round:180:95');
  await ctx.sleep(6_000);
  await picture(a, 'own-put-on-outside');
  if (first) { // off and on again while seen from outside: does the glow come back?
    await a.cmd('unequip:1');
    await ctx.sleep(3_000);
    await a.cmd(`use:${ITEM}`);
    await ctx.sleep(5_000);
    await picture(a, 'own-off-and-on-again');
  }
  await a.cmd('cam:round:0:95');
  await wear(b);
  await ctx.sleep(6_000);
  await picture(a, 'friend-on-own-screen');
  await picture(b, 'a-on-friends-screen');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: three pictures to look at');
}

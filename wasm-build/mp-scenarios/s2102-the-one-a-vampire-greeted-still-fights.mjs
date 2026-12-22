// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2102: AN NPC WHO SENT A VAMPIRE AWAY STILL FIGHTS EVERYBODY ELSE. Finding 983 (OT3-2155). "No! A vampire! Get away, you
// foul creature!" ends with ModFlee 100. The value went to the shared NPC, who then ran from any fight.
// What it proves: A, a vampire, greets Boldrisa Andrano alone in her house in Ald-ruhn and hears that line; then B, no
//   vampire, strikes her, and she hurts B within 90 s.
// SEAMS (logged): the clan by StartScript, the way by PositionCell, B's blows by hitn:.
// NOT PROVEN: that she still runs from A (worldstate.test.ts "finding 983" has it).
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1, a peer with OT3-2155. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, SEYDA, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { barsOf, toughen } from './_journey.mjs';
import { jump, pair, seam } from './_trib.mjs';
import { noLuaErrors, talkLines } from './_solstheim.mjs';
import { SHOP_CELL, turnInto } from './_vampclan.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

export const WHO = 'boldrisa andrano', HOME = "Ald-ruhn, Boldrisa Andrano's House", GREETING = '11657146863060720256';
export const AT = { a: { x: -36, y: -250, z: -113 }, b: { x: 60, y: -300, z: -113 } };

const health = async (c) => { const h = await barsOf(c); assert.ok(h, `${c.name} reports no health (selfStats)`); return h.c; };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const { a, b } = await pair(ctx, 'fled', SHOP_CELL.name);
  await turnInto('aundae')(ctx, a);
  await toughen(ctx, b, 3);
  for (const [c, at] of [[a, AT.a], [b, AT.b]]) await jump(ctx, c, 'arrille', HOME, at, 'the way to Ald-ruhn is not played');
  for (const c of [a, b]) await c.waitFor(standingExpr(WHO), 120_000, `${c.name} sees ${WHO}`);

  await talkLines(ctx, a, WHO, { greeting: GREETING });
  await ctx.sleep(5_000); // the line's ModFlee has reached the peer
  ctx.log('ok: she told the vampire to get away');

  const start = await health(b);
  seam(ctx, b, `${WHO} struck by hitn: blows of 2`);
  let low = start, n = 0;
  for (const end = Date.now() + 90_000; Date.now() < end && low >= start - 1; await ctx.sleep(3_000)) {
    if (n++ % 3 === 0) await b.cmd(`hitn:${WHO}:2`); // ten at most: she is to live through it
    low = Math.min(low, await health(b));
  }
  assert.ok(low < start - 1, `${WHO} never struck back at B in 90 s (health stayed at ${low} of ${start}): she runs, as from the vampire`);
  noLuaErrors(a, b);
  ctx.log(`PASS: she defended herself against the one who is no vampire (health ${start} -> ${low})`);
}

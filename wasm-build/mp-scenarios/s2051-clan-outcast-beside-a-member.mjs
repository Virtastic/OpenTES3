// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2051: THE CLAN ATTACKS ITS OUTCAST AND NOBODY ELSE. Finding 982 (OT3-2148). A vampire who kills the clan's cattle is to
// be "attacked on sight" (VA_VampHunter 110). The sim peer spared every avatar with the clan's Specials, the outcast too.
// What it proves: A and B, both Aundae, stand beside Tragrim in Ashmelech for 20 s unhurt; A's journal goes to 110 and he
//   attacks A within a minute; B, still a member and one step away, is not hurt.
// SEAMS (logged): the clan by StartScript Vampire_Aundae_PC, the way by PositionCell, 110 by the quest: hook (the cattle's
// own death line is s1751's).
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1, a peer with OT3-2148. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, SEYDA, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { barsOf } from './_journey.mjs';
import { jump, pair, stageByHook, stageNow } from './_trib.mjs';
import { SHOP_CELL, turnInto } from './_vampclan.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

export const QUEST = 'va_vamphunter', CAST_OUT = 110, WHO = 'tragrim', LAIR = 'Ashmelech';
export const AT = { a: { x: 1127, y: 5010, z: 3470 }, b: { x: 1210, y: 5104, z: 3470 } };

const health = async (c) => { const h = await barsOf(c); assert.ok(h, `${c.name} reports no health (selfStats)`); return h.c; };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const { a, b } = await pair(ctx, 'outcast', SHOP_CELL.name);
  for (const c of [a, b]) await turnInto('aundae')(ctx, c);
  await jump(ctx, a, 'arrille', LAIR, AT.a, 'the way to the lair is not played');
  await jump(ctx, b, 'arrille', LAIR, AT.b, 'the way to the lair is not played');
  for (const c of [a, b]) await c.waitFor(standingExpr(WHO), 120_000, `${c.name} sees ${WHO}`);

  const start = { a: await health(a), b: await health(b) };
  await ctx.sleep(20_000);
  for (const [k, c] of [['a', a], ['b', b]]) assert.ok((await health(c)) >= start[k] - 1, `${WHO} attacks ${c.name}, a member of the clan`);
  ctx.log('ok: the clan leaves both members alone');

  await stageByHook(ctx, a, QUEST, CAST_OUT, "the cattle's death is not played");
  let low = start.a;
  for (const end = Date.now() + 60_000; Date.now() < end && low >= start.a - 1; await ctx.sleep(500)) low = Math.min(low, await health(a));
  assert.ok(low < start.a - 1, `${WHO} never attacked the clan's outcast (health stayed at ${low} of ${start.a})`);
  assert.ok((await health(b)) >= start.b - 1, `B, a member, was hurt too (${start.b} -> ${await health(b)})`);
  assert.notEqual(await stageNow(b, QUEST), CAST_OUT, "A's disgrace reached B's journal");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the clan attacked its outcast and spared the member beside them');
}

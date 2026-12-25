// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2103: THE CLAN WAR'S TARGETS STAND AGAIN FOR THE NEXT VAMPIRE. Finding 985 (OT3-2196). Twelve rival vampires end each
// clan's line (VampKills). Whoever killed them first took them from everybody for 12 to 72 game hours.
// What it proves: A and B, two Aundae vampires on the last task (VA_VampHunter 90), are strangers. A kills a Quarra
//   vampire in the Hleran tomb (A counts 1, B 0). After 2 game hours B finds it standing while A, in the same room,
//   still has it dead; B kills it (B counts 1, A still 1).
// SEAMS (logged): the clan by StartScript, stage 90 by hook, the way by PositionCell, the kills by hitn:.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1, a server with OT3-2196. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, SEYDA, deadOrGoneExpr, killUntil, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { STEP, globalOf, hasExpr, toughen } from './_journey.mjs';
import { heldByPeer } from './_dayone.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { jump, pair, seam, stageByHook } from './_trib.mjs';
import { noLuaErrors } from './_solstheim.mjs';
import { SHOP_CELL, turnInto } from './_vampclan.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n[time]\nscale = 120\n'; // 2 game hours a minute
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

export const QUEST = 'va_vamphunter', STAGE = 90, COUNT = 'VampKills', RESET_HOURS = 2;
export const TOMB = 'Hleran Ancestral Tomb', WHO = 'quarra vampire 4', VIA = 'furn_velothi_altar_01', AT = { x: 1400, y: 832, z: -101 };

const gameAbs = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').abs);
const kills = async (c) => Number(await globalOf(c, COUNT) ?? 0);

async function slay(ctx, c) {
  await c.waitFor(standingExpr(WHO), 120_000, `${c.name} finds ${WHO} standing`);
  seam(ctx, c, `${WHO} killed by hitn: blows`);
  const k = await killUntil(ctx, c, WHO, { dmg: 400, every: 1_500, budgetMs: 120_000 });
  assert.ok(k.n >= 0, `${c.name} could not kill ${WHO} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await c.waitFor(hasExpr('globalVars', COUNT, 1), STEP, `${c.name}: the kill was not counted (${COUNT} ${await kills(c)})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const { a, b } = await pair(ctx, 'clanwar', SHOP_CELL.name);
  for (const c of [a, b]) {
    await turnInto('aundae')(ctx, c);
    await stageByHook(ctx, c, QUEST, STAGE, 'the clan\'s errands before the war are not played');
  }
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 4)]);
  const stops = [keepFull(ctx, a), keepFull(ctx, b)];
  try {
    // --- 1. A's kill.
    await jump(ctx, a, 'arrille', TOMB, AT, 'the way to the tomb is not played');
    await slay(ctx, a);
    const abs0 = await gameAbs(a);
    assert.ok(Number.isFinite(abs0), 'the game clock is not mirrored: the wait cannot be measured');
    assert.equal(await kills(b), 0, "A's kill counted for B, a stranger elsewhere");
    await jump(ctx, a, VIA, SHOP_CELL.name, { x: -200, y: 40, z: 140 }, 'the way back is not played');
    ctx.log('ok: A killed it and counts 1');

    // --- 2. two hours later.
    for (const until = Date.now() + 5 * 60_000; Date.now() < until && !((await gameAbs(b)) >= abs0 + RESET_HOURS + 0.2);) await ctx.sleep(3_000);
    const waited = (await gameAbs(b)) - abs0;
    assert.ok(waited >= RESET_HOURS + 0.2, `only ${waited.toFixed(2)} game hours passed in 5 minutes`);
    await jump(ctx, b, 'arrille', TOMB, AT, 'the way to the tomb is not played');
    await b.waitFor(standingExpr(WHO), 120_000, `${waited.toFixed(1)} game hours after A's kill, B finds nobody to kill`);
    await jump(ctx, a, 'arrille', TOMB, { ...AT, x: AT.x - 120 }, 'the way to the tomb is not played');
    await heldByPeer(a, TOMB);
    await ctx.sleep(8_000);
    assert.ok(await a.eval(deadOrGoneExpr(WHO)), `${WHO} stands again for A, who has already counted it`);
    assert.ok(await b.eval(standingExpr(WHO)), `${WHO} fell for B when A walked in`);

    // --- 3. B's kill.
    await slay(ctx, b);
    await ctx.sleep(5_000);
    assert.equal(await kills(a), 1, "B's kill counted for A");
    for (const c of [a, b]) noDeath(ctx, c.name, 'in the tomb');
  } finally { for (const s of stops) await s(); }
  noLuaErrors(a, b);
  ctx.log('PASS: one vampire of the clan war, killed and counted once by each of two strangers');
}

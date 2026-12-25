// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2049: THE WEARY VAMPIRE (VA_VampMarara), FOR TWO VAMPIRES OF TWO CLANS. Finding 980 (OT3-2132). Marara attacks mortals
// on sight and receives a vampire: her script lowers her Fight for one. On the sim peer that script reads a player who is
// nobody's, so she attacked the vampire who came to talk and the quest could not be begun.
// What it proves: A (Aundae) and B (Berne) stand beside her for 20 s unhurt; A asks (20), says they will end her (30) and
//   then she fights; A kills her (100, her script's own line); B, who watched, still sees her stand at their own stage,
//   asks (20) and declines (40); the stored records agree.
// SEAMS (logged): the clan by StartScript Vampire_<Clan>_PC (s728 plays the infection), the rumour of Tel Mora (10) by the
// quest: hook, the way by PositionCell, the kill by hitn:.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1, a peer with OT3-2132. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, SEYDA, killUntil, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { barsOf } from './_journey.mjs';
import { MARKS, converse, findings, jump, pair, reaches, seam, stageByHook, stageNow, stored, storedStage } from './_trib.mjs';
import { SHOP_CELL, turnInto } from './_vampclan.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

export const QUEST = 'va_vampmarara', WHO = 'marara', TOMB = 'Drethan Ancestral Tomb', AT = { x: 2664, y: -2020, z: 735 };
export const ASK = [{ topic: 'rid me of this unlife', expectInfo: '533721845842719046' }];
export const END = [{ topic: 'worthy enough', expectInfo: '791116911277829170' }, { choice: 1, expectInfo: '1385622378776530137' }];
export const DECLINE = [{ topic: 'worthy enough', expectInfo: '791116911277829170' }, { choice: 2, expectInfo: '1635527932108921519' }];

const health = async (c) => { const h = await barsOf(c); assert.ok(h, `${c.name} reports no health (selfStats)`); return h.c; };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'marara', SHOP_CELL.name);
  await turnInto('aundae')(ctx, a);
  await turnInto('berne')(ctx, b);
  for (const c of [a, b]) {
    await stageByHook(ctx, c, QUEST, 10, 'the rumour in Tel Mora is not played');
    await jump(ctx, c, 'arrille', TOMB, AT, 'the way to the tomb is not played');
  }

  // --- 1. she receives both.
  for (const c of [a, b]) await c.waitFor(standingExpr(WHO), 120_000, `${c.name} sees ${WHO}`);
  const start = { a: await health(a), b: await health(b) };
  await ctx.sleep(20_000);
  for (const [k, c] of [['a', a], ['b', b]]) {
    const now = await health(c);
    assert.ok(now >= start[k] - 1, `${WHO} attacks ${c.name}, a vampire who came to talk (${start[k]} -> ${now})`);
  }
  ctx.log('ok: she leaves both vampires alone');

  // --- 2. A ends her unlife.
  await converse(ctx, a, WHO, ASK);
  await reaches(a, QUEST, 20, 'her story');
  await converse(ctx, a, WHO, END);
  await reaches(a, QUEST, 30, 'the promise to end her');
  seam(ctx, a, `${WHO} killed by hitn: blows`);
  const k = await killUntil(ctx, a, WHO, { dmg: 400, every: 1_500, budgetMs: 180_000 });
  assert.ok(k.n >= 0, `A could not kill ${WHO} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await reaches(a, QUEST, 100, 'her death', 60_000);

  // --- 3. B, who only watched.
  if ((await stageNow(b, QUEST)) !== 10) f.add(`B's ${QUEST} moved with A's kill: ${await stageNow(b, QUEST)}`);
  if ((await health(b)) < start.b - 1) f.add(`B was hurt in A's fight (${start.b} -> ${await health(b)})`);
  await b.waitFor(standingExpr(WHO), 60_000, `B does not see ${WHO} standing after A killed her`);
  await converse(ctx, b, WHO, ASK, { side: Math.PI });
  await reaches(b, QUEST, 20, 'her story');
  await converse(ctx, b, WHO, DECLINE, { side: Math.PI });
  await reaches(b, QUEST, 40, 'the refusal');

  await ctx.sleep(6_000);
  for (const [who, st] of [['a', 100], ['b', 40]]) {
    const at = storedStage(await stored(ctx, MARKS[who]), QUEST);
    if (at !== st) f.add(`the server's record of ${who.toUpperCase()} holds ${QUEST} at ${at}, not ${st}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('Marara for two vampires');
  ctx.log('PASS: Marara received two vampires and ended as each of them chose');
}

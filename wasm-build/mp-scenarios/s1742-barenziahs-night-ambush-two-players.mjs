// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1742: THE NIGHT AMBUSH IN BARENZIAH'S CHAMBERS (TR_Assassins 80 to 100), FOR TWO PLAYERS (OT3-1895; no scenario played it;
// s1741 plays 10 to 80). From Tribunal.esm:
//   - barAssScript (on a hidden ref in the room, on each player's own engine): with TR_Assassins 80, a player within 192, a day
//     after the duel and the hour past 20 or before 4 it writes 85, sends the first assassin through the room, puts the lights
//     out and at the end orders all three to attack that player.
//   - helsAssScript (on the three assassins): disabled below 85, enabled at 85; each death counts HelsAssDead; the third
//     writes 90. Helseth then gives his collar (100).
// The three assassins are one ref each. What it proves:
//   1. B stands in the same room at TR_Assassins 10 the whole night: A's 85 brings the assassins to A's screen only, B's
//      journal and HelsAssDead do not move and B loses no health.
//   2. A kills the three (90), HelsAssDead 3 is A's alone, and Helseth pays A (100, the collar).
//   3. B, brought to 80, gets its own ambush: 85, the same three alive again on B's screen, 90 after B's own kills.
//   4. Both relog and keep their stages.
// THE HOOKS (SEAMS): quest: TR_Assassins 80 / 10, TR_Bamz and TR_Champion 100, rest: to the evening, toughen, hitn: (the blows).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the chambers are a valid ?start= cell; the three die to 400-point blows wherever
// their walk stands. RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { goneExpr, realTables, standingExpr } from './_phase.mjs';
import { LONG, barsOf, countOf, globalOf, toughen } from './_journey.mjs';
import { converse } from './_contract.mjs';
import { go, slay } from './_daedric.mjs';
import { hourOf, isNight, restTo } from './_bm2.mjs';
import { findings, pair, reaches, relogBoth, sameAs, skipped, snapshotOf, stageByHook, stageNow } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const serverRules = 'restSky = "personal"';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const ROOM = "Mournhold, Royal Palace: Barenziah's Chambers", THRONE = 'Mournhold, Royal Palace Throne Room';
export const ANCHORS = { [ROOM.toLowerCase()]: 'in_mh_palace_room_01', [THRONE.toLowerCase()]: 'in_mh_throne_room_01' };
export const TRIGGER = { rec: 'active_assassin_unique', at: { x: 372, y: -350, z: -91 } };
export const THREE = ['hels_assassin1', 'hels_assassin2', 'hels_assassin3'];
export const KING = { npc: 'king hlaalu helseth', at: { x: 122, y: -47, z: -82 }, topic: 'protect barenziah', info: '12089231192216013739', item: "helseth's collar" };
const Q = 'tr_assassins', WATCH = { quests: [Q], globals: ['helsassdead', 'helass'], actors: THREE };

async function night(ctx, c) {
  await stageByHook(ctx, c, 'tr_bamz', 100, 'the Bamz-Amschend report (s1741)');
  await stageByHook(ctx, c, 'tr_champion', 100, "Karrod's duel (s714)");
  await stageByHook(ctx, c, Q, 80, "the plot (s1741 plays it)");
  if (!isNight(await hourOf(c)) || (await hourOf(c)) < 20) await restTo(ctx, c, 21);
  await go(ctx, c, ANCHORS, ROOM, TRIGGER.at, 'the walk to the screen');
  await reaches(c, Q, 85, 'the night ambush (barAssScript: 80, within 192, a night hour)', LONG);
}
async function fight(ctx, c) {
  for (const r of THREE) await c.waitFor(standingExpr(r), LONG, `${c.name} does not see ${r} after TR_Assassins 85 (helsAssScript enables them)`);
  for (const r of THREE) await slay(ctx, c, r);
  await reaches(c, Q, 90, 'the third death (helsAssScript, HelsAssDead 3)', LONG);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'amb', ROOM);
  await Promise.all([toughen(ctx, a, 6), toughen(ctx, b, 6)]);
  await stageByHook(ctx, b, Q, 10, 'B has only heard of the plot');

  // --- 1. A's night, B in the room.
  const b0 = await snapshotOf(b, WATCH), hp0 = await barsOf(b);
  await night(ctx, a);
  for (const r of THREE) await a.waitFor(standingExpr(r), LONG, `A does not see ${r} at 85`);
  await ctx.sleep(10_000);
  for (const r of THREE) if (!(await b.waitFor(goneExpr(r), 10_000, r).then(() => true, () => false))) f.add(`B (TR_Assassins 10) sees A's ${r}`);

  // --- 2. A's fight and the King's thanks.
  await fight(ctx, a);
  if (Number(await globalOf(a, 'helsassdead')) !== 3) f.add(`A's HelsAssDead is ${await globalOf(a, 'helsassdead')} after three kills`);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', "A fought the assassins"));
  const hp1 = await barsOf(b);
  if (hp0 && hp1 && hp1.c < hp0.c * 0.9) f.add(`B lost health in A's ambush (${hp0.c} -> ${hp1.c})`);
  await go(ctx, a, ANCHORS, THRONE, KING.at, 'the walk to the King');
  await converse(ctx, a, KING.npc, [{ topic: KING.topic, expectInfo: KING.info }]);
  await reaches(a, Q, 100, "the King's thanks");
  assert.ok((await countOf(a, KING.item)) >= 1, `A got no ${KING.item}`);
  if ((await countOf(b, KING.item)) !== 0) f.add(`B holds A's ${KING.item}`);

  // --- 3. B's own night, after A's kills.
  await night(ctx, b);
  await fight(ctx, b).catch((e) => f.add(`B's own ambush: ${e.message}`));
  assert.equal(await stageNow(a, Q), 100, "B's ambush moved A's journal");

  // --- 4. relog.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'amb', boot);
  assert.equal(await stageNow(a, Q), 100, 'A after the relog');
  if ((await stageNow(b, Q)) !== 90) f.add(`B came back with TR_Assassins ${await stageNow(b, Q)}, not 90`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("Barenziah's night ambush for two players");
  ctx.log('PASS: each character had its own ambush by the same three assassins; the bystander in the room was never part of it');
}

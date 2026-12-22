// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1463: THE RITE OF THE WOLF GIVER'S OFFER, REFUSED BY ONE WEREWOLF AND ACCEPTED BY THE OTHER.
// Ticket OT3-1043 (the werewolf's own exclusive choice, BM_WolfGiver 20 refuse / 30 accept; the
// finale of the accepted road is s1465). The Glenmoril witch's raven stands at the Altar of
// Thrond, one ref, and offers the cure to every werewolf who hears the rumour (BM_WolfGiver 10).
//
// Bloodmoon.esm (every INFO below is pinned by server/test/bloodmoon-lines.test.ts, LINES):
//   THE OFFER: at BM_WolfGiver 10 glenmoril_raven (CREA, script GlenmorilRaven, client class)
//     ForceGreets within 350 u: 2625812234612818919, a menu: 1 "No, I'd like to keep my gift of
//     lycanthropy" (183889573301595775: BM_WolfGiver 20, Goodbye), 2 "Yes, I'd like to rid myself
//     of lycanthropy forever" (20028215261505331399: BM_WolfGiver 30, StartScript
//     GlenmorilCaveTeleport: Player->PositionCell into "Solstheim, Gloomy Cave").
//   REFUSED (20): GlenmorilWitchAltar (glenmoril_witch_altar) is disabled at <= 10 and ForceGreets at
//     >= 20 (21479162602739011662: "Fool! ... SetFight 100"): she attacks the refuser; at >= 30 she is
//     disabled again.
//   ACCEPTED (30): in the cave GlenmorilWitchCave shows the witch (disabled below 30, enabled by its
//     timer at 30) and she ForceGreets within 320 u: 1958829156534316737, BM_WolfGiver 40.
// The raven and the altar witch are the same refs seen through two journals: B must never meet A's
// angry witch, and A never the cave.
//
// What it proves (A and B werewolves at BM_WolfGiver 10: SEAMS for the rumour and PCWerewolf):
//   1. Both see the raven standing at the altar and neither the altar witch (disabled at 10).
//   2. A hears the raven and refuses (20) by real clicks: A's altar witch stands and turns hostile
//      (Fight 100) on A's screen; B's screen still has no altar witch.
//   3. A kills A's witch (a dead fact of A's on her ref, none for B).
//   4. B hears the same raven and accepts (30): the engine puts B in the Gloomy Cave while A stays
//      at the altar; the cave witch greets B (40) by real clicks; A's journal reads 20.
//   5. The stored records agree (A 20, B 40, both PCWerewolf 1); both relog and keep them.
// THE HOOKS, plainly: quest: and gvar: (PCWerewolf) for the SEAMS; snapto: at the altar and in the cave;
// hitn: for the blows on the witch; sethpbase:/sethp: (toughen, keepFull).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - -23,23 as ?start= lands in the Altar of Thrond's cell and snapto: (-183820,193560,2040) is
//     within the raven's reach (350 u) while (-183000,193200,2040) is not;
//   - the raven's ForceGreeting and the altar witch's are the actors' own (the peer runs both per
//     phase) and the cave teleport (a StartScript global) runs on B's engine;
//   - the witch dies to 900-point blows.
// SKIPS without Bloodmoon.esm or the phase tables. RETAIL DATA + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, goneExpr, killUntil, ownerToken, probeAll, realTables, standingExpr } from './_phase.mjs';
import { LONG, relogFresh, toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { keepFull, linesOf, maxHp, noDeath, stage0 } from './_bm2.mjs';
import {
  factSet, gOf, noLuaErrors, pairIn, refsOf, seamGlobal, seamStage, skipWithoutBloodmoon, stageIs, storedGlobal, storedStage, storedUntil, tablesEnv, talkLines,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

export const ALTAR = '-23,23', CAVE = 'Solstheim, Gloomy Cave';
export const RAVEN = 'glenmoril_raven', WITCH = 'glenmoril_witch_altar', CAVE_WITCH = 'glenmoril_witch_cave';
const QUEST = 'bm_wolfgiver';
export const BY_RAVEN = { x: -183820, y: 193560, z: 2040 }, AWAY = { x: -183000, y: 193200, z: 2040 }, BY_CAVE_WITCH = { x: 300, y: 940, z: -179 };
const MARKS = [12250, 12251], SIDES = [0, Math.PI];
const S = (stage, extra = {}) => ({ journal: { [QUEST]: stage }, globals: { pcwerewolf: 1 }, ...extra });
export const LINES = [
  { who: 'a,b', npc: RAVEN, cell: ALTAR, topic: 'greeting', info: '2625812234612818919', state: S(10) },
  { who: 'a', npc: RAVEN, cell: ALTAR, choice: 1, info: '183889573301595775', state: S(10, { choice: 1 }), sets: { [QUEST]: 20 } },
  { who: 'b', npc: RAVEN, cell: ALTAR, choice: 2, info: '20028215261505331399', state: S(10, { choice: 2 }), sets: { [QUEST]: 30 } },
  { who: 'a', npc: WITCH, cell: ALTAR, topic: 'greeting', info: '21479162602739011662', state: S(20) },
  { who: 'b', npc: CAVE_WITCH, cell: CAVE, topic: 'greeting', info: '1958829156534316737', state: S(30, { funcs: { TalkedToPC: 0 } }), sets: { [QUEST]: 40 } },
];
const L = linesOf('s1463', LINES);
const witchRow = async (c) => (await probeAll(c))[WITCH] ?? null;
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer(ALTAR)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const witchKeys = refsOf(ALTAR, WITCH);
  assert.equal(witchKeys.length, 1, `the phase tables list ${witchKeys.length} ${WITCH} refs at the altar, not 1`);
  let [a, b] = await pairIn(ctx, ALTAR, 'wg', MARKS);
  const token = await ownerToken(ctx);
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  const stops = [keepFull(ctx, a), keepFull(ctx, b)];
  try {
    for (const c of [a, b]) {
      await seamStage(ctx, c, QUEST, 10, 'the raven rumour at Thirsk (latest rumors)');
      await seamGlobal(ctx, c, 'PCWerewolf', 1, 's724 (the werewolf kept)');
    }

    // --- 1. The raven for both, the witch for neither.
    await snapTo(ctx, b, AWAY, { cell: ALTAR, within: 300, what: "away from the raven (outside its 350 u)" });
    await snapTo(ctx, a, BY_RAVEN, { cell: ALTAR, within: 300, what: 'beside the raven' });
    for (const c of [a, b]) await c.waitFor(standingExpr(RAVEN), LONG, `${c.name} does not see ${RAVEN} standing at BM_WolfGiver 10`);
    for (const c of [a, b]) assert.ok(await c.eval(goneExpr(WITCH)), `${c.name} sees the altar witch at BM_WolfGiver 10 (GlenmorilWitchAltar disables her at <= 10)`);
    ctx.log('ok 1: the raven stands for both; the altar witch for neither');

    // --- 2. A refuses.
    await talkLines(ctx, a, RAVEN, { greeting: L('a', 'greeting'), side: SIDES[0], firstTalk: true, steps: [{ choice: 1, info: L('a', 1) }] });
    await stageIs(a, QUEST, 20, 'A kept the wolf');
    await a.waitFor(`(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(WITCH)}]||{}).fight >= 100`, LONG, `A's altar witch did not turn on A (GlenmorilWitchAltar ForceGreeting, SetFight 100): ${JSON.stringify(await witchRow(a))}`);
    assert.ok(await b.eval(goneExpr(WITCH)), "A's refusal enabled the altar witch for B");
    assert.equal(await stage0(b, QUEST), 10, "A's refusal moved B's journal");
    ctx.log(`ok 2: A refused (20): the altar witch is hostile on A's screen (fight ${(await witchRow(a))?.fight}); B has none`);

    // --- 3. A kills A's witch.
    const k = await killUntil(ctx, a, WITCH, { dmg: 900, every: 1_000, budgetMs: 90_000 });
    assert.ok(k.n >= 0, `A never killed the altar witch (${k.why ?? k.how})`);
    noDeath(ctx, a.name, 'fighting the altar witch');
    let da = new Set(), db = new Set();
    for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
      [da, db] = [await factSet(ctx, token, 'wg-a', ALTAR, 'dead'), await factSet(ctx, token, 'wg-b', ALTAR, 'dead')];
      if (da.has(witchKeys[0])) break;
    }
    assert.ok(da.has(witchKeys[0]), `the server holds no dead fact of A's on the altar witch ${witchKeys[0]} (A's: ${JSON.stringify([...da])})`);
    assert.ok(!db.has(witchKeys[0]), "A's kill of the altar witch was filed on B");
    ctx.log("ok 3: A killed A's witch (A's dead fact; none for B)");

    // --- 4. B accepts.
    await snapTo(ctx, b, BY_RAVEN, { cell: ALTAR, within: 300, what: 'beside the raven' });
    await talkLines(ctx, b, RAVEN, { greeting: L('b', 'greeting'), side: SIDES[1], firstTalk: true, steps: [{ choice: 2, info: L('b', 2) }] });
    await stageIs(b, QUEST, 30, 'B took the cure');
    await b.waitFor(`/gloomy cave/i.test(String(window.omw.state.cell||""))`, LONG, `B was not put in the Gloomy Cave by the raven's StartScript (B in "${await cellOf(b)}")`);
    assert.equal(await cellOf(a), ALTAR, `A left the altar cell with B's teleport (A in "${await cellOf(a)}")`);
    assert.equal(await stage0(a, QUEST), 20, "B's acceptance moved A's journal");
    await snapTo(ctx, b, BY_CAVE_WITCH, { cell: CAVE, within: 300, what: "beside the cave witch" });
    await talkLines(ctx, b, CAVE_WITCH, { greeting: L('b', 'greeting', 1), side: SIDES[1], firstTalk: true });
    await stageIs(b, QUEST, 40, "the cave witch's greeting (GlenmorilWitchCave ForceGreeting)");
    assert.equal(await stage0(a, QUEST), 20, "B's cure moved A's journal");
    ctx.log("ok 4: B accepted (30): put in the Gloomy Cave, the cave witch greeted B (40); A stays at the altar at 20");
    noDeath(ctx, b.name, 'in the cave');
  } finally { for (const s of stops) await s(); }

  // --- 5. Records and relogs.
  const ra = await storedUntil(ctx, MARKS[0], (d) => storedStage(d, QUEST) === 20);
  assert.deepEqual([storedStage(ra, QUEST), storedGlobal(ra, 'PCWerewolf')], [20, 1], "A's stored record is not the refuser's");
  const rb = await storedUntil(ctx, MARKS[1], (d) => storedStage(d, QUEST) === 40);
  assert.deepEqual([storedStage(rb, QUEST), storedGlobal(rb, 'PCWerewolf')], [40, 1], "B's stored record is not the accepter's");
  a = await relogFresh(ctx, a, 'wg-a', { ...BOOT, startCell: ALTAR });
  b = await relogFresh(ctx, b, 'wg-b', { ...BOOT, startCell: CAVE });
  await stageIs(a, QUEST, 20, 'after the relog');
  await stageIs(b, QUEST, 40, 'after the relog');
  assert.equal(await gOf(a, 'PCWerewolf'), 1, 'A came back cured');
  assert.equal(await gOf(b, 'PCWerewolf'), 1, 'B came back cured (the cure is only at 120)');
  noLuaErrors(a, b);
  ctx.log('PASS: one raven, two answers: A kept the wolf and fought its witch, B took the cure road, neither moving the other');
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1464: THE DREAMS OF HIRCINE TO THEIR RESOLUTION: A WEREWOLF'S NIGHTS, A BYSTANDER BESIDE HER.
// Ticket OT3-1043 (the "Dream of Hircine resolution" gap). s724 plays the first dream (BM_Ceremony2
// 10) and s1221 the tomb defence (50) as a seam; nothing played the night that closes it (100) or the
// next dream that opens the Disrupt the Hunt quest (BM_BearHunt2 10).
//
// Bloodmoon.esm (pinned by server/test/bloodmoon-lines.test.ts: the thresholds below are matched
// against WereChangeScript's text): WereChangeScript (a global script, the character's own) turns a
// PCWerewolf 1 player into the wolf each night and, on the change, with BM_SkaalAttack >= 30 and its
// local dreamcount: 0 (first dream after the changing night: BM_Ceremony2 10, dreamcount 1); then at
// dreamcount 1, BM_Ceremony2 >= 100 -> the next dream (BM_BearHunt2 10, dreamcount 2) and
// BM_Ceremony2 == 50 -> "the first dream resolution" (werewolfclawmult 35, BM_Ceremony2 100). The
// dreamcount is a SCRIPT LOCAL, which is why s1221's seamed 10 never reaches the resolution: the
// first dream has to be the real one.
//
// What it proves (A: a werewolf by s724's route; B: the cured Blodskaal (BM_SkaalAttack 100),
// beside A all the time, a bystander):
//   1. A, at BM_SkaalAttack 50 with the blood (SEAMS for s723/s724's fight and Korst's diagnosis),
//      sleeps days until PCWerewolf 1; B's PCWerewolf stays 0.
//   2. The first night: B sees A as the wolf (puppets[].were) and human by day; no dream yet.
//   3. The second night's sleep: the first dream, BM_Ceremony2 10, on A only.
//   4. THE DEFENCE (s1221) is a SEAM: BM_Ceremony2 50. The next night's sleep: the resolution,
//      BM_Ceremony2 100 and werewolfclawmult 35 for A; B's global stays 0 and B has no BM_Ceremony2.
//   5. The night after: the dream that opens Disrupt the Hunt, BM_BearHunt2 10 (A only), BM_Ceremony2
//      stays 100; B has no BM_BearHunt2.
//   6. By day A carries no bounty (nobody saw the changes), nobody died; the stored records agree
//      (A: 100, BearHunt2 10, claw 35, PCWerewolf 1; B: 100 Blodskaal, none of those) and A's survive a relog.
// THE HOOKS, plainly: quest: and mwscript:Player->AddSpell "werewolf blood" for the SEAMS; sleep:/rest:
// for the days and nights; gscript: to read WereChangeScript's variables.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM (all of s724's, and):
//   - WereChangeScript's dreamcount reaches 1 only on the real second night (dreamcount 0, the dream
//     branch), and PlayBink is a no-op on the harness page, so the dream branches run to their Journal lines;
//   - each night needs the script at rest by day (makewolf 0, fadecontrol 0) before the sleep.
// The Wolf Giver's cure (s1463/s1465) and the quest matrix's later dreams are not played.
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT } from './_phase.mjs';
import { LONG, STEP, hasExpr, relogFresh, toughen } from './_journey.mjs';
import {
  gOf, goInto, noLuaErrors, pairIn, seam, seamStage, skipWithoutBloodmoon, stageIs, storedGlobal, storedOf, storedStage, storedUntil, tablesEnv,
} from './_solstheim.mjs';
import { hourOf, isNight, noDeath, restTo, sleepDay, stage0, wereSettled, wolfRow } from './_bm2.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = 'restSky = "personal"';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 70 * 60_000;

export const HOUSE = "Skaal Village, The Blodskaal's House", BLOOD = 'werewolf blood', VIA = 'furn_com_cauldron_02';
const HUT = "Skaal Village, Shaman's Hut", IN_HOUSE = { x: 0, y: 200, z: 40 };
const MARKS = [12270, 12271];
const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);

/** One night on A's clock: the script at rest, a sleep to 22:00, B sees the wolf, then morning. */
async function night(ctx, a, b, idA, what, want) {
  await wereSettled(ctx, a, what);
  await restTo(ctx, a, 22, 'sleep');
  if (want) await want();
  await b.waitFor(`${wolfRow(idA)}.were === true`, 90_000, `${what}: B never saw A as the wolf (WereChangeScript; puppets[].were)`);
  await restTo(ctx, a, 8);
  await b.waitFor(`${wolfRow(idA)}.were === false`, 90_000, `${what}: A stayed a wolf by day`);
  noDeath(ctx, a.name, what);
  noDeath(ctx, b.name, what);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer('-20,25')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  // pairIn waits for a simulated actor, and the Blodskaal's House has none: boot in the hut, then move (s724).
  let [a, b] = await pairIn(ctx, HUT, 'dr', MARKS);
  for (const [c, dx] of [[a, 0], [b, 150]]) {
    seam(ctx, c, `into "${HOUSE}" by PositionCell on ${VIA} (nobody there sees the changes)`);
    await goInto(ctx, c, VIA, HOUSE, { ...IN_HOUSE, x: IN_HOUSE.x + dx });
  }
  await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 5)]);
  for (const c of [a, b]) await seamStage(ctx, c, 'tr_dbattack', 50, "the Dark Brotherhood's first ambush, past (Tribunal's sleep attack)");
  seam(ctx, a, "A's siege and Korst's diagnosis: BM_SkaalAttack 50 and the blood by mwscript: (s723/s724)");
  await seamStage(ctx, a, 'bm_skaalattack', 50, 's723 (the siege) and s724 (Korst: "been infected")');
  await a.cmd(`mwscript:${VIA}:Player->AddSpell "${BLOOD}"`);
  await ctx.sleep(3_000);
  await seamStage(ctx, b, 'bm_skaalattack', 100, 's724 (cured: Blodskaal)');

  // --- 1. A keeps the wolf: days of sleep.
  let sleeps = 0;
  for (; sleeps < 6 && !(await a.eval(hasExpr('globalVars', 'PCWerewolf', 1))); sleeps++) await sleepDay(ctx, a);
  await a.waitFor(hasExpr('globalVars', 'PCWerewolf', 1), STEP, `A's PCWerewolf never reached 1 after ${sleeps} day-long sleeps (WereCheckScript)`);
  assert.equal(await gOf(b, 'PCWerewolf'), 0, "A's lycanthropy set B's PCWerewolf");
  ctx.log(`ok 1: A became a werewolf after ${sleeps} day-long sleeps; B did not`);

  const idA = String(await a.eval('window.omw.state.playerId'));
  await b.waitFor(`${wolfRow(idA)}.x !== undefined`, LONG, 'B draws A');

  // --- 2. The first night: the wolf, no dream.
  if (!isNight(await hourOf(a))) await restTo(ctx, a, 22);
  await b.waitFor(`${wolfRow(idA)}.were === true`, 90_000, "B never saw A turn into the wolf on A's first night");
  await restTo(ctx, a, 8);
  await b.waitFor(`${wolfRow(idA)}.were === false`, 90_000, 'A stayed a wolf by day');
  assert.equal(await stage0(a, 'bm_ceremony2'), 0, 'the first change already wrote BM_Ceremony2');
  ctx.log('ok 2: the first night turned A into the wolf and back; no dream yet');

  // --- 3. The second night: the first dream.
  await night(ctx, a, b, idA, "the second night", () => stageIs(a, 'bm_ceremony2', 10, "the first dream (WereChangeScript, firstdream 1, dreamcount 0)", 90_000));
  assert.equal(await stage0(b, 'bm_ceremony2'), 0, "A's dream wrote B's BM_Ceremony2");
  ctx.log('ok 3: the second night dreamt BM_Ceremony2 10 on A only');

  // --- 4. The defence is a seam; the night after resolves it.
  seam(ctx, a, 'BM_Ceremony2 50 set with quest: (s1221 plays the tomb defence: the hunters killed)');
  await a.cmd('quest:bm_ceremony2:50');
  await stageIs(a, 'bm_ceremony2', 50, 'the defence (seam)');
  await night(ctx, a, b, idA, 'the third night', () => stageIs(a, 'bm_ceremony2', 100, "the dream's resolution (WereChangeScript, dreamcount 1, BM_Ceremony2 == 50)", 90_000));
  assert.equal(await gOf(a, 'werewolfclawmult'), 35, "the resolution did not set A's werewolfclawmult 35");
  assert.equal(await gOf(b, 'werewolfclawmult'), 0, "A's resolution set B's werewolfclawmult");
  assert.equal(await stage0(b, 'bm_ceremony2'), 0, "A's resolution wrote B's BM_Ceremony2");
  ctx.log('ok 4: the third night resolved the dream (BM_Ceremony2 100, claws 35) on A only');

  // --- 5. The next night opens Disrupt the Hunt.
  await night(ctx, a, b, idA, 'the fourth night', () => stageIs(a, 'bm_bearhunt2', 10, 'the dream of the Spirit Bear (WereChangeScript, dreamcount 1 -> 2)', 90_000));
  assert.equal(await stage0(a, 'bm_ceremony2'), 100, 'the fourth dream moved BM_Ceremony2');
  assert.equal(await stage0(b, 'bm_bearhunt2'), 0, "A's dream wrote B's BM_BearHunt2");
  ctx.log("ok 5: the fourth night opened Disrupt the Hunt (BM_BearHunt2 10) on A only");

  // --- 6. Bounty, records, relog.
  await wereSettled(ctx, a, 'the morning after');
  assert.equal(await bountyOf(a), 0, `A carries a bounty of ${await bountyOf(a)} after four unwitnessed changes in the empty house`);
  const da = await storedUntil(ctx, MARKS[0], (d) => storedStage(d, 'bm_bearhunt2') === 10);
  assert.deepEqual([storedStage(da, 'bm_ceremony2'), storedStage(da, 'bm_bearhunt2'), storedGlobal(da, 'werewolfclawmult'), storedGlobal(da, 'PCWerewolf')], [100, 10, 35, 1], "A's stored record is not the dreamer's");
  const db = await storedOf(ctx, MARKS[1]);
  assert.deepEqual([storedStage(db, 'bm_skaalattack'), storedStage(db, 'bm_ceremony2'), storedStage(db, 'bm_bearhunt2'), storedGlobal(db, 'PCWerewolf') ?? 0, storedGlobal(db, 'werewolfclawmult') ?? 0], [100, undefined, undefined, 0, 0], "B's stored record moved with A's dreams");
  a = await relogFresh(ctx, a, 'dr-a', { ...BOOT, startCell: HOUSE });
  await stageIs(a, 'bm_ceremony2', 100, 'after the relog');
  await stageIs(a, 'bm_bearhunt2', 10, 'after the relog');
  assert.equal(await gOf(a, 'werewolfclawmult'), 35, 'A came back without the claws');
  const steps = String(ctx.serverLogTail(1e9)).split('\n').filter((l) => /state\.implausible_gain/.test(l) && /base_step/.test(l));
  assert.equal(steps.length, 0, `an honest lycanthrope was refused base_step ${steps.length}x: ${steps.slice(-3).map((l) => l.slice(0, 300)).join(' | ')}`);
  noLuaErrors(a, b);
  ctx.log('PASS: four werewolf nights, one dreamer: the first dream, its resolution and the next quest, with the bystander beside her untouched');
}

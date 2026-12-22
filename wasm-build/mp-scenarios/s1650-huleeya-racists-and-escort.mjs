// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1650 (OT3-438, two-player main quest; OT3-1063 faction-first-contracts.md "Uncovered"):
// HULEEYA, STAGES 2-20, ONE FRIEND FIGHTS AND ONE TALKS, BOTH WALK HIM TO JOBASHA'S.
// Morrowind.esm (read by server/test/s1650plan.test.ts): in the Black Shalk Cornerclub three
// racists (Urven Davor, Ethys Savil, Favel Gobor; script racistSafe) bother Huleeya. "troublesome
// fools" writes A1_7HuleeyaInformant 2. A persuaded racist (greeting at disposition 60) writes 15,
// and racistSafe then calms that character's thugs (StopCombat, SetFight 10). "travel together",
// choice 1, writes 18 and AiFollowCell to "Vivec, Jobasha's Rare Books"; below 15 the same answer
// also makes the three ModFight 40 and StartCombat Player. HuleeyaFollow writes 20 when the player
// is in Jobasha's with the follow package on.
// Asserted:
//   1. Both at stage 2 by Huleeya's own lines; the other's stage never moves with them.
//   2. B persuades Ethys Savil: B reads 15; A stays at 2 (persuasion is B's fact).
//   3. A asks Huleeya to travel at 2: 18 for A, and the thugs' StartCombat lands in A's world only (a
//      private fight, phase.fork): B's health holds. A kills them, Urven Davor first: all three
//      still stand for B, whose stage stays 15. A strikes only now, attacked: a blow at a peaceful
//      Urven is a murder in front of the publican (Raril Giral, Alarm 100), who then fights A for the
//      rest of the run, and an Ordinator waits in Jobasha's for the bounty.
//   4. B asks Huleeya to travel at 15: 18 for B. Each claim is logged actor.follow_claim (OT3-530);
//      a phase-relevant NPC is forked per recruiter, so the two claims never refuse each other.
//   5. Both go to Jobasha's: 20 for each; each sees a Huleeya there within 60 s.
//   6. Relog: both at 20 in the engine and in the server's record.
// SEAMS (logged): A1_V_VivecInformants by quest: (s1101 plays it), the persuasion by ModDisposition,
// A's blows (hitn:), the walk through the Waistworks (PositionCell).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a ?start= in the Cornerclub lands both near Huleeya;
// AiFollowCell takes the copy through a PositionCell jump (the follower teleport); racistSafe's SetFight runs on the
// copy in A's or B's world, not the shared original.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time (node --check only).
import { RETAIL, STEP, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { converse, findings, jump, pair, reaches, relogBoth, seam, stageByHook, stageNow, stored, storedStage, MARKS } from './_trib.mjs';
import { ensureDisposition } from './_mq.mjs';
import { toughen } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const CELL = 'Vivec, Black Shalk Cornerclub';
export const JOBASHA = "Vivec, Jobasha's Rare Books";
export const JOBASHA_AT = { x: 820, y: -100, z: -400 }; // beside Jobasha (883, -143, -408)
export const HULEEYA = 'huleeya';
export const KILLED = 'urven davor';
export const TALKED = 'ethys savil';
export const OTHERS = ['ethys savil', 'favel gobor'];
export const QUEST = 'a1_7huleeyainformant';
export const INFORMANTS = 'a1_v_vivecinformants';
export const ANCHOR_HERE = 'com_cupboard_glasses'; // a static in the Cornerclub, for jump()

/** actor.follow_claim lines (worldstate.ts: { from, key, follow, by }) made by `name` after `from`. */
export const claimsBy = (lines, name, from = 0) => lines.slice(from).filter((e) => e.from === name && e.follow !== null && e.follow !== undefined);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'hu', CELL);
  for (const c of [a, b]) for (const n of [HULEEYA, KILLED, ...OTHERS]) await c.waitFor(standingExpr(n), 180_000, `${c.name} sees ${n} in "${CELL}"`);

  // --- 1. stage 2 for each, by Huleeya's own lines.
  for (const c of [a, b]) {
    await stageByHook(ctx, c, INFORMANTS, 1, 'Caius\'s orders: s1101 plays them');
    await converse(ctx, c, HULEEYA, [{ topic: "friend's bookstore" }, { topic: 'troublesome fools' }]);
    await reaches(c, QUEST, 2, `${c.name}'s "troublesome fools"`);
  }

  // --- 2. B persuades Ethys Savil.
  await ensureDisposition(ctx, b, TALKED, 60);
  // Her first greeting (Talked to PC = 0) is "push off" at any disposition: the persuaded one is the second.
  await converse(ctx, b, TALKED, []);
  await converse(ctx, b, TALKED, []);
  await reaches(b, QUEST, 15, `${b.name}'s persuaded ${TALKED}`);
  await ctx.sleep(3_000);
  if ((await stageNow(a, QUEST)) !== 2) f.add(`${a.name}'s ${QUEST} reads ${await stageNow(a, QUEST)} after ${b.name}'s persuasion`);

  // --- 3. A asks Huleeya along at 2: the thugs attack A, in A's world, and A kills them there.
  await toughen(ctx, a, 3); // three armed thugs against a new character: a death would send A back to Seyda Neen
  const forks0 = srvEvents(ctx, 'phase.fork').length;
  const claims0 = srvEvents(ctx, 'actor.follow_claim').length;
  const hpB = Number(await b.eval('window.omw.state.hp||"0"'));
  const unhurt = async () => { const hp = Number(await b.eval('window.omw.state.hp||"0"')); if (hp < hpB) f.add(`${b.name} lost health (${hpB} -> ${hp}) while ${a.name}'s thugs attacked ${a.name}`); return hp >= hpB; };
  await converse(ctx, a, HULEEYA, [{ topic: 'travel together' }, { choice: 1 }]);
  await reaches(a, QUEST, 18, `${a.name}'s "travel together" (the fight branch)`);
  let held = true;
  for (const t0 = Date.now(); held && Date.now() - t0 < 10_000; await ctx.sleep(2_000)) held = await unhurt();
  if (!srvEvents(ctx, 'phase.fork').slice(forks0)[0]) f.add(`no thug forked for ${a.name}: the fight branch's StartCombat started no private fight (racistSafe makes the three phase refs)`);
  seam(ctx, a, `kills the thugs who attack, ${KILLED} first, by hitn: blows`);
  for (const n of [KILLED, ...OTHERS]) {
    const k = await killUntil(ctx, a, n, { dmg: 60, budgetMs: 60_000 });
    if (k.n < 0) f.add(`${a.name} never killed ${n} (${k.how})`);
  }
  if (held) await unhurt();
  await ctx.sleep(5_000);
  for (const n of [KILLED, ...OTHERS]) if (!(await b.eval(standingExpr(n)))) f.add(`${n} is not standing in ${b.name}'s world after ${a.name}'s fight`);
  if ((await stageNow(b, QUEST)) !== 15) f.add(`${b.name}'s ${QUEST} moved to ${await stageNow(b, QUEST)} with ${a.name}'s fight`);

  // --- 4. B asks Huleeya along at 15.
  await converse(ctx, b, HULEEYA, [{ topic: 'travel together' }, { choice: 1 }]);
  await reaches(b, QUEST, 18, `${b.name}'s "travel together" (the persuaded branch)`);
  const lines = srvEvents(ctx, 'actor.follow_claim');
  for (const c of [a, b]) if (!claimsBy(lines, c.name, claims0).length) f.add(`no actor.follow_claim from ${c.name} for ${HULEEYA}`);

  // --- 5. to Jobasha's.
  for (const [i, c] of [a, b].entries()) {
    await jump(ctx, c, ANCHOR_HERE, JOBASHA, { ...JOBASHA_AT, x: JOBASHA_AT.x - 60 * i }, 'the walk through the Waistworks is not played');
    await reaches(c, QUEST, 20, `${c.name}'s arrival at Jobasha's (HuleeyaFollow)`, 90_000); // the copy comes after its player
  }
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(HULEEYA), 60_000, 'huleeya').catch(() => f.add(`${c.name} sees no ${HULEEYA} in Jobasha's within 60 s (AiFollowCell did not carry the copy)`));
  }

  // --- 6. relog.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'hu', boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    await reaches(c, QUEST, 20, `${c.name}'s relog`);
    const st = storedStage(await stored(ctx, m), QUEST);
    if (st !== 20) f.add(`the server's record of ${c.name} holds ${QUEST} at ${st}, not 20`);
  }
  for (const c of [a, b]) {
    const errs = c.luaErrors();
    if (errs.length) f.add(`${c.name}: Lua errors:\n${errs.join('\n')}`);
  }
  f.check('s1650 Huleeya: one friend fights, one talks, both escort');
  ctx.log(`PASS: ${a.name} took the fight branch and killed ${KILLED}, ${b.name} persuaded ${TALKED}; both walked ${HULEEYA} to Jobasha's (20), kept after a relog`);
}

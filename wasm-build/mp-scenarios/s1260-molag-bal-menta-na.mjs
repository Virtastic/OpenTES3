// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1260: MOLAG BAL'S QUEST (DA_MolagBal) FOR TWO PLAYERS, the Mace of Molag Bal one per character
// (OT3-1030, the full-game map's unassigned Daedric shrines). The quest is the statue's, not a
// dialogue: read from Morrowind.esm (pinned by server/test/s1260plan.test.ts):
//   - "Yansirramus, Shrine": active_dae_molagbal (Statue of Molag Bal) runs DaedraMolagBal. On
//     OnActivate it says three lines (Player->Say, one per SayDone), then Journal DA_MolagBal 10,
//     AddItem key_menta_na and "daedroth_menta_unique"->Enable. At DA_MolagBal 20 an Activate says
//     the last line, AddItem "mace of molag bal_unique" and Journal 30.
//   - "Kora-Dur": daedroth_menta_unique (Menta Na), disabled in the files, runs mentanaScript:
//     OnDeath at DA_MolagBal >= 10 writes 20. story-kills.json makes him a story actor of
//     da_molagbal 20, so a character's blows fork him into that character's own copy (OT3-756).
//   - Both scripts are `run: client` (reads-player): each character's engine runs its own statue.
// What it proves:
//   1. A takes the charge at the statue (10, the key); B beside A keeps no stage and no key, and
//      B's own statue's locals stay at rest.
//   2. In Kora-Dur together: Menta Na stands for A (A's statue's Enable) and NOT for B (FINDING
//      otherwise: one character's quest enabled the actor for everyone).
//   3. A kills him with real blows through the peer (hitn:): his OnDeath writes A's 20; B's
//      journal does not move.
//   4. A back at the statue: 30 and the Mace, one, B none.
//   5. B takes the same charge (10, its own key; A still one key) and, in Kora-Dur with A, Menta
//      Na stands for B (A's kill is A's fact) while A still sees him dead or gone; B kills him (20),
//      B is rewarded at the statue (30, its own Mace; A still one).
//   6. Both relog: 30 and one Mace each; the server's stored records agree.
// THE HOOKS: activate: (the hand's Activate on the statue), mwscript: PositionCell (the walk to
// Kora-Dur, east of Kogoruhn, and back: SEAM, logged), toughen (both outlast Kora-Dur's daedra),
// hitn: (the blows). The Says, the stages, the key, the Enable, the death and the Mace are the
// game's own.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Yansirramus, Shrine" is a valid ?start= cell and the
// managed peer anchors it and Kora-Dur; the arrival spot beside Menta Na's rug is on the floor;
// the statue's Says end in a headless browser (SayDone; atStatue re-activates on a lost frame).
// RETAIL DATA + managed peer + TEST_HOOKS (activate:, mwscript:, hitn:, lscript:). Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, countUntil, toughen } from './_journey.mjs';
import { RETAIL, deadOrGoneExpr, standingExpr } from './_phase.mjs';
import { snapshotOf, sameAs, stageByHook, stageWithin } from './_trib.mjs';
import { atStatue, clearFoes, pairCleared, closeOut, findings, go, oneEach, slay, stageNow, statueQuiet } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
export const QUEST = 'da_molagbal';
export const STATUE = 'active_dae_molagbal';
export const MENTA = 'daedroth_menta_unique';
export const KEY = 'key_menta_na';
export const MACE = 'mace of molag bal_unique';
export const SHRINE = 'Yansirramus, Shrine';
export const CAVE = 'Kora-Dur';
// The shrine's arrival is its load door's (12,4 -> the shrine); Kora-Dur's is beside Menta Na's rug.
export const AT = { shrine: { x: 270, y: 5318, z: -671 }, cave: { x: -4840, y: -11160, z: 240 } };
// A static placed once in each cell, for the move's MWScript line (Morrowind.esm).
export const ANCHOR = { 'yansirramus, shrine': 'in_dae_platform_stairs', 'kora-dur': 'furn_de_rug_big_08' };
const WATCH = { quests: [QUEST], globals: [], actors: [MENTA] };

/** A stage the game's own script must write; a FINDING when it does not, and the hook then
 *  writes it (SEAM) so the rest of the run can still say what it proves. */
async function mustReach(ctx, f, c, stage, what) {
  if (await stageWithin(c, QUEST, stage, 60_000)) return;
  f.add(`${c.name}: ${what} did not write ${QUEST} ${stage} (engine journal ${await stageNow(c, QUEST)})`);
  await stageByHook(ctx, c, QUEST, stage, `${what} did not: FINDING above`);
}

/** Into Kora-Dur for `c` and, when given, the bystander `o` (each logged). */
async function intoCave(ctx, c, o) {
  await go(ctx, c, ANCHOR, CAVE, AT.cave, "the walk to Kora-Dur and its locked door (Menta Na's key)");
  if (o) await go(ctx, o, ANCHOR, CAVE, { ...AT.cave, x: AT.cave.x + 120 }, 'the bystander follows');
  // OT3-1030 (s1260 run 2): Kora-Dur's other daedroths and Menta Na together took A's 275 in the
  // 15 s before the first blow. The cave's own daedra are cleared; Menta Na is the quest's.
  await clearFoes(ctx, c, { keep: [MENTA], why: "Kora-Dur's daedroths beside Menta Na" });
}
async function toShrine(ctx, c, dx = 0) {
  await go(ctx, c, ANCHOR, SHRINE, { ...AT.shrine, x: AT.shrine.x + dx }, 'the walk back to Yansirramus');
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('12,4')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pairCleared(ctx, 'dmb', SHRINE);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    for (const it of [KEY, MACE]) assert.equal(await countOf(c, it), 0, `${c.name} already holds ${it}`);
  }

  // --- 1. A takes the charge, B beside A.
  const b0 = await snapshotOf(b, WATCH);
  await atStatue(ctx, a, STATUE, QUEST, 10, { what: "Molag Bal's statue" });
  assert.equal(await countUntil(ctx, a, KEY, (n) => n >= 1, 20_000), 1, "A did not get Menta Na's key with the charge");
  ctx.log("ok: A took Molag Bal's charge (DA_MolagBal 10, Menta Na's key)");
  await oneEach(ctx, f, a, b, KEY, "Molag Bal's charge");
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', "A took Molag Bal's charge"));
  await statueQuiet(ctx, f, b, STATUE, "A took Molag Bal's charge");

  // --- 2. Kora-Dur: Menta Na is A's.
  await Promise.all([toughen(ctx, a, 6), toughen(ctx, b, 6)]);
  await intoCave(ctx, a, b);
  await a.waitFor(standingExpr(MENTA), 120_000, `A does not see Menta Na in ${CAVE} at ${QUEST} 10 (the statue's Enable did not reach A's world)`);
  await ctx.sleep(5_000); // B has stood in the cave since A's arrival: its probe would list him by now
  if (await b.eval(standingExpr(MENTA))) f.add(`B (no ${QUEST}) sees Menta Na standing in ${CAVE}: A's statue enabled him for everyone`);
  else ctx.log('ok: Menta Na stands for A and not for B');

  // --- 3. A kills him.
  await slay(ctx, a, MENTA);
  await mustReach(ctx, f, a, 20, "Menta Na's death (mentanaScript OnDeath)");
  await ctx.sleep(5_000);
  if ((await stageNow(b, QUEST)) !== null) f.add(`A's kill wrote B's ${QUEST}: ${await stageNow(b, QUEST)}`);

  // --- 4. A's reward.
  await toShrine(ctx, a);
  await atStatue(ctx, a, STATUE, QUEST, 30, { what: "Molag Bal's statue (the deed done)" });
  await oneEach(ctx, f, a, b, MACE, "Molag Bal's reward");
  ctx.log('ok: A holds the Mace of Molag Bal (30)');

  // --- 5. B's turn, A along.
  await toShrine(ctx, b, 120);
  await atStatue(ctx, b, STATUE, QUEST, 10, { what: "Molag Bal's statue" });
  await oneEach(ctx, f, b, a, KEY, "Molag Bal's charge", 1);
  if ((await stageNow(a, QUEST)) !== 30) f.add(`B's charge moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);
  await intoCave(ctx, b, a);
  await b.waitFor(standingExpr(MENTA), 120_000, `B does not see Menta Na in ${CAVE} at ${QUEST} 10: A's kill took him from B's world`);
  await ctx.sleep(5_000);
  if (!(await a.eval(deadOrGoneExpr(MENTA)))) f.add(`Menta Na stands on A's screen again (A killed him; B's copy is B's): A's kill did not hold for A`);
  await slay(ctx, b, MENTA);
  await mustReach(ctx, f, b, 20, "Menta Na's death (mentanaScript OnDeath)");
  if ((await stageNow(a, QUEST)) !== 30) f.add(`B's kill moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);
  await toShrine(ctx, b, 120);
  await toShrine(ctx, a);
  await atStatue(ctx, b, STATUE, QUEST, 30, { what: "Molag Bal's statue (the deed done)" });
  await oneEach(ctx, f, b, a, MACE, "Molag Bal's reward", 1);

  // --- 6. relog and the records.
  [a, b] = await closeOut(ctx, f, a, b, 'dmb', boot, { quest: QUEST, stage: 30, artifact: MACE });
  f.check("Molag Bal's quest for two players");
  ctx.log("PASS: each character took Molag Bal's charge at its own statue, killed its own Menta Na and holds one Mace of Molag Bal; the records and a relog kept both");
}

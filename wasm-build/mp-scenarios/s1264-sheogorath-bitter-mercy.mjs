// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1264: SHEOGORATH'S QUEST (DA_Sheogorath) FOR TWO PLAYERS, the Spear of Bitter Mercy one per
// character, each by its own Fork of Horripilation (OT3-1030, the full-game map's unassigned
// Daedric shrines). Read from Morrowind.esm (pinned by server/test/s1264plan.test.ts):
//   - "Ihinipalit, Shrine" (under Vivec): active_dae_sheogorath runs DaedraSheogorath. An Activate
//     says two lines, writes DA_Sheogorath 10, AddTopics "Fork of Horripilation", "giant bull
//     netch", "mad hermit" and Enables Netch_Giant_UNIQUE (1,24, disabled in the files). At 60,
//     holding the fork, an Activate removes it, adds spear_mercy_unique and writes 70.
//   - Andre Maul in his Dagon Fel tower, "mad hermit" (INFO 12183253001855532391: 20).
//   - Big Head in his shack north of Ald Redaynia: his greeting writes 30 (at exactly 10: INFO
//     1311717500242121993; past 10: 229091991934227657), "giant bull netch" (1856171743070622118:
//     40), "fork of horripilation" (629830128269627441, at >= 30: 50). The fork
//     (fork_horripilation_unique, one placed in his shack) runs da_forkScript: when the giant netch
//     dies, 60 if the fork is equipped (OnPCEquip), else 55 (the quest is lost).
//   - Every script here is `run: client`.
// What it proves:
//   1. A takes the charge (10); B beside A keeps no stage and its statue's locals at rest.
//   2. A asks Andre Maul (20) and Big Head (greeting past 10: 30; 40; 50) by real clicks, takes the
//      fork from the shack (takeref:) and wields it (use:).
//   3. At 1,24 the giant netch floats for A and not for B (FINDING: the Enable leaked). A kills it
//      with the fork in hand (hitn: blows): da_forkScript writes 60, not 55.
//   4. A's Activate at the statue: the fork goes, the Spear comes (70); B holds neither.
//   5. B takes the other road the data has: its charge (10), straight to Big Head, whose greeting at
//      exactly 10 is the other INFO (30), "fork of horripilation" (50); B takes ITS OWN fork from the
//      same shack (FINDING when A's pickup emptied it: a unique floor item is per character,
//      OT3-165), finds its own netch while A sees it dead or gone, kills it wielding the fork (60)
//      and is given its own Spear (70). A keeps one Spear and no fork.
//   6. Both relog: 70, one Spear, no fork each; the stored records agree.
// THE HOOKS: activate:, mwscript: PositionCell / Position (the walks between Vivec, Dagon Fel, the
// shack and the netch's shore: SEAMS), topic: when not offered (converse), takeref:, use:,
// toughen, hitn:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Ihinipalit, Shrine" is a valid ?start= cell; the
// shore's arrival is on the ground below the netch; use: equips a weapon as the inventory click
// does (OnPCEquip); da_forkScript's `"netch_giant_unique"->OnDeath` sees a death the peer decided.
// RETAIL DATA + managed peer + TEST_HOOKS (activate:, mwscript:, bot:, takeref:, use:, hitn:).
// Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, countUntil, give, toughen } from './_journey.mjs';
import { RETAIL, deadOrGoneExpr, standingExpr } from './_phase.mjs';
import { converse } from './_contract.mjs';
import { sameAs, seam, snapshotOf, stageByHook, stageWithin } from './_trib.mjs';
import { atStatue, pairCleared, closeOut, findings, go, oneEach, slay, stageNow, statueQuiet } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const QUEST = 'da_sheogorath';
export const STATUE = 'active_dae_sheogorath';
export const NETCH = 'netch_giant_unique';
export const FORK = 'fork_horripilation_unique';
export const SPEAR = 'spear_mercy_unique';
export const SHRINE = 'Ihinipalit, Shrine';
export const TOWER = "Dagon Fel, Andre Maul's Tower";
export const SHACK = "Big Head's Shack";
export const SHORE = '1,24';
export const INFO = {
  hermit: '12183253001855532391', greetAt10: '1311717500242121993', greetPast10: '229091991934227657',
  netch: '1856171743070622118', fork: '629830128269627441',
};
// Each interior arrival is a load door's; the shore's is on the ground below the netch.
export const AT = {
  shrine: { x: 720, y: 896, z: -432 }, tower: { x: 176, y: -6, z: 80 }, shack: { x: 54, y: -38, z: 128 },
  shore: { x: 10100, y: 200450, z: 450 },
};
export const ANCHOR = {
  'ihinipalit, shrine': 'in_velothi_platform_01', "dagon fel, andre maul's tower": 'in_dwr_tower_int00',
  "big head's shack": 'in_de_shack_03', '1,24': 'terrain_rock_ac_11',
};
const WATCH = { quests: [QUEST], globals: [], actors: [NETCH] };

async function mustReach(ctx, f, c, stage, what) {
  if (await stageWithin(c, QUEST, stage, 60_000)) return;
  f.add(`${c.name}: ${what} did not write ${QUEST} ${stage} (engine journal ${await stageNow(c, QUEST)})`);
  await stageByHook(ctx, c, QUEST, stage, `${what} did not: FINDING above`);
}
const toShrine = (ctx, c, dx = 0) => go(ctx, c, ANCHOR, SHRINE, { ...AT.shrine, x: AT.shrine.x - dx }, 'the walk back to Vivec and the shrine under it');
const toShore = (ctx, c, dx = 0) => go(ctx, c, ANCHOR, SHORE, { ...AT.shore, x: AT.shore.x - dx }, "the walk to the giant netch's shore");

/** `c` takes its own fork from the shack and wields it. */
async function takeFork(ctx, f, c, other) {
  const had = await countOf(c, FORK);
  await c.cmd(`takeref:${FORK}`);
  if ((await countUntil(ctx, c, FORK, (n) => n > had, 20_000)) <= had) {
    f.add(`${c.name} found no ${FORK} to take in Big Head's shack${other ? '' : ": the other character's pickup took it from this one's world (OT3-165: a unique floor item is each character's)"}`);
    seam(ctx, c, `${FORK} given with give: (no fork to take: FINDING above)`);
    await give(ctx, c, FORK, 1);
  }
  await c.cmd(`use:${FORK}`);
  await ctx.sleep(3_000);
  ctx.log(`ok: ${c.name} holds and wields the Fork of Horripilation`);
}

/** `c` kills the giant netch with the fork in hand: 60 (not 55). */
async function killNetch(ctx, f, c) {
  await slay(ctx, c, NETCH);
  if (await stageWithin(c, QUEST, 55, 20_000)) f.add(`${c.name} killed the giant netch WIELDING the fork and da_forkScript wrote 55 (the unarmed failure): OnPCEquip was not seen`);
  await mustReach(ctx, f, c, 60, "the giant netch's death with the fork (da_forkScript)");
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pairCleared(ctx, 'dsh', SHRINE);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    for (const it of [FORK, SPEAR]) assert.equal(await countOf(c, it), 0, `${c.name} already holds ${it}`);
  }
  await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 4)]);

  // --- 1. A's charge, B beside A.
  const b0 = await snapshotOf(b, WATCH);
  await atStatue(ctx, a, STATUE, QUEST, 10, { what: "Sheogorath's statue" });
  ctx.log("ok: A took Sheogorath's charge (DA_Sheogorath 10)");
  await ctx.sleep(5_000);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', "A took Sheogorath's charge"));
  await statueQuiet(ctx, f, b, STATUE, "A took Sheogorath's charge");

  // --- 2. the hermit and Big Head, by A's clicks; the fork.
  await go(ctx, a, ANCHOR, TOWER, AT.tower, 'the walk to Dagon Fel');
  await converse(ctx, a, 'andre maul', [{ topic: 'mad hermit', expectInfo: INFO.hermit }]);
  await mustReach(ctx, f, a, 20, "Andre Maul's word on the mad hermit");
  await go(ctx, a, ANCHOR, SHACK, AT.shack, "the crossing to Big Head's island");
  await converse(ctx, a, 'big head', [{ topic: 'giant bull netch', expectInfo: INFO.netch }, { topic: 'fork of horripilation', expectInfo: INFO.fork }]);
  await mustReach(ctx, f, a, 50, "Big Head's greeting (30), the netch (40) and the fork (50)");
  await takeFork(ctx, f, a, b);

  // --- 3. the netch is A's.
  await toShore(ctx, a);
  await toShore(ctx, b, 150);
  await a.waitFor(standingExpr(NETCH), 120_000, `A does not see the giant netch at ${QUEST} 50 (the statue's Enable did not reach A's world)`);
  await ctx.sleep(10_000);
  if (await b.eval(standingExpr(NETCH))) f.add(`B (no ${QUEST}) sees the giant netch: A's statue enabled it for everyone`);
  else ctx.log('ok: the giant netch floats for A and not for B');
  await killNetch(ctx, f, a);
  if ((await stageNow(b, QUEST)) !== null) f.add(`A's kill wrote B's ${QUEST}: ${await stageNow(b, QUEST)}`);

  // --- 4. A's Spear.
  await toShrine(ctx, a);
  await atStatue(ctx, a, STATUE, QUEST, 70, { what: "Sheogorath's statue (the fork)" });
  await oneEach(ctx, f, a, b, SPEAR, "Sheogorath's reward");
  if ((await countOf(a, FORK)) !== 0) f.add('A still holds the fork after the Spear (RemoveItem)');
  if ((await countOf(b, FORK)) !== 0) f.add("B holds a fork after A's quest");

  // --- 5. B's road: straight to Big Head (his greeting at exactly 10), A along at the shore.
  await toShrine(ctx, b, 150);
  await atStatue(ctx, b, STATUE, QUEST, 10, { what: "Sheogorath's statue" });
  if ((await stageNow(a, QUEST)) !== 70) f.add(`B's charge moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);
  await go(ctx, b, ANCHOR, SHACK, AT.shack, "the crossing to Big Head's island");
  await converse(ctx, b, 'big head', [{ topic: 'fork of horripilation', expectInfo: INFO.fork }]);
  await mustReach(ctx, f, b, 50, "Big Head's greeting at 10 (30) and the fork (50)");
  await takeFork(ctx, f, b, null);
  await toShore(ctx, b, 150);
  await toShore(ctx, a);
  await b.waitFor(standingExpr(NETCH), 120_000, `B does not see the giant netch at ${QUEST} 50: A's kill took it from B's world`);
  await ctx.sleep(10_000);
  if (!(await a.eval(deadOrGoneExpr(NETCH)))) f.add("the giant netch floats on A's screen again (A killed it; B's copy is B's): A's kill did not hold for A");
  await killNetch(ctx, f, b);
  if ((await stageNow(a, QUEST)) !== 70) f.add(`B's kill moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);
  await toShrine(ctx, b, 150);
  await toShrine(ctx, a);
  await atStatue(ctx, b, STATUE, QUEST, 70, { what: "Sheogorath's statue (the fork)" });
  await oneEach(ctx, f, b, a, SPEAR, "Sheogorath's reward", 1);

  // --- 6. relog and the records.
  [a, b] = await closeOut(ctx, f, a, b, 'dsh', boot, { quest: QUEST, stage: 70, artifact: SPEAR, gone: FORK });
  f.check("Sheogorath's quest for two players");
  ctx.log("PASS: each character took Sheogorath's charge, its own fork from the same shack, killed its own giant netch wielding it and holds one Spear of Bitter Mercy; the records and a relog kept both");
}

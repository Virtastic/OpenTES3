// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1262: AZURA'S QUEST (DA_Azura) FOR TWO PLAYERS, Azura's Star one per character (OT3-1030, the
// full-game map's unassigned Daedric shrines). Read from Morrowind.esm and Tribunal.esm (pinned by
// server/test/s1262plan.test.ts):
//   - "Shrine of Azura": active_dae_azura runs DaedraAzura. An Activate says two lines, then writes
//     Journal DA_Azura 10 and Enables Staada (golden saint_staada) and six of Sheogorath's minions
//     on the island north of Dagon Fel (3,24, 3,23, 2,23), all disabled in the files. An Activate
//     at 20 holding "Sheogorath's Signet Ring" adds Misc_soulgem_Azura and writes 30.
//   - Staada (3,24) carries the Signet Ring and runs staadaScript: OnDeath at DA_Azura 10 writes 20.
//     She is a story actor of da_azura 20 (story-kills.json); the ring is a quest item she carries
//     (content table questCarriers), so the server pays it to her killer (quest.corpse_loot).
//   - Rayna Drolan, the wise woman, lives in her shack beside Staada; disturbing her is the quest's
//     failure (25). The run never touches her: her own script must not move either journal.
//   - Both scripts are `run: client`.
// What it proves:
//   1. A takes the charge (10); B beside A keeps no stage and its statue's locals at rest.
//   2. On the island, A sees Staada standing and B does not (FINDING: the Enable leaked).
//   3. A kills Staada with real blows (hitn:): 20, the Signet Ring A's (paid or looted); B holds
//      no ring and no stage.
//   4. Back at the statue A's Activate gives Azura's Star (30); B none.
//   5. B takes its own charge, finds its own Staada standing on the island while A sees her dead
//      or gone, kills her (20, its own ring) and is given its own Star (30). A keeps one Star.
//   6. Both relog: 30, one Star each; the stored records agree; neither journal reads 25.
// THE HOOKS: activate:, mwscript: PositionCell / Position (the voyage from the Grazelands shrine to
// the island and back: SEAM), toughen, hitn:, loot: (only when the ring was not paid).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Shrine of Azura" is a valid ?start= cell; the island's
// spot (the shack door's own arrival) is on the ground; Staada's minions do not kill a toughened
// character first; Position run in the shrine moves the player to the exterior.
// RETAIL DATA (Morrowind.esm + Tribunal.esm: Staada's record) + managed peer + TEST_HOOKS. Unrun at
// commit time.
import assert from 'node:assert/strict';
import { countOf, toughen } from './_journey.mjs';
import { RETAIL, deadOrGoneExpr, standingExpr } from './_phase.mjs';
import { TRIBUNAL, pair, sameAs, snapshotOf, stageByHook, stageWithin } from './_trib.mjs';
import { atStatue, closeOut, findings, go, oneEach, slay, stageNow, statueQuiet, takeFrom } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 55 * 60_000;
export const QUEST = 'da_azura';
export const STATUE = 'active_dae_azura';
export const STAADA = 'golden saint_staada';
export const RING = "sheogorath's signet ring";
export const STAR = 'misc_soulgem_azura';
export const RAYNA = 'rayna drolan';
export const SHRINE = 'Shrine of Azura';
export const ISLAND = '3,24';
// The shrine's arrival is its load door's; the island's is the shack door's own (outside it).
export const AT = { shrine: { x: 2999, y: 5120, z: 80 }, island: { x: 29846, y: 196906, z: 359 } };
export const ANCHOR = { 'shrine of azura': 'in_dae_hall_l_endcap_01', '3,24': 'ex_de_shack_awning_01' };
const WATCH = { quests: [QUEST], globals: [], actors: [STAADA] };

async function mustReach(ctx, f, c, stage, what) {
  if (await stageWithin(c, QUEST, stage, 60_000)) return;
  f.add(`${c.name}: ${what} did not write ${QUEST} ${stage} (engine journal ${await stageNow(c, QUEST)})`);
  await stageByHook(ctx, c, QUEST, stage, `${what} did not: FINDING above`);
}
const toIsland = (ctx, c, dx = 0) => go(ctx, c, ANCHOR, ISLAND, { ...AT.island, y: AT.island.y - dx }, 'the voyage to the island north of Dagon Fel');
const toShrine = (ctx, c, dx = 0) => go(ctx, c, ANCHOR, SHRINE, { ...AT.shrine, x: AT.shrine.x - dx }, 'the voyage back to the Grazelands shrine');

/** `c` kills Staada and holds the Signet Ring. */
async function killStaada(ctx, f, c) {
  await slay(ctx, c, STAADA, { item: RING });
  await mustReach(ctx, f, c, 20, "Staada's death (staadaScript OnDeath)");
  ctx.log(`ok: ${c.name} holds the Signet Ring (${await takeFrom(ctx, c, STAADA, RING)})`);
}

export default async function run(ctx) {
  if (!RETAIL || !TRIBUNAL) { ctx.log('SKIP: play/mwdata/Morrowind.esm + Tribunal.esm required (Staada is Tribunal.esm\'s record)'); return; }
  if (!ctx.startSimPeer('19,-8')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'daz', SHRINE);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    for (const it of [RING, STAR]) assert.equal(await countOf(c, it), 0, `${c.name} already holds ${it}`);
  }
  await Promise.all([toughen(ctx, a, 5), toughen(ctx, b, 5)]);

  // --- 1. A's charge, B beside A.
  const b0 = await snapshotOf(b, WATCH);
  await atStatue(ctx, a, STATUE, QUEST, 10, { what: "Azura's statue" });
  ctx.log("ok: A took Azura's charge (DA_Azura 10)");
  await ctx.sleep(5_000);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', "A took Azura's charge"));
  await statueQuiet(ctx, f, b, STATUE, "A took Azura's charge");

  // --- 2. the island: Staada is A's.
  await toIsland(ctx, a);
  await toIsland(ctx, b, 150);
  await a.waitFor(standingExpr(STAADA), 120_000, `A does not see Staada on the island at ${QUEST} 10 (the statue's Enable did not reach A's world)`);
  await ctx.sleep(15_000);
  if (await b.eval(standingExpr(STAADA))) f.add(`B (no ${QUEST}) sees Staada standing on the island: A's statue enabled her for everyone`);
  else ctx.log('ok: Staada stands for A and not for B');

  // --- 3. A kills her.
  await killStaada(ctx, f, a);
  await ctx.sleep(5_000);
  if ((await stageNow(b, QUEST)) !== null) f.add(`A's kill wrote B's ${QUEST}: ${await stageNow(b, QUEST)}`);
  if ((await countOf(b, RING)) !== 0) f.add('B holds the Signet Ring after A killed Staada');

  // --- 4. A's Star.
  await toShrine(ctx, a);
  await atStatue(ctx, a, STATUE, QUEST, 30, { what: "Azura's statue (the ring)" });
  await oneEach(ctx, f, a, b, STAR, "Azura's reward");
  ctx.log("ok: A holds Azura's Star (30)");

  // --- 5. B's turn, A along.
  await toShrine(ctx, b, 150);
  await atStatue(ctx, b, STATUE, QUEST, 10, { what: "Azura's statue" });
  if ((await stageNow(a, QUEST)) !== 30) f.add(`B's charge moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);
  await toIsland(ctx, b, 150);
  await toIsland(ctx, a);
  await b.waitFor(standingExpr(STAADA), 120_000, `B does not see Staada on the island at ${QUEST} 10: A's kill took her from B's world`);
  await ctx.sleep(10_000);
  if (!(await a.eval(deadOrGoneExpr(STAADA)))) f.add('Staada stands on A\'s screen again (A killed her; B\'s copy is B\'s): A\'s kill did not hold for A');
  await killStaada(ctx, f, b);
  if ((await countOf(a, RING)) !== 1) f.add(`A holds ${await countOf(a, RING)} Signet Rings after B's kill (one expected)`);
  await toShrine(ctx, b, 150);
  await toShrine(ctx, a);
  await atStatue(ctx, b, STATUE, QUEST, 30, { what: "Azura's statue (the ring)" });
  await oneEach(ctx, f, b, a, STAR, "Azura's reward", 1);

  // --- 6. relog and the records; the wise woman was never disturbed.
  [a, b] = await closeOut(ctx, f, a, b, 'daz', boot, { quest: QUEST, stage: 30, artifact: STAR });
  ctx.log(`(${RAYNA} was never approached: neither journal reads 25)`);
  f.check("Azura's quest for two players");
  ctx.log("PASS: each character took Azura's charge, killed its own Staada for its own Signet Ring and holds one Azura's Star; the records and a relog kept both");
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1266: MEPHALA'S QUEST (DA_Mephala) FOR TWO PLAYERS, the Ring of Khajiit one per character, and
// Balyn Omavel poisoned in one character's world only (OT3-1030, the full-game map's unassigned
// Daedric shrines). Read from Morrowind.esm (pinned by server/test/s1266plan.test.ts):
//   - Taros Dral in "Vivec, Arena Hidden Area": "sensitive matters" below 10 (INFO
//     1053123401240582096: 10 and a choice), choice 1 (640110986418626260: five
//     ingred_treated_bittergreen_uniq into the pack, 40).
//   - "Balmora, Balyn Omarel's House": active_cauldron_balyn runs poisonfoodScript: an Activate at 40
//     holding five petals asks "place the poison in the pot?" (a MessageBox); button 0 takes the
//     five and writes 50.
//   - active_velothi_altar_mephala (the Arena Hidden Area) runs DaedraMephala: an Activate at 50
//     adds ring_khajiit_unique, writes 60, Disables the living "balyn omavel" (Balmora, -3,-2) and
//     Enables "balyn omavel-DEAD" in his house, with his table swapped for the poisoned meal.
//   - balynScript: from 40 below 60, Balyn force-greets a character he sees within 256 of his door
//     (55, caught). The run enters his house by PositionCell, never by that door.
//   - Every script here is `run: client`.
// What it proves:
//   1. A takes Taros Dral's job by real clicks (10, choice 1: 40, the five petals); B beside A keeps
//      no stage and no petals.
//   2. In Balyn's house A poisons the pot through the cauldron's own box (button 0: 50, petals
//      gone); B there sees no box and keeps its journal.
//   3. A's Activate on Mephala's altar: the Ring (60); B none, and B's altar locals at rest.
//   4. Outside Balyn's house: Balyn is gone for A (the altar's Disable) and stands for B (FINDING:
//      one character's poisoning killed him for everyone).
//   5. B plays the same to its own Ring (its own petals, its own pot, its own Balyn); A keeps one.
//   6. Both relog: 60, one Ring each; the stored records agree.
// THE HOOKS: mwscript: PositionCell / Position (the walks between Vivec and Balmora: SEAMS),
// topic: when not offered (converse), activate:, bot:msgbox:0.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Balyn stands near his placed spot when the run looks
// (he wanders Balmora); the altar's Activate lands on a frame with SayDone (its script resets talk
// every frame; atStatue activates again).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, activate:, mwscript:, lscript:). Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, countUntil, toughen } from './_journey.mjs';
import { RETAIL, deadOrGoneExpr, standingExpr } from './_phase.mjs';
import { converse } from './_contract.mjs';
import { pair, sameAs, snapshotOf, stageByHook, stageWithin } from './_trib.mjs';
import { atStatue, boxOf, closeOut, findings, go, oneEach, stageNow, statueQuiet } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
export const QUEST = 'da_mephala';
export const TAROS = 'taros dral';
export const ALTAR = 'active_velothi_altar_mephala';
export const CAULDRON = 'active_cauldron_balyn';
export const BALYN = 'balyn omavel';
export const PETALS = 'ingred_treated_bittergreen_uniq';
export const RING = 'ring_khajiit_unique';
export const HALL = 'Vivec, Arena Hidden Area';
export const HOUSE = "Balmora, Balyn Omarel's House";
export const STREET = '-3,-2';
export const INFO = { job: '1053123401240582096', help: '640110986418626260' };
// The hall's and the house's arrivals are load doors'; the street's is near Balyn's placed spot,
// more than 256 units from his door (his balynScript's catch).
export const AT = { hall: { x: 185, y: 516, z: -410 }, house: { x: -185, y: -43, z: 89 }, street: { x: -16950, y: -11950, z: 320 } };
export const BALYN_DOOR = { x: -16501, y: -12304, z: 570 };
export const ANCHOR = { 'vivec, arena hidden area': 'furn_de_rug_01', "balmora, balyn omarel's house": 'furn_de_rug_big_05', '-3,-2': 'ex_hlaalu_b_04' };
const WATCH = { quests: [QUEST], globals: [], actors: [] };

async function mustReach(ctx, f, c, stage, what) {
  if (await stageWithin(c, QUEST, stage, 60_000)) return;
  f.add(`${c.name}: ${what} did not write ${QUEST} ${stage} (engine journal ${await stageNow(c, QUEST)})`);
  await stageByHook(ctx, c, QUEST, stage, `${what} did not: FINDING above`);
}
const to = (ctx, c, cell, key, why, dx = 0) => go(ctx, c, ANCHOR, cell, { ...AT[key], x: AT[key].x + dx }, why);

/** `c`'s job from the hiring to the Ring; `o` stands by in the hall and the house. */
async function playQuest(ctx, f, c, o, side) {
  const o0 = o ? await snapshotOf(o, WATCH) : null;
  await converse(ctx, c, TAROS, [{ topic: 'sensitive matters', expectInfo: INFO.job }, { choice: 1, expectInfo: INFO.help }], { side });
  await mustReach(ctx, f, c, 40, "Taros Dral's job (choice 1)");
  assert.equal(await countUntil(ctx, c, PETALS, (n) => n >= 5, 20_000), 5, `${c.name}: Taros Dral's five treated petals did not arrive`);
  if (o) {
    f.add(sameAs(o0, await snapshotOf(o, WATCH), o.name, `${c.name} took Taros Dral's job`));
    if ((await countOf(o, PETALS)) !== 0) f.add(`${o.name} holds treated petals after ${c.name}'s job`);
  }
  await to(ctx, c, HOUSE, 'house', "into Balyn's house in Balmora (never by his watched door)");
  if (o) await to(ctx, o, HOUSE, 'house', 'the bystander follows', 60);
  await atStatue(ctx, c, CAULDRON, QUEST, 50, { button: 0, what: "Balyn's cauldron" });
  if ((await countOf(c, PETALS)) !== 0) f.add(`${c.name} still holds ${await countOf(c, PETALS)} petals after poisoning the pot`);
  if (o) {
    const box = await boxOf(o);
    if (box?.msgbox) f.add(`${o.name} has a box up after ${c.name} poisoned the pot: ${JSON.stringify(box.msgboxText)}`);
    if ((await stageNow(o, QUEST)) !== (o0.journal[QUEST] ?? null)) f.add(`${c.name}'s poisoning moved ${o.name}'s ${QUEST} to ${await stageNow(o, QUEST)}`);
  }
  await to(ctx, c, HALL, 'hall', "back to the Morag Tong's hidden hall");
  if (o) await to(ctx, o, HALL, 'hall', 'the bystander follows', 60);
  await atStatue(ctx, c, ALTAR, QUEST, 60, { what: "Mephala's altar" });
}

/** Outside Balyn's house: gone for the poisoner, standing for `other` (until its own poisoning). */
async function balynSeen(ctx, f, poisoner, other) {
  await to(ctx, poisoner, STREET, 'street', "out to Balmora's street by Balyn's house");
  await to(ctx, other, STREET, 'street', 'the bystander follows', 120);
  await other.waitFor(standingExpr(BALYN), 120_000, 'x').then(
    () => ctx.log(`ok: Balyn Omavel stands for ${other.name}`),
    () => f.add(`Balyn Omavel is gone from ${other.name}'s Balmora after ${poisoner.name}'s poisoning: Mephala's Disable killed him for everyone`));
  if (!(await poisoner.eval(deadOrGoneExpr(BALYN)))) f.add(`Balyn Omavel still walks Balmora on ${poisoner.name}'s screen at ${QUEST} 60 (the altar's Disable did not hold)`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'dmp', HALL);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    for (const it of [PETALS, RING]) assert.equal(await countOf(c, it), 0, `${c.name} already holds ${it}`);
    await c.waitFor(standingExpr(TAROS), 180_000, `${c.name} sees Taros Dral in "${HALL}"`);
  }
  await Promise.all([toughen(ctx, a, 2), toughen(ctx, b, 2)]);

  // --- 1-3. A's job, B along.
  await playQuest(ctx, f, a, b, 0);
  await oneEach(ctx, f, a, b, RING, "Mephala's reward");
  await statueQuiet(ctx, f, b, ALTAR, "A's offering");
  ctx.log('ok: A holds the Ring of Khajiit (60)');

  // --- 4. Balyn: A's dead, B's alive.
  await balynSeen(ctx, f, a, b);

  // --- 5. B's job.
  await to(ctx, b, HALL, 'hall', "back to the Morag Tong's hidden hall");
  await playQuest(ctx, f, b, null, Math.PI);
  await oneEach(ctx, f, b, a, RING, "Mephala's reward", 1);
  if ((await stageNow(a, QUEST)) !== 60) f.add(`B's job moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);

  // --- 6. relog and the records.
  [a, b] = await closeOut(ctx, f, a, b, 'dmp', boot, { quest: QUEST, stage: 60, artifact: RING });
  f.check("Mephala's quest for two players");
  ctx.log("PASS: each character took Taros Dral's job, poisoned its own Balyn's pot and holds one Ring of Khajiit; Balyn died in the poisoner's world only; the records and a relog kept both");
}

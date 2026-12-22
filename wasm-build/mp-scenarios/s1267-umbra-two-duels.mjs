// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1267: UMBRA (MS_Umbra) FOR TWO PLAYERS: two warrior's deaths for one orc, and his sword one per
// character (OT3-1030, the full-game map's unassigned side quests). Read from Morrowind.esm (pinned
// by server/test/s1267plan.test.ts):
//   - Helviane Desele in Suran ("latest rumors" at MS_Umbra 0, INFO 2102521282120885888: 10).
//   - Umbra, alone on a hill east of Suran (7,-7): "name is unimportant" (202192173398937963: 20);
//     "die like a warrior" (1069934151909518569: 30 and a choice); choice 1 (92389111277639271: 40,
//     SetFight 100, StartCombat Player, Goodbye), choice 2 (6380274872805310243: 50, he lives).
//   - He carries longsword_umbra_unique (the content table's quest carrier: his killer is paid it).
//   - UNLIKE the Daedric quests' actors, NO script writes a stage on his death: story-kills.json does
//     not list him, so nothing in the tables marks him a story actor whose death is one character's.
//     The stage after the duel is the 40 his choice wrote.
// What it proves:
//   1. Both hear the rumour from Helviane (10 each, each its own).
//   2. On the hill A takes Umbra's challenge by real clicks (20, 30, choice 1: 40); B, beside A at
//      10, is not attacked by him (FINDING: A's SetFight/StartCombat turned him on B).
//   3. A kills him with real blows (hitn:) and holds his sword (paid or looted); B holds no sword
//      and its journal does not move.
//   4. THE QUESTION THIS SCENARIO ASKS: does Umbra still stand, peaceful, for B? A shared NPC whose
//      death is not a quest stage dies for everyone unless the phase layer forks him on A's quest
//      (MS_Umbra 40's SetFight is a fact of A's). A FINDING when B finds a corpse or nothing: B can
//      then never meet him, and his sword is A's alone in the whole world.
//   5. When he stands for B: B takes the same challenge (20, 30, choice 1: 40), kills its own Umbra
//      and holds its own sword; A keeps one.
//   6. Both relog: A at 40 with the sword, B at 40 (or its last stage) with what it won; the stored
//      records agree.
// THE HOOKS: mwscript: Position (the walk from Suran up the hill: SEAM), topic: when not offered
// (converse), toughen (Umbra is a master swordsman), hitn:, loot: (only when the sword was not paid).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the hill's arrival is on the ground beside Umbra; a
// toughened character outlasts him.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, hitn:, loot:). Unrun at commit time.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { countOf, toughen } from './_journey.mjs';
import { RETAIL, ROOT, deadOrGoneExpr, standingExpr } from './_phase.mjs';
import { converse } from './_contract.mjs';
import { goodbye } from './_dialogue.mjs';
import { MARKS, inDialogue, pair, relogBoth, stageByHook, stageWithin, stored, storedHas, storedStage } from './_trib.mjs';
import { findings, go, oneEach, slay, stageNow, takeFrom } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const QUEST = 'ms_umbra';
export const UMBRA = 'umbra';
export const HELVIANE = 'helviane desele';
export const SWORD = 'longsword_umbra_unique';
export const HOUSE = "Suran, Desele's House of Earthly Delights";
export const HILL = '7,-7';
export const INFO = {
  rumour: '2102521282120885888', name: '202192173398937963', warrior: '1069934151909518569',
  fight: '92389111277639271', spare: '6380274872805310243',
};
/** BM_Rumors 50: "there is now a boat in Khuul"; its Frostmoth rumour wants BM_Rumors < 50. */
export const BM_HEARD = 50;
export const AT = { hill: { x: 61200, y: -52100, z: 2800 } };
export const ANCHOR = { "suran, desele's house of earthly delights": 'furn_de_p_bookshelf_01', '7,-7': 'terrain_rock_ma_59' };

async function mustReach(ctx, f, c, stage, what) {
  if (await stageWithin(c, QUEST, stage, 60_000)) return;
  f.add(`${c.name}: ${what} did not write ${QUEST} ${stage} (engine journal ${await stageNow(c, QUEST)})`);
  await stageByHook(ctx, c, QUEST, stage, `${what} did not: FINDING above`);
}
/** `c` meets Umbra and takes his challenge: 20, 30, choice 1 (40). */
async function challenge(ctx, f, c, side) {
  await converse(ctx, c, UMBRA, [
    { topic: 'name is unimportant', expectInfo: INFO.name },
    { topic: 'die like a warrior', expectInfo: INFO.warrior },
    { choice: 1, expectInfo: INFO.fight },
  ], { side, keepOpen: true });
  if (await inDialogue(c)) await goodbye(c).catch(() => {}); // his choice ends in Goodbye
  await mustReach(ctx, f, c, 40, "Umbra's challenge (choice 1)");
}
const hpOf = async (c) => Number(String(await c.eval('window.omw.state.selfStats||""')).split('/')[0]) || 0;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('6,-7')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'umb', HOUSE);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    assert.equal(await countOf(c, SWORD), 0, `${c.name} already holds Umbra's sword`);
    await c.waitFor(standingExpr(HELVIANE), 180_000, `${c.name} sees Helviane Desele`);
  }

  // --- 1. the rumour, each its own.
  // OT3-1030 (s1267 on 68b76f61): WITH BLOODMOON LOADED, HELVIANE TELLS OF FORT FROSTMOTH FIRST.
  // Bloodmoon's "latest rumors" INFO 29678150921094025770 (BM_Rumors < 50, no speaker filter) is
  // linked in at the 6th place of the topic, Helviane's Umbra rumour at the 213th, so every NPC
  // gives the Frostmoth rumour until BM_Rumors reaches 50 (the boat from Khuul): the game's own
  // order, as the engine answered. A character who has heard of the boat hears hers: SEAM.
  if (existsSync(join(ROOT, 'play', 'mwdata', 'Bloodmoon.esm'))) {
    for (const c of [a, b]) await stageByHook(ctx, c, 'bm_rumors', BM_HEARD, "Bloodmoon's Fort Frostmoth rumour comes before Helviane's until the boat from Khuul is known");
  }
  await converse(ctx, a, HELVIANE, [{ topic: 'latest rumors', expectInfo: INFO.rumour }], { side: 0 });
  await converse(ctx, b, HELVIANE, [{ topic: 'latest rumors', expectInfo: INFO.rumour }], { side: Math.PI });
  for (const c of [a, b]) await mustReach(ctx, f, c, 10, "Helviane's rumour");
  await Promise.all([toughen(ctx, a, 5), toughen(ctx, b, 5)]);

  // --- 2. the hill: A's challenge, B beside A.
  await go(ctx, a, ANCHOR, HILL, AT.hill, 'the walk up the hill east of Suran');
  await go(ctx, b, ANCHOR, HILL, { ...AT.hill, x: AT.hill.x - 150 }, 'the bystander follows');
  for (const c of [a, b]) await c.waitFor(standingExpr(UMBRA), 120_000, `${c.name} sees Umbra on the hill`);
  const hpB0 = await hpOf(b);
  await challenge(ctx, f, a, 0);

  // --- 3. A's duel.
  await slay(ctx, a, UMBRA, { item: SWORD });
  ctx.log(`ok: A holds Umbra's sword (${await takeFrom(ctx, a, UMBRA, SWORD)})`);
  await oneEach(ctx, f, a, b, SWORD, "A's duel");
  if ((await stageNow(b, QUEST)) !== 10) f.add(`A's duel moved B's ${QUEST} to ${await stageNow(b, QUEST)}`);
  if ((await hpOf(b)) < hpB0 - 20) f.add(`B (at ${QUEST} 10, never challenged him) lost health during A's duel (${hpB0} -> ${await hpOf(b)}): A's StartCombat turned Umbra on B`);

  // --- 4. does he stand for B?
  await ctx.sleep(8_000);
  const forB = await b.waitFor(standingExpr(UMBRA), 30_000, 'x').then(() => true, () => false);
  if (!forB) {
    f.add(`Umbra is dead or gone on B's screen after A's duel: his death was shared (no story-kill entry, no fork), so B can never meet him and his sword is A's alone in the world`);
  } else {
    ctx.log('ok: Umbra stands for B after A killed him');
    if (!(await a.eval(deadOrGoneExpr(UMBRA)))) f.add("Umbra stands on A's screen again after A killed him");
    // --- 5. B's duel.
    await challenge(ctx, f, b, Math.PI);
    await slay(ctx, b, UMBRA, { item: SWORD });
    ctx.log(`ok: B holds its own sword (${await takeFrom(ctx, b, UMBRA, SWORD)})`);
    await oneEach(ctx, f, b, a, SWORD, "B's duel", 1);
  }
  if ((await stageNow(a, QUEST)) !== 40) f.add(`A's ${QUEST} reads ${await stageNow(a, QUEST)} after B's turn (40 expected)`);

  // --- 6. relog and the records.
  const stageB = await stageNow(b, QUEST), swordB = await countOf(b, SWORD);
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'umb', boot);
  assert.equal(await stageNow(a, QUEST), 40, `A's journal after the relog: ${await stageNow(a, QUEST)}`);
  assert.equal(await stageNow(b, QUEST), stageB, `B's journal after the relog: ${await stageNow(b, QUEST)} (was ${stageB})`);
  if ((await countOf(a, SWORD)) !== 1) f.add(`A came back with ${await countOf(a, SWORD)} swords`);
  if ((await countOf(b, SWORD)) !== swordB) f.add(`B came back with ${await countOf(b, SWORD)} swords (had ${swordB})`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 40, `A's stored ${QUEST}: ${storedStage(sa, QUEST)}`);
  assert.equal(storedStage(sb, QUEST), stageB, `B's stored ${QUEST}: ${storedStage(sb, QUEST)}`);
  if (!storedHas(sa, SWORD)) f.add("A's stored record holds no sword");
  if (swordB && !storedHas(sb, SWORD)) f.add("B's stored record holds no sword");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('Umbra for two players');
  ctx.log("PASS: each character heard of Umbra, gave him a warrior's death in its own world and holds his sword; the records and a relog kept both");
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1263: MALACATH'S QUEST (DA_Malacath) FOR TWO PLAYERS, the Helm of Oreyn Bearclaw one per
// character, by both of its paths (OT3-1030, the full-game map's unassigned Daedric shrines). Read
// from Morrowind.esm (pinned by server/test/s1263plan.test.ts):
//   - "Assurdirapal, Inner Shrine": active_dae_malacath runs DaedraMalacath. An Activate below 10
//     says the charge, sets the statue's own local `State` to 10, writes DA_Malacath 10, AddTopics
//     "Oreyn Bearclaw" and "Kharag gro-Khar" and Enables Farvyn Oreyn, his two guards and two dead
//     netches (-8,2, -9,2: all disabled in the files). At 60 an Activate gives the Helm
//     (helm_bearclaw_unique) and writes 70 -- ONLY IF THE STATUE'S `State` STILL READS 10.
//   - the rumour chain: any Vivec NPC without a NoLore local, "oreyn bearclaw" (INFO
//     262414732219459819: 20) and "farvyn oreyn" (46782757314215472: 30) -- Achel in the St. Olms
//     canal; in Gnaar Mok, Almse Arenim's "farvyn oreyn" (29218143373270011561: 40); Farvyn's own
//     "kharag gro-khar" (5135287642595727737: 50 and a choice), choice 1 (169152906840735393: his two
//     guards StartCombat Player).
//   - Farvyn Oreyn (-8,2) runs farvynScript: OnDeath at DA_Malacath >= 10 writes 60. He is a story
//     actor of da_malacath 60. Every script here is `run: client`.
// What it proves:
//   1. A takes the charge (10); B beside A keeps no stage and its own statue's `State` and `talk` at
//      0 (FINDING otherwise: a shared statue local would leave B's statue past its intro forever).
//   2. A plays the rumour chain by real dialogue clicks (20, 30, 40) and confronts Farvyn (50,
//      choice 1); B, beside A at Farvyn's camp, does not see him (FINDING: A's Enable leaked).
//   3. A kills him with real blows (60); B's journal does not move.
//   4. A LOGS OUT AND IN before the reward, then activates the statue: the Helm (70) needs the
//      statue's `State` 10 from A's charge, so it is the proof that a client script's object local
//      survives a relog (FINDING when it does not: the Helm is then out of reach for good; the run
//      goes on with the hooks, logged).
//   5. B takes the short path the data allows: its own charge (10), straight to Farvyn's camp, where
//      Farvyn stands for B (A's kill is A's) and lies dead or gone for A; B kills him (10 -> 60,
//      farvynScript's >= 10) and is given its own Helm (70). A keeps one Helm.
//   6. Both relog: 70, one Helm each; the stored records agree.
// THE HOOKS: activate:, mwscript: PositionCell / Position (the walks between Assurdirapal, Vivec,
// Gnaar Mok and Farvyn's camp: SEAMS), topic: when a topic is not offered (converse), toughen (the
// guards' glass and bonemold), hitn:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Assurdirapal, Inner Shrine" is a valid ?start= cell;
// the camp's arrival is on the ground beside Farvyn; a toughened character outlasts his guards.
// RETAIL DATA + managed peer + TEST_HOOKS (activate:, mwscript:, bot:, hitn:, lscript:). Unrun at
// commit time.
import assert from 'node:assert/strict';
import { countOf, give, relogFresh, toughen } from './_journey.mjs';
import { RETAIL, deadOrGoneExpr, standingExpr } from './_phase.mjs';
import { converse } from './_contract.mjs';
import { sameAs, seam, snapshotOf, stageByHook, stageWithin } from './_trib.mjs';
import { SAY_MS, atStatue, pairCleared, closeOut, findings, go, oneEach, slay, stageNow, statueQuiet } from './_daedric.mjs';
import { localsOf } from './_mwread.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const QUEST = 'da_malacath';
export const STATUE = 'active_dae_malacath';
export const FARVYN = 'farvyn oreyn';
// OT3-1602 (bada13b8, both renderers): Farvyn's two guards take his side at the confession ("@dialogue:farvyn
// oreyn" combat on both) and outlive him. Vala Herennius's glass stormsword (35-70 a blow) and Dreynis
// Nothro's poisonbloom and shockbloom took a 395-hp A down in about ten seconds: once after A's relog
// (the guards were still on A at the camp; the death's respawn to Vivec then undid toShrine's move),
// once in the 30 s privateKillProof waited. A player who kills the false hero kills his guards too.
const GUARDS = ['vala herennius', 'dreynis nothro'];
async function clearGuards(ctx, c) {
  for (const g of GUARDS) {
    if (await c.eval(standingExpr(g))) await slay(ctx, c, g);
    else ctx.log(`  ${g} is not standing on ${c.name}'s screen: nothing to clear`);
  }
}
export const HELM = 'helm_bearclaw_unique';
export const SHRINE = 'Assurdirapal, Inner Shrine';
export const CANAL = 'Vivec, St. Olms Canal South-Three';
export const MANOR = 'Gnaar Mok, Arenim Manor';
export const CAMP = '-8,2';
export const INFO = {
  rumour: '262414732219459819', vivec: '46782757314215472', almse: '29218143373270011561',
  confront: '5135287642595727737', behest: '169152906840735393',
};
// Each interior arrival is a load door's; the camp's is beside Farvyn (-65116, 21710, 117).
export const AT = {
  shrine: { x: 4949, y: 4348, z: 14800 }, canal: { x: 9, y: -12, z: -33 }, manor: { x: 3820, y: 4341, z: 8680 },
  camp: { x: -64950, y: 21800, z: 220 },
};
export const ANCHOR = {
  'assurdirapal, inner shrine': 'in_dae_platform_stairs', 'vivec, st. olms canal south-three': 'in_velothismall_dj_01',
  'gnaar mok, arenim manor': 'furn_de_r_bench_01', '-8,2': 'flora_bc_tree_04',
};
const WATCH = { quests: [QUEST], globals: [], actors: [FARVYN] };

async function mustReach(ctx, f, c, stage, what) {
  if (await stageWithin(c, QUEST, stage, 60_000)) return;
  f.add(`${c.name}: ${what} did not write ${QUEST} ${stage} (engine journal ${await stageNow(c, QUEST)})`);
  await stageByHook(ctx, c, QUEST, stage, `${what} did not: FINDING above`);
}
const toShrine = (ctx, c, dx = 0) => go(ctx, c, ANCHOR, SHRINE, { ...AT.shrine, x: AT.shrine.x - dx }, 'the walk back to Assurdirapal');
const toCamp = (ctx, c, dx = 0) => go(ctx, c, ANCHOR, CAMP, { ...AT.camp, y: AT.camp.y + dx }, "the walk to Farvyn Oreyn's camp near Gnaar Mok");

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('0,21')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pairCleared(ctx, 'dml', SHRINE);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    assert.equal(await countOf(c, HELM), 0, `${c.name} already holds the Helm`);
  }
  await Promise.all([toughen(ctx, a, 6), toughen(ctx, b, 6)]);

  // --- 1. A's charge, B beside A.
  const b0 = await snapshotOf(b, WATCH);
  await atStatue(ctx, a, STATUE, QUEST, 10, { what: "Malacath's statue" });
  const la = await localsOf(a, STATUE).catch(() => null);
  ctx.log(`ok: A took Malacath's charge (DA_Malacath 10; A's statue locals ${JSON.stringify(la?.vars ?? null)})`);
  await ctx.sleep(5_000);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', "A took Malacath's charge"));
  await statueQuiet(ctx, f, b, STATUE, "A took Malacath's charge");

  // --- 2. the rumour chain and the confrontation, by A's clicks.
  await go(ctx, a, ANCHOR, CANAL, AT.canal, "the walk to Vivec (\"the city where the Man-God lives\")");
  await converse(ctx, a, 'achel', [{ topic: 'oreyn bearclaw', expectInfo: INFO.rumour }, { topic: 'farvyn oreyn', expectInfo: INFO.vivec }]);
  await mustReach(ctx, f, a, 30, "Achel's rumours");
  await go(ctx, a, ANCHOR, MANOR, AT.manor, 'the walk to Gnaar Mok');
  await converse(ctx, a, 'almse arenim', [{ topic: 'farvyn oreyn', expectInfo: INFO.almse }]);
  await mustReach(ctx, f, a, 40, "Almse Arenim's word");
  await go(ctx, a, ANCHOR, CAMP, AT.camp, "the walk out to Farvyn Oreyn's camp");
  await toCamp(ctx, b, 150);
  await a.waitFor(standingExpr(FARVYN), 120_000, `A does not see Farvyn Oreyn at his camp at ${QUEST} 40 (the statue's Enable did not reach A's world)`);
  await ctx.sleep(10_000);
  if (await b.eval(standingExpr(FARVYN))) f.add(`B (no ${QUEST}) sees Farvyn Oreyn standing at his camp: A's statue enabled him for everyone`);
  else ctx.log('ok: Farvyn Oreyn stands for A and not for B');
  await converse(ctx, a, FARVYN, [{ topic: 'kharag gro-khar', expectInfo: INFO.confront }, { choice: 1, expectInfo: INFO.behest }]);
  await mustReach(ctx, f, a, 50, "Farvyn's confession");

  // --- 3. A kills him.
  await slay(ctx, a, FARVYN);
  await mustReach(ctx, f, a, 60, "Farvyn Oreyn's death (farvynScript OnDeath)");
  await clearGuards(ctx, a);
  await ctx.sleep(5_000);
  if ((await stageNow(b, QUEST)) !== null) f.add(`A's kill wrote B's ${QUEST}: ${await stageNow(b, QUEST)}`);

  // --- 4. A relogs, then the Helm: the statue's State must have survived.
  a = await relogFresh(ctx, a, 'dml-a', boot);
  assert.equal(await stageNow(a, QUEST), 60, `A's journal after the relog: ${await stageNow(a, QUEST)}`);
  await toShrine(ctx, a);
  const kept = await localsOf(a, STATUE).catch(() => null);
  ctx.log(`A's statue locals after the relog: ${JSON.stringify(kept?.vars ?? null)}`);
  const helmed = await atStatue(ctx, a, STATUE, QUEST, 70, { what: "Malacath's statue (the false hero dead)", budgetMs: Math.min(SAY_MS, 200_000) })
    .then(() => true, (e) => { ctx.log(`  ${e.message}`); return false; });
  if (!helmed) {
    f.add(`A's Activate at ${QUEST} 60 after a relog gave no Helm: DaedraMalacath wants its State 10 from the charge and A's statue reads ${JSON.stringify(kept?.vars ?? null)} (a client script's object local did not survive the relog; the Helm is out of reach for good)`);
    await stageByHook(ctx, a, QUEST, 70, 'the statue did not: FINDING above');
    seam(ctx, a, `${HELM} given with give: (the statue did not: FINDING above)`);
    await give(ctx, a, HELM, 1);
  }
  await oneEach(ctx, f, a, b, HELM, "Malacath's reward");

  // --- 5. B's short path, A along.
  await toShrine(ctx, b, 150);
  await atStatue(ctx, b, STATUE, QUEST, 10, { what: "Malacath's statue" });
  if ((await stageNow(a, QUEST)) !== 70) f.add(`B's charge moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);
  await toCamp(ctx, b, 150);
  await toCamp(ctx, a);
  await b.waitFor(standingExpr(FARVYN), 120_000, `B does not see Farvyn Oreyn at ${QUEST} 10: A's kill took him from B's world`);
  await ctx.sleep(10_000);
  if (!(await a.eval(deadOrGoneExpr(FARVYN)))) f.add("Farvyn Oreyn stands on A's screen again (A killed him; B's copy is B's): A's kill did not hold for A");
  await slay(ctx, b, FARVYN);
  await mustReach(ctx, f, b, 60, "Farvyn Oreyn's death (farvynScript OnDeath, from 10)");
  await clearGuards(ctx, b);
  if ((await stageNow(a, QUEST)) !== 70) f.add(`B's kill moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);
  await toShrine(ctx, b, 150);
  await toShrine(ctx, a);
  await atStatue(ctx, b, STATUE, QUEST, 70, { what: "Malacath's statue (the false hero dead)" });
  await oneEach(ctx, f, b, a, HELM, "Malacath's reward", 1);

  // --- 6. relog and the records.
  [a, b] = await closeOut(ctx, f, a, b, 'dml', boot, { quest: QUEST, stage: 70, artifact: HELM });
  f.check("Malacath's quest for two players");
  ctx.log("PASS: A ended the false hero by the rumour chain and B by the short path, each with its own Farvyn Oreyn, and each holds one Helm of Oreyn Bearclaw; A's statue kept its State across a relog; the records and a relog kept both");
}

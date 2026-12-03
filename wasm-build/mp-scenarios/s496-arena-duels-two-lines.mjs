// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s496: THE VIVEC ARENA'S LINE-END DUELS FOR TWO PLAYERS: THE LEGION'S GRANDMASTER AND THE MAGES'
// ARCH-MAGE IN ONE PIT (OT3-1030: the whole faction line for two players). Four faction lines and
// the main quest end in the same place: the "Vivec, Arena Pit", where vivecArenaScript (on the
// hidden ring common_ring_01_arena, run on CellChanged) PositionCells the character's opponent into
// the pit, sets Fight 100 and StartCombat Player, and holds the GLOBAL DuelActive while the duel
// lasts: Varus Vatinius (IL_Grandmaster 10), Trebonius Artorius (MG_Guildmaster 50), Bolvyn Venim
// (HR_Archmaster 50 and B5_VenimHort 30), Garding (HH_BeroSupport 50). The opponent's own script
// (varusVantiniusScript, treboniusScript) ends the line on his OnDeath when the PC is in the arena:
// DuelActive 0, PCRaiseRank, the last journal stage. In a shared world each of these is one
// actor, one ring and one global, met by every character who reaches the line's end.
// The ids, read from Morrowind.esm (pinned by server/test/s496plan.test.ts):
//   A (Legion): Varus Vatinius in "Ebonheart, Grand Council Chambers", "duel" = INFO
//        12471230961806416009: IL_Grandmaster 10. In the pit, varusVantiniusScript's OnDeath:
//        PCRaiseRank "Imperial Legion", IL_Grandmaster 100.
//   B (Mages): Trebonius Artorius in "Vivec, Guild of Mages", "arch-mage" = INFO
//        30086127161063612895 (Mages Guild members: the menu "I will meet you in the Arena." 1),
//        choice 1 = INFO 36622168230729808: MG_Guildmaster 50. In the pit, treboniusScript's
//        OnDeath: PCRaiseRank "Mages Guild" twice, MG_Guildmaster 100.
// What it proves:
//   1. A takes the duel by real clicks, enters the pit (B waits in the Guild of Mages, Trebonius's
//      hall): Varus is brought into the pit for A, and A kills him with real blows through the
//      peer (hitn:): IL_Grandmaster 100 and A's rank rises (FINDING otherwise: the OnDeath ran for a
//      PC that was not A). B's journal and ranks do not move, and Trebonius still stands in B's
//      hall (the ring moved A's opponent only).
//   2. B takes Trebonius's challenge by real clicks and enters the pit while A is still there:
//      Trebonius is brought in for B (A's finished duel and DuelActive do not stop B's: the global
//      is the character's, FINDING otherwise), B kills him: MG_Guildmaster 100, two ranks. A is not
//      attacked by B's opponent (A's health holds; FINDING otherwise) and A's journal and ranks do
//      not move.
//   3. Both relog: A at IL 100, B at MG 100; the stored records agree.
// THE SEAMS (logged): the lines before their last step (faction: at the line's rank, quest: for the
// stages the plans read before it), the trips (mwscript: PositionCell on a door of the hall left),
// toughen (a fresh character against a faction head).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Ebonheart, Grand Council Chambers" is a valid ?start=
// cell; vivecArenaScript runs for the arriving character when the PositionCell lands it in the
// pit (the peer holds the pit; CellChanged is the arriving client's); if the opponent is never
// brought in, the run fetches him with the matrix's own PositionCell line and says so (FINDING).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, mwscript:, hitn:). Unrun at commit
// time.
import assert from 'node:assert/strict';
import { barsOf, countOf, factionOf, hasExpr, toughen } from './_journey.mjs';
import { handOver, scriptMove } from './_contract.mjs';
import { RETAIL, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, runLine, seam, stageByHook, stageNow, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
export const LEGION = { faction: 'imperial legion', rank: 9, quest: 'il_grandmaster', npc: 'varus vatinius', before: [] };
export const MAGES = { faction: 'mages guild', rank: 9, quest: 'mg_guildmaster', npc: 'trebonius artorius', before: [['mg_guildmaster', 20], ['mg_telvanni', 10]] };
export const INFO = { duel: '12471230961806416009', archmage: '30086127161063612895', meet: '36622168230729808' };
// Arrival spots (beside each speaker's placed spot; in the pit by its door, away from the centre
// (1,1,-325) where vivecArenaScript puts the opponent) and a door of each hall for the script line.
export const HALL = {
  council: { name: 'Ebonheart, Grand Council Chambers', at: [-301, -255, 403], via: 'in_impsmall_loaddoor_01' },
  mages: { name: 'Vivec, Guild of Mages', at: [-200, 263, -720], via: 'in_velothismall_ndoor_01' },
  pit: { name: 'Vivec, Arena Pit', at: [15, 640, -315], via: 'ex_velothi_loaddoor_01' },
};
const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const rankOf = async (c, faction) => Number(String((await factionOf(c, faction)) ?? '0|').split('|')[0]) || 0;

async function moveTo(ctx, c, from, to) {
  const [x, y, z] = to.at;
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the walk and the travel between are not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x} ${y} ${z} 0 "${to.name}"`, re(to), `placed in ${to.name}`);
}

async function lineEnd(ctx, c, g) {
  seam(ctx, c, `${g.faction} rank ${g.rank} by the faction: hook (the line before its last step is the s710 matrix's)`);
  await c.cmd(`faction:${g.faction}:${g.rank}`);
  for (const until = Date.now() + 30_000; Date.now() < until && (await rankOf(c, g.faction)) < g.rank;) await ctx.sleep(1_000);
  assert.ok((await rankOf(c, g.faction)) >= g.rank, `${c.name} is not ${g.faction} rank ${g.rank} after the faction: hook`);
  for (const [q, st] of g.before) await stageByHook(ctx, c, q, st, 'a stage the plans read before the last step');
}

/** Into the Legion's uniform before Varus is spoken to (OT3-1474; s482, s1145): his Greeting 1 INFO
 *  2350315055279237208 ("You're out of uniform. Talk to me when you're serious." + Goodbye) answers
 *  any Legion member at a rank difference <= 1 while the GLOBAL WearingLegionUni is 0, so a rank 9
 *  member out of uniform never reaches "duel" (the 91d737a5 sweep: goodbye-only). The join's
 *  cuirass, equipped (LegionUniform OnPCEquip -> WearingLegionUni 1); gvar: only if it did not. */
async function dress(ctx, c) {
  if ((await countOf(c, 'imperial_chain_cuirass')) < 1) await handOver(ctx, c, 'imperial_chain_cuirass', 1, "Darius's join gives it (s482); the join is not played");
  await c.cmd('equip:imperial_chain_cuirass:1');
  const worn = await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, 'uniform').then(() => true, () => false);
  if (!worn) {
    seam(ctx, c, 'the equipped imperial_chain_cuirass did not set WearingLegionUni 1 (LegionUniform OnPCEquip); set with gvar:');
    await c.cmd('gvar:WearingLegionUni:1');
    await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, `${c.name}: WearingLegionUni 1`);
  }
}

/** In the pit: the opponent vivecArenaScript should have brought in for `c`. Fetched with the
 *  matrix's PositionCell line when he never comes (FINDING). */
async function opponentIn(ctx, c, npc, f) {
  const came = await c.waitFor(standingExpr(npc), 60_000, 'x').then(() => true, () => false);
  if (came) { ctx.log(`ok: vivecArenaScript brought ${npc} into the pit for ${c.name}`); return; }
  f.add(`${npc} was not brought into the Arena Pit for ${c.name} (vivecArenaScript on CellChanged; DuelActive ${await c.eval('(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()==="duelactive")return g[k];return "unset";})()')})`);
  seam(ctx, c, `${npc} fetched into the pit with PositionCell (the ring did not bring him)`);
  await runLine(ctx, c, HALL.pit.via, `${JSON.stringify(npc)}->PositionCell 1 1 -325 270 "${HALL.pit.name}"`);
  await c.waitFor(standingExpr(npc), 60_000, `${c.name} sees ${npc} in the pit even after the fetch`);
}

async function duel(ctx, c, g, f) {
  const r0 = await rankOf(c, g.faction);
  const k = await killUntil(ctx, c, g.npc, { dmg: 400, every: 1_500, budgetMs: 300_000 });
  assert.ok(k.n >= 0, `${c.name} never killed ${g.npc} in the pit (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await reaches(c, g.quest, 100, `${g.npc}'s death in the arena (his script's OnDeath)`, 60_000);
  for (const until = Date.now() + 20_000; Date.now() < until && (await rankOf(c, g.faction)) <= r0;) await ctx.sleep(1_000);
  if ((await rankOf(c, g.faction)) <= r0) f.add(`${c.name}'s ${g.faction} rank did not rise when ${g.npc} died (${r0}): his OnDeath PCRaiseRank reached another PC`);
  ctx.log(`ok: ${c.name} won the arena duel: ${g.quest} 100, ${g.faction} rank ${r0} -> ${await rankOf(c, g.faction)} (${k.n} blows)`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('2,-11')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'ar', HALL.council.name);
  for (const c of [a, b]) await c.waitFor(standingExpr(LEGION.npc), 180_000, `${c.name} sees ${LEGION.npc} in "${HALL.council.name}"`);
  await lineEnd(ctx, a, LEGION);
  await lineEnd(ctx, b, MAGES);
  await Promise.all([toughen(ctx, a, 5), toughen(ctx, b, 5)]);
  const watchB = async () => ({ il: await stageNow(b, LEGION.quest), mg: await stageNow(b, MAGES.quest), legion: await rankOf(b, LEGION.faction), mages: await rankOf(b, MAGES.faction) });

  // --- 1. A's duel; B waits in Trebonius's hall.
  await dress(ctx, a);
  await converse(ctx, a, LEGION.npc, [{ topic: 'duel', expectInfo: INFO.duel }]);
  await reaches(a, LEGION.quest, 10, `Varus's challenge (INFO ${INFO.duel})`);
  await moveTo(ctx, b, HALL.council, HALL.mages);
  await b.waitFor(standingExpr(MAGES.npc), 120_000, `B sees ${MAGES.npc} in "${HALL.mages.name}"`);
  const b0 = await watchB();
  await moveTo(ctx, a, HALL.council, HALL.pit);
  await opponentIn(ctx, a, LEGION.npc, f);
  await duel(ctx, a, LEGION, f);
  await ctx.sleep(4_000);
  const b1 = await watchB();
  if (JSON.stringify(b1) !== JSON.stringify(b0)) f.add(`A's duel moved B: ${JSON.stringify(b0)} -> ${JSON.stringify(b1)}`);
  if (!(await b.eval(standingExpr(MAGES.npc)))) f.add(`${MAGES.npc} left B's hall while A fought in the pit: the ring moved B's opponent for A`);

  // --- 2. B's duel, A still in the pit.
  await converse(ctx, b, MAGES.npc, [{ topic: 'arch-mage', expectInfo: INFO.archmage }, { choice: 1, expectInfo: INFO.meet }]);
  await reaches(b, MAGES.quest, 50, `Trebonius's challenge (INFO ${INFO.meet})`);
  const a0 = { il: await stageNow(a, LEGION.quest), mg: await stageNow(a, MAGES.quest), legion: await rankOf(a, LEGION.faction), mages: await rankOf(a, MAGES.faction) };
  const hpA0 = await barsOf(a);
  await moveTo(ctx, b, HALL.mages, HALL.pit);
  await opponentIn(ctx, b, MAGES.npc, f);
  await duel(ctx, b, MAGES, f);
  await ctx.sleep(4_000);
  const a1 = { il: await stageNow(a, LEGION.quest), mg: await stageNow(a, MAGES.quest), legion: await rankOf(a, LEGION.faction), mages: await rankOf(a, MAGES.faction) };
  if (JSON.stringify(a1) !== JSON.stringify(a0)) f.add(`B's duel moved A: ${JSON.stringify(a0)} -> ${JSON.stringify(a1)}`);
  const hpA1 = await barsOf(a);
  if (hpA0 && hpA1 && hpA1.c < hpA0.c * 0.9) f.add(`A lost health in the pit during B's duel (${hpA0.c} -> ${hpA1.c}): B's opponent fought A`);
  ctx.log(`arena kills on the server: ${JSON.stringify(srvEvents(ctx, 'phase.fork').filter((e) => [LEGION.npc, MAGES.npc].includes(String(e.refId).toLowerCase())).map((e) => `${e.refId} fork by ${e.attacker}`))}`);

  // --- 3. relog, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'ar', boot);
  assert.equal(await stageNow(a, LEGION.quest), 100, `A's ${LEGION.quest} after the relog`);
  assert.equal(await stageNow(b, MAGES.quest), 100, `B's ${MAGES.quest} after the relog`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, LEGION.quest), 100, `A's stored ${LEGION.quest}`);
  assert.equal(storedStage(sb, MAGES.quest), 100, `B's stored ${MAGES.quest}`);
  if (storedStage(sa, MAGES.quest) !== undefined) f.add(`A's stored record holds ${MAGES.quest} ${storedStage(sa, MAGES.quest)}`);
  if (storedStage(sb, LEGION.quest) !== undefined) f.add(`B's stored record holds ${LEGION.quest} ${storedStage(sb, LEGION.quest)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("the Vivec Arena's line-end duels for two players");
  ctx.log("PASS: A won the Legion's Grandmaster duel and B the Mages' Arch-Mage duel in the one Vivec Arena Pit, each against its own opponent, neither moving the other's line");
}

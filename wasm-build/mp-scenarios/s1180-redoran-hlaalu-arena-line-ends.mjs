// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1180: TWO GREAT HOUSE LINE ENDS IN THE ONE VIVEC ARENA PIT, FOR TWO PLAYERS (OT3-1030: the
// whole House lines for two players; docs/FULLGAME-COVERAGE.md had no scenario for the Redoran or
// the Hlaalu line end). The machinery is s496's: vivecArenaScript on the pit's hidden ring
// (common_ring_01_arena) PositionCells the CHARACTER'S opponent in on CellChanged under the GLOBAL
// DuelActive, and the opponent's own script ends the line. Two of its six blocks are the Houses':
//   REDORAN, the Archmaster duel. Bolvyn Venim ("Ald-ruhn, Venim Manor Private Quarters") greets a
//        Redoran of rank 9 (1-based; pcRank 8) who holds HR_Stronghold >= 200, HR_ArobarKidnap
//        >= 100 and HR_CalderaDisrupt >= 100 with INFO 2568538921732419020 ("greeting 5"):
//        Journal HR_Archmaster 50, Goodbye. In the pit the ring brings him in at HR_Archmaster
//        == 50 and bolvynScript's OnDeath (PC in the pit) sets DuelActive 0, PCRaiseRank
//        "Redoran" and HR_Archmaster 70 (Archmaster). Outside the pit his death sets the story
//        global RedoranMurdered (1, or 2 for a murder): an arena kill must leave it unset.
//   HLAALU, Dram Bero's support on the council (HH_BeroSupport, the Councilman step). Crassius
//        Curio ("Vivec, Curio Manor"), "dram bero" (HH_DestroyTelUvirith >= 100) = INFO
//        2300314513237558541: HH_BeroSupport 10. Dram Bero ("Vivec, St. Olms Haunted Manor"),
//        "support on the council" (>= 10, no B6_BeroHort) = INFO 5625214941255225342, a menu;
//        choice 1 = INFO 2861326008142821974: HH_BeroSupport 50. In the pit the ring brings his
//        champion Garding in at HH_BeroSupport == 50; gardingScript ends the duel at his death OR
//        when his health falls under 70 (he yields: SetFight 0): DuelActive 0, HH_BeroSupport 70.
//        Back at Dram Bero: INFO 60374343133924659 when the character's own Garding is dead
//        (Dead > 0: "You killed Garding ... I will support you"), else 6596156161856024898 ("You
//        defeated my champion fairly"): HH_BeroSupport 100 either way.
// What it proves (A Redoran, B Hlaalu; not a party):
//   1. B takes Dram Bero's challenge by real clicks; Garding stands in B's haunted manor.
//   2. A is greeted into the Archmaster duel by real activation, enters the pit, and Bolvyn is
//      brought in for A; A kills him with blows through the peer (hitn:): HR_Archmaster 70 and
//      A's Redoran rank rises; RedoranMurdered stays unset for A. B, waiting beside Dram Bero
//      with HH_BeroSupport 50, is untouched: journal, ranks and RedoranMurdered do not move and
//      Garding still stands in B's manor (the ring did not bring B's opponent for A).
//   3. B enters the pit with A still in it: Garding is brought in for B (A's finished duel and
//      DuelActive do not stop B's), Bolvyn is not brought back, B beats Garding (blows of 50, so
//      a yield is possible): HH_BeroSupport 70. A is not attacked and A's journal and ranks hold.
//   4. B reports to Dram Bero and gets the line that matches B's OWN Garding (dead or spared):
//      HH_BeroSupport 100.
//   5. A walks into the haunted manor: Garding stands there for A (B's kill or B's PositionCell of
//      him was B's alone). B walks into Bolvyn's private quarters: Bolvyn stands for B (A's arena
//      kill was A's alone; he is B5_VenimHort's councillor in the main quest).
//   6. Both relog: A at HR_Archmaster 70 and Redoran rank 10, B at HH_BeroSupport 100; the stored
//      records agree and neither holds the other's quest.
// THE SEAMS (logged): each line before its last step (faction: at the line's rank, quest: for the
// stages the plans read before it: server/tools/quest-plans.mjs hr_archmaster, hh_berosupport), the
// trips (mwscript: PositionCell on a door of the hall left), toughen (a fresh character against a
// councillor's champion).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Ald-ruhn, Venim Manor Private Quarters" is a valid
// ?start= cell; Bolvyn's earlier greeting groups (0-4) say nothing to a clean rank-9 Redoran, so
// greeting 5 answers; the ring runs for the arriving character (s496's assumption); Garding's yield
// (GetHealth < 70) may run on the peer or on B's fork: either the yield or his death writes 70.
// An opponent the ring does not bring is a FINDING and fetched (s496's opponentIn).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, mwscript:, hitn:). Unrun at
// commit time (node --check and server/test/s1180plan.test.ts only).
import assert from 'node:assert/strict';
import { barsOf, factionOf, mirror, pick, toughen } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { stageExpr } from './_dialogue.mjs';
import { RETAIL, deadExpr, hitUntil, killUntil, killedExpr, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, runLine, seam, stageByHook, stageNow, stageWithin, stored, storedStage } from './_trib.mjs';
import { HALL as ARENA } from './s496-arena-duels-two-lines.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 55 * 60_000;

export const REDORAN = {
  faction: 'redoran', rank: 9, quest: 'hr_archmaster', end: 70, npc: 'bolvyn venim',
  before: [['hr_stronghold', 200], ['hr_arobarkidnap', 100], ['hr_calderadisrupt', 100]],
};
export const HLAALU = {
  faction: 'hlaalu', rank: 7, quest: 'hh_berosupport', end: 70, npc: 'garding', patron: 'dram bero',
  before: [['hh_destroyteluvirith', 100]],
};
export const INFO = {
  archmaster: '2568538921732419020', beroTake: '2300314513237558541', support: '5625214941255225342', meet: '2861326008142821974',
  killedGarding: '60374343133924659', sparedGarding: '6596156161856024898',
};
const MURDER = 'redoranmurdered';
// Arrival spots beside each speaker's placed spot, and a door of each hall for the script line.
export const HALL = {
  venim: { name: 'Ald-ruhn, Venim Manor Private Quarters', at: [-890, -498, 10], via: 'in_r_s_door_01' },
  curio: { name: 'Vivec, Curio Manor', at: [392, -216, -480], via: 'in_velothismall_ndoor_01' },
  haunted: { name: 'Vivec, St. Olms Haunted Manor', at: [7029, 601, -480], via: 'in_velothismall_ndoor_01' },
  pit: { ...ARENA.pit },
};
const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const rankOf = async (c, faction) => Number(String((await factionOf(c, faction)) ?? '0|').split('|')[0]) || 0;
const globalNow = async (c, name) => pick(await mirror(c, 'globalVars'), name) ?? null;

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
  for (const [q, st] of g.before) await stageByHook(ctx, c, q, st, 'a stage the plans read before the line end');
}

/** In the pit: the opponent vivecArenaScript should have brought in for `c` (s496). */
async function opponentIn(ctx, c, npc, f) {
  const came = await c.waitFor(standingExpr(npc), 60_000, 'x').then(() => true, () => false);
  if (came) { ctx.log(`ok: vivecArenaScript brought ${npc} into the pit for ${c.name}`); return; }
  f.add(`${npc} was not brought into the Arena Pit for ${c.name} (vivecArenaScript on CellChanged; DuelActive ${await globalNow(c, 'duelactive')})`);
  seam(ctx, c, `${npc} fetched into the pit with PositionCell (the ring did not bring him)`);
  await runLine(ctx, c, HALL.pit.via, `${JSON.stringify(npc)}->PositionCell 1 1 -325 270 "${HALL.pit.name}"`);
  await c.waitFor(standingExpr(npc), 60_000, `${c.name} sees ${npc} in the pit even after the fetch`);
}

const watch = async (c) => ({
  hr: await stageNow(c, REDORAN.quest), hh: await stageNow(c, HLAALU.quest),
  redoran: await rankOf(c, 'redoran'), hlaalu: await rankOf(c, 'hlaalu'), murdered: await globalNow(c, MURDER),
});

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('2,-11')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'hd', HALL.venim.name);
  for (const c of [a, b]) await c.waitFor(standingExpr(REDORAN.npc), 180_000, `${c.name} sees ${REDORAN.npc} in "${HALL.venim.name}"`);
  await lineEnd(ctx, a, REDORAN);
  await lineEnd(ctx, b, HLAALU);
  await Promise.all([toughen(ctx, a, 5), toughen(ctx, b, 5)]);

  // --- 1. B takes Dram Bero's challenge.
  await moveTo(ctx, b, HALL.venim, HALL.curio);
  await b.waitFor(standingExpr('crassius curio'), 120_000, `B sees Crassius Curio in "${HALL.curio.name}"`);
  await converse(ctx, b, 'crassius curio', [{ topic: 'dram bero', expectInfo: INFO.beroTake }]);
  await reaches(b, HLAALU.quest, 10, `Crassius's "dram bero" (INFO ${INFO.beroTake})`);
  await moveTo(ctx, b, HALL.curio, HALL.haunted);
  await b.waitFor(standingExpr(HLAALU.patron), 120_000, `B sees Dram Bero in "${HALL.haunted.name}"`);
  await converse(ctx, b, HLAALU.patron, [{ topic: 'support on the council', expectInfo: INFO.support }, { choice: 1, expectInfo: INFO.meet }]);
  await reaches(b, HLAALU.quest, 50, `Dram Bero's challenge (INFO ${INFO.meet})`);
  await b.waitFor(standingExpr(HLAALU.npc), 60_000, `B sees Garding standing in "${HALL.haunted.name}"`);
  ctx.log('ok: B holds HH_BeroSupport 50 by real clicks; Garding stands in B\'s haunted manor');

  // --- 2. A's Archmaster duel; B waits beside Dram Bero.
  const b0 = await watch(b);
  const r = await converse(ctx, a, REDORAN.npc, []);
  const greeted = [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
  if (!greeted.includes(INFO.archmaster)) f.add(`Bolvyn Venim greeted A with INFO ${r.info}, not the Archmaster challenge ${INFO.archmaster} (responses ${JSON.stringify(r.responses)})`);
  if (!(await stageWithin(a, REDORAN.quest, 50, 15_000))) await stageByHook(ctx, a, REDORAN.quest, 50, 'Bolvyn\'s greeting did not write it (FINDING above)');
  const r0 = await rankOf(a, REDORAN.faction);
  await moveTo(ctx, a, HALL.venim, HALL.pit);
  await opponentIn(ctx, a, REDORAN.npc, f);
  const k = await killUntil(ctx, a, REDORAN.npc, { dmg: 400, every: 1_500, budgetMs: 300_000 });
  assert.ok(k.n >= 0, `A never killed ${REDORAN.npc} in the pit (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await reaches(a, REDORAN.quest, REDORAN.end, `${REDORAN.npc}'s death in the arena (bolvynScript's OnDeath)`, 60_000);
  for (const until = Date.now() + 20_000; Date.now() < until && (await rankOf(a, REDORAN.faction)) <= r0;) await ctx.sleep(1_000);
  if ((await rankOf(a, REDORAN.faction)) <= r0) f.add(`A's Redoran rank did not rise when Bolvyn died in the arena (${r0}): his OnDeath PCRaiseRank reached another PC`);
  if ((await globalNow(a, MURDER)) != null && Number(await globalNow(a, MURDER)) !== 0) f.add(`A's RedoranMurdered reads ${await globalNow(a, MURDER)} after an ARENA kill (bolvynScript's outside-the-pit block ran)`);
  ctx.log(`ok: A won the Archmaster duel: ${REDORAN.quest} ${REDORAN.end}, Redoran rank ${r0} -> ${await rankOf(a, REDORAN.faction)} (${k.n} blows)`);
  await ctx.sleep(4_000);
  const b1 = await watch(b);
  if (JSON.stringify(b1) !== JSON.stringify(b0)) f.add(`A's duel moved B: ${JSON.stringify(b0)} -> ${JSON.stringify(b1)}`);
  if (!(await b.eval(standingExpr(HLAALU.npc)))) f.add('Garding left B\'s haunted manor while A fought Bolvyn: the ring moved B\'s opponent for A');

  // --- 3. B's duel with Garding, A still in the pit.
  const a0 = await watch(a);
  const hpA0 = await barsOf(a);
  await moveTo(ctx, b, HALL.haunted, HALL.pit);
  await opponentIn(ctx, b, HLAALU.npc, f);
  await b.eval(`(function(){var s=(window.__omwSeenAlive=window.__omwSeenAlive||{});delete s[${JSON.stringify(HLAALU.npc)}];return 1;})()`);
  await b.eval(killedExpr(HLAALU.npc)); // remember him alive, so a kill that hides the body still reads as one
  const n = await hitUntil(ctx, b, HLAALU.npc, stageExpr(HLAALU.quest, HLAALU.end), { dmg: 50, every: 1_500, budgetMs: 300_000 });
  assert.ok(n >= 0, `B never ended the duel with Garding (${HLAALU.quest} ${await stageNow(b, HLAALU.quest)}; Garding ${JSON.stringify(JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[HLAALU.npc] ?? null)})`);
  await ctx.sleep(3_000);
  const gardingDead = !!(await b.eval(deadExpr(HLAALU.npc))) || !!(await b.eval(killedExpr(HLAALU.npc)));
  ctx.log(`ok: B won Garding's duel in ${n} blows: ${HLAALU.quest} ${HLAALU.end}; Garding ${gardingDead ? 'killed' : 'yielded'}`);
  if (await a.eval(standingExpr(REDORAN.npc))) f.add('Bolvyn Venim stands in the pit on A\'s screen during B\'s duel (dead for A, and B holds no HR_Archmaster)');
  const a1 = await watch(a);
  if (JSON.stringify(a1) !== JSON.stringify(a0)) f.add(`B's duel moved A: ${JSON.stringify(a0)} -> ${JSON.stringify(a1)}`);
  const hpA1 = await barsOf(a);
  if (hpA0 && hpA1 && hpA1.c < hpA0.c * 0.9) f.add(`A lost health in the pit during B's duel (${hpA0.c} -> ${hpA1.c}): B's opponent fought A`);

  // --- 4. B reports to Dram Bero: the line follows B's own Garding.
  await moveTo(ctx, b, HALL.pit, HALL.haunted);
  await b.waitFor(standingExpr(HLAALU.patron), 120_000, `B sees Dram Bero again in "${HALL.haunted.name}"`);
  const want = gardingDead ? INFO.killedGarding : INFO.sparedGarding;
  const rep = await converse(ctx, b, HLAALU.patron, [{ topic: 'support on the council' }]);
  const said = [String(rep.info), ...(rep.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
  if (!said.includes(want)) f.add(`Dram Bero answered B (Garding ${gardingDead ? 'killed' : 'spared'} on B's screen) with INFO ${rep.info}, not ${want}`);
  await reaches(b, HLAALU.quest, 100, 'Dram Bero\'s support on the council');
  ctx.log(`ok: Dram Bero supports B (${HLAALU.quest} 100, INFO ${rep.info})`);

  // --- 5. each one's opponent stands in the other's world.
  await moveTo(ctx, a, HALL.pit, HALL.haunted);
  const gardingForA = await a.waitFor(standingExpr(HLAALU.npc), 60_000, 'x').then(() => true, () => false);
  if (!gardingForA) f.add(`Garding does not stand in the haunted manor for A after B's duel (${JSON.stringify(JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[HLAALU.npc] ?? 'absent')}): B's duel moved or killed him for A`);
  await moveTo(ctx, b, HALL.haunted, HALL.venim);
  const bolvynForB = await b.waitFor(standingExpr(REDORAN.npc), 60_000, 'x').then(() => true, () => false);
  if (!bolvynForB) f.add(`Bolvyn Venim does not stand in his private quarters for B after A's arena kill (${JSON.stringify(JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[REDORAN.npc] ?? 'absent')})`);
  if ((await globalNow(b, MURDER)) != null && Number(await globalNow(b, MURDER)) !== 0) f.add(`B's RedoranMurdered reads ${await globalNow(b, MURDER)} after A's arena kill`);
  ctx.log(`forks on the server: ${JSON.stringify(srvEvents(ctx, 'phase.fork').filter((e) => [REDORAN.npc, HLAALU.npc].includes(String(e.refId).toLowerCase())).map((e) => `${e.refId} fork by ${e.attacker}`))}`);

  // --- 6. relog, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'hd', boot);
  assert.equal(await stageNow(a, REDORAN.quest), REDORAN.end, `A's ${REDORAN.quest} after the relog`);
  assert.equal(await stageNow(b, HLAALU.quest), 100, `B's ${HLAALU.quest} after the relog`);
  if ((await rankOf(a, REDORAN.faction)) <= REDORAN.rank) f.add(`A came back at Redoran rank ${await rankOf(a, REDORAN.faction)}, not above ${REDORAN.rank}`);
  if ((await rankOf(b, REDORAN.faction)) !== 0) f.add(`B came back a member of Redoran (rank ${await rankOf(b, REDORAN.faction)})`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, REDORAN.quest), REDORAN.end, `A's stored ${REDORAN.quest}`);
  assert.equal(storedStage(sb, HLAALU.quest), 100, `B's stored ${HLAALU.quest}`);
  if (storedStage(sa, HLAALU.quest) !== undefined) f.add(`A's stored record holds ${HLAALU.quest} ${storedStage(sa, HLAALU.quest)}`);
  if (storedStage(sb, REDORAN.quest) !== undefined) f.add(`B's stored record holds ${REDORAN.quest} ${storedStage(sb, REDORAN.quest)}`);
  ctx.log(`stored factions: A ${JSON.stringify(sa.factions ?? {})}, B ${JSON.stringify(sb.factions ?? {})}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Redoran and Hlaalu line-end duels for two players');
  ctx.log('PASS: A won the Redoran Archmaster duel and B Dram Bero\'s champion in the one Vivec Arena Pit, each against its own opponent; each opponent still stands in the other\'s world');
}

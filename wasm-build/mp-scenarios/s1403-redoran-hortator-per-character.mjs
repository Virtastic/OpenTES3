// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1403: THE REDORAN HORTATOR (B5_RedoranHort), PER CHARACTER. Ticket OT3-1054. s490 plays Dram Bero's
// vote and Yngling's kill (B6), s1106 seams B5 at 50. This plays the Redoran chain's own beats:
// Athyn Sarethi's vote opens the four councillors (Arobar, Llethri, Ramoran, Morvayn), Bolvyn Venim
// then offers the duel in the Arena Pit (B5_VenimHort 30; his death there writes 50), and Sarethi
// names the Hortator (B5_RedoranHort 50/60/70, the ring). Every vote, the duel and the ring are
// A's: B stands beside A in each room, asks what it has not earned and is told nothing.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   0. Start as s1400 (the Urshilaku yurt, marks 1406/1407, A2_6_Incarnate 50 by quest:, SEAMS).
//   1. SARETHI'S VOTE is a SEAM (quest:, logged; its own route is HR_RescueSarethi, s1105's kind):
//      B5_SarethiHort 50 for A only.
//   2. THE COUNCILLORS (SEAM: PositionCell into each manor). A "redoran hortator" with each:
//      Miner Arobar 1416302811026009 (B5_ArobarHort 50), Garisa Llethri 31483178572323413094
//      (B5_LlethriHort 50), Hlaren Ramoran 192226591163371184 (B5_RamoranHort 50), Brara Morvayn
//      305041683888531658 (B5_MorvaynHort 50). B asks the same topic of each and is NOT answered by
//      that line; B's journal holds no B5 stage.
//   3. BOLVYN VENIM, "Ald-ruhn, Venim Manor Private Quarters". With the five votes A's "redoran
//      hortator" = 1463222556837720941 (B5_VenimHort 30, the duel). B asks: not that line, no stage.
//   4. THE ARENA PIT, "Vivec, Arena Pit" (SEAM: PositionCell). vivecArenaScript brings Bolvyn into the
//      pit for A (B5_VenimHort == 30 on A's engine) and he fights. A is toughened and kills him through
//      the holder; bolvynScript's OnDeath writes B5_VenimHort 50 for the killer. For B, with no stage,
//      Bolvyn is not in the pit: B's tally of him is 0 and B5_VenimHort is unset.
//   5. SARETHI, "Ald-ruhn, Sarethi Manor". SEAM: Redoran rank 10 by faction: (the line the planner
//      pins is the rank-10 one). A "redoran hortator" = 200032101391514425 (or the all-councillors
//      "Continue" 22202199222505414571), choice 3 = 644392992292611115: B5_RedoranHort 50, 60, 70,
//      the Hortator's ring and the notice. B asks and is NOT answered by either; B holds no ring.
//   6. THE SERVER'S RECORDS and FRESH LOGINS: A holds all B5 stages (RedoranHort at least 50), B none.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the manor interiors take a PositionCell at the placed spot +60 u;
// Bolvyn's script moves him into the pit on A's cell change (the player stands inside the pit's north
// door); one blow of 1000 kills him; the cell names match the engine's (case-insensitive).
// SERVER CONFIG as s490 (killRules). RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { seamRank } from './_contract.mjs';
import { countOf, pick, relogFresh } from './_journey.mjs';
import { RETAIL, askNot, besideNpc, converse, deadCount, forkCount, goTo, journalOf, killRules, killThrough, reach, room, seam, sees, standingExpr, startPair, stagesAre, storedOf, toughenFor } from './_mqk.mjs';
import { realTables, srvEvents } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = killRules;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const SARETHI = 'athyn sarethi', VENIM = 'bolvyn venim';
const COUNCIL = [ // [record, quest, INFO key, room]
  ['miner arobar', 'b5_arobarhort', 'arobar', besideNpc('Ald-ruhn, Arobar Manor Bedrooms', [24, 682, -103])],
  ['garisa llethri', 'b5_llethrihort', 'llethri', besideNpc('Ald-ruhn, Llethri Private Quarters', [-314, 68, -351])],
  ['hlaren ramoran', 'b5_ramoranhort', 'ramoran', besideNpc('Ald-ruhn, Ramoran Private Quarters', [-205, 1427, 129])],
  ['brara morvayn', 'b5_morvaynhort', 'morvayn', besideNpc('Ald-ruhn, Morvayn Quarters', [-239, 492, -91])],
];
const VENIM_ROOM = besideNpc('Ald-ruhn, Venim Manor Private Quarters', [-990, -498, 1]);
const SARETHI_ROOM = besideNpc('Ald-ruhn, Sarethi Manor', [143, 1986, -368]);
const PIT = room('Vivec, Arena Pit', { x: 15, y: 700, z: -330 });
const QUESTS = ['b5_sarethihort', 'b5_arobarhort', 'b5_llethrihort', 'b5_ramoranhort', 'b5_morvaynhort', 'b5_venimhort', 'b5_redoranhort'];
const MARKS = [1406, 1407];

/** Every INFO the run clicks or expects (server/test/mqplans.test.ts checks each on the masters). */
export const INFO = {
  arobar: '1416302811026009',
  llethri: '31483178572323413094',
  ramoran: '192226591163371184',
  morvayn: '305041683888531658',
  venimDuel: '1463222556837720941',
  sarethiContinue: ['200032101391514425', '22202199222505414571'],
  sarethiNames: '644392992292611115',
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-4,18')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let { a, b, boot } = await startPair(ctx, 'rh', MARKS);
  const both = async (place, why, via) => { await goTo(ctx, a, place, why, { via, i: 0 }); await goTo(ctx, b, place, why, { via, i: 1 }); };
  const none = Object.fromEntries(QUESTS.map((q) => [q, null]));

  // --- 1. Sarethi's vote, for A only.
  seam(ctx, a, 'B5_SarethiHort 50 by the quest: hook (the rescue of Athyn Sarethi, HR_RescueSarethi, is not played)');
  await a.cmd('quest:b5_sarethihort:50');
  await reach(a, 'b5_sarethihort', 50, 'the quest: hook');

  // --- 2. The four councillors.
  let via = 'sul-matuul';
  for (const [rec, quest, key, place] of COUNCIL) {
    await both(place, `the road to ${rec}'s rooms is not played`, via);
    for (const c of [a, b]) await sees(c, rec, 'in his rooms');
    await converse(ctx, a, rec, [{ topic: 'redoran hortator', expectInfo: INFO[key] }]);
    await reach(a, quest, 50, `${rec}'s vote`);
    await askNot(ctx, b, rec, 'redoran hortator', [INFO[key]]);
    await stagesAre(b, { [quest]: null }, `A's vote from ${rec}`);
    via = rec;
  }
  ctx.log("ok 2: Arobar, Llethri, Ramoran and Morvayn voted for A (B5 50 each); B, beside A in every room, is answered by none of them");

  // --- 3. Bolvyn Venim offers the duel.
  await both(VENIM_ROOM, "the road to Venim's manor is not played", via);
  for (const c of [a, b]) await sees(c, VENIM, 'in his quarters');
  await converse(ctx, a, VENIM, [{ topic: 'redoran hortator', expectInfo: INFO.venimDuel }]);
  await reach(a, 'b5_venimhort', 30, "Bolvyn's challenge");
  await askNot(ctx, b, VENIM, 'redoran hortator', [INFO.venimDuel]);
  await stagesAre(b, { b5_venimhort: null }, "A's challenge");
  ctx.log('ok 3: Bolvyn Venim set A the duel (B5_VenimHort 30); B was not challenged');

  // --- 4. The duel in the Arena Pit.
  await toughenFor(ctx, a, 5); // before the pit: Bolvyn (level 20) attacks on arrival (s496)
  await both(PIT, 'the road to the Arena is not played', 'in_r_s_door_01'); // a door: vivecArenaScript takes Bolvyn away as A arrives
  await a.waitFor(standingExpr(VENIM), 120_000, `A sees Bolvyn Venim brought into the pit by vivecArenaScript (cell "${await a.eval('window.omw.state.cell||""')}")`);
  const forks0 = forkCount(ctx);
  const hits = await killThrough(ctx, a, VENIM, 1, { budgetMs: 120_000 });
  await reach(a, 'b5_venimhort', 50, "bolvynScript's OnDeath");
  assert.ok(srvForked(ctx, forks0), "A's blows on Bolvyn Venim forked nothing (no phase.fork refId=bolvyn venim)");
  assert.equal(await deadCount(b, VENIM), 0, "B's tally of Bolvyn Venim moved with A's duel");
  const rowB = JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[VENIM];
  assert.ok(!rowB || rowB.dead !== true, `Bolvyn lies dead on B's screen after A's duel (${JSON.stringify(rowB)})`);
  await stagesAre(b, { b5_venimhort: null }, "A's duel");
  ctx.log(`ok 4: A killed Bolvyn in the pit in ${hits} blow(s) (B5_VenimHort 50); B's tally is 0 and B5_VenimHort is unset`);

  // --- 5. Sarethi names the Hortator.
  await both(SARETHI_ROOM, 'the road back to Ald-ruhn is not played', 'ex_velothi_loaddoor_01');
  for (const c of [a, b]) await sees(c, SARETHI, 'in his manor');
  await seamRank(ctx, a, 'redoran', 10, 'the line the planner pins is the one for a Redoran of rank 10');
  await converse(ctx, a, SARETHI, [{ topic: 'redoran hortator', expectInfo: INFO.sarethiContinue }, { choice: 3, expectInfo: INFO.sarethiNames }]);
  await reach(a, 'b5_redoranhort', 50, "Sarethi's naming");
  assert.ok(await countOf(a, 'hortatorring') >= 1, "A: the Hortator's ring did not arrive");
  await askNot(ctx, b, SARETHI, 'redoran hortator', [...INFO.sarethiContinue, INFO.sarethiNames]);
  assert.equal(await countOf(b, 'hortatorring'), 0, 'B holds the Hortator ring A earned');
  await ctx.sleep(3_000);
  await stagesAre(b, none, "A's naming");
  ctx.log("ok 5: Sarethi named A Redoran Hortator (B5_RedoranHort >= 50, the ring); B has no stage and no ring");

  // --- 6. Records and fresh logins.
  await ctx.sleep(6_000);
  const [sa, sb] = [await storedOf(ctx, MARKS[0]), await storedOf(ctx, MARKS[1])];
  for (const q of QUESTS) {
    assert.ok(Number(pick(sa.journal ?? {}, q) ?? 0) >= 50, `A's stored ${q} is ${pick(sa.journal ?? {}, q) ?? null}, want at least 50`);
    assert.equal(pick(sb.journal ?? {}, q) ?? null, null, `B's stored ${q} is set`);
  }
  a = await relogFresh(ctx, a, 'rh-a', boot);
  b = await relogFresh(ctx, b, 'rh-b', boot);
  const ja = await journalOf(a, QUESTS);
  for (const q of QUESTS) assert.ok(Number(ja[q] ?? 0) >= 50, `A's ${q} is ${ja[q]} after the relog`);
  await stagesAre(b, none, 'after the relog');
  ctx.log('ok 6: the records and fresh logins agree (A every B5 stage, B none)');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: the Redoran Hortator's votes, the duel and the ring are A's alone; B stood beside A and holds no B5 stage");
}

/** Did the server fork Bolvyn into A's phase since `forks0`? */
function srvForked(ctx, forks0) {
  return srvEvents(ctx, 'phase.fork').slice(forks0).some((e) => String(e.refId).toLowerCase() === VENIM);
}

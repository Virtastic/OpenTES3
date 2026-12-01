// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1143: THE IMPERIAL CULT'S ALMS FOR TWO PLAYERS: Iulus Truptor's first almoner mission
// (IC_8_Nord_alms, the Skyrim Mission's donors), each on their own. Ticket OT3-1030 (the full-game
// map's gap "Imperial Cult: middle (alms, tokens, the oracle line)"; docs/FULLGAME-COVERAGE.md).
// Skeleton: _contract.mjs.
// WHAT IT PROVES BEYOND THE SKELETON: each donor gives once PER CHARACTER. Every donor's gift
// writes a journal of its own (IC8_Ingokning, IC8_Bedraflod, IC8_Eiruki, IC8_Briring), and the
// next ask is the donor's "I gave already" line, read off THAT journal. A, then B (after A's whole
// mission, the relog between) ask the same four Nords: B must be given alms (a giving line, its
// own IC8_* journal and gold), never told it already received A's. The hand-in's ModPCFacRep 5 is
// checked on each character's engine and record, as in s1140.
// The ids, read from Morrowind.esm (pinned by server/test/s1143plan.test.ts), in Ebonheart:
//   prepare: 100 gold (give:gold_100) for the 50-gold join.
//   join (Imperial Chapels): Lalatia, "join the imperial cult", choice 1 (s483's path).
//   take: Iulus's GREETING 92021261486194797 (IC_8 < 1, PC in the cult) offers 1 "I'm ready for an
//         almoner project" / 2; choice 1 = 369723803577326569: IC_8_Nord_alms 1.
//   work: placed in the Skyrim Mission beside Ingokning (mwscript: PositionCell). For each donor,
//         "alms for the poor": the giving line its disposition allows (high or low; below the low
//         floor the disposition is raised with ModDisposition on that NPC, a SEAM, as the matrix
//         does), its journal >= 10 and gold; asked again, its "gave already" line:
//           Ingokning   2455385752540722768 (70) / 1371324845210773872 (50); again 11181177591648218204
//           Bedraflod   1580659291438320434 (70) / 2588723565988925958 (50); again 164597926292857270
//           Eiruki      1057826530942913860 (60) / 30092211982829476 (30);   again 1791289971107225071
//           Briring     1608030485742516769 (60) / 1971322294229925012 (40); again 1643419906618210603
//         The four give 35 to 90 gold; the rest of the 100 is a SEAM (give:gold_100 when short:
//         vanilla almoners top it up from their own purse or ask Heidmir, not played). Placed back
//         beside Iulus.
//   hand: Iulus's GREETING menu (12653199392949220190 at 100-199 gold, 217908980764512584 at 200+)
//         choice 3 "Yes, I've reached our goal" = 92922549314525658: removes 100 gold, two
//         p_fortify_personality_b, ModPCFacRep 5 "Imperial Cult", IC_8_Nord_alms 50.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank-0 join; ModDisposition run on a donor's copy on
// one client changes only that client's disposition (the dialogue filter reads its own engine);
// the PositionCell spots stand clear.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, give:). Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, countOf, countUntil } from './_journey.mjs';
import { dispositionOf, stageOf } from './_dialogue.mjs';
import { converse, run as contract, scriptMove, seam, standingOf, storedStanding } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const QUEST = 'ic_8_nord_alms', FACTION = 'imperial cult';
const LALATIA = 'lalatia varian', IULUS = 'iulus truptor';
const MARKS = [144, 145];
/** Each donor: its journal, the giving lines (disposition floor high, then low) and the "gave already" line. */
export const DONORS = [
  { npc: 'ingokning', quest: 'ic8_ingokning', high: ['2455385752540722768', 70], low: ['1371324845210773872', 50], again: '11181177591648218204' },
  { npc: 'bedraflod', quest: 'ic8_bedraflod', high: ['1580659291438320434', 70], low: ['2588723565988925958', 50], again: '164597926292857270' },
  { npc: 'eiruki hearth-healer', quest: 'ic8_eiruki', high: ['1057826530942913860', 60], low: ['30092211982829476', 30], again: '1791289971107225071' },
  { npc: 'briring', quest: 'ic8_briring', high: ['1608030485742516769', 60], low: ['1971322294229925012', 40], again: '1643419906618210603' },
];
// 60 u east of each NPC's placed spot; the plan test pins the NPCs there.
export const SPOTS = {
  mission: { npc: 'ingokning', cell: 'Ebonheart, Skyrim Mission', x: -4, y: 424, z: 38, re: /^ebonheart, skyrim mission$/i },
  chapels: { npc: IULUS, cell: 'Ebonheart, Imperial Chapels', x: 580, y: -392, z: -483, re: /^ebonheart, imperial chapels$/i },
};
const line = (s) => `Player->PositionCell ${s.x} ${s.y} ${s.z} 0 "${s.cell}"`;
const sees = (npc) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(npc)}]`;
const before = {};

async function prepare(ctx, c) {
  seam(ctx, c, "100 gold given with give:gold_100 (the join's 50 gold, s483)");
  await c.cmd('give:gold_100');
  const g = await countUntil(ctx, c, 'gold_001', (n) => n >= 50, 20_000);
  if (g < 50) throw new Error(`${c.name}: holds ${g} gold after give:gold_100; the 50-gold join INFO cannot answer`);
}

/** One donor, twice: the gift (this character's first ask), then "gave already". */
async function askDonor(ctx, c, d) {
  assert.equal(await stageOf(c, d.quest), undefined, `${c.name} already holds ${d.quest} ${await stageOf(c, d.quest)} before asking ${d.npc} (another character's gift?)`);
  let disp = await dispositionOf(c, d.npc);
  if (disp < d.low[1]) {
    seam(ctx, c, `${d.npc}'s disposition ${disp} raised to ${d.low[1] + 5} with ModDisposition (the low gift's floor is ${d.low[1]}; persuasion is not played)`);
    await c.cmd(`mwscript:${d.npc}:ModDisposition ${d.low[1] + 5 - disp}`);
    for (const until = Date.now() + STEP; Date.now() < until && (disp = await dispositionOf(c, d.npc)) < d.low[1]; await ctx.sleep(1_000));
    assert.ok(disp >= d.low[1], `${c.name}: ${d.npc}'s disposition stays ${disp} after ModDisposition`);
  }
  const g0 = await countOf(c, 'gold_001');
  // B's first ask comes after A's: the "gave already" line here would be A's gift answering B.
  await converse(ctx, c, d.npc, [{ topic: 'alms for the poor', expectInfo: [d.high[0], d.low[0]] }]);
  for (const until = Date.now() + STEP; Date.now() < until && !((await stageOf(c, d.quest)) >= 10);) await ctx.sleep(1_000);
  assert.ok((await stageOf(c, d.quest)) >= 10, `${c.name}: ${d.npc}'s gift did not write ${d.quest} (engine ${await stageOf(c, d.quest)})`);
  const g1 = await countUntil(ctx, c, 'gold_001', (n) => n > g0, 10_000);
  assert.ok(g1 > g0, `${c.name}: ${d.npc}'s gift brought no gold (${g0} -> ${g1})`);
  await converse(ctx, c, d.npc, [{ topic: 'alms for the poor', expectInfo: d.again }]);
  ctx.log(`  (${c.name}: ${d.npc} gave ${g1 - g0} gold at disposition ${disp}, then "gave already")`);
}

async function work(ctx, c, h) {
  await scriptMove(ctx, c, IULUS, line(SPOTS.mission), SPOTS.mission.re, 'placed in the Skyrim Mission beside Ingokning');
  for (const d of DONORS) await c.waitFor(sees(d.npc), 120_000, `${c.name} sees ${d.npc}`);
  for (const d of DONORS) await askDonor(ctx, c, d);
  const gold = await countOf(c, 'gold_001');
  if (gold < 100) {
    seam(ctx, c, `holds ${gold} gold after the four Nords: 100 more given with give:gold_100 (the rest of the goal from the almoner's own purse or Heidmir, not played)`);
    await c.cmd('give:gold_100');
    assert.ok((await countUntil(ctx, c, 'gold_001', (n) => n >= 100, 20_000)) >= 100, `${c.name}: still under 100 gold after give:gold_100`);
  }
  await scriptMove(ctx, c, DONORS[0].npc, line(SPOTS.chapels), SPOTS.chapels.re, 'placed back beside Iulus in the Imperial Chapels');
  await c.waitFor(sees(IULUS), 120_000, `${c.name} sees ${IULUS} again`);
  const me = h.who === 'a' ? 0 : 1;
  before[h.who] = {
    engine: (await standingOf(c, FACTION))?.reputation ?? 0,
    stored: (await storedStanding(ctx, MARKS[me], FACTION))?.reputation ?? 0,
    other: (await storedStanding(ctx, MARKS[1 - me], FACTION))?.reputation ?? 0,
  };
}

async function storedRepUntil(ctx, mark, want) {
  let v = null;
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    v = (await storedStanding(ctx, mark, FACTION))?.reputation ?? 0;
    if (v === want) break;
  }
  return v;
}

async function afterA(ctx, { a, b }) {
  for (const d of DONORS) assert.equal(await stageOf(b, d.quest), undefined, `A's gift from ${d.npc} wrote B's ${d.quest}`);
  const was = before.a;
  assert.equal((await standingOf(a, FACTION))?.reputation, was.engine + 5, "A's engine did not gain the hand-in's 5 Imperial Cult reputation");
  assert.equal(await storedRepUntil(ctx, MARKS[0], was.stored + 5), was.stored + 5, "the server's record of A did not gain the hand-in's 5 reputation");
  assert.equal((await storedStanding(ctx, MARKS[1], FACTION))?.reputation ?? 0, was.other, "A's hand-in moved B's stored reputation");
  ctx.log("ok: A's four gifts and A's reputation are A's; B holds no IC8_* journal and its reputation stayed");
}

async function afterRelog(ctx, { a, b }) {
  for (const d of DONORS) assert.ok((await stageOf(a, d.quest)) >= 10, `A came back without ${d.quest}`);
  for (const d of DONORS) assert.equal(await stageOf(b, d.quest), undefined, `B came back with A's ${d.quest}`);
  assert.equal((await standingOf(a, FACTION))?.reputation, before.a.engine + 5, "A came back without the hand-in's reputation");
}

async function afterB(ctx, { a, b }) {
  const was = before.b;
  assert.equal(await storedRepUntil(ctx, MARKS[1], was.stored + 5), was.stored + 5, "the server's record of B did not gain B's 5 reputation");
  assert.equal((await storedStanding(ctx, MARKS[0], FACTION))?.reputation ?? 0, was.other, "B's hand-in moved A's stored reputation");
  for (const d of DONORS) assert.ok((await stageOf(b, d.quest)) >= 10, `B's own ${d.quest} is not kept`);
  ctx.log('ok: the same four Nords gave B its own alms after A\'s; B gained its own 5 reputation, A unchanged');
}

export default (ctx) => contract(ctx, {
  tag: 'alm', cell: 'Ebonheart, Imperial Chapels', mark: MARKS, faction: FACTION,
  prepare, afterA, afterRelog, afterB,
  join: { npc: LALATIA, steps: [{ topic: 'join the imperial cult' }, { choice: 1 }] },
  take: { npc: IULUS, quest: QUEST, stage: 1, steps: [{ greets: '92021261486194797' }, { choice: 1, expectInfo: '369723803577326569' }] },
  work,
  hand: {
    npc: IULUS, stage: 50, takes: [['gold_001', 100]], gets: [['p_fortify_personality_b', 2]],
    steps: [{ greets: ['12653199392949220190', '217908980764512584'] }, { choice: 3, expectInfo: '92922549314525658' }],
  },
});

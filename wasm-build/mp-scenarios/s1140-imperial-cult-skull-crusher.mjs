// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1140: THE IMPERIAL CULT'S LINE END FOR TWO PLAYERS: Lalatia Varian's last Oracle's quest,
// IC29_Crusher (Skull-Crusher), each on their own. Ticket OT3-1030 (the full-game map's gap
// "Imperial Cult: middle and end, none"; docs/FULLGAME-COVERAGE.md). Skeleton: _contract.mjs.
// The ids, read from Morrowind.esm (pinned by server/test/s1140plan.test.ts), all in Ebonheart:
//   prepare: 100 gold (give:) for the 50-gold join; Blunt Weapon set to 10 (SEAM, setskill:): the
//         hand-in greeting splits on the PC's Blunt Weapon (< 40: foe-grinder, >= 40: foe-quern),
//         so the reward is known.
//   join (Imperial Chapels): Lalatia, "join the imperial cult", choice 1 (s483's path).
//   take: Lalatia, "skull-crusher" (taught with topic: when not offered: the topic comes from the
//         earlier Oracle's quests, IC24 to IC28, which are not played) = 20440153162230210429
//         (Continue 1) -> choice 1 = 2280321719426622601 (Continue 2) -> choice 2 =
//         1930678221600320481 (Continue 3) -> choice 3 = 221243748513011976: IC29_Crusher 1.
//   work: placed beside Llaalam Dredil in the Grand Council Chambers (mwscript: PositionCell, the
//         walk is not played); his own "halls of the dead" line 27253274982688211851: IC29 15.
//         Stage 10 (a Dunmer scout's "sealed daedric ruin") is not played: no scout stands in
//         Ebonheart and no filter reads 10. Skull-Crusher, warhammer_crusher_unique (SEAM:
//         given with give:, Anudnabia's forge is not played). Back beside Lalatia by PositionCell.
//   hand: Lalatia's GREETING 620624443268656991 (IC29 >= 1, holds the hammer, Blunt Weapon < 40):
//         IC29 50, foe-grinder, ModPCFacRep 10 "Imperial Cult", modReputation 2, Goodbye.
// WHAT IT ADDS TO THE SKELETON: the reputation. The hand-in's ModPCFacRep 10 is the character's
// standing (quests.ts FactionUpdate stores { rank, reputation }): A's engine and A's record gain
// 10 Imperial Cult reputation at A's hand-in, B's stay where they were (checked beside A, after
// the relog, and again when B gains its own 10). B stands beside A in the chapels through A's
// hand-in (not a party) and holds no foe-grinder (the skeleton's reward check).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank-0 join (else the faction: hook, WARN); a fresh
// member at rank 1 meets none of Lalatia's rank-token greetings (PC rank >= 3, 0-based 2), so
// the hand-in greeting answers; the PositionCell spots (60 u from each NPC) are standable.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, topic:, give:, setskill:). Unrun at
// commit time.
import assert from 'node:assert/strict';
import { STEP, countOf, countUntil } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { converse, handOver, run as contract, scriptMove, seam, setStat, standingOf, storedStanding } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

const QUEST = 'ic29_crusher', FACTION = 'imperial cult';
const LALATIA = 'lalatia varian', LLAALAM = 'llaalam dredil';
const HAMMER = 'warhammer_crusher_unique', REWARD = 'foe-grinder';
const MARKS = [140, 141];
// 60 u east of each NPC's placed spot (the matrix's goTo offset); the plan test pins the NPCs there.
export const SPOTS = {
  council: { npc: LLAALAM, cell: 'Ebonheart, Grand Council Chambers', x: -417, y: -156, z: 406, re: /^ebonheart, grand council chambers$/i },
  chapels: { npc: LALATIA, cell: 'Ebonheart, Imperial Chapels', x: 109, y: -376, z: 32, re: /^ebonheart, imperial chapels$/i },
};
const line = (s) => `Player->PositionCell ${s.x} ${s.y} ${s.z} 0 "${s.cell}"`;
const sees = (npc) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(npc)}]`;

/** Each character's reputation just before its own hand-in, engine and record, and the other's. */
const before = {};

async function prepare(ctx, c) {
  seam(ctx, c, "100 gold given with give:gold_100 (the join's 50 gold, s483)");
  await c.cmd('give:gold_100');
  const g = await countUntil(ctx, c, 'gold_001', (n) => n >= 50, 20_000);
  if (g < 50) throw new Error(`${c.name}: holds ${g} gold after give:gold_100; the 50-gold join INFO cannot answer`);
  await setStat(ctx, c, 'skill', 'bluntweapon', 10, "the hand-in greeting splits on Blunt Weapon 40; a fresh character's is below it");
}

async function work(ctx, c, h) {
  await scriptMove(ctx, c, LALATIA, line(SPOTS.council), SPOTS.council.re, 'placed beside Llaalam Dredil in the Grand Council Chambers');
  await c.waitFor(sees(LLAALAM), 120_000, `${c.name} sees ${LLAALAM}`);
  ctx.log(`  (${c.name}: stage 10, a Dunmer scout's "sealed daedric ruin", is not played: no scout stands in Ebonheart, no filter reads 10)`);
  await converse(ctx, c, LLAALAM, [{ topic: 'halls of the dead', expectInfo: '27253274982688211851' }]);
  await c.waitFor(stageExpr(QUEST, 15), STEP, `${c.name}: Llaalam's "halls of the dead" did not write ${QUEST} 15 (engine journal ${JSON.stringify(await stageOf(c, QUEST))})`);
  await handOver(ctx, c, HAMMER, 1, "Skull-Crusher from Hilbongard's forge in Anudnabia");
  await scriptMove(ctx, c, LLAALAM, line(SPOTS.chapels), SPOTS.chapels.re, 'placed back beside Lalatia in the Imperial Chapels');
  await c.waitFor(sees(LALATIA), 120_000, `${c.name} sees ${LALATIA} again`);
  const me = h.who === 'a' ? 0 : 1;
  before[h.who] = {
    engine: (await standingOf(c, FACTION))?.reputation ?? 0,
    stored: (await storedStanding(ctx, MARKS[me], FACTION))?.reputation ?? 0,
    other: (await storedStanding(ctx, MARKS[1 - me], FACTION))?.reputation ?? 0,
  };
  ctx.log(`  (${c.name}: Imperial Cult reputation before the hand-in: engine ${before[h.who].engine}, record ${before[h.who].stored}; the other's record ${before[h.who].other})`);
}

/** The reputation the record holds for `mark`, polled until `want` or the step runs out. */
async function storedRepUntil(ctx, mark, want) {
  let v = null;
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    v = (await storedStanding(ctx, mark, FACTION))?.reputation ?? 0;
    if (v === want) break;
  }
  return v;
}

async function afterA(ctx, { a, b }) {
  const was = before.a;
  assert.equal((await standingOf(a, FACTION))?.reputation, was.engine + 10, "A's engine did not gain the hand-in's 10 Imperial Cult reputation");
  assert.equal(await storedRepUntil(ctx, MARKS[0], was.stored + 10), was.stored + 10, "the server's record of A did not gain the hand-in's 10 reputation");
  assert.equal((await storedStanding(ctx, MARKS[1], FACTION))?.reputation ?? 0, was.other, "A's hand-in moved B's stored Imperial Cult reputation");
  for (const item of [HAMMER, REWARD]) assert.equal(await countOf(b, item), 0, `B holds ${item} after A's hand-in`);
  ctx.log(`ok: A's hand-in gave A 10 Imperial Cult reputation (engine and record); B's record stayed at ${was.other}`);
}

async function afterRelog(ctx, { a, b }) {
  assert.equal((await standingOf(a, FACTION))?.reputation, before.a.engine + 10, "A came back without the hand-in's reputation");
  assert.equal((await standingOf(b, FACTION))?.reputation ?? 0, before.a.other, "B came back with A's reputation");
  assert.ok(await countOf(a, REWARD) >= 1, 'A came back without foe-grinder');
  ctx.log('ok: after fresh logins A keeps its reputation and foe-grinder; B has neither');
}

async function afterB(ctx, { a, b }) {
  const was = before.b;
  assert.equal((await standingOf(b, FACTION))?.reputation, was.engine + 10, "B's engine did not gain its own hand-in's 10 reputation");
  assert.equal(await storedRepUntil(ctx, MARKS[1], was.stored + 10), was.stored + 10, "the server's record of B did not gain B's 10 reputation");
  assert.equal((await storedStanding(ctx, MARKS[0], FACTION))?.reputation ?? 0, was.other, "B's hand-in moved A's stored reputation");
  assert.equal(await countOf(a, REWARD), 1, "B's hand-in gave A a second foe-grinder");
  ctx.log('ok: B gained its own 10 reputation and foe-grinder; A unchanged');
}

export default (ctx) => contract(ctx, {
  tag: 'icx', cell: 'Ebonheart, Imperial Chapels', mark: MARKS, faction: FACTION,
  prepare, afterA, afterRelog, afterB,
  join: { npc: LALATIA, steps: [{ topic: 'join the imperial cult' }, { choice: 1 }] },
  take: {
    npc: LALATIA, quest: QUEST, stage: 1,
    steps: [{ topic: 'skull-crusher', expectInfo: '20440153162230210429' }, { choice: 1, expectInfo: '2280321719426622601' },
      { choice: 2, expectInfo: '1930678221600320481' }, { choice: 3, expectInfo: '221243748513011976' }],
  },
  work,
  hand: { npc: LALATIA, steps: [{ greets: '620624443268656991' }], stage: 50, gets: [[REWARD, 1]] },
});

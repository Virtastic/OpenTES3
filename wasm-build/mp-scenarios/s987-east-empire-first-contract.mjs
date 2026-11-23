// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s987: TWO PLAYERS JOIN THE EAST EMPIRE COMPANY AND RUN CARNIUS MAGIUS'S FIRST ASSIGNMENT
// (CO_1, "Establish the Mine", Bloodmoon), each on their own, and A's hand-in moves A's colony
// and not B's. Ticket OT3-851 (audit Phase 1 gap 8: s462 proves the Raven Rock colony stages,
// nothing covered joining the Company). Skeleton: _contract.mjs.
// The ids, read from Bloodmoon.esm. Carnius Magius stands in Fort Frostmoth, Imperial Cult Shrine
// until the colony is built (he moves to Raven Rock later), so the contract is played there:
//   join: "join the East Empire Company": the menu INFO 213599299468411207 (RankRequirement 3,
//         not SameFaction) offers 1/2; choice 1 = INFO 1235330461088413493 PCRaiseRank (joins at
//         rank 0). The topic is taught by his "East Empire Company" line (else topic:, logged).
//   take: "assignment": INFO 2677025201256302964 (journal CO_1 == 0, any faction) Journal CO_1 10.
//   work: SEAM. The real path is: escort Gidar Verothan, Gamin Girith and Sabinus Oranius from the
//         Frostmoth dock to Raven Rock (CO_1 20 at Gidar's "ready to go", 30 on arrival), Falco
//         Galenus hands over one ebony ore (CO_1 40), and four more are mined. Here CO_1 40 is
//         written with quest: and five ingred_raw_ebony_01 are given with give:, both logged.
//   hand: "assignment" with CO_1 == 40 and five ebony: INFO 2988850141187219694 (PC faction East
//         Empire Company): five ore leave, 100 gold and bk_BM_stockcert arrive, Journal CO_1 50,
//         StartScript ColonyTimer. ColonyTimer's first frame sets ColonyState 0 -> 1 ON THAT
//         PLAYER'S ENGINE (the global is the colony's stage: ~20 colony scripts read it, s462).
// WHAT IT ADDS TO THE CONTRACT SKELETON: ColonyState is a story global (every script that writes
// it, ColonyTimer and ColonyEstateTimer, is client class in script-classes.json; no world or
// both-class script writes it, so ContentTable.setScriptClasses keeps it in storyGlobals and
// quests.ts stores a write on the writer's character, relays it to nobody and never seeds the peer
// with it). So:
//   - before: both read ColonyState 0 (or none yet: the content default is 0).
//   - after A's hand-in: A's engine reads ColonyState 1 and the server's record of A holds 1;
//     B's engine still reads 0 and B's record holds no 1, over a 10 s watch beside A.
//   - after the fresh logins: A comes back at 1, B at 0.
//   - after B's own hand-in: B reaches 1 on its own; A stays at 1.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank-0 requirements (else faction: hook, WARN);
// that "assignment" is offered after the join (else topic:, logged); that the dialogue's
// StartScript runs ColonyTimer on the client (if ColonyState never reaches 1 on A the assertion
// says so: that would be a finding, not a seam).
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS (bot:, quest:, give:,
// faction: fallback). Unrun at commit time.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { RETAIL, ROOT } from './_phase.mjs';
import { STEP, docByGlobal, globalOf, pick } from './_journey.mjs';
import { stageExpr } from './_dialogue.mjs';
import { MARK, handOver, run as contract, seam } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const CARNIUS = 'carnius magius';
const QUEST = 'co_1', STATE = 'ColonyState';
const MARKS = [83, 84];
const EBONY = 'ingred_raw_ebony_01';

/** The engine's ColonyState; an absent mirror entry is the content default, 0. */
const colonyOf = async (c) => Number((await globalOf(c, STATE)) ?? 0);
const colonyExpr = (v) => `(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g){if(k.toLowerCase()==="colonystate")return Number(g[k])===${v};}return ${v}===0;})()`;
/** The server's record of the character marked MARK = `mark`: its stored ColonyState (0 when none). */
async function storedColony(ctx, mark) {
  const d = await docByGlobal(ctx, MARK, mark);
  assert.ok(d, `the server's record of the character marked ${MARK} = ${mark} was not found`);
  return Number(pick(d.globals ?? {}, STATE) ?? 0);
}

async function work(ctx, c) {
  seam(ctx, c, `the escort of Gidar, Gamin and Sabinus to Raven Rock and Falco's ebony are not played: ${QUEST} 40 written with quest:`);
  await c.cmd(`quest:${QUEST}:40`);
  await c.waitFor(stageExpr(QUEST, 40), STEP, `${c.name}: quest: did not write ${QUEST} 40`);
  await handOver(ctx, c, EBONY, 5, 'the five ebony ore Carnius asks for (one from Falco, four mined)');
}

async function prepare(ctx, c) {
  const v = await colonyOf(c);
  assert.equal(v, 0, `${c.name} starts at ${STATE} ${v}, not 0 (a fresh character's colony is untouched)`);
}

/** Step 3: A's hand-in raised A's colony; B, beside A, is still at 0. */
async function afterA(ctx, { a, b }) {
  await a.waitFor(colonyExpr(1), STEP, `A: the hand-in's StartScript ColonyTimer did not set ${STATE} 1 on A's engine (now ${await colonyOf(a)})`);
  for (const until = Date.now() + 10_000; Date.now() < until; await ctx.sleep(1_000)) {
    const vb = await colonyOf(b);
    assert.equal(vb, 0, `A's first contract moved B's ${STATE} to ${vb} (a story global is the character's, server/src/core/quests.ts)`);
  }
  let sa = 0;
  for (const until = Date.now() + STEP; Date.now() < until && sa !== 1; await ctx.sleep(1_000)) sa = await storedColony(ctx, MARKS[0]);
  assert.equal(sa, 1, `the server's record of A holds ${STATE} ${sa}, not 1`);
  const sb = await storedColony(ctx, MARKS[1]);
  assert.equal(sb, 0, `the server's record of B holds ${STATE} ${sb}: A's colony leaked into B's character`);
  ctx.log(`ok: A's hand-in set A's ${STATE} 1 (engine and record); B's stayed 0`);
}

async function afterRelog(ctx, { a, b }) {
  await a.waitFor(colonyExpr(1), STEP, `A came back at ${STATE} ${await colonyOf(a)}, not 1`);
  await ctx.sleep(3_000);
  assert.equal(await colonyOf(b), 0, `B came back at ${STATE} ${await colonyOf(b)}, not 0`);
  ctx.log(`ok: after fresh logins A reads ${STATE} 1, B 0`);
}

async function afterB(ctx, { a, b }) {
  await b.waitFor(colonyExpr(1), STEP, `B: B's own hand-in did not set B's ${STATE} 1 (now ${await colonyOf(b)})`);
  assert.equal(await colonyOf(a), 1, `B's hand-in moved A's ${STATE} to ${await colonyOf(a)}`);
  let sb = 0;
  for (const until = Date.now() + STEP; Date.now() < until && sb !== 1; await ctx.sleep(1_000)) sb = await storedColony(ctx, MARKS[1]);
  assert.equal(sb, 1, `the server's record of B holds ${STATE} ${sb} after B's own hand-in, not 1`);
  assert.equal(await storedColony(ctx, MARKS[0]), 1, `the server's record of A moved off ${STATE} 1`);
  ctx.log(`ok: B reached ${STATE} 1 by its own contract; A unchanged`);
}

export default async function run(ctx) {
  if (!RETAIL || !existsSync(join(ROOT, 'play', 'mwdata', 'Bloodmoon.esm'))) { ctx.log('SKIP: Morrowind.esm + Bloodmoon.esm required in play/mwdata'); return; }
  return contract(ctx, {
    tag: 'eec', cell: 'Fort Frostmoth, Imperial Cult Shrine', mark: MARKS, faction: 'east empire company',
    prepare, afterA, afterRelog, afterB,
    join: { npc: CARNIUS, steps: [{ topic: 'join the east empire company' }, { choice: 1 }] },
    take: { npc: CARNIUS, steps: [{ topic: 'assignment', expectInfo: '2677025201256302964' }], quest: QUEST, stage: 10 },
    work,
    hand: {
      npc: CARNIUS, steps: [{ topic: 'assignment', expectInfo: '2988850141187219694' }], stage: 50,
      takes: [[EBONY, 5]], gets: [['gold_001', 100], ['bk_bm_stockcert', 1]],
    },
  });
}

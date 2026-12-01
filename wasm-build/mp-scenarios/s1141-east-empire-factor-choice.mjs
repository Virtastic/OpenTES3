// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1141: BLOODMOON'S EAST EMPIRE COMPANY, THE CROSSROADS OF THE LINE FOR TWO PLAYERS: Falco
// Galenus or Carnius Magius (CO_Choice). A sides with Falco, B with Carnius, and each NPC answers
// each character by that character's own choice, through the record and a relog. Ticket OT3-1030
// (the full-game map's gap "East Empire Company (Bloodmoon): middle and end, none";
// docs/FULLGAME-COVERAGE.md). Every later assignment comes from the side chosen here (Falco: CO_6
// to CO_13, the Factor; Carnius: CO_4a to CO_13a), so one character's choice leaking into the
// other's would hand the second player the wrong half of the line.
// The ids, read from Bloodmoon.esm (pinned by server/test/s1141plan.test.ts):
//   join (Fort Frostmoth, Imperial Cult Shrine): Carnius, "join the east empire company",
//         choice 1 (s987's path; the faction: hook only on the requirements refusal, WARN).
//   both: placed beside Falco in Raven Rock (-25,19, mwscript: Position; the walk and the boat are
//         not played); "aiding me" (taught with topic: when not offered: the colony's first
//         assignments, CO_1 to CO_3, are not played) = 14474317972410625803 (no filter):
//         CO_Choice 22. Placed back beside Carnius; "aiding me" = 1198821995279888290
//         (CO_Choice >= 20): 25.
//   B, beside Carnius: "aiding me" = 3673208881304510560 (CO_Choice == 25) offers 3 "I'll do as you
//         wish" / 4 "No"; choice 3 = 21654105471991116184: CO_Choice 50, Set ColonySide to 2.
//         A, standing there, keeps CO_Choice 25 and ColonySide 0 (10 s watch).
//   both: placed beside Falco. A: "aiding me" = 13804127071074624920 (CO_Choice >= 22) offers 1
//         "Yes" / 2 "No"; choice 1 = 1307668252958912919: CO_Choice 40, Set ColonySide to 1.
//         B: "aiding me" = 740273771187514530 (CO_Choice == 50: "You have made your choice"), not
//         A's menu. A again: 19719233132606017381 (ColonySide == 1: "You've already agreed").
//   the record: A holds CO_Choice 40 and ColonySide 1, B 50 and 2.
//   fresh logins: each engine has its own stage and side; Falco answers A 19719233132606017381
//         and B 740273771187514530 again; beside Carnius, A gets 1543619101927727209 (CO_Choice ==
//         40: "I am disappointed") and B 1475227665173746596 (ColonySide == 2: "You're already
//         helping me").
// ColonySide is a story global: only dialogue results write it (Bloodmoon's scripts read it), so
// quests.ts stores a write on the writer's character and relays it to no other player.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Falco stands at his placed spot in Raven Rock at
// ColonyState 0 (ColonyTimer moves him only at ColonyState 20); the Position spot 60 u from him is
// on the ground; the rank-0 join.
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, topic:,
// faction: fallback). Unrun at commit time.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT } from './_phase.mjs';
import { STEP, docByGlobal, globalOf, hasExpr, pick, relogFresh } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { MARK, converse, joinFaction, joined, scriptMove } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const QUEST = 'co_choice', SIDE = 'ColonySide', FACTION = 'east empire company';
const FALCO = 'falco galenus', CARNIUS = 'carnius magius';
const MARKS = [142, 143];
// 60 u east of each NPC's placed spot; the plan test pins the NPCs there.
export const SPOTS = {
  falco: { npc: FALCO, cell: '-25,19', x: -197262, y: 160351, z: 879, re: /^-25, ?19$/ },
  carnius: { npc: CARNIUS, cell: 'Fort Frostmoth, Imperial Cult Shrine', x: 3564, y: 4653, z: 16417, re: /^fort frostmoth, imperial cult shrine$/i },
};
const START = 'Fort Frostmoth, Imperial Cult Shrine';
const sees = (npc) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(npc)}]`;
const sideOf = async (c) => Number((await globalOf(c, SIDE)) ?? 0);
const sideExpr = (v) => `(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g){if(k.toLowerCase()==="colonyside")return Number(g[k])===${v};}return ${v}===0;})()`;

/** Beside Falco (exterior Position) or Carnius (PositionCell). The line runs on whichever of the
 *  two the player sees now (after a relog that is the one it logged out beside); a player
 *  already beside the target stays. */
async function goTo(ctx, c, where) {
  const s = SPOTS[where];
  if (await c.eval(`${s.re}.test(String(window.omw.state.cell||"")) && ${sees(s.npc)}`)) return;
  const via = (await c.eval(sees(FALCO))) ? FALCO : CARNIUS;
  const line = where === 'falco' ? `Player->Position ${s.x} ${s.y} ${s.z} 0` : `Player->PositionCell ${s.x} ${s.y} ${s.z} 0 "${s.cell}"`;
  await scriptMove(ctx, c, via, line, s.re, `placed beside ${s.npc}`);
  await c.waitFor(sees(s.npc), 120_000, `${c.name} sees ${s.npc}`);
}

async function stored(ctx, mark) {
  const d = await docByGlobal(ctx, MARK, mark);
  assert.ok(d, `the server's record of the character marked ${MARK} = ${mark} was not found`);
  return { stage: pick(d.journal ?? {}, QUEST), side: Number(pick(d.globals ?? {}, SIDE) ?? 0), member: pick(d.factions ?? {}, FACTION) !== undefined };
}
async function storedUntil(ctx, mark, want) {
  let s = null;
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    s = await stored(ctx, mark);
    if (s.stage === want.stage && s.side === want.side) break;
  }
  return s;
}

/** Each NPC's "aiding me" to each character, after the choice: the line its own choice picks. */
async function answersByChoice(ctx, a, b) {
  await Promise.all([goTo(ctx, a, 'falco'), goTo(ctx, b, 'falco')]);
  await converse(ctx, a, FALCO, [{ topic: 'aiding me', expectInfo: '19719233132606017381' }]);
  await converse(ctx, b, FALCO, [{ topic: 'aiding me', expectInfo: '740273771187514530' }], { side: Math.PI });
  await Promise.all([goTo(ctx, a, 'carnius'), goTo(ctx, b, 'carnius')]);
  await converse(ctx, a, CARNIUS, [{ topic: 'aiding me', expectInfo: '1543619101927727209' }]);
  await converse(ctx, b, CARNIUS, [{ topic: 'aiding me', expectInfo: '1475227665173746596' }], { side: Math.PI });
}

export default async function run(ctx) {
  if (!RETAIL || !existsSync(join(ROOT, 'play', 'mwdata', 'Bloodmoon.esm'))) { ctx.log('SKIP: Morrowind.esm + Bloodmoon.esm required in play/mwdata'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: START };
  let a = await ctx.launchClient('eco-a', '', boot);
  let b = await ctx.launchClient('eco-b', '', boot);
  const spec = { faction: FACTION, join: { npc: CARNIUS, steps: [{ topic: 'join the east empire company' }, { choice: 1 }] } };
  for (const [c, mark] of [[a, MARKS[0]], [b, MARKS[1]]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(sees(CARNIUS), 180_000, `${c.name} sees ${CARNIUS} in "${START}"`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
    assert.equal(await stageOf(c, QUEST), undefined, `${c.name} already has ${QUEST}`);
    assert.equal(await sideOf(c), 0, `${c.name} starts on a side`);
  }

  // --- 1. both join the Company by Carnius's real line.
  const real = await Promise.all([joinFaction(ctx, a, spec, 0), joinFaction(ctx, b, spec, Math.PI)]);
  ctx.log(`ok: both joined the East Empire Company (${real.map((x) => (x ? 'real dialogue' : 'faction: hook')).join(', ')})`);

  // --- 2. both hear Falco out (22), then Carnius (25).
  await Promise.all([goTo(ctx, a, 'falco'), goTo(ctx, b, 'falco')]);
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await converse(ctx, c, FALCO, [{ topic: 'aiding me', expectInfo: '14474317972410625803' }], { side });
    await c.waitFor(stageExpr(QUEST, 22), STEP, `${c.name}: Falco's "aiding me" did not write ${QUEST} 22 (engine ${JSON.stringify(await stageOf(c, QUEST))})`);
  }
  await Promise.all([goTo(ctx, a, 'carnius'), goTo(ctx, b, 'carnius')]);
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await converse(ctx, c, CARNIUS, [{ topic: 'aiding me', expectInfo: '1198821995279888290' }], { side });
    await c.waitFor(stageExpr(QUEST, 25), STEP, `${c.name}: Carnius's "aiding me" did not write ${QUEST} 25 (engine ${JSON.stringify(await stageOf(c, QUEST))})`);
  }
  ctx.log(`ok: both heard Falco and Carnius (${QUEST} 25)`);

  // --- 3. B sides with Carnius; A, beside B, does not move.
  await converse(ctx, b, CARNIUS, [{ topic: 'aiding me', expectInfo: '3673208881304510560' }, { choice: 3, expectInfo: '21654105471991116184' }], { side: Math.PI });
  await b.waitFor(stageExpr(QUEST, 50), STEP, `B: choice 3 did not write ${QUEST} 50 (engine ${JSON.stringify(await stageOf(b, QUEST))})`);
  await b.waitFor(sideExpr(2), STEP, `B: choice 3 did not set ${SIDE} 2 (now ${await sideOf(b)})`);
  for (const until = Date.now() + 10_000; Date.now() < until; await ctx.sleep(1_000)) {
    assert.equal(await sideOf(a), 0, `B's choice moved A's ${SIDE} to ${await sideOf(a)} (a story global is the character's)`);
    assert.equal(await stageOf(a, QUEST), 25, `B's choice moved A's ${QUEST}`);
  }
  ctx.log(`ok: B sided with Carnius (${QUEST} 50, ${SIDE} 2); A stayed at 25, ${SIDE} 0`);

  // --- 4. A sides with Falco; Falco answers B by B's choice.
  await Promise.all([goTo(ctx, a, 'falco'), goTo(ctx, b, 'falco')]);
  await converse(ctx, a, FALCO, [{ topic: 'aiding me', expectInfo: '13804127071074624920' }, { choice: 1, expectInfo: '1307668252958912919' }]);
  await a.waitFor(stageExpr(QUEST, 40), STEP, `A: choice 1 did not write ${QUEST} 40 (engine ${JSON.stringify(await stageOf(a, QUEST))})`);
  await a.waitFor(sideExpr(1), STEP, `A: choice 1 did not set ${SIDE} 1 (now ${await sideOf(a)})`);
  await ctx.sleep(3_000);
  assert.equal(await sideOf(b), 2, `A's choice moved B's ${SIDE} to ${await sideOf(b)}`);
  assert.equal(await stageOf(b, QUEST), 50, `A's choice moved B's ${QUEST}`);
  await converse(ctx, b, FALCO, [{ topic: 'aiding me', expectInfo: '740273771187514530' }], { side: Math.PI });
  await converse(ctx, a, FALCO, [{ topic: 'aiding me', expectInfo: '19719233132606017381' }]);
  ctx.log(`ok: A sided with Falco (${QUEST} 40, ${SIDE} 1); Falco answers B as Carnius's man and A as his own`);

  // --- 5. the server's record.
  const [sa, sb] = [await storedUntil(ctx, MARKS[0], { stage: 40, side: 1 }), await storedUntil(ctx, MARKS[1], { stage: 50, side: 2 })];
  ctx.log(`stored: A ${JSON.stringify(sa)}, B ${JSON.stringify(sb)}`);
  assert.deepEqual(sa, { stage: 40, side: 1, member: true }, "the server's record of A is not Falco's side");
  assert.deepEqual(sb, { stage: 50, side: 2, member: true }, "the server's record of B is not Carnius's side");

  // --- 6. fresh logins: each comes back on its own side, and both NPCs still answer by it.
  a = await relogFresh(ctx, a, 'eco-a', boot);
  b = await relogFresh(ctx, b, 'eco-b', boot);
  await a.waitFor(sideExpr(1), STEP, `A came back at ${SIDE} ${await sideOf(a)}, not 1`);
  await b.waitFor(sideExpr(2), STEP, `B came back at ${SIDE} ${await sideOf(b)}, not 2`);
  assert.equal(await stageOf(a, QUEST), 40, 'A came back without its choice');
  assert.equal(await stageOf(b, QUEST), 50, "B came back with A's choice, or lost its own");
  for (const c of [a, b]) assert.ok(await joined(c, FACTION), `${c.name} came back outside the East Empire Company`);
  await answersByChoice(ctx, a, b);
  ctx.log('ok: after fresh logins Falco and Carnius answer each character by its own choice');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two members of the East Empire Company took opposite sides at the crossroads (A Falco, B Carnius); each choice is its own character\'s in the engine, the record and after a relog, and each NPC answers by it');
}

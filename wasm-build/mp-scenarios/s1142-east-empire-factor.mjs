// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1142: BLOODMOON'S EAST EMPIRE COMPANY LINE END FOR TWO PLAYERS: A, Falco's man, confronts and
// kills Carnius Magius and is named Factor (CO_13, "Under Siege"), while B, Carnius's man, stands
// in the same shrine. Ticket OT3-1030 (the full-game map's gap "East Empire Company (Bloodmoon):
// none (CO_13 / CO_Estate, the Factor's end)"; docs/FULLGAME-COVERAGE.md). s1141 proves the
// crossroads (CO_Choice) for two players; this proves the end of Falco's half.
// In one shared world the end kills ONE unique NPC that the other half of the line still needs:
// Carnius gives Carnius's men every later assignment (CO_4a to CO_13a), and Falco closes the
// colony to anyone whose world has Carnius dead before the end (greeting 10914232193242315016:
// CO_13 < 60, Dead "carnius magius" >= 1, "the colony is as good as closed", Goodbye).
// The ids, read from Bloodmoon.esm (pinned by server/test/s1142plan.test.ts):
//   join (Fort Frostmoth, Imperial Cult Shrine): Carnius, "join the east empire company", choice 1.
//   seams (logged): A ColonySide 1, CO_Choice 40, CO_13 30 (the line before its end: the colony's
//         assignments, the Skaal attack on the mine and Falco's note, are s1141's and the
//         matrix's); B ColonySide 2, CO_Choice 50. A is toughened (a level-1 character in a fight).
//   A: Carnius, "skaal attack" = 999522272564318481 (CO_13 == 30, ColonySide == 1): CO_13 40,
//         SetFight 100, StartCombat Player, Goodbye. A kills him with hitn: blows through the peer;
//         his script ColonyCarnius on his OnDeath (CO_13 == 40) writes CO_13 60, credited to A.
//   B, in the shrine through A's fight: Carnius stands and is unhurt on B's screen; B's journal and
//         globals do not move; Carnius still answers B "aiding me" = 1475227665173746596
//         (ColonySide == 2: "You're already helping me").
//   A, placed beside Falco in Raven Rock: Falco's greeting 8185135575641753 (CO_13 == 60,
//         ColonySide == 1): PCRaiseRank x9 (the Company's top rank, 9 of 9: Factor), CO_13 70,
//         ColonyState 23.
//   B, placed beside Falco: his greeting is 6119103351129816341 (the plain one), NOT
//         10914232193242315016 (A's kill must not close B's colony).
//   relog: A comes back at CO_13 70 and rank 9, and Carnius lies dead or is gone in A's shrine;
//         B comes back at its own stage and rank 1, and Carnius stands in B's shrine and talks.
//   the record: A CO_13 70, ColonySide 1, rank 9; B no CO_13, ColonySide 2, rank 1.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Carnius's StartCombat from A's dialogue makes A's fight
// a private one (a fork: s592/s639); his OnDeath journal write on the peer is credited to the
// killer (OT3-292); Falco stands at his placed spot at ColonyState 0.
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS (bot:, quest:, gvar:,
// mwscript:, hitn:, faction: fallback). Unrun at commit time.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { RETAIL, ROOT, deadOrGoneExpr, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { STEP, pick, toughen } from './_journey.mjs';
import { joinFaction, joined, scriptMove, standingOf } from './_contract.mjs';
import { MARKS, converse, findings, globalByHook, pair, reaches, relogBoth, sameAs, snapshotOf, stageByHook, stageNow, stored, storedGlobal, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

const FACTION = 'east empire company', QUEST = 'co_13', CHOICE = 'co_choice', SIDE = 'ColonySide';
export const CARNIUS = 'carnius magius', FALCO = 'falco galenus', NUNCIUS = 'antonius nuncius';
export const INFO = {
  confront: '999522272564318481', carniusToB: '1475227665173746596', factor: '8185135575641753',
  falcoToB: '6119103351129816341', colonyClosed: '10914232193242315016',
};
export const TOP_RANK = 9; // the Company's nine ranks, 1-based as the factions mirror reports them
// 60 u east of each NPC's placed spot; the plan test pins the NPCs there.
export const SPOTS = {
  falco: { npc: FALCO, cell: '-25,19', x: -197262, y: 160351, z: 879, re: /^-25, ?19$/ },
  shrine: { npc: NUNCIUS, cell: 'Fort Frostmoth, Imperial Cult Shrine', x: 3815, y: 3541, z: 15899, re: /^fort frostmoth, imperial cult shrine$/i },
};
const START = 'Fort Frostmoth, Imperial Cult Shrine';
const sees = (npc) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(npc)}]`;
const rankOf = async (c) => (await standingOf(c, FACTION))?.rank ?? 0;

/** Beside Falco (exterior Position) or back in the shrine beside Antonius Nuncius (PositionCell),
 *  run on Falco or Nuncius, whichever the player sees (Carnius may lie dead in A's shrine).
 *  OT3-1459: not Constans Atrius -- ColonyConstans (Bloodmoon.esm) keeps him Disabled until CO_9 >= 10
 *  or CO_12a >= 40, which the seams never set, so the mwscript: hook found no enabled ref of him. */
async function goTo(ctx, c, where) {
  const s = SPOTS[where];
  if (await c.eval(`${s.re}.test(String(window.omw.state.cell||""))`)) return;
  const via = (await c.eval(sees(FALCO))) ? FALCO : NUNCIUS;
  const line = where === 'falco' ? `Player->Position ${s.x} ${s.y} ${s.z} 0` : `Player->PositionCell ${s.x} ${s.y} ${s.z} 0 "${s.cell}"`;
  await scriptMove(ctx, c, via, line, s.re, `placed beside ${s.npc}`);
  await c.waitFor(sees(s.npc), 120_000, `${c.name} sees ${s.npc}`);
}

export default async function run(ctx) {
  if (!RETAIL || !existsSync(join(ROOT, 'play', 'mwdata', 'Bloodmoon.esm'))) { ctx.log('SKIP: Morrowind.esm + Bloodmoon.esm required in play/mwdata'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'fac', START);
  for (const c of [a, b]) await c.waitFor(standingExpr(CARNIUS), 180_000, `${c.name} sees ${CARNIUS} standing in "${START}"`);

  // --- 1. both join; each is put at its own half of the line.
  const spec = { faction: FACTION, join: { npc: CARNIUS, steps: [{ topic: 'join the east empire company' }, { choice: 1 }] } };
  const real = await Promise.all([joinFaction(ctx, a, spec, 0), joinFaction(ctx, b, spec, Math.PI)]);
  ctx.log(`ok: both joined the East Empire Company (${real.map((x) => (x ? 'real dialogue' : 'faction: hook')).join(', ')})`);
  const why = "the line before its end is s1141's and the matrix's";
  await globalByHook(ctx, a, SIDE, 1, `Falco's man: ${why}`);
  await stageByHook(ctx, a, CHOICE, 40, why);
  await stageByHook(ctx, a, QUEST, 30, `Falco's note from the Skaal attack: ${why}`);
  await globalByHook(ctx, b, SIDE, 2, `Carnius's man: ${why}`);
  await stageByHook(ctx, b, CHOICE, 50, why);
  await toughen(ctx, a, 4);
  const rankA0 = await rankOf(a), rankB0 = await rankOf(b);

  // --- 2. A confronts Carnius and kills him; B stands in the shrine.
  const bBefore = await snapshotOf(b, { quests: [QUEST, CHOICE], globals: [SIDE, 'ColonyState'] });
  const hpB0 = JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[CARNIUS]?.hp;
  await converse(ctx, a, CARNIUS, [{ topic: 'skaal attack', expectInfo: INFO.confront }]);
  await reaches(a, QUEST, 40, `Carnius's "skaal attack" (INFO ${INFO.confront})`);
  const k = await killUntil(ctx, a, CARNIUS, { dmg: 400, every: 1_500, budgetMs: 240_000 });
  assert.ok(k.n >= 0, `A never killed ${CARNIUS} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  ctx.log(`ok: A killed ${CARNIUS} (${k.n} blows, ${k.how}); forks naming him: ${srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === CARNIUS).length}`);
  await reaches(a, QUEST, 60, "Carnius's OnDeath (ColonyCarnius: CO_13 40 -> 60)");
  await ctx.sleep(4_000);
  const onB = JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[CARNIUS];
  if (!onB || onB.dead) f.add(`${CARNIUS} is ${onB ? 'dead' : 'gone'} on B's screen after A's kill: A's line end took Carnius's half of the line from B`);
  else if (hpB0 !== undefined && onB.hp < hpB0) f.add(`${CARNIUS} lost health on B's screen during A's fight (${hpB0} -> ${onB.hp})`);
  f.add(sameAs(bBefore, await snapshotOf(b, { quests: [QUEST, CHOICE], globals: [SIDE, 'ColonyState'] }), 'B', "A confronted and killed Carnius"));
  if (onB && !onB.dead) await converse(ctx, b, CARNIUS, [{ topic: 'aiding me', expectInfo: INFO.carniusToB }], { side: Math.PI });
  ctx.log('ok: B, Carnius\'s man, still has a living Carnius who answers it as his own');

  // --- 3. A is named Factor; Falco does not close B's colony.
  await goTo(ctx, a, 'falco');
  await converse(ctx, a, FALCO, [{ greets: INFO.factor }]);
  await reaches(a, QUEST, 70, `Falco's greeting (INFO ${INFO.factor})`);
  for (const until = Date.now() + STEP; Date.now() < until && (await rankOf(a)) < TOP_RANK;) await ctx.sleep(1_000);
  assert.equal(await rankOf(a), TOP_RANK, `A's Company rank after Falco's nine PCRaiseRank is ${await rankOf(a)} (from ${rankA0}), not the top (${TOP_RANK}: Factor)`);
  ctx.log(`ok: A is Factor (${QUEST} 70, rank ${rankA0} -> ${TOP_RANK})`);
  await goTo(ctx, b, 'falco');
  await converse(ctx, b, FALCO, [], { side: Math.PI }).then((r) => {
    const said = [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
    if (said.includes(INFO.colonyClosed)) f.add(`Falco told B "the colony is as good as closed" (INFO ${INFO.colonyClosed}): A's kill of Carnius counts as dead in B's world`);
    else if (!said.includes(INFO.falcoToB)) f.add(`Falco greeted B with INFO ${r.info}, not the plain ${INFO.falcoToB}`);
  });
  if ((await rankOf(b)) !== rankB0) f.add(`B's Company rank moved with A's promotion (${rankB0} -> ${await rankOf(b)})`);
  if ((await stageNow(b, QUEST)) !== null) f.add(`B holds ${QUEST} ${await stageNow(b, QUEST)} (A's line end reached B)`);

  // --- 4. fresh logins: A's Carnius is dead, B's stands.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'fac', boot);
  assert.equal(await stageNow(a, QUEST), 70, `A's ${QUEST} after the relog`);
  assert.equal(await rankOf(a), TOP_RANK, "A's rank after the relog");
  assert.equal(await rankOf(b), rankB0, "B's rank after the relog");
  for (const c of [a, b]) assert.ok(await joined(c, FACTION), `${c.name} came back outside the Company`);
  await Promise.all([goTo(ctx, a, 'shrine'), goTo(ctx, b, 'shrine')]);
  await ctx.sleep(5_000);
  if (!(await a.eval(deadOrGoneExpr(CARNIUS)))) f.add(`${CARNIUS} stands again in A's shrine after the relog (A killed him)`);
  const standsForB = await b.waitFor(standingExpr(CARNIUS), 60_000, 'x').then(() => true, () => false);
  if (!standsForB) f.add(`${CARNIUS} does not stand in B's shrine after the relog: B's half of the line has no Carnius`);
  else await converse(ctx, b, CARNIUS, [{ topic: 'aiding me', expectInfo: INFO.carniusToB }], { side: Math.PI });

  // --- 5. the server's record.
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 70, `A's stored ${QUEST}`);
  assert.equal(Number(storedGlobal(sa, SIDE)), 1, `A's stored ${SIDE}`);
  assert.equal(pick(sa.factions ?? {}, FACTION)?.rank, TOP_RANK, `A's stored Company rank`);
  assert.equal(storedStage(sb, QUEST), undefined, `B's stored ${QUEST} (A's line end reached B's record)`);
  assert.equal(Number(storedGlobal(sb, SIDE)), 2, `B's stored ${SIDE}`);
  assert.equal(pick(sb.factions ?? {}, FACTION)?.rank, rankB0, `B's stored Company rank`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the East Empire Company line end beside the other half of the line');
  ctx.log("PASS: A, Falco's man, killed Carnius and was named Factor (CO_13 70, rank 9); B, Carnius's man, kept a living Carnius, its own stage and rank, through the record and a relog");
}

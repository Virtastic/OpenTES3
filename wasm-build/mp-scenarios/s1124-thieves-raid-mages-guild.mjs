// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1124: THE THIEVES' RAID ON THE ALD-RUHN MAGES GUILD, FOR A THIEF AND A MAGE (TG_LootAldruhnMG,
// "Anarenen's devil tanto"). OT3-1030 (the full game for two players: the Thieves Guild's middle and
// a guild line that reaches into another guild's hall). Aengoth's job is the game's sharpest
// cross-guild effect: the line that gives it runs StartScript TG_LootMG, which DISABLES nine
// members of the Ald-ruhn Mages Guild -- Edwinna Elbert, the steward every Mage needs for the
// guild's middle, among them -- and AddItems the tanto into Anarenen's locked chest there; the
// hall's guard Manis Virmaulese is enabled and turns on the thief. The hand-in runs TG_LootMG2,
// which enables the nine again. In one shared world a Thief taking this job would empty the Mages
// Guild's hall for every Mage, and the chest's tanto would be there for anyone.
// The ids, read from Morrowind.esm (pinned by server/test/s1124plan.test.ts):
//   Aengoth, "Ald-ruhn, The Rat In The Pot", "anareren's devil tanto" (a Thief):
//     take 2013624711243725845 (TG_LootAldruhnMG < 10): 10, StartScript TG_LootMG, the chest's
//     AddItem; hand 2185528502307216796 (holds the tanto): "was there a guard" menu, choice 3 =
//     377377382008329747 (the Yes/No menu), choice 1 = 141097491317022: 100, the tanto taken,
//     +5 reputation, StartScript TG_LootMG2.
//   Edwinna Elbert, "Ald-ruhn, Guild of Mages", "chronicles of nchuleft" (a Mage): 2946918012419552
//     Yes/No; choice 1 = 1786816122756313471: 250 gold, MG_NchuleftBook 10.
//   chest_small_02_anararen (lock 65, owned) in the Mages' hall; manisVirmScript enables Manis and
//   ForceGreets for a character with 0 < TG_LootAldruhnMG < 100, disables him otherwise.
// What it proves:
//   1. A (Thieves rank 1: SEAM) takes Aengoth's job by real clicks (10).
//   2. In the Mages' hall: B (Mages rank 1: SEAM) still sees Edwinna and the eight others standing,
//      and no Manis; Edwinna gives B the Nchuleft job by real clicks (MG_NchuleftBook 10, 250 gold).
//      A's world has the nine gone (disabled) and Manis up (FINDINGS when B's or A's world says
//      otherwise: the disables and the guard are the thief's alone).
//   3. A deals with Manis if he stands (hitn:), unlocks the chest (SEAM: lockpicking is not played)
//      and takes the tanto (loot:). B, at the same chest (unlocked too), finds no tanto: the job's
//      AddItem was A's (FINDING otherwise).
//   4. A hands the tanto to Aengoth by the real menus: 100, the tanto gone. Back in the Mages' hall
//      the nine stand again for A (TG_LootMG2).
//   5. The stored records and a fresh login: A's TG_LootAldruhnMG 100, B's MG_NchuleftBook 10, no
//      cross-over; B's gold has its 250 and no tanto.
// THE SEAMS (logged): the ranks (faction:), the trips (mwscript: PositionCell on a ref of each
// hall), toughen, the theft's and the guard's bounty cleared (bounty:0), the chest's lock (Unlock),
// topics taught to the engine when no greeting has (topic:).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: TG_LootMG's Disables and the chest's AddItem on A's
// engine land as A's own facts (phase tables on: phase-refs.json lists the nine and the chest);
// manisVirmScript runs on each engine against that character's journal (script classes off).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, mwscript:, hitn:, loot:, bounty:, topic:).
// Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, toughen } from './_journey.mjs';
import { clearWindows, goldOf } from './_dialogue.mjs';
import { scriptMove } from './_contract.mjs';
import { RETAIL, killUntil, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, runLine, seam, stageNow, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
export const QUEST = 'tg_lootaldruhnmg', MG_JOB = 'mg_nchuleftbook';
export const AENGOTH = 'aengoth', EDWINNA = 'edwinna elbert', MANIS = 'manis virmaulese';
export const TANTO = 'devil_tanto_tgamg', CHEST = 'chest_small_02_anararen';
/** The nine TG_LootMG disables (Morrowind.esm), as the engine's record ids. */
export const NINE = ['erranil', 'movis darys', 'edwinna elbert', 'tremona maren', 'vala catraso', 'tanar llervi', 'orrent geontene', 'heem_la', 'anarenen'];
export const INFO = {
  take: '2013624711243725845', hand: '2185528502307216796', guard: '377377382008329747', paid: '141097491317022',
  mgMenu: '2946918012419552', mgTake: '1786816122756313471',
};
export const MG_GOLD = 250;
export const HALL = {
  rat: { name: 'Ald-ruhn, The Rat In The Pot', at: [251, 419, -246], via: 'in_redoran_hut_door_01' },
  mages: { name: 'Ald-ruhn, Guild of Mages', at: [2175, -297, -616], via: 'in_redoran_hut_door_01' },
};
/** Beside Anarenen's chest (1516,-690,-507), for the take. */
export const AT_CHEST = [1576, -690, -497];
const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const seen = async (c, rec) => { const r = JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[rec]; return !!r && r.dead !== true; };

async function moveTo(ctx, c, from, to, at = to.at) {
  const [x, y, z] = at;
  seam(ctx, c, `from "${from.name}" to "${to.name}"${at === to.at ? '' : ` (${at.join(',')})`} by PositionCell (the walk is not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x} ${y} ${z} 0 "${to.name}"`, re(to), `placed in ${to.name}`);
}
async function member(ctx, c, faction) {
  seam(ctx, c, `${faction} rank 1 by the faction: hook (the joins are s480 and s481)`);
  await c.cmd(`faction:${faction}:1`);
  await c.waitFor(`(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f){if(k.toLowerCase()===${JSON.stringify(faction)})return Number(String(f[k]).split("|")[0])>=1;}return false;})()`,
    30_000, `${c.name} is not a member of ${faction} after the faction: hook`);
}
/** The chest's lock (a seam) and the loot: hook's take of the tanto; the hook's answer. */
async function takeFromChest(ctx, c) {
  seam(ctx, c, `${CHEST}'s lock opened by Unlock (lockpicking is not played)`);
  await runLine(ctx, c, CHEST, 'Unlock');
  await c.eval('window.omw.state.lootTest = ""; 1');
  await c.cmd(`loot:${CHEST}:${TANTO}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', 30_000, `${c.name}: the loot: hook never answered at ${CHEST}`);
  await c.cmd('bounty:0'); // the chest is owned: the theft's bounty is not the test
  return String(await c.eval('window.omw.state.lootTest'));
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'rd', HALL.rat.name);
  for (const c of [a, b]) await c.waitFor(standingExpr(AENGOTH), 180_000, `${c.name} sees ${AENGOTH} in "${HALL.rat.name}"`);
  await member(ctx, a, 'thieves guild');
  await member(ctx, b, 'mages guild');
  await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 2)]);

  // --- 1. A takes the raid.
  await converse(ctx, a, AENGOTH, [{ topic: "anareren's devil tanto", expectInfo: INFO.take }]);
  await reaches(a, QUEST, 10, `Aengoth's raid (INFO ${INFO.take})`);
  if ((await stageNow(b, QUEST)) !== null) f.add(`A's raid reached B: B's ${QUEST} reads ${await stageNow(b, QUEST)}`);

  // --- 2. The Mages' hall: B's world keeps its Mages, A's has them gone.
  await moveTo(ctx, b, HALL.rat, HALL.mages);
  await moveTo(ctx, a, HALL.rat, HALL.mages);
  await ctx.sleep(8_000); // the hall's actors arrive in both probes; manisVirmScript's first frames
  await clearWindows(ctx, a, "Manis Virmaulese's forced greeting").catch(() => {});
  const goneForB = [];
  for (const rec of NINE) if (!(await seen(b, rec))) goneForB.push(rec);
  if (goneForB.length) f.add(`B (a Mage, not on the raid) does not see ${goneForB.join(', ')} in the Mages' hall: A's TG_LootMG disabled them for B`);
  if (await seen(b, MANIS)) f.add(`B sees Manis Virmaulese, whom manisVirmScript enables only for a thief on the raid`);
  const standingForA = [];
  for (const rec of NINE) if (await seen(a, rec)) standingForA.push(rec);
  if (standingForA.length) f.add(`A (on the raid) still sees ${standingForA.join(', ')}: TG_LootMG's disables did not reach A's world`);
  ctx.log(`the Mages' hall: B sees ${NINE.length - goneForB.length}/9 of the nine and ${await seen(b, MANIS) ? 'Manis' : 'no Manis'}; A sees ${standingForA.length}/9 and ${await seen(a, MANIS) ? 'Manis' : 'no Manis'}`);
  if (!goneForB.includes(EDWINNA)) {
    const gold0 = await goldOf(b);
    await converse(ctx, b, EDWINNA, [{ topic: 'chronicles of nchuleft', expectInfo: INFO.mgMenu }, { choice: 1, expectInfo: INFO.mgTake }], { side: Math.PI });
    await reaches(b, MG_JOB, 10, `Edwinna's Nchuleft job for B during A's raid (INFO ${INFO.mgTake})`);
    for (const until = Date.now() + 20_000; Date.now() < until && (await goldOf(b)) < gold0 + MG_GOLD;) await ctx.sleep(1_000);
    if ((await goldOf(b)) < gold0 + MG_GOLD) f.add(`B took Edwinna's job but its ${MG_GOLD} gold did not arrive`);
    ctx.log('ok: Edwinna, gone from A\'s world, gave B the Nchuleft job');
  }

  // --- 3. Manis, the chest, the tanto.
  if (await seen(a, MANIS)) {
    const k = await killUntil(ctx, a, MANIS, { dmg: 400, every: 1_500, budgetMs: 180_000 });
    if (k.n < 0) f.add(`A could not finish Manis Virmaulese (${k.how}${k.why ? `: ${k.why}` : ''})`);
    await a.cmd('bounty:0');
    await clearWindows(ctx, a, 'after the guard').catch(() => {});
  } else ctx.log("  (Manis Virmaulese is not on A's screen: manisVirmScript did not enable him for A; the chest is taken without him)");
  await moveTo(ctx, a, HALL.mages, HALL.mages, AT_CHEST);
  const tookA = await takeFromChest(ctx, a);
  ctx.log(`A at ${CHEST}: loot: answered "${tookA}"`);
  for (const until = Date.now() + 20_000; Date.now() < until && (await countOf(a, TANTO)) < 1;) await ctx.sleep(1_000);
  assert.equal(await countOf(a, TANTO), 1, `A does not hold the tanto after the take (loot: "${tookA}"): the job's AddItem never filled A's chest`);
  await ctx.sleep(8_000);
  assert.equal(await countOf(a, TANTO), 1, 'the server took the tanto back from A (or doubled it)');
  await moveTo(ctx, b, HALL.mages, HALL.mages, [AT_CHEST[0], AT_CHEST[1] + 60, AT_CHEST[2]]);
  const tookB = await takeFromChest(ctx, b);
  await ctx.sleep(6_000);
  if ((await countOf(b, TANTO)) > 0) f.add(`B took a tanto from ${CHEST} (loot: "${tookB}"): A's job put it in B's chest too`);
  ctx.log(`B at ${CHEST}: loot: answered "${tookB}"; B holds ${await countOf(b, TANTO)} tanto`);

  // --- 4. The hand-in; the nine come back for A.
  await moveTo(ctx, a, HALL.mages, HALL.rat);
  await a.waitFor(standingExpr(AENGOTH), 120_000, `A sees ${AENGOTH} again`);
  await converse(ctx, a, AENGOTH, [{ topic: "anareren's devil tanto", expectInfo: INFO.hand }, { choice: 3, expectInfo: INFO.guard }, { choice: 1, expectInfo: INFO.paid }]);
  await reaches(a, QUEST, 100, `Aengoth's pay (INFO ${INFO.paid})`);
  await ctx.sleep(3_000);
  assert.equal(await countOf(a, TANTO), 0, 'Aengoth did not take the tanto');
  await moveTo(ctx, a, HALL.rat, HALL.mages);
  await ctx.sleep(8_000);
  const stillGone = [];
  for (const rec of NINE) if (!(await seen(a, rec))) stillGone.push(rec);
  if (stillGone.length) f.add(`after the hand-in (TG_LootMG2) A still does not see ${stillGone.join(', ')} in the Mages' hall`);
  if (await seen(a, MANIS)) f.add('Manis Virmaulese still stands for A after the raid ended (manisVirmScript disables him at 100)');

  // --- 5. records, relog.
  await ctx.sleep(6_000);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 100, `A's stored ${QUEST}`);
  if (storedStage(sb, QUEST) !== undefined) f.add(`B's stored record holds ${QUEST} ${storedStage(sb, QUEST)}`);
  if (!goneForB.includes(EDWINNA)) assert.equal(storedStage(sb, MG_JOB), 10, `B's stored ${MG_JOB}`);
  if (storedStage(sa, MG_JOB) !== undefined) f.add(`A's stored record holds ${MG_JOB} ${storedStage(sa, MG_JOB)}`);
  if (storedHas(sa, TANTO) || storedHas(sb, TANTO)) f.add(`a stored inventory still holds the tanto (A ${storedHas(sa, TANTO)}, B ${storedHas(sb, TANTO)})`);
  [a, b] = await relogBoth(ctx, a, b, 'rd', boot);
  assert.equal(await stageNow(a, QUEST), 100, `A's ${QUEST} after the relog`);
  if (!goneForB.includes(EDWINNA)) assert.equal(await stageNow(b, MG_JOB), 10, `B's ${MG_JOB} after the relog`);
  for (const [c, who] of [[a, 'A'], [b, 'B']]) {
    if (String(await c.eval('window.omw.state.cell||""')).toLowerCase() !== HALL.mages.name.toLowerCase()) continue;
    await ctx.sleep(6_000);
    if (!(await seen(c, EDWINNA))) f.add(`after the relog ${who} does not see Edwinna Elbert in the Mages' hall`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("the Thieves' raid on the Ald-ruhn Mages Guild for a Thief and a Mage");
  ctx.log("PASS: A's raid emptied the Mages' hall and filled the chest in A's world only; B's Edwinna stood and gave B work, B's chest held no tanto, and the hall came back for A");
}

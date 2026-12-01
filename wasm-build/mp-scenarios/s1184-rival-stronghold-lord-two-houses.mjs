// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1184: THE HOUSE RIVALRY FOR TWO PLAYERS: TWO HOUSES SEND THEIR MEMBERS TO KILL THE SAME RIVAL
// STRONGHOLD LORD, BANDEN INDARYS (OT3-1030: the house rivalries, "killing the other houses'
// councillors"; no scenario covered HH_DestroyIndarysManor or HT_AttackIndarys). Banden Indarys
// holds Indarys Manor (the Redoran stronghold) for every character who is not Redoran
// (bandenIndarysScript: Enable while GetPCRank "Redoran" == -1). He is hostile by default (AI Fight
// 90), so a fight with him is a SHARED-world fight; he is a quest's kill target (story-kills.json:
// HH_DestroyIndarysManor 100, HT_AttackIndarys 100), so the killer keeps him dead through its own
// `dead` fact and the shared body stands again for everyone else after 2 game hours (worldstate.ts
// UNIQUE_RESET_HOURS; s486 is the same rule for the Redoran nest crabs). The paying lines read the
// character's own dead count, read from Morrowind.esm (pinned by server/test/s1184plan.test.ts):
//   Crassius Curio ("Vivec, Curio Manor"), "banden indarys":
//     478166382114232658   HH_NordSmugglers >= 100, HH_Stronghold >= 100: HH_DestroyIndarysManor 10.
//     2290211391722619531  Dead >= 1 and HH_DestroyIndarysManor >= 10: 100, 1000 drakes, Hlaalu rep.
//   Master Aryon ("Tel Vos, Aryon's Chambers"), "banden indarys", for Telvanni, in this order:
//     3078511401174710666  Dead > 0 and HT_AttackIndarys == 0: "already dead?": 100 and rep at once.
//     1436280762784821358  Dead > 0 and HT_AttackIndarys >= 10: 100 and rep.
//     15408132141702522054 HT_AttackRethan >= 100: HT_AttackIndarys 10 ("go there").
// What it proves (A Hlaalu, B Telvanni; not a party; B is never in the manor while A fights):
//   1. A takes Crassius's contract by real clicks (HH_DestroyIndarysManor 10). B goes to Aryon.
//   2. A kills Banden in Indarys Manor with blows through the peer (hitn:).
//   3. B asks Aryon about Banden: B must get the take line (15408132141702522054: 10), NOT the
//      "already dead" line (3078511401174710666: 100 and the reward for A's kill: FINDING).
//   4. A is paid by Crassius (2290211391722619531: 100, 1000 drakes); B's purse and journal hold.
//   5. After the shared body's 2 game hours, B walks into the manor: Banden stands for B; B kills
//      its own Banden and is paid by Aryon (1436280762784821358: 100). A's journal and purse hold.
//   6. Both relog; the stored records hold A at HH_DestroyIndarysManor 100 (no HT_AttackIndarys),
//      B at HT_AttackIndarys 100 (no HH_DestroyIndarysManor).
// THE SEAMS (logged): the memberships (faction:), the stages the take lines read
// (HH_NordSmugglers 100, HH_Stronghold 100, HT_AttackRethan 100: quest:, the planner's own seams),
// the trips (mwscript: PositionCell on a door of the hall left), toughen.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Vivec, Curio Manor" is a valid ?start= cell; Banden
// stands for a non-Redoran character in "Indarys Manor" even before that character's own
// stronghold exists (his script reads the rank only); a toughened character outlasts him; the
// 2 h reset is measured on B's clock (s486's wait).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, mwscript:, hitn:). The scanner's
// tables (story-kills.json says he is a kill target). Unrun at commit time (node --check and
// server/test/s1184plan.test.ts only).
import assert from 'node:assert/strict';
import { toughen } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { goldOf } from './_dialogue.mjs';
import { RETAIL, killUntil, scriptClassesEnv, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, seam, stageByHook, stageNow, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 55 * 60_000;

export const HLAALU = { faction: 'hlaalu', rank: 1, quest: 'hh_destroyindarysmanor', patron: 'crassius curio', before: [['hh_nordsmugglers', 100], ['hh_stronghold', 100]] };
export const TELVANNI = { faction: 'telvanni', rank: 1, quest: 'ht_attackindarys', patron: 'aryon', before: [['ht_attackrethan', 100]] };
const LORD = 'banden indarys', TOPIC = 'banden indarys';
export const INFO = { hhTake: '478166382114232658', hhPaid: '2290211391722619531', htEarly: '3078511401174710666', htPaid: '1436280762784821358', htTake: '15408132141702522054' };
export const HALL = {
  curio: { name: 'Vivec, Curio Manor', at: [392, -216, -480], via: 'in_velothismall_ndoor_01' },
  aryon: { name: "Tel Vos, Aryon's Chambers", at: [3806, 2935, 15760], via: 'in_t_l_door_01' },
  manor: { name: 'Indarys Manor', at: [139, -601, -1250], via: 'in_r_s_door_01' },
};
const RESET_HOURS = 2;
const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const answeredBy = (r) => [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
const gameHours = async (c) => { try { return Number(JSON.parse(await c.eval('window.omw.state.gameTime||"{}"')).abs); } catch { return NaN; } };
const watch = async (c) => ({ hh: await stageNow(c, HLAALU.quest), ht: await stageNow(c, TELVANNI.quest), gold: await goldOf(c) });

async function moveTo(ctx, c, from, to) {
  const [x, y, z] = to.at;
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the walk and the travel between are not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x} ${y} ${z} 0 "${to.name}"`, re(to), `placed in ${to.name}`);
}
async function member(ctx, c, g) {
  seam(ctx, c, `${g.faction} rank ${g.rank} by the faction: hook`);
  await c.cmd(`faction:${g.faction}:${g.rank}`);
  await c.waitFor(`(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()===${JSON.stringify(g.faction)})return Number(String(f[k]).split("|")[0])>=${g.rank};return false;})()`, 30_000, `${c.name} is ${g.faction} rank ${g.rank}`);
  for (const [q, st] of g.before) await stageByHook(ctx, c, q, st, 'a stage the take line reads (the planner\'s seam)');
}
async function killLord(ctx, c) {
  await c.waitFor(standingExpr(LORD), 120_000, `${c.name} sees Banden Indarys standing in "${HALL.manor.name}"`);
  const k = await killUntil(ctx, c, LORD, { dmg: 400, every: 1_500, budgetMs: 300_000 });
  assert.ok(k.n >= 0, `${c.name} never killed Banden Indarys (${k.how}${k.why ? `: ${k.why}` : ''})`);
  ctx.log(`ok: ${c.name} killed Banden Indarys in ${k.n} blows (${k.how}); forks of him so far: ${srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === LORD).length} (a hostile-by-default lord fights in the shared world)`);
  await ctx.sleep(6_000);
  return k;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-5,9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'rl', HALL.curio.name);
  for (const c of [a, b]) await c.waitFor(standingExpr(HLAALU.patron), 180_000, `${c.name} sees Crassius Curio in "${HALL.curio.name}"`);
  await member(ctx, a, HLAALU);
  await member(ctx, b, TELVANNI);
  await Promise.all([toughen(ctx, a, 5), toughen(ctx, b, 5)]);

  // --- 1. A's contract; B goes to Aryon.
  await converse(ctx, a, HLAALU.patron, [{ topic: TOPIC, expectInfo: INFO.hhTake }]);
  await reaches(a, HLAALU.quest, 10, `Crassius's "banden indarys" (INFO ${INFO.hhTake})`);
  await moveTo(ctx, b, HALL.curio, HALL.aryon);
  await b.waitFor(standingExpr(TELVANNI.patron), 120_000, `B sees Aryon in "${HALL.aryon.name}"`);

  // --- 2. A kills Banden.
  const b0 = await watch(b);
  await moveTo(ctx, a, HALL.curio, HALL.manor);
  await killLord(ctx, a);
  const killedAtH = await gameHours(b);

  // --- 3. B asks Aryon: the take line, not A's kill's reward.
  const r = await converse(ctx, b, TELVANNI.patron, [{ topic: TOPIC }]);
  const said = answeredBy(r);
  if (said.includes(INFO.htEarly)) f.add(`Aryon answered B with "Banden Indarys is already dead?" (INFO ${INFO.htEarly}: HT_AttackIndarys 100 and the reward for A's kill): A's kill reached B's dead count`);
  else if (!said.includes(INFO.htTake)) f.add(`Aryon answered B's "banden indarys" with INFO ${r.info}, not the take line ${INFO.htTake}`);
  if (!(await c_reached(b, TELVANNI.quest, 10))) await stageByHook(ctx, b, TELVANNI.quest, 10, 'Aryon did not give it (FINDING above)');
  const b1 = await watch(b);
  if (b1.gold !== b0.gold || b1.hh !== b0.hh) f.add(`A's kill moved B: ${JSON.stringify(b0)} -> ${JSON.stringify(b1)}`);

  // --- 4. A is paid.
  const aGold0 = await goldOf(a);
  await moveTo(ctx, a, HALL.manor, HALL.curio);
  await a.waitFor(standingExpr(HLAALU.patron), 120_000, 'A sees Crassius Curio again');
  await converse(ctx, a, HLAALU.patron, [{ topic: TOPIC, expectInfo: INFO.hhPaid }]);
  await reaches(a, HLAALU.quest, 100, `Crassius's reward (INFO ${INFO.hhPaid})`);
  for (const until = Date.now() + 20_000; Date.now() < until && (await goldOf(a)) < aGold0 + 1000;) await ctx.sleep(1_000);
  assert.ok((await goldOf(a)) >= aGold0 + 1000, `Crassius's 1000 drakes never reached A (${aGold0} -> ${await goldOf(a)})`);
  await ctx.sleep(4_000);
  const b2 = await watch(b);
  if (b2.gold !== b1.gold || b2.hh !== null) f.add(`A's reward moved B: ${JSON.stringify(b1)} -> ${JSON.stringify(b2)}`);
  ctx.log('ok: A was paid for Banden Indarys (HH_DestroyIndarysManor 100, 1000 drakes); B was not');

  // --- 5. B's own Banden, after the shared body's reset.
  const due = killedAtH + RESET_HOURS + 0.25;
  for (const until = Date.now() + 10 * 60_000; Date.now() < until;) {
    const now = await gameHours(b);
    if (!Number.isFinite(killedAtH) || (Number.isFinite(now) && now >= due)) break;
    await ctx.sleep(5_000);
  }
  ctx.log(`  B: game hour ${await gameHours(b)} (A killed Banden at ${killedAtH}; the shared body stands again after ${RESET_HOURS} h)`);
  const a0 = await watch(a);
  await moveTo(ctx, b, HALL.aryon, HALL.manor);
  const stands = await b.waitFor(standingExpr(LORD), 120_000, 'x').then(() => true, () => false);
  assert.ok(stands, `Banden Indarys does not stand in his manor for B ${RESET_HOURS} game hours after A's kill (${JSON.stringify(JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[LORD] ?? 'absent')}): the shared body never came back`);
  await killLord(ctx, b);
  await moveTo(ctx, b, HALL.manor, HALL.aryon);
  await b.waitFor(standingExpr(TELVANNI.patron), 120_000, 'B sees Aryon again');
  await converse(ctx, b, TELVANNI.patron, [{ topic: TOPIC, expectInfo: INFO.htPaid }]);
  await reaches(b, TELVANNI.quest, 100, `Aryon's reward (INFO ${INFO.htPaid})`);
  await ctx.sleep(4_000);
  const a1 = await watch(a);
  if (JSON.stringify(a1) !== JSON.stringify(a0)) f.add(`B's kill and reward moved A: ${JSON.stringify(a0)} -> ${JSON.stringify(a1)}`);
  ctx.log('ok: B killed its own Banden Indarys and was paid (HT_AttackIndarys 100)');

  // --- 6. relog, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'rl', boot);
  assert.equal(await stageNow(a, HLAALU.quest), 100, `A's ${HLAALU.quest} after the relog`);
  assert.equal(await stageNow(b, TELVANNI.quest), 100, `B's ${TELVANNI.quest} after the relog`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, HLAALU.quest), 100, `A's stored ${HLAALU.quest}`);
  assert.equal(storedStage(sb, TELVANNI.quest), 100, `B's stored ${TELVANNI.quest}`);
  if (storedStage(sa, TELVANNI.quest) !== undefined) f.add(`A's stored record holds ${TELVANNI.quest} ${storedStage(sa, TELVANNI.quest)}`);
  if (storedStage(sb, HLAALU.quest) !== undefined) f.add(`B's stored record holds ${HLAALU.quest} ${storedStage(sb, HLAALU.quest)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the house rivalry over Banden Indarys for two players');
  ctx.log('PASS: a Hlaalu and a Telvanni each killed their own Banden Indarys and were each paid once; A\'s kill neither paid B nor kept Banden from B');
}

/** True when `c`'s engine journal reads `quest` at `stage` within 15 s (no throw). */
async function c_reached(c, quest, stage) {
  return c.waitFor(`(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j)if(k.toLowerCase()===${JSON.stringify(quest)})return Number(j[k])>=${stage};return false;})()`, 15_000, 'stage').then(() => true, () => false);
}

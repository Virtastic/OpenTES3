// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1181: THE TELVANNI LINE END FOR TWO PLAYERS, TWO ENDINGS: A TOPPLES GOTHREN, B STAYS A MASTER
// (OT3-1030: docs/FULLGAME-COVERAGE.md had no scenario for the Telvanni line end, HT_Archmagister).
// The line ends at Master Aryon ("Tel Vos, Aryon's Chambers") on the topic "magister", read from
// Morrowind.esm (pinned by server/test/s1181plan.test.ts); the INFOs are tried in this order:
//   36163026617241160    pcRank 9 (Archmagister): Journal HT_Archmagister 100.
//   148659523103917485   pcRank 8 and Gothren Dead > 0: PCRaiseRank (Archmagister).
//   14108226602918829242 pcRank 8: "Once you have disposed of Archmagister Gothren, speak with me".
//   ... the menu answers (Choice 6, 5, 1, 2, 3, 4) ...
//   28413373290119565    pcRank 6 and Gothren Dead > 0: three PCRaiseRanks at once ("Since
//                        Gothren's untimely death ..."), no journal.
//   161989636323058544   pcRank 6: the menu "Grant me the title of Master" 1 / "Proclaim me
//                        Magister" 2 / "I need to think" 3.
//   choice 2 = 29113209461956825528: Journal HT_Archmagister 10, PCRaiseRank twice (Magister).
//   choice 1 = 97781470879530159: the menu "I shall remain a Master ... forever" 5 / think 6;
//   choice 5 = 27297279481221126977: PCRaiseRank (Master), and no way up again.
// Archmagister Gothren stands in "Tel Aruhn, Upper Tower" with two dremora guards. Nothing in the
// data writes a stage on his death (story-kills.json lists only MG_KillTelvanni): Aryon's lines read
// the character's own GetDeadCount "gothren", so one character's kill must never reach another's.
// What it proves (both Telvanni of rank 7, 1-based: pcRank 6; not a party):
//   1. A asks "magister" and answers 2 by real clicks: HT_Archmagister 10, Telvanni rank 7 -> 9.
//      Asked again before the kill, Aryon says "Once you have disposed of Gothren". B, beside A,
//      does not move (journal, rank).
//   2. A kills Gothren in the upper tower with blows through the peer (hitn:). B stays with Aryon.
//   3. B asks "magister": Aryon must answer B with the menu (161989636323058544), NOT the
//      Gothren-is-dead line (28413373290119565, three ranks for nothing; FINDING: A's kill reached
//      B's dead count). B takes the other ending: choice 1, choice 5: Master (rank 8), no journal.
//   4. A, back at Aryon: the Gothren-is-dead line (148659523103917485, rank 10), then
//      HT_Archmagister 100 (36163026617241160). B's rank and journal do not move.
//   5. B walks into the upper tower: Gothren stands for B (A's kill was A's alone).
//   6. Both relog: A at HT_Archmagister 100 and rank 10, B with no HT_Archmagister and rank 8; the
//      stored records agree.
// THE SEAMS (logged): the line before its last step (faction: at rank 7: the planner's own seam
// for HT_Archmagister 10), the trips (mwscript: PositionCell on a door of the hall left), toughen.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Tel Vos, Aryon's Chambers" is a valid ?start= cell; the
// faction: hook's rank is 1-based (OpenMW Lua setFactionRank), so 7 is pcRank 6; a toughened A
// outlasts Gothren and his dremora (A's death is reported by killUntil as such); the bot's
// answers to a choice report the INFO that answered.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, mwscript:, hitn:). Unrun at commit
// time (node --check and server/test/s1181plan.test.ts only).
import assert from 'node:assert/strict';
import { factionOf, toughen } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { choose, goodbye } from './_dialogue.mjs';
import { RETAIL, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, seam, stageNow, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;

export const TELVANNI = { faction: 'telvanni', rank: 7, quest: 'ht_archmagister', speaker: 'aryon', topic: 'magister', target: 'gothren' };
export const INFO = {
  menu: '161989636323058544', magister: '29113209461956825528', notYet: '14108226602918829242', killed: '148659523103917485',
  archmagister: '36163026617241160', deadLeak: '28413373290119565', master: '97781470879530159', forever: '27297279481221126977',
};
export const HALL = {
  aryon: { name: "Tel Vos, Aryon's Chambers", at: [3806, 2935, 15760], via: 'in_t_l_door_01' },
  tower: { name: 'Tel Aruhn, Upper Tower', at: [508, -334, 80], via: 'ex_t_door_01' },
};
const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const rankOf = async (c) => Number(String((await factionOf(c, TELVANNI.faction)) ?? '0|').split('|')[0]) || 0;
const answeredBy = (r) => [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
const watch = async (c) => ({ ht: await stageNow(c, TELVANNI.quest), rank: await rankOf(c) });

async function moveTo(ctx, c, from, to) {
  const [x, y, z] = to.at;
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the walk and the travel between are not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x} ${y} ${z} 0 "${to.name}"`, re(to), `placed in ${to.name}`);
}
async function rankReaches(ctx, c, want, what) {
  for (const until = Date.now() + 20_000; Date.now() < until && (await rankOf(c)) < want;) await ctx.sleep(1_000);
  assert.equal(await rankOf(c), want, `${c.name}: ${what} left the Telvanni rank at ${await rankOf(c)}, not ${want}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('10,14')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'tv', HALL.aryon.name);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(TELVANNI.speaker), 180_000, `${c.name} sees Aryon in "${HALL.aryon.name}"`);
    seam(ctx, c, `${TELVANNI.faction} rank ${TELVANNI.rank} by the faction: hook (the line before its last step is the s710 matrix's)`);
    await c.cmd(`faction:${TELVANNI.faction}:${TELVANNI.rank}`);
    await rankReaches(ctx, c, TELVANNI.rank, 'the faction: hook');
    assert.equal(await stageNow(c, TELVANNI.quest), null, `${c.name} already holds ${TELVANNI.quest}`);
  }
  await toughen(ctx, a, 6);

  // --- 1. A is proclaimed Magister; B, beside A, does not move.
  const b0 = await watch(b);
  await converse(ctx, a, TELVANNI.speaker, [{ topic: TELVANNI.topic, expectInfo: INFO.menu }, { choice: 2, expectInfo: INFO.magister }]);
  await reaches(a, TELVANNI.quest, 10, `Aryon's "Proclaim me Magister" (INFO ${INFO.magister})`);
  await rankReaches(ctx, a, TELVANNI.rank + 2, 'Aryon\'s two PCRaiseRanks');
  await converse(ctx, a, TELVANNI.speaker, [{ topic: TELVANNI.topic, expectInfo: INFO.notYet }]);
  ctx.log(`ok: A is Magister (${TELVANNI.quest} 10, rank ${await rankOf(a)}); Aryon waits for Gothren's death`);
  await ctx.sleep(4_000);
  const b1 = await watch(b);
  if (JSON.stringify(b1) !== JSON.stringify(b0)) f.add(`A's proclamation moved B: ${JSON.stringify(b0)} -> ${JSON.stringify(b1)}`);

  // --- 2. A kills Gothren in his tower; B stays with Aryon.
  await moveTo(ctx, a, HALL.aryon, HALL.tower);
  await a.waitFor(standingExpr(TELVANNI.target), 120_000, `A sees Gothren in "${HALL.tower.name}"`);
  const k = await killUntil(ctx, a, TELVANNI.target, { dmg: 400, every: 1_500, budgetMs: 300_000 });
  assert.ok(k.n >= 0, `A never killed Gothren (${k.how}${k.why ? `: ${k.why}` : ''})`);
  ctx.log(`ok: A killed Gothren in ${k.n} blows (${k.how}); forks: ${JSON.stringify(srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === TELVANNI.target).map((e) => `${e.id} ${e.refKey} by ${e.attacker}`))}`);
  await ctx.sleep(6_000); // the last blows drain, the dead fact reaches the server

  // --- 3. B asks Aryon after A's kill: the menu, not the Gothren-is-dead line; B stays a Master.
  const r = await converse(ctx, b, TELVANNI.speaker, [{ topic: TELVANNI.topic }], { side: Math.PI, keepOpen: true });
  const said = answeredBy(r);
  if (said.includes(INFO.deadLeak)) f.add(`Aryon answered B with the Gothren-is-dead line (INFO ${INFO.deadLeak}, three ranks): A's kill reached B's dead count`);
  else if (!said.includes(INFO.menu)) f.add(`Aryon answered B's "magister" with INFO ${r.info}, not the menu ${INFO.menu}`);
  if (said.includes(INFO.menu)) {
    await choose(b, 1, { expectInfo: INFO.master });
    await choose(b, 5, { expectInfo: INFO.forever });
    await rankReaches(ctx, b, TELVANNI.rank + 1, 'Aryon\'s "remain a Master forever"');
  }
  await goodbye(b).catch(() => {});
  if ((await stageNow(b, TELVANNI.quest)) !== null) f.add(`B holds ${TELVANNI.quest} ${await stageNow(b, TELVANNI.quest)} after choosing the Master's title`);
  ctx.log(`ok: B chose to stay a Master (rank ${await rankOf(b)}, no ${TELVANNI.quest})`);

  // --- 4. A reports the kill: Archmagister.
  const bMaster = await watch(b);
  await moveTo(ctx, a, HALL.tower, HALL.aryon);
  await a.waitFor(standingExpr(TELVANNI.speaker), 120_000, 'A sees Aryon again');
  await converse(ctx, a, TELVANNI.speaker, [{ topic: TELVANNI.topic, expectInfo: INFO.killed }]);
  await rankReaches(ctx, a, TELVANNI.rank + 3, 'Aryon\'s Gothren-is-dead PCRaiseRank');
  await converse(ctx, a, TELVANNI.speaker, [{ topic: TELVANNI.topic, expectInfo: INFO.archmagister }]);
  await reaches(a, TELVANNI.quest, 100, `Aryon's "You are the new Archmagister" (INFO ${INFO.archmagister})`);
  ctx.log(`ok: A is Archmagister (${TELVANNI.quest} 100, rank ${await rankOf(a)})`);
  await ctx.sleep(4_000);
  const b2 = await watch(b);
  if (JSON.stringify(b2) !== JSON.stringify(bMaster)) f.add(`A's rise to Archmagister moved B: ${JSON.stringify(bMaster)} -> ${JSON.stringify(b2)}`);

  // --- 5. Gothren stands for B.
  await moveTo(ctx, b, HALL.aryon, HALL.tower);
  const standsForB = await b.waitFor(standingExpr(TELVANNI.target), 90_000, 'x').then(() => true, () => false);
  if (!standsForB) f.add(`Gothren does not stand in his tower for B after A's kill (${JSON.stringify(JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[TELVANNI.target] ?? 'absent')})`);
  else ctx.log('ok: Gothren stands in the upper tower for B');

  // --- 6. relog, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'tv', boot);
  assert.equal(await stageNow(a, TELVANNI.quest), 100, `A's ${TELVANNI.quest} after the relog`);
  assert.equal(await rankOf(a), TELVANNI.rank + 3, "A's Telvanni rank after the relog");
  assert.equal(await stageNow(b, TELVANNI.quest), null, `B came back holding ${TELVANNI.quest}`);
  if ((await rankOf(b)) !== TELVANNI.rank + 1 && said.includes(INFO.menu)) f.add(`B came back at Telvanni rank ${await rankOf(b)}, not ${TELVANNI.rank + 1} (Master)`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, TELVANNI.quest), 100, `A's stored ${TELVANNI.quest}`);
  if (storedStage(sb, TELVANNI.quest) !== undefined) f.add(`B's stored record holds ${TELVANNI.quest} ${storedStage(sb, TELVANNI.quest)}`);
  ctx.log(`stored factions: A ${JSON.stringify(sa.factions ?? {})}, B ${JSON.stringify(sb.factions ?? {})}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Telvanni line end for two players');
  ctx.log('PASS: A toppled Gothren and became Archmagister; B, offered the same choice after A\'s kill, was not handed it and stayed a Master; Gothren stands for B');
}

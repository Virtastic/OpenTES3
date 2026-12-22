// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1552: PARTY CREDIT IN PLAY: WHAT IS HANDED ON AND WHAT IS LEFT TO THE FRIEND (OT3-1063, findings 085, 095,
// 111). The party-credit audit (docs/sp-with-friends/party-credit-rules.md) is proven by unit tests; this plays
// the two shapes that matter most, with two friends in a party:
//   1. A CREDITED STAGE CARRIES ITS LINE'S TOPIC AND ITEM (085 OT3-1528, 095 OT3-1545). Ebonheart, Grand Council
//      Chambers. B hears Llaalam Dredil's errand offer (EB_Express 10, menu left unanswered); A hears it and
//      answers 1 (29246122175967962 then 274292533383316844: 20, bk_letterfromllaalam, AddTopic "delivery for
//      Llaalam Dredil"). B, beside A at 10, reaches 20 by party credit AND holds the letter AND knows the topic
//      (before the fixes: the stage only, a journal pointing at J'Zhirr with nothing to say).
//   2. A JOURNEY STAGE IS NOT CREDITED (111 OT3-1568). Mournhold Temple: High Chapel, both at TR_SothaSil 10
//      (SEAM). A asks Almalexia "must be stopped" (165579374197431762, at == 10) and answers 1 (5011294721301725275:
//      Journal 20, StartScript SothaSilTeleport): A is sent to Sotha Sil, Outer Flooded Halls. B stays at 10 in
//      the chapel (the server logs quest.party_credit_journey naming B), is paid the helper gold instead, and then
//      takes Almalexia's line THEMSELVES: 20 and the trip. Before the fix B was moved to 20 in Mournhold and
//      Almalexia's offer (== 10) was gone for good: Tribunal's main quest blocked.
//   3. The stored records: B's EB_Express 20 with the letter, B's TR_SothaSil 20. No Lua error.
// THE SEAMS (logged): TR_MazedBand 90 (almaScript's gate on Almalexia) and her enable (setenabled:, Gavas's result), TR_SothaSil 10 (quest:; the Tribunal main quest up to Almalexia's request is not played),
// the move from Ebonheart to the High Chapel (PositionCell on Llaalam: mwscript:), the topics taught when an NPC's
// list did not offer them (converse's topic: fallback).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the High Chapel spot 120 u from Almalexia stands clear; the peer holds
// both interiors once a player enters; the helper reward is not capped on a fresh pair.
// RETAIL DATA (Morrowind + Tribunal) + the scanner's tables (journey, topics, items) + managed peer + TEST_HOOKS
// (quest, mwscript, social, topic). Peer rebuild with 03e91c463 (111) and its predecessors. Unrun at commit time
// (node --check and server/test/s1552plan.test.ts only).
import assert from 'node:assert/strict';
import { STEP, countOf } from './_journey.mjs';
import { scriptClassesEnv, srvEvents, standingExpr } from './_phase.mjs';
import { converse, scriptMove } from './_contract.mjs';
import { MARKS, TRIBUNAL, findings, pair, reaches, seam, stageByHook, stageNow, stageWithin, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;

export const EB = 'eb_express', TR = 'tr_sothasil', MAZED = 'tr_mazedband';
const LLAALAM = 'llaalam dredil', ALMA = 'almalexia', LETTER = 'bk_letterfromllaalam', TOPIC = 'delivery for llaalam dredil';
export const INFO = { offer: '29246122175967962', accept: '274292533383316844', ready: '165579374197431762', send: '5011294721301725275' };
export const COUNCIL = 'Ebonheart, Grand Council Chambers';
// 120 u north of Almalexia's placed spot (1, -51, -659); the plan test pins her there.
export const CHAPEL = { cell: 'Mournhold Temple: High Chapel', x: 1, y: 69, z: -659 };
const HALLS = /^sotha sil, outer flooded halls$/i;
const acct = (ctx, label) => `${label}-${ctx.runId}`;
const cellNow = async (c) => String(await c.eval('window.omw.state.cell||""'));
// The topics this character KNOWS. The `topics` command lists journal(player).topics, the topics ASKED about (s75):
// an AddTopic unlock, the talker's own or one handed on by party credit, never shows there. A topic the server hands
// on is applied through quests.applyTopics (types.Player.addTopic) and mirrored as topicsApplied (s428), so both are
// read. On the proof of f694ab05 the journal list alone read "B does not know" both tries.
async function topicsOf(c) {
  await c.eval("if (window.omw.state) window.omw.state.topics = null; 'cleared'");
  await c.eval("window.omw.send('topics')");
  await c.waitFor("typeof window.omw.state.topics === 'string'", 20_000, `${c.name} listed its topics`);
  const asked = String(await c.eval("window.omw.state.topics||''")).toLowerCase().split(',').filter(Boolean);
  const applied = JSON.parse(String(await c.eval("window.omw.state.topicsApplied||'[]'"))).map((t) => String(t).toLowerCase());
  return [...new Set([...asked, ...applied])];
}
const eventsTo = (ctx, b, name, quest, index, from) => srvEvents(ctx, name).slice(from)
  .filter((e) => String(e.questId).toLowerCase() === quest && Number(e.index) === index && (e.to === b.name || /^pc-b-/.test(String(e.to ?? ''))));

export default async function run(ctx) {
  if (!TRIBUNAL) { ctx.log('SKIP: Morrowind.esm + Tribunal.esm required in play/mwdata'); return; }
  if (!ctx.startSimPeer('2,-13')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'pc', COUNCIL);
  for (const c of [a, b]) await c.waitFor(standingExpr(LLAALAM), 180_000, `${c.name} sees ${LLAALAM}`);

  // --- the party.
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:PartyInvite:${acct(ctx, 'pc-b')}`);
  await a.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, 'the party invite was answered');
  assert.ok(JSON.parse(await a.eval('window.omw.state.socialResult')).ok, 'PartyInvite refused');
  await b.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, 'B got the invite');
  await b.cmd(`social:PartyAccept:${JSON.parse(await b.eval("window.omw.state.partyInvites||'[]'"))[0].acct}`);
  for (const c of [a, b]) await c.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, `${c.name} sees a party of two`);

  // --- 1. EB_Express: B at 10; A takes the letter (20); B is credited 20 with the letter and the topic.
  await converse(ctx, b, LLAALAM, [{ topic: 'running an errand', expectInfo: INFO.offer }], { side: Math.PI });
  await reaches(b, EB, 10, `Llaalam's offer (INFO ${INFO.offer})`);
  assert.equal(await countOf(b, LETTER), 0, 'B holds a letter before A takes the errand');
  assert.ok(!(await topicsOf(b)).includes(TOPIC), `B knows "${TOPIC}" before A takes the errand`);
  const ev0 = srvEvents(ctx, 'quest.party_credit_item').length;
  await converse(ctx, a, LLAALAM, [{ topic: 'running an errand', expectInfo: INFO.offer }, { choice: 1, expectInfo: INFO.accept }]);
  await reaches(a, EB, 20, `Llaalam's letter (INFO ${INFO.accept})`);
  await reaches(b, EB, 20, "party credit of A's EB_Express 20 (B stood beside A at 10)");
  for (const until = Date.now() + 30_000; (await countOf(b, LETTER)) < 1 && Date.now() < until;) await ctx.sleep(1_000);
  if ((await countOf(b, LETTER)) !== 1) f.add(`B holds ${await countOf(b, LETTER)} of Llaalam's letters after the credited 20, not 1 (finding 095)`);
  if (!eventsTo(ctx, b, 'quest.party_credit_item', EB, 20, ev0).length) f.add('no quest.party_credit_item naming B for EB_Express 20');
  let knows = false;
  for (const until = Date.now() + 30_000; !(knows = (await topicsOf(b)).includes(TOPIC)) && Date.now() < until;) await ctx.sleep(2_000);
  if (!knows) f.add(`B does not know "${TOPIC}" after the credited 20 (finding 085)`);
  ctx.log('ok: B credited EB_Express 20 with the letter and the topic');

  // --- 2. Mournhold: both at TR_SothaSil 10 beside Almalexia. almaScript disables her while TR_MazedBand < 90 (she
  // is in the chapel only once the Mazed Band is brought back), so both are seamed there BEFORE the move: on the
  // proof of f694ab05 the peer disabled her the moment the chapel loaded and the run waited for her for 120 s.
  for (const c of [b, a]) await stageByHook(ctx, c, MAZED, 90, 'almaScript keeps Almalexia disabled below 90: the Mazed Band is not played');
  for (const c of [a, b]) {
    seam(ctx, c, `into "${CHAPEL.cell}" by PositionCell on ${LLAALAM} (the boat and the temple are not played)`);
    await scriptMove(ctx, c, LLAALAM, `Player->PositionCell ${CHAPEL.x} ${CHAPEL.y} ${CHAPEL.z} 0 "${CHAPEL.cell}"`, /^mournhold temple: high chapel$/i, `placed beside ${ALMA}`);
  }
  // almaScript only ever Disables her; in the game Gavas's "speak with her directly" (end of the Mazed Band)
  // Enables her, a per-character fact. Seaming the stage alone left the peer's base Disable (its own journal
  // is below 90) for everyone: the hotfix 10 proof (4af9ae17) waited 120 s again. Same seam as s717.
  for (const c of [a, b]) {
    seam(ctx, c, `${ALMA} enabled by setenabled: (Gavas's "speak with her directly" result; the Mazed Band is not played)`);
    await c.cmd(`setenabled:${ALMA}:1`);
  }
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(ALMA), 120_000, `${c.name} sees ${ALMA}`);
    await stageByHook(ctx, c, TR, 10, "Almalexia's request: the Tribunal main quest up to it is not played");
  }
  await ctx.sleep(3_000);
  const gold0 = await countOf(b, 'gold_001');
  const j0 = srvEvents(ctx, 'quest.party_credit_journey').length;
  await converse(ctx, a, ALMA, [{ topic: 'must be stopped', expectInfo: INFO.ready }, { choice: 1, expectInfo: INFO.send }]);
  await reaches(a, TR, 20, `Almalexia's send (INFO ${INFO.send})`);
  await a.waitFor(`${HALLS}.test(String(window.omw.state.cell||""))`, 60_000, 'A is sent to the Clockwork City (SothaSilTeleport)');
  if (await stageWithin(b, TR, 20, 15_000)) f.add("B was moved to TR_SothaSil 20 by A's send while standing in Mournhold (finding 111)");
  if ((await stageNow(b, TR)) !== 10) f.add(`B's TR_SothaSil is ${await stageNow(b, TR)} after A's send, not 10`);
  if (!/^mournhold temple: high chapel$/i.test(await cellNow(b))) f.add(`B left the chapel on A's send ("${await cellNow(b)}")`);
  if (!eventsTo(ctx, b, 'quest.party_credit_journey', TR, 20, j0).length) f.add('no quest.party_credit_journey naming B for TR_SothaSil 20');
  let paid = false;
  for (const until = Date.now() + 30_000; !(paid = (await countOf(b, 'gold_001')) > gold0) && Date.now() < until;) await ctx.sleep(1_000);
  if (!paid) f.add(`B got no helper gold for A's send (gold ${gold0} -> ${await countOf(b, 'gold_001')})`);
  ctx.log('ok: A sent to the Clockwork City; B stays at 10 in the chapel with the helper gold');

  // --- B's own trip.
  await converse(ctx, b, ALMA, [{ topic: 'must be stopped', expectInfo: INFO.ready }, { choice: 1, expectInfo: INFO.send }], { side: Math.PI });
  await reaches(b, TR, 20, `B's own Almalexia send (INFO ${INFO.send})`);
  await b.waitFor(`${HALLS}.test(String(window.omw.state.cell||""))`, 60_000, "B is sent to the Clockwork City by B's own conversation");
  ctx.log("ok: B took Almalexia's line themselves and reached the Clockwork City");

  // --- 3. stored.
  await ctx.sleep(6_000);
  const sb = await stored(ctx, MARKS.b);
  if (storedStage(sb, EB) !== 20) f.add(`B's stored EB_Express is ${storedStage(sb, EB)}, not 20`);
  if (!storedHas(sb, LETTER)) f.add("B's stored record holds no letter from Llaalam");
  if (storedStage(sb, TR) !== 20) f.add(`B's stored TR_SothaSil is ${storedStage(sb, TR)}, not 20`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('party credit hands on a stage\'s topic and item, and leaves a journey stage to the friend');
  ctx.log("PASS: B, credited EB_Express 20, got Llaalam's letter and the topic; A's send to the Clockwork City left B at 10 with helper gold, and B made the trip by their own conversation");
}

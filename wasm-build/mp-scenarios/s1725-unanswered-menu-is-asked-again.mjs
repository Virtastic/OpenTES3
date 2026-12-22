// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1725: A CHOICE MENU NOBODY ANSWERED IS ASKED AGAIN (finding 436, OT3-1849). A retail line can write a journal stage
// and open a menu at once, and at that stage its topic never offers the menu again. Two ways to be left without it:
//  1. THE CUT, on the Morrowind East Empire Company's first contract (EB_Express). A asks Llaalam Dredil about "running
//     an errand" 29246122175967962 (10, menu open) and the page closes. After the relog he must open with the menu;
//     choice 1 = 274292533383316844 (20) brings the letter.
//  2. THE FRIEND, on EB_Deed. A and B, a party at 15, stand by Alusaron. A asks "get that contract" 217772183310916781
//     (20, menu) and party credit moves B to 20. A says no, 613825782528379 (40, an ending, never made for a friend), so
//     B is still at 20 and must get the menu from Alusaron: choice 1 = 14986323301312031738 (30).
// The ids are pinned by server/test/openmenu436.test.ts. SEAMS (logged): EB_Deed 15 by hook, the trip to Vivec by
// PositionCell. RETAIL DATA + managed peer + TEST_HOOKS (bot:, topic:, quest:, mwscript:, social:). Needs the engine bake
// and the server build of finding 436. Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, countOf, relogFresh } from './_journey.mjs';
import { RETAIL, srvEvents, standingExpr } from './_phase.mjs';
import { converse, scriptMove } from './_contract.mjs';
import { findings, pair, reaches, stageByHook, stageNow } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

export const ERRAND = { npc: 'llaalam dredil', topic: 'running an errand', quest: 'eb_express', from: 0, stage: 10,
  offer: '29246122175967962', answers: { 1: ['274292533383316844', 20] }, cell: 'Ebonheart, Grand Council Chambers' };
export const DEED = { npc: 'alusaron', topic: 'get that contract', quest: 'eb_deed', from: 15, stage: 20,
  offer: '217772183310916781', answers: { 1: ['14986323301312031738', 30], 2: ['613825782528379', 40] }, cell: 'Vivec, Alusaron: Smith' };
const LETTER = 'bk_letterfromllaalam';
const NEAR = { x: 3907, y: 3998, z: 15638 }; // 60 u north of Alusaron's placed spot

/** The conversation opens on the menu itself: the line that offers it, choices showing. */
const answerKept = (ctx, c, q, n, side) => converse(ctx, c, q.npc,
  [{ greets: q.offer }, { choice: n, expectInfo: q.answers[n][0] }], { side });

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('2,-13')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'mnu', ERRAND.cell);
  for (const c of [a, b]) await c.waitFor(standingExpr(ERRAND.npc), 180_000, `${c.name} sees ${ERRAND.npc}`);

  // --- 1. the cut: the page closes on the open menu.
  const r = await converse(ctx, a, ERRAND.npc, [{ topic: ERRAND.topic, expectInfo: ERRAND.offer }], { keepOpen: true });
  assert.ok((r.choices ?? []).length === 2, `Llaalam opened no menu: ${JSON.stringify(r.choices)}`);
  await reaches(a, ERRAND.quest, ERRAND.stage, `Llaalam's offer (INFO ${ERRAND.offer})`);
  await ctx.sleep(3_000); // the stage and the menu reach the server
  a = await relogFresh(ctx, a, 'mnu-a', boot);
  await a.waitFor(standingExpr(ERRAND.npc), 180_000, `A sees ${ERRAND.npc} after the relog`);
  assert.equal(await stageNow(a, ERRAND.quest), ERRAND.stage, "A's stage after the relog");
  await answerKept(ctx, a, ERRAND, 1, 0);
  await reaches(a, ERRAND.quest, 20, "the answer to the menu kept over the relog");
  await ctx.sleep(2_000);
  assert.equal(await countOf(a, LETTER), 1, "A: Llaalam's letter did not arrive");
  if (await stageNow(b, ERRAND.quest)) f.add(`A's errand moved B to ${await stageNow(b, ERRAND.quest)}`);
  ctx.log('ok: the page closed on the open menu; Llaalam asked again and A took the errand (EB_Express 20, one letter)');

  // --- 2. the friend: credited the menu's stage, asked the question themselves.
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:PartyInvite:mnu-b-${ctx.runId}`);
  await a.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, 'the party invite was answered');
  await b.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, 'B got the invite');
  await b.cmd(`social:PartyAccept:${JSON.parse(await b.eval("window.omw.state.partyInvites||'[]'"))[0].acct}`);
  for (const c of [a, b]) await c.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, `${c.name} sees a party of two`);
  for (const c of [a, b]) {
    await stageByHook(ctx, c, DEED.quest, DEED.from, "Bolrin's lead on the contract");
    await scriptMove(ctx, c, ERRAND.npc, `Player->PositionCell ${NEAR.x} ${NEAR.y} ${NEAR.z} 0 "${DEED.cell}"`, /^vivec, alusaron: smith$/i, 'placed beside Alusaron');
    await c.waitFor(standingExpr(DEED.npc), 120_000, `${c.name} sees ${DEED.npc}`);
  }
  await converse(ctx, a, DEED.npc, [{ topic: DEED.topic, expectInfo: DEED.offer }, { choice: 2, expectInfo: DEED.answers[2][0] }], { side: 0 });
  await reaches(a, DEED.quest, 40, 'A turned Alusaron down');
  await reaches(b, DEED.quest, DEED.stage, 'party credit of the stage');
  await ctx.sleep(3_000);
  assert.equal(await stageNow(b, DEED.quest), DEED.stage, "A's refusal answered for B");
  assert.ok(srvEvents(ctx, 'quest.party_credit_menu').some((e) => e.questId === DEED.quest && Number(e.index) === DEED.stage), 'the server never handed B the menu');
  await answerKept(ctx, b, DEED, 1, Math.PI);
  await reaches(b, DEED.quest, 30, "B's own answer");
  await ctx.sleep(2_000);
  assert.equal(await stageNow(a, DEED.quest), 40, "B's answer moved A");

  // --- 3. answered is answered: he does not ask again.
  const again = await converse(ctx, b, DEED.npc, [], { side: Math.PI });
  if ((again.choices ?? []).length > 0) f.add(`Alusaron asked B again after the answer: ${JSON.stringify(again.choices)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('a choice menu nobody answered');
  ctx.log('PASS: the menu came back after the page closed on it, and for the friend party credit had put on its stage; each answered for themselves');
}

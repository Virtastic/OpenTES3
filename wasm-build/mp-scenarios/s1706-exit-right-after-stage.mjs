// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1706 (OT3-1063 finding 404, OT3-1802): A JOURNAL STAGE REACHED JUST BEFORE THE IN-GAME EXIT IS
// THERE AT THE NEXT LOGIN. The Exit sent PlayerLeaving straight onto the wire while the outbox
// still held one-shots behind its 20/s pace; the server ended the session on PlayerLeaving and the
// tail (stages, globals) was lost. Now the Exit drains the outbox first (net.leaving) and the page
// waits for leaving=sent before it navigates.
// Proof: write a burst of 79 journal stages (past the outbox's 30-event replay burst: at 20/s the tail
// is held about 2.4 s, longer than the wait below), the LAST one being the stage under test, press Exit
// (the page's __omwExitToLauncher, the main menu's own path) at once, relog: the engine journal holds every stage, the last included.
// Written, not run (needs an engine rebake with a3c4b3c40).
import assert from 'node:assert/strict';
import { stageExpr, stageOf } from './_dialogue.mjs';

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const STEP = 120_000;
// Retail journal DIALs (checked against Morrowind.esm): the burst is 39 quests at stage 10, then 11 (the
// engine sets an index whether or not the quest has an entry for it), the proof stage A1_1_FindSpymaster 1
// is the last one-shot before the Exit.
const BURST = [
  'a1_2_antabolisinformant',
  'a1_4_muzgobinformant',
  'a1_10_mehramilo',
  'a2_1_meetsulmatuul',
  'b1_unifyurshilaku',
  'b2_ahemmusasafe',
  'b3_zainabbride',
  'b4_killwarlovers',
  'b5_redoranhort',
  'b6_hlaaluhort',
  'b7_telvannihort',
  'b8_meetvivec',
  'ms_jobashaabolitionist',
  'mv_innocentashlanders',
  'mv_paralyzedbarbarian',
  'mv_outcastashlanders',
  'mv_recoverwidowmaker',
  'ms_gold_kanet_flower',
  'mv_wanderingpilgrim',
  'mv_missingcompanion',
  'mv_traderabandoned',
  'ms_trerayna_bounty',
  'mv_strayedpilgrim',
  'mv_monsterdisease',
  'ms_barbarianbooks',
  'ms_vassirdidanat',
  'mv_cultistvictim',
  'mv_victimromance',
  'mv_tradermissed',
  'mv_banditvictim',
  'mv_skoomacorpse',
  'mv_runawayslave',
  'mv_abusedhealer',
  'mv_bountyhunter',
  'ms_hentuspants',
  'mv_poorpilgrim',
  'mv_richpilgrim',
  'mv_thieftrader',
  'mv_angrytrader',
];
const TOP = 11; // the burst's second round
const PROOF = { quest: 'a1_1_findspymaster', stage: 1 };

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('bot-a', '', BOOT);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', STEP, 'the character is settled');
  await ctx.sleep(4_000);

  // In ONE eval: cmd() waits for each command's ack, a frame or more, and 79 of those take longer than the
  // outbox needs to send them: there would be no tail left at the Exit.
  const burst = [10, TOP].flatMap((stage) => BURST.map((q) => `quest:${q}:${stage}`)).concat(`quest:${PROOF.quest}:${PROOF.stage}`);
  await a.eval(`${JSON.stringify(burst)}.forEach(function (t) { window.omw.send(t); }); 1`);
  await a.waitFor(stageExpr(PROOF.quest, PROOF.stage), 20_000, 'the proof stage is in the engine journal');
  const depth = Number(await a.eval('window.omw.state.outboxDepth||0'));
  ctx.log(`outbox depth at the Exit: ${depth} (a tail held behind the pace is what this proves)`);
  assert.ok(depth > 0, 'NO VERDICT: the server had acknowledged everything before the Exit, so no tail was at risk');

  // The Exit, at once: the main menu's own path (mainmenu.cpp -> __omwExitToLauncher -> 'leaving').
  await a.eval('window.__omwExitToLauncher(); "bye"');
  await a.waitFor('!/index\\.html/.test(location.pathname)', 30_000, 'Exit took the page to the launcher');
  a.close();
  await ctx.sleep(3_000);

  const a2 = await ctx.launchClient('bot-a', '', BOOT);
  await a2.waitFor('String(window.omw.state.baselineReady||"") === "1"', STEP, 'back in the world after the relog');
  await a2.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
  const lost = [];
  for (const q of BURST) if (Number(await stageOf(a2, q) ?? 0) < TOP) lost.push(q);
  const proof = await stageOf(a2, PROOF.quest);
  ctx.log(`after the relog: ${PROOF.quest} = ${proof}; ${lost.length} of ${BURST.length} burst quests short of stage ${TOP}`);
  assert.equal(Number(proof), PROOF.stage, `the stage written just before the Exit was lost (${PROOF.quest} = ${proof})`);
  assert.deepEqual(lost.slice(0, 5), [], `${lost.length} burst stage(s) lost at the Exit, first: ${lost.slice(0, 5).join(', ')}`);
  a2.close();
  ctx.log('PASS: every stage written right before the in-game Exit is in the journal at the next login');
}

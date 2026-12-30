// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2401 (OT3-3527, finding 2589): THE PRICE LIST LAY IN MY FRIEND'S CHEST ONLY. "The Price List" (EB_TradeSpy, Mevure Hlen in Vivec). Two new players, one part, one line for each player
// (PLAYER ... HELD or FAIL) and one verdict.
//   258901  Two friends in a party stand before Mevure Hlen, both at 10. A asks about the bureaucracy and offers help: 20, 30, and the same line lays the letter into J'Zhirr's chest in
//           Ebonheart. B is credited with both. B leaves the party, goes to Ebonheart alone, opens the chest, takes B's own letter and hands it in alone: 50. Then A does the same with A's:
//           each finds exactly one, and what one of them takes is not gone for the other.
//           RED WITHOUT THE MEND: B's chest has no letter, and she asks below 20 only: the errand stops for good. A's chest has it: the same chest, a moment later.
//           NOT JUDGED: B was not credited with 30, a letter was in B's pack already, or the chest could not be opened.
// THE CONTROL: S2401_ONLY=258901 on server images without the mend, the Christmas ones. The line of B must be red there with "0 in the chest", and that of A held.
// WHAT OTHER SCENARIOS PLAY: the same talk for two strangers, with the letter given by a hook (s1419).
// SEAMS (logged): 10 by the quest: hook, the ways by PositionCell, the lock of the chest opened as a pick opens it (chest:pick), the letter taken as the window takes it (loot:).
// NOT PLAYED: B beside the leader before the chest: there the leader's letter is the leader's, and that is meant (OT3-273).
// RETAIL DATA, real tables, managed peer, TEST_HOOKS. About 8 minutes, a guess. Unrun at commit time. Pinned by server/test/s2401plan.test.ts.
import { SCRIPT_CLASSES_RULES, partyUp, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, partySizeExpr } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { mwRead } from './_mwread.mjs';
import { ask } from './_pack.mjs';
import { W } from './_realfight.mjs';
import { STORY_RULES } from './_story.mjs';
import { converse, jump, seam, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = { 258901: 'the friend who was given the errand finds the letter in their own chest, and hands it in alone' };
export const NEEDS = { 258901: ['server/src/server.ts', "if (how === 'credit') for (const r of stageActRefs"] };
export const { ORDER, EXTRA } = inTree([258901], NEEDS);
export const LIMIT_MS = { 258901: 16 * 60_000 };
export const timeoutMs = 26 * 60_000;

export const Q = 'eb_tradespy', ASKED = 10, DECIDE = 20, SENT = 30, DONE = 50, LETTER = 'bk_letterfromllaalam2';
export const MEVURE = { rec: 'mevure hlen', cell: 'Vivec, St. Olms Tailors and Dyers Hall', at: { x: 284, y: 192, z: -90 }, topic: 'bureaucracy', info: '2224711222298521084', help: 1, helpInfo: '17877397124430647',
  back: 'setting the prices', backInfo: '21438159911183310319' };
/** J'Zhirr's chest, behind his locked door; `via`: somebody of the hall to go back from. */
export const CHEST = { cell: 'Ebonheart, East Empire Company Hall', rec: 'com_chest_02_jzhirr', at: { x: 505, y: -205, z: 12 }, via: 'bolrin' };
export const LOOKS = { 258901: [[Q], [MEVURE.rec], /tradespy|party_credit|jzhirr|container|stage_act/i] };

/** One player's errand. inChest: letters in their chest; took: how many the window moved; stage: the journal after the way back. null, or what is wrong. */
export function judgeErrand({ inChest, took, stage }) {
  if (inChest !== 1) return `at ${Q} ${SENT} there are ${inChest} in the chest: ${inChest ? 'one letter was laid there' : 'nothing to hand in, and she does not ask again'}`;
  if (took !== 1) return `the letter lies in the chest and cannot be taken (${took})`;
  return stage === DONE ? null : `handed the letter in and the journal has ${stage ?? 'nothing'} instead of ${DONE}`;
}

const inChest = (ctx, c) => mwRead(ctx, c, CHEST.rec, `"${CHEST.rec}"->GetItemCount "${LETTER}"`);
/** `c` alone: to the chest, and with the letter back to her. */
async function errand(ctx, P, c) {
  const s = await P.setup(`${c.name} before the chest`, async () => {
    if (await countOf(c, LETTER)) throw new Error('has a letter in the pack already');
    await jump(ctx, c, MEVURE.rec, CHEST.cell, CHEST.at, 'the way to Ebonheart, and his locked door');
    await c.waitFor(standingExpr(CHEST.via), LONG, `${c.name} sees the people of the hall`);
    let n = 0;
    await until(ctx, async () => (n = await inChest(ctx, c)) > 0, 20_000, 2_000); // what the server says of the room comes with it
    return { inChest: n };
  });
  if (s.inChest === 1) {
    const got = await P.setup(`${c.name} opens the chest`, async () => {
      seam(ctx, c, 'the lock opened as a pick opens it (chest:pick), the letter taken as the window takes it (loot:)');
      if (!/^o:/.test(await ask(c, `chest:adopt:${CHEST.rec}`, 'chestAdopted'))) throw new Error('no chest to open');
      await c.cmd('chest:open');
      await ctx.sleep(2_000);
      await ask(c, 'chest:pick', 'chestPicked');
      await ctx.sleep(1_000);
      return ask(c, `loot:${CHEST.rec}:${LETTER}`, 'lootTest');
    });
    await ctx.sleep(8_000); // a take the server refuses is given back by now
    s.took = await countOf(c, LETTER);
    ctx.log(`   ${c.name}: ${got}, ${s.took} in the pack`);
    if (s.took === 1) {
      await P.setup(`${c.name} back before her`, async () => {
        await jump(ctx, c, CHEST.via, MEVURE.cell, MEVURE.at, 'the way back to Vivec');
        await c.waitFor(standingExpr(MEVURE.rec), LONG, `${c.name} sees her`);
      });
      await converse(ctx, c, MEVURE.rec, [{ topic: MEVURE.back, expectInfo: MEVURE.backInfo }]);
      await closeAll(c).catch(() => {});
      await stageWithin(c, Q, DONE, STEP);
    }
  }
  s.stage = await stageNow(c, Q);
  return s;
}

export const PARTS = {
  async 258901(ctx, P) {
    const tag = 's01list', n = 258901;
    const { cs: [a, b] } = await P.setup('two friends before her', async () => {
      const r = await players(ctx, P, tag, MEVURE.cell);
      for (const c of r.cs) await stageByHook(ctx, c, Q, ASKED, 'the prices are a bit high (s1419)');
      await partyUp(ctx, r.cs[0], [[r.cs[1], `${tag}-b`]]);
      await Promise.all(r.cs.map((c) => c.keyHold(W, 250).catch(() => {}))); // credit asks for a friend at the keyboard
      return r;
    });
    await P.setup('A offers to help, B stands beside', async () => {
      await converse(ctx, a, MEVURE.rec, [{ topic: MEVURE.topic, expectInfo: MEVURE.info }, { choice: MEVURE.help, expectInfo: MEVURE.helpInfo }]);
      await closeAll(a).catch(() => {});
      if (!await stageWithin(a, Q, SENT, STEP)) throw new Error(`A's journal has ${await stageNow(a, Q)} after her line`);
    });
    if (!await stageWithin(b, Q, SENT, 20_000)) throw new Unjudged(`B was not credited with ${SENT} beside A (${await stageNow(b, Q)})`);
    await P.setup('the party parts', async () => {
      await b.cmd('social:PartyLeave:');
      for (const c of [a, b]) await c.waitFor(partySizeExpr(0), STEP, `${c.name} is in no party`);
      await ctx.sleep(8_000); // the server lets go of A's world for B
    });
    // B first, while A still stands in Vivec: nothing of A's can be near B's chest.
    ofPlayer(ctx, P, n, b, judgeErrand(await errand(ctx, P, b)), `one letter in B's own chest, handed in alone, ${DONE}`);
    if (await stageNow(a, Q) !== SENT) P.fault(`${a.name}: at ${await stageNow(a, Q)} by the errand of somebody they no longer play with`);
    ofPlayer(ctx, P, n, a, judgeErrand(await errand(ctx, P, a)), `one letter in A's chest, after B took B's, ${DONE}`);
  },
};

export default (ctx) => runParts(ctx, '2,-13', { id: 's2401', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2401_ONLY);

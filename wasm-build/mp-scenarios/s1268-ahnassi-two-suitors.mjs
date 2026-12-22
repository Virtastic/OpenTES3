// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1268: AHNASSI, A SPECIAL FRIEND (Romance_Ahnassi), ITS FIRST ARC, FOR TWO SUITORS OF ONE NPC who
// take its two branches (OT3-1030, the full-game map's unassigned side quests). Read from
// Morrowind.esm (pinned by server/test/s1268plan.test.ts), all at Ahnassi in "Pelagiad, Halfway
// Tavern" unless named:
//   - "thieves guild" for a suitor of the other sex, outside the Thieves Guild, Agility >= 50 (INFO
//     1360325103014126085: bk_HonorThieves, 1); "her profession" (2875712351909012565: a choice),
//     choice 1 (2007643192535827435: a "Continue" choice 3), choice 3 (23130724226028218: 32 then
//     30, which leaves the index at 32; ModDisposition 10).
//   - "share a care" from 30 (36152103399286957: a choice): choice 1 (16065291001071126082: 40,
//     "Daren Adryn"->Enable in Nadene Rotheran's shack in Gnaar Mok, AddTopic ahnassi); choice 2
//     (675710523272372743: 33).
//   - ahnassiScript (on her, `run: client`): at Romance_Ahnassi == 33 she Disables HERSELF. Daren
//     Adryn's "ahnassi" (28803227101115229726: 42); "share a care" from 40 with Daren dead
//     (27780212171067528311: 45, SetPCCrimeLevel 0, ModDisposition 20). Daren is a story actor of
//     romance_ahnassi 45.
// What it proves:
//   1. A courts her by real clicks (1, the book, 32, +10 disposition) while B beside A keeps no stage
//      and ITS disposition with her (FINDING: one suitor's +10 moved the other's); B courts her too.
//   2. A offers to deal with the bad man (40); B only expresses concern (33): her own script then
//      hides her from B, and she must stay for A (FINDING: one suitor's refusal took her from the
//      other's world).
//   3. In Nadene Rotheran's shack Daren Adryn stands for A and not for B (A's Enable). A asks him
//      (42), kills him (hitn:), and back at the tavern Ahnassi thanks A (45, +20); B's journal reads
//      33 throughout and Ahnassi stays hidden for B.
//   4. Both relog: A 45 with her in A's tavern, B 33 without her; the stored records agree.
// NOT PLAYED (a gap, logged in the ticket): the arc past 45 (the skooma cure with J'Dhannar, the
// gifts, the house: stages 50-95).
// THE HOOKS: SEAMS for Agility 50 (Player->SetAgility) and Ahnassi's disposition (+50, ModDisposition
// on her, each character its own), mwscript: PositionCell (Pelagiad to Gnaar Mok and back), topic:
// when not offered (converse), toughen, hitn:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a harness character is of the other sex to Ahnassi (the
// filter SameSex 0; the planner's default PC is male); the +50 disposition clears her greeting.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, hitn:). Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, toughen } from './_journey.mjs';
import { RETAIL, deadOrGoneExpr, standingExpr } from './_phase.mjs';
import { converse } from './_contract.mjs';
import { dispositionOf } from './_dialogue.mjs';
import { MARKS, pair, relogBoth, runLine, seam, stageByHook, stageWithin, stored, storedStage } from './_trib.mjs';
import { findings, go, slay, stageNow } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const QUEST = 'romance_ahnassi';
export const AHNASSI = 'ahnassi';
export const DAREN = 'daren adryn';
export const BOOK = 'bk_honorthieves';
export const TAVERN = 'Pelagiad, Halfway Tavern';
export const SHACK = "Gnaar Mok, Nadene Rotheran's Shack";
export const INFO = {
  guild: '1360325103014126085', profession: '2875712351909012565', friend: '2007643192535827435', cont: '23130724226028218',
  care: '36152103399286957', offer: '16065291001071126082', concern: '675710523272372743', daren: '28803227101115229726',
  thanks: '27780212171067528311',
};
// OT3-1030 (s1268 on 68b76f61): the friendship INFO's result is `Journal romance_ahnassi 32`
// (Hrordis' belt) THEN `Journal "Romance_Ahnassi" 30`. Journal never lowers the index (OpenMW's
// Quest::addEntry, as the original engine): the second line only adds the entry, the index reads 32.
export const FRIEND_STAGE = 32;
export const AT = { tavern: { x: 234, y: -261, z: 86 }, shack: { x: 4230, y: 4206, z: 14714 } };
export const ANCHOR = { 'pelagiad, halfway tavern': 'in_c_plain_endcap', "gnaar mok, nadene rotheran's shack": 'furn_log_01' };

async function mustReach(ctx, f, c, stage, what) {
  if (await stageWithin(c, QUEST, stage, 60_000)) return;
  f.add(`${c.name}: ${what} did not write ${QUEST} ${stage} (engine journal ${await stageNow(c, QUEST)})`);
  await stageByHook(ctx, c, QUEST, stage, `${what} did not: FINDING above`);
}
const dispOf = (c) => dispositionOf(c, AHNASSI).catch(() => null);

/** The courtship's first conversation: 1, the book, 30. */
async function court(ctx, f, c, side) {
  seam(ctx, c, 'Agility 50 by Player->SetAgility (the filter on "thieves guild")');
  await runLine(ctx, c, ANCHOR['pelagiad, halfway tavern'], 'Player->SetAgility 50');
  seam(ctx, c, "Ahnassi's disposition +50 by ModDisposition on her (the planner's seam)");
  await c.cmd(`mwscript:${AHNASSI}:ModDisposition 50`);
  await ctx.sleep(2_000);
  await converse(ctx, c, AHNASSI, [
    { topic: 'thieves guild', expectInfo: INFO.guild },
    { topic: 'her profession', expectInfo: INFO.profession },
    { choice: 1, expectInfo: INFO.friend },
    { choice: 3, expectInfo: INFO.cont },
  ], { side });
  await mustReach(ctx, f, c, FRIEND_STAGE, "Ahnassi's friendship (choice 3)");
  if ((await countOf(c, BOOK)) < 1) f.add(`${c.name} did not get ${BOOK} from "thieves guild"`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('0,-7')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'ahn', TAVERN);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    await c.waitFor(standingExpr(AHNASSI), 180_000, `${c.name} sees Ahnassi in the Halfway Tavern`);
  }

  // --- 1. two courtships, each its own disposition.
  const dBpre = await dispOf(b);
  await court(ctx, f, a, 0);
  const dB0 = await dispOf(b);
  if (dBpre !== null && dB0 !== dBpre) f.add(`B's disposition with Ahnassi moved with A's courtship (${dBpre} -> ${dB0}): a disposition is each character's own`);
  if ((await stageNow(b, QUEST)) !== null) f.add(`A's courtship wrote B's ${QUEST}: ${await stageNow(b, QUEST)}`);
  await court(ctx, f, b, Math.PI);
  const dA1 = await dispOf(a), dB1 = await dispOf(b);
  ctx.log(`dispositions with Ahnassi: A ${dA1}; B at the start ${dBpre}, after A's courtship ${dB0}, after its own ${dB1}`);

  // --- 2. the two branches.
  await converse(ctx, a, AHNASSI, [{ topic: 'share a care', expectInfo: INFO.care }, { choice: 1, expectInfo: INFO.offer }], { side: 0 });
  await mustReach(ctx, f, a, 40, 'the offer to deal with the bad man (choice 1)');
  if ((await dispOf(b)) !== dB1) f.add(`B's disposition with Ahnassi moved when A spoke to her (${dB1} -> ${await dispOf(b)})`);
  await converse(ctx, b, AHNASSI, [{ topic: 'share a care', expectInfo: INFO.care }, { choice: 2, expectInfo: INFO.concern }], { side: Math.PI });
  await mustReach(ctx, f, b, 33, 'concern without a commitment (choice 2)');
  const hidden = await b.waitFor(deadOrGoneExpr(AHNASSI), 60_000, 'x').then(() => true, () => false);
  if (!hidden) f.add('Ahnassi still stands on B\'s screen at 33 (ahnassiScript\'s Disable did not run on B\'s engine)');
  await ctx.sleep(5_000);
  if (!(await a.eval(standingExpr(AHNASSI)))) f.add("Ahnassi is gone from A's tavern after B's answer: one suitor's refusal took her from the other's world");
  else ctx.log('ok: Ahnassi hid from B (33) and stays for A (40)');

  // --- 3. Daren Adryn is A's.
  await toughen(ctx, a, 3);
  await go(ctx, a, ANCHOR, SHACK, AT.shack, "the walk to Nadene Rotheran's shack in Gnaar Mok");
  await go(ctx, b, ANCHOR, SHACK, { ...AT.shack, x: AT.shack.x - 100 }, 'the bystander follows');
  await a.waitFor(standingExpr(DAREN), 120_000, `A does not see Daren Adryn at ${QUEST} 40 (Ahnassi's Enable did not reach A's world)`);
  await ctx.sleep(10_000);
  if (await b.eval(standingExpr(DAREN))) f.add(`B (at ${QUEST} 33) sees Daren Adryn: A's choice enabled him for everyone`);
  await converse(ctx, a, DAREN, [{ topic: 'ahnassi', expectInfo: INFO.daren }]);
  await mustReach(ctx, f, a, 42, "Daren Adryn's answer");
  await slay(ctx, a, DAREN);
  await go(ctx, a, ANCHOR, TAVERN, AT.tavern, 'the walk back to Pelagiad');
  await go(ctx, b, ANCHOR, TAVERN, { ...AT.tavern, x: AT.tavern.x - 100 }, 'the bystander follows');
  await a.waitFor(standingExpr(AHNASSI), 120_000, 'A sees Ahnassi back in the tavern');
  await converse(ctx, a, AHNASSI, [{ topic: 'share a care', expectInfo: INFO.thanks }], { side: 0 });
  await mustReach(ctx, f, a, 45, "Ahnassi's thanks (Daren dead)");
  if ((await stageNow(b, QUEST)) !== 33) f.add(`B's ${QUEST} reads ${await stageNow(b, QUEST)} after A's arc (33 expected)`);
  if (await b.eval(standingExpr(AHNASSI))) f.add('Ahnassi stands again on B\'s screen after the walk (B is at 33: hidden)');

  // --- 4. relog and the records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'ahn', boot);
  assert.equal(await stageNow(a, QUEST), 45, `A's journal after the relog: ${await stageNow(a, QUEST)}`);
  assert.equal(await stageNow(b, QUEST), 33, `B's journal after the relog: ${await stageNow(b, QUEST)}`);
  await a.waitFor(standingExpr(AHNASSI), 120_000, 'x').catch(() => f.add('Ahnassi is gone from A\'s tavern after the relog'));
  await ctx.sleep(10_000);
  if (await b.eval(standingExpr(AHNASSI))) f.add('Ahnassi stands for B after the relog (B is at 33)');
  assert.equal(storedStage(await stored(ctx, MARKS.a), QUEST), 45, "A's stored journal");
  assert.equal(storedStage(await stored(ctx, MARKS.b), QUEST), 33, "B's stored journal");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("Ahnassi's first arc for two suitors");
  ctx.log("PASS: two suitors courted one Ahnassi, each with its own disposition; B's refusal hid her from B alone, A's offer brought Daren Adryn into A's world alone, and A's 45 and B's 33 held across a relog");
}

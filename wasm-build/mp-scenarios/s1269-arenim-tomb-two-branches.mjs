// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1269: SEARCH FOR HER FATHER'S AMULET (MS_ArenimTomb) FOR TWO PLAYERS by its two endings, with
// Satyana, ONE NPC, following both (OT3-1030, the full-game map's row "Ahnassi's romance, Umbra, the
// Arenim tomb"). Read from Morrowind.esm (pinned by server/test/s1269plan.test.ts), all in "Arenim
// Ancestral Tomb":
//   - Satyana's greeting to a stranger (INFO 1546916701341632542: 10); "father's amulet"
//     (111736342204431679: a choice), choice 1 (1307855232072227075: 50, AiFollow Player).
//   - Augustus' Amulet (amulet_agustas_unique) lies in his remains, contain_corpse_arenim00 (the
//     only copy). satyanaScript (on her, `run: client`): a character holding it 3 s within 256 of
//     her is ForceGreeted: greeting 11525128962787611452 (a choice); choice 1 (124283934202030553:
//     100, the amulet to her, ModDisposition 15); choice 2 (2057026574270891277: 110, SetFight 100,
//     StartCombat Player). From 100 she Disables herself on the character's next cell change.
// What it proves:
//   1. Both meet her and take the job (10, 50 each, each by real clicks); she is asked to follow two
//      characters (logged: which one she follows is the companion layer's answer).
//   2. A takes the amulet from the remains (loot:), is greeted by her and hands it over (100, the
//      amulet gone); B's journal and pack do not move.
//   3. B takes ITS OWN amulet from the same remains (FINDING when A's take emptied B's copy: the
//      quest container is each character's), is greeted and keeps it (110): she turns on B and must
//      not turn on A (FINDING: B's betrayal made her A's enemy); B kills her (hitn:).
//   4. Both relog: A 100 without the amulet, B 110 with it; the stored records agree.
// THE HOOKS: loot: (the window's take from the remains), toughen, hitn:. Everything she says and
// does is Morrowind.esm's; the run moves no one between cells.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Arenim Ancestral Tomb" is a valid ?start= cell; her
// ForceGreeting reaches a character standing beside her (else the run opens the talk itself, logged).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, loot:, hitn:). Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, countUntil, toughen } from './_journey.mjs';
import { RETAIL, standingExpr } from './_phase.mjs';
import { converse } from './_contract.mjs';
import { choose, goodbye, moveNear, talkTo } from './_dialogue.mjs';
import { MARKS, inDialogue, pair, relogBoth, stageByHook, stageWithin, stored, storedHas, storedStage } from './_trib.mjs';
import { findings, slay, stageNow } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const QUEST = 'ms_arenimtomb';
export const SATYANA = 'satyana';
export const AMULET = 'amulet_agustas_unique';
export const REMAINS = 'contain_corpse_arenim00';
export const TOMB = 'Arenim Ancestral Tomb';
export const INFO = {
  meet: '1546916701341632542', amulet: '111736342204431679', help: '1307855232072227075',
  found: '11525128962787611452', give: '124283934202030553', keep: '2057026574270891277',
};

async function mustReach(ctx, f, c, stage, what) {
  if (await stageWithin(c, QUEST, stage, 60_000)) return;
  f.add(`${c.name}: ${what} did not write ${QUEST} ${stage} (engine journal ${await stageNow(c, QUEST)})`);
  await stageByHook(ctx, c, QUEST, stage, `${what} did not: FINDING above`);
}
const hpOf = async (c) => Number(String(await c.eval('window.omw.state.selfStats||""')).split('/')[0]) || 0;

/** `c` takes its own amulet from the remains; `first` says whether another character took one before. */
async function takeAmulet(ctx, f, c, afterOther) {
  await c.eval('window.omw.state.lootTest = ""; 1');
  await c.cmd(`loot:${REMAINS}:${AMULET}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', 30_000, `${c.name}: the loot: hook never answered for ${REMAINS}`);
  const res = String(await c.eval('window.omw.state.lootTest'));
  if (res !== 'moved:1') {
    f.add(`${c.name}'s own ${REMAINS} held no ${AMULET} (loot: answered "${res}")${afterOther ? ": the other character's take emptied it" : ''}`);
    return false;
  }
  assert.equal(await countUntil(ctx, c, AMULET, (n) => n >= 1, 15_000), 1, `${c.name}: the amulet is not in the pack`);
  return true;
}

/** Beside her with the amulet: her forced greeting (or our own talk), then `choice`. */
async function answer(ctx, f, c, choice, expectInfo, side) {
  await moveNear(ctx, c, SATYANA, { side });
  const forced = await c.waitFor('String(window.omw.state.uiMode||"") === "Dialogue"', 30_000, 'x').then(() => true, () => false);
  if (!forced) ctx.log(`  (${c.name}: no ForceGreeting from Satyana within 30 s of standing beside her with the amulet; opening the talk)`);
  await talkTo(ctx, c, SATYANA, { side });
  await choose(c, choice, { expectInfo });
  if (await inDialogue(c)) await goodbye(c).catch(() => {});
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('18,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'art', TOMB);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    await c.waitFor(standingExpr(SATYANA), 180_000, `${c.name} sees Satyana in the tomb`);
  }
  await Promise.all([toughen(ctx, a, 3), toughen(ctx, b, 3)]);

  // --- 1. both take the job.
  await converse(ctx, a, SATYANA, [{ topic: "father's amulet", expectInfo: INFO.amulet }, { choice: 1, expectInfo: INFO.help }], { side: 0 });
  await mustReach(ctx, f, a, 50, "Satyana's job (choice 1)");
  if ((await stageNow(b, QUEST)) !== null) f.add(`A's talk wrote B's ${QUEST}: ${await stageNow(b, QUEST)}`);
  await converse(ctx, b, SATYANA, [{ topic: "father's amulet", expectInfo: INFO.amulet }, { choice: 1, expectInfo: INFO.help }], { side: Math.PI });
  await mustReach(ctx, f, b, 50, "Satyana's job (choice 1)");
  ctx.log(`Satyana asked to follow both: companion lines ${JSON.stringify(a.logMatches(/companion|follow/i).slice(-2).concat(b.logMatches(/companion|follow/i).slice(-2)))}`);

  // --- 2. A's amulet, handed over.
  await takeAmulet(ctx, f, a, false);
  if ((await countOf(b, AMULET)) !== 0) f.add("B holds an amulet after A's take");
  await answer(ctx, f, a, 1, INFO.give, 0);
  await mustReach(ctx, f, a, 100, 'the amulet handed to Satyana (choice 1)');
  await ctx.sleep(3_000);
  if ((await countOf(a, AMULET)) !== 0) f.add('A still holds the amulet after handing it to Satyana');
  if ((await stageNow(b, QUEST)) !== 50) f.add(`A's ending moved B's ${QUEST} to ${await stageNow(b, QUEST)}`);

  // --- 3. B's amulet, kept: she turns on B, not on A.
  const hpA0 = await hpOf(a);
  if (await takeAmulet(ctx, f, b, true)) {
    await answer(ctx, f, b, 2, INFO.keep, Math.PI);
    await mustReach(ctx, f, b, 110, 'the amulet kept (choice 2)');
    await ctx.sleep(10_000);
    if ((await hpOf(a)) < hpA0 - 20) f.add(`A (at ${QUEST} 100) lost health when B kept the amulet (${hpA0} -> ${await hpOf(a)}): B's betrayal turned Satyana on A`);
    await slay(ctx, b, SATYANA);
    if ((await countOf(b, AMULET)) !== 1) f.add(`B holds ${await countOf(b, AMULET)} amulets after keeping it (one expected)`);
  }
  if ((await stageNow(a, QUEST)) !== 100) f.add(`B's ending moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);

  // --- 4. relog and the records.
  const stageB = await stageNow(b, QUEST), amuletB = await countOf(b, AMULET);
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'art', boot);
  assert.equal(await stageNow(a, QUEST), 100, `A's journal after the relog: ${await stageNow(a, QUEST)}`);
  assert.equal(await stageNow(b, QUEST), stageB, `B's journal after the relog: ${await stageNow(b, QUEST)}`);
  if ((await countOf(a, AMULET)) !== 0) f.add('A came back holding the amulet it gave away');
  if ((await countOf(b, AMULET)) !== amuletB) f.add(`B came back with ${await countOf(b, AMULET)} amulets (had ${amuletB})`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 100, "A's stored journal");
  assert.equal(storedStage(sb, QUEST), stageB, "B's stored journal");
  if (storedHas(sa, AMULET)) f.add("A's stored record holds the amulet it gave away");
  if (amuletB && !storedHas(sb, AMULET)) f.add("B's stored record holds no amulet");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("the Arenim tomb's two endings for two players");
  ctx.log("PASS: two characters took Satyana's job; A gave her its own amulet (100), B kept its own and fought her (110); neither ending reached the other, and the records and a relog kept both");
}

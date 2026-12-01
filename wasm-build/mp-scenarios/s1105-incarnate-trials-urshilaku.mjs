// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1105: TWO PLAYERS PASS THE URSHILAKU TRIALS OF THE INCARNATE (A2_6_Incarnate 1 -> 29: Nibani
// Maesa's judgement, Sul-Matuul's third trial and the Ashlander rank it gives, Sakiran's riddles,
// Nibani's keys to the cave), each on their own. Ticket OT3-1030 (the main quest end to end for
// two players): s492 plays the Urshilaku join and the cavern's Moon-and-Star and left "Nibani's
// 'My judgement' wait, Sul-Matuul's Kogoruhn tokens, the riddle" for another scenario.
// Skeleton: _contract.mjs (OT3-511) with _mq.mjs; the faction is the Ashlanders.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   prepare: A2_1_MeetSulMatuul 40 by quest: (SEAM: Caius's orders, the trip, Zabamund; s492)
//         and bonebiter_bow_unique by give: (SEAM: the burial caverns are not played).
//   join (Urshilaku Camp, Ashkhan's Yurt): Sul-Matuul, "initiation rite" (>= 40, holds the bow)
//         = 326995002383219361: A2_1 45, PCJoinFaction Ashlanders (s492's line).
//   beforeTake: A2_4_MiloGone 50 by quest: (SEAM: s1104 plays Holamayan); into "Urshilaku Camp,
//         Wise Woman's Yurt" (SEAM: PositionCell; the walk across the camp is not played).
//   take: Nibani, "lost prophecies" (A2_4 >= 50) = 1756732638309928813: A2_6 1.
//   work:
//     Nibani's localDaysPassed 2 by mvar: (SEAM, s710's: "come back when I have had time to
//       think"; the day is not slept). "my judgement" (>= 1, localDaysPassed >= 2) =
//       2300511018106117836 (Continue 1), choice 1 = 2528812312292411884 (choice 2 "Tell how I
//       got corprus disease and was cured"), choice 2 = 2252210634255823777: 5.
//     into the Ashkhan's Yurt: Sul-Matuul, "third trial" (>= 5) = 6083324482612425094 (Continue
//       1), choice 1 = 24551220402436128428 (Continue 2), choice 2 = 3220269021649926963: 10.
//       misc_goblet_dagoth, shadow_shield, ingred_corprus_weepings_01 by give: (SEAM: Kogoruhn
//       is not played); "third trial" (>= 10, holds the three) = 31828326972765523739 (Continue
//       1), choice 1 = 145954890561910778 (Continue 2), choice 2 = 3079029978897331836: 15,
//       PCRaiseRank (Ashlanders), Malipu_Ataman's_Belt, the riddle topics.
//     into Sakiran's Yurt: Sakiran's riddles, generic Ashlander lines filtered on disposition
//       (50 / 30) and the belt: "eye of the needle" 20, "teeth of the wind" 22, "skin of the
//       pearl" 24 (each click accepts any line of its topic that writes its stage; the test pins
//       every one of them).
//     into the Wise Woman's Yurt: Nibani, "the star is the key" (>= 15, < 50) =
//       25728199411347021771: 26; "the dream is the door" (>= 26) = 310118542274486670: 28.
//   hand: Nibani, "mouth of the cave" (>= 28) = 30622316241481532127 or 3069230007323901738: 29.
// What it proves, beyond the skeleton's journal / record / relog checks: Sul-Matuul's
// PCRaiseRank is A's only (A's Ashlanders rank is B's + 1 in both engines, players.db and after
// the relog; equal once B passes the trial); the belt is A's only; Nibani's judgement local seam
// for A does not answer B's "my judgement" before B's own wait (B's first judgement line in step
// 6 is still asked after B's own seam, and each line's filter reads B's journal).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: mvar: on Nibani reaches this client's filter (s710 met
// this seam); the riddle and judgement topics are offered once their lines added them, or taught
// with topic: (logged); the yurts are held by the managed peer.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, mvar:, quest:, topic:, give:). Unrun
// at commit time.
import assert from 'node:assert/strict';
import { STEP, countOf } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { converse, handOver, run as contract } from './_contract.mjs';
import { besideNpc, goTo, rankGap, sees, seam, stageByHook } from './_mq.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const QUEST = 'a2_6_incarnate';
const SUL = 'sul-matuul', NIBANI = 'nibani maesa', SAKIRAN = 'sakiran';
const BOW = 'bonebiter_bow_unique', BELT = "malipu_ataman's_belt";
const TOKENS = ['misc_goblet_dagoth', 'shadow_shield', 'ingred_corprus_weepings_01'];
// The speakers' placed spots (Morrowind.esm CELL refs).
const ASHKHAN = besideNpc("Urshilaku Camp, Ashkhan's Yurt", [48, 446, -192]);
const WISE = besideNpc("Urshilaku Camp, Wise Woman's Yurt", [92, 242, -155]);
const SAKIRAN_YURT = besideNpc("Urshilaku Camp, Sakiran's Yurt", [-104, 598, -250]);
const MARKS = [1150, 1151];

/** Every INFO the run clicks; a list is the set of lines any of which may answer (the test pins
 *  each one on the retail masters). */
export const INFO = {
  initiation: '326995002383219361',
  lost: '1756732638309928813',
  judgement: '2300511018106117836',
  judgementTell: '2528812312292411884',
  judgementDone: '2252210634255823777',
  trial: '6083324482612425094',
  trialMore: '24551220402436128428',
  trialAccepted: '3220269021649926963',
  tokens: '31828326972765523739',
  tokensMore: '145954890561910778',
  tokensDone: '3079029978897331836',
  needle: ['514147192365320330', '1092131472382624301', '159012171483981129', '21640811704831032', '3038178802244931309', '5283292022459314386', '148391852657134916', '128821953270822940'],
  teeth: ['29853163621318224312', '1011327641124991334', '442617686294542473', '25647286282195531024', '3231928110159924606', '312532307122331738', '21981132201475424079', '15225178541694214529'],
  pearl: ['110112860212483241', '1602711596211632624', '3620112772247421328', '8142170481561424883', '1636922453146165570', '42602201299118397', '25225199592607228599', '148382655447818026'],
  star: '25728199411347021771',
  dream: '310118542274486670',
  cave: ['30622316241481532127', '3069230007323901738'],
};

const reach = async (c, n, what) => c.waitFor(stageExpr(QUEST, n), STEP, `${c.name}: ${what} did not write ${QUEST} ${n} (engine journal ${JSON.stringify(await stageOf(c, QUEST))})`);

async function work(ctx, c, h) {
  const side = h.who === 'a' ? 0 : Math.PI;
  await goTo(ctx, c, WISE, "into Nibani's yurt");
  seam(ctx, c, `Nibani's localdayspassed 2 by mvar: (the day she takes to think is not slept)`);
  await c.cmd(`mvar:${NIBANI}:localdayspassed:2`);
  await ctx.sleep(2_000);
  await converse(ctx, c, NIBANI, [{ topic: 'my judgement', expectInfo: INFO.judgement }, { choice: 1, expectInfo: INFO.judgementTell }, { choice: 2, expectInfo: INFO.judgementDone }], { side });
  await reach(c, 5, "Nibani's judgement");

  await goTo(ctx, c, ASHKHAN, "into the Ashkhan's yurt", { via: NIBANI });
  await sees(c, SUL, "in the Ashkhan's yurt");
  await converse(ctx, c, SUL, [{ topic: 'third trial', expectInfo: INFO.trial }, { choice: 1, expectInfo: INFO.trialMore }, { choice: 2, expectInfo: INFO.trialAccepted }], { side });
  await reach(c, 10, "Sul-Matuul's third trial");
  for (const t of TOKENS) await handOver(ctx, c, t, 1, 'a token of Kogoruhn; the citadel is not played');
  await converse(ctx, c, SUL, [{ topic: 'third trial', expectInfo: INFO.tokens }, { choice: 1, expectInfo: INFO.tokensMore }, { choice: 2, expectInfo: INFO.tokensDone }], { side });
  await reach(c, 15, 'the Kogoruhn tokens');
  assert.ok(await countOf(c, BELT) >= 1, `${c.name}: Sul-Matuul's belt did not arrive`);

  await goTo(ctx, c, SAKIRAN_YURT, "into Sakiran's yurt", { via: SUL });
  await sees(c, SAKIRAN, 'in her yurt');
  await converse(ctx, c, SAKIRAN, [{ topic: 'eye of the needle', expectInfo: INFO.needle }, { topic: 'teeth of the wind', expectInfo: INFO.teeth }, { topic: 'skin of the pearl', expectInfo: INFO.pearl }], { side });
  await reach(c, 24, "Sakiran's riddles");

  await goTo(ctx, c, WISE, "back to Nibani's yurt", { via: SAKIRAN });
  await sees(c, NIBANI, 'in her yurt');
  await converse(ctx, c, NIBANI, [{ topic: 'the star is the key', expectInfo: INFO.star }, { topic: 'the dream is the door', expectInfo: INFO.dream }], { side });
  await reach(c, 28, "Nibani's keys");
}

export default (ctx) => contract(ctx, {
  tag: 'ur', cell: ASHKHAN.cell, mark: MARKS, faction: 'ashlanders',
  prepare: async (ctx, c) => {
    await stageByHook(ctx, c, 'a2_1_meetsulmatuul', 40, "Caius's orders, the trip and Zabamund: s492 starts here too");
    await handOver(ctx, c, BOW, 1, 'the Bonebiter Bow; the Urshilaku burial caverns are not played');
  },
  join: { npc: SUL, steps: [{ topic: 'initiation rite', expectInfo: INFO.initiation }] },
  beforeTake: async (ctx, c) => {
    await stageByHook(ctx, c, 'a2_4_milogone', 50, 'Holamayan: s1104 plays it');
    await goTo(ctx, c, WISE, "the walk across the camp to Nibani's yurt", { via: SUL });
    await sees(c, NIBANI, 'in her yurt');
  },
  take: { npc: NIBANI, quest: QUEST, stage: 1, steps: [{ topic: 'lost prophecies', expectInfo: INFO.lost }] },
  work,
  hand: { npc: NIBANI, stage: 29, steps: [{ topic: 'mouth of the cave', expectInfo: INFO.cave }], gets: [[BELT, 1]] },
  afterA: async (ctx, { a, b }) => {
    assert.equal(await countOf(b, BELT), 0, "B holds Sul-Matuul's belt after A's trial");
    await rankGap(ctx, a, b, 'ashlanders', 1, "Sul-Matuul's third trial raised A only", MARKS);
  },
  afterRelog: (ctx, { a, b }) => rankGap(ctx, a, b, 'ashlanders', 1, 'after the relog, A is still one Ashlander rank above B'),
  afterB: (ctx, { a, b }) => rankGap(ctx, a, b, 'ashlanders', 0, "B's own trial raised B", MARKS),
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s484: TWO PLAYERS JOIN THE TRIBUNAL TEMPLE AND RUN TULS VALEN'S FIRST DUTY (TT_Compassion:
// cure Bulfim gra-Shugarz), each on their own. Ticket OT3-511 (audit Phase 1 exit). Skeleton:
// _contract.mjs. The ids, read from Morrowind.esm:
//   join (Ald-ruhn, Temple): Tuls Valen (Temple rank 8), "join the temple": the menu INFO
//         (RankRequirement 3) offers choice 1 = INFO 2449526353749510483 PCRaiseRank (a
//         non-member joins at the first rank).
//   take: "duties" (teaches the topic), "compassion": INFO 148132270975028751 (journal 0)
//         Journal TT_Compassion 10 + p_cure_blight_s.
//   work: placed in Maelkashishi, Shrine (mwscript: PositionCell, s460's way; the walk is not
//         played) beside bulfim_gra_shugarz; "ash-chancre" (journal >= 10: menu 1/2), choice 2
//         (menu 3/4), choice 4 = INFO 2451819727136431081 takes the potion and RemoveSpell
//         "ash-chancre"; his local script BILL_TT_Bulfim_gra-Shugharz then writes
//         TT_Compassion 50 (GetBlightDisease == 0). If 50 does not arrive the quest: hook writes
//         it (SEAM, logged). Back to the temple by PositionCell.
//   hand: "compassion" (journal >= 50) = INFO 2796670822571010700: Journal 99 (no journal entry
//         has that index: the engine's Journal falls back to SetJournalIndex),
//         BookSkill_Restoration3, menu 1/2; choice 2 = INFO 710824588833415125 Journal 100.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank-0 requirements (else faction: hook, WARN);
// Bulfim's script runs for the player who cured him (where the engine runs it: OT3-279);
// Journal 99 with no entry does not stop the result script.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, quest:, learntopic:). Unrun at commit time.
import { STEP } from './_journey.mjs';
import { stageExpr } from './_dialogue.mjs';
import { converse, run as contract, scriptMove, seam } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
const QUEST = 'tt_compassion', BULFIM = 'bulfim_gra_shugarz', TULS = 'tuls valen';

async function cure(ctx, c) {
  await scriptMove(ctx, c, TULS, 'Player->PositionCell 3998 4600 13579 0 "Maelkashishi, Shrine"', /^maelkashishi, shrine$/i, 'placed in Maelkashishi, Shrine');
  await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(BULFIM)}]`, 120_000, `${c.name} sees ${BULFIM}`);
  await converse(ctx, c, BULFIM, [{ topic: 'ash-chancre' }, { choice: 2 }, { choice: 4, expectInfo: '2451819727136431081' }]);
  const cured = await c.waitFor(stageExpr(QUEST, 50), STEP, '50').then(() => true, () => false);
  if (!cured) {
    seam(ctx, c, `Bulfim's script did not write ${QUEST} 50 after the potion; written with quest:`);
    await c.cmd(`quest:${QUEST}:50`);
    await c.waitFor(stageExpr(QUEST, 50), STEP, `${c.name}: ${QUEST} 50`);
  }
  await scriptMove(ctx, c, BULFIM, 'Player->PositionCell 3500 4100 14724 0 "Ald-ruhn, Temple"', /^ald-ruhn, temple$/i, 'placed back in Ald-ruhn, Temple');
}

export default (ctx) => contract(ctx, {
  tag: 'tt', cell: 'Ald-ruhn, Temple', mark: [89, 90], faction: 'temple',
  join: { npc: TULS, steps: [{ topic: 'join the temple' }, { choice: 1 }] },
  take: { npc: TULS, steps: [{ topic: 'duties' }, { topic: 'compassion' }], quest: QUEST, stage: 10, gets: [['p_cure_blight_s', 1]] },
  work: cure,
  hand: {
    npc: TULS, steps: [{ topic: 'compassion' }, { choice: 2, expectInfo: '710824588833415125' }], stage: 100,
    gets: [['bookskill_restoration3', 1]],
  },
});

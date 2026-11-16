// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s481: TWO PLAYERS JOIN THE THIEVES GUILD AND RUN SUGAR-LIPS HABASI'S FIRST JOB (TG_Diamonds),
// each on their own. Ticket OT3-511 (audit Phase 1 exit). Skeleton and proofs: _contract.mjs.
// The ids, read from Morrowind.esm, all in Balmora, South Wall Cornerclub:
//   join: Habasi (record "habasi", Thieves Guild rank 8), "join the thieves guild": the menu INFO
//         (RankRequirement 3) offers choice 1 = INFO 292531804432634565 (or 5275104151157219106
//         for a female character) PCJoinFaction "Thieves Guild".
//   take: "jobs" (teaches the topic), "diamond": INFO 7662151753138117646 (PC faction Thieves
//         Guild) Journal TG_Diamonds 10.
//   work: one ingred_diamond_01 (SEAM: given with give:, not stolen).
//   hand: "diamond" (holding the diamond, journal >= 10: choice menu), choice 1 = INFO
//         14032238021023711406: Journal TG_Diamonds 100, the diamond leaves the pack,
//         P_Invisibility_E 1 arrives.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank-0 requirements (else faction: hook, WARN);
// "jobs" teaches "diamond" (else learntopic:, logged).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import { handOver, run as contract } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

export default (ctx) => contract(ctx, {
  tag: 'tg', cell: 'Balmora, South Wall Cornerclub', mark: [83, 84], faction: 'thieves guild',
  join: { npc: 'habasi', steps: [{ topic: 'join the thieves guild' }, { choice: 1 }] },
  take: { npc: 'habasi', steps: [{ topic: 'jobs' }, { topic: 'diamond' }], quest: 'tg_diamonds', stage: 10 },
  work: (ctx, c) => handOver(ctx, c, 'ingred_diamond_01', 1, 'the diamond Habasi wants'),
  hand: {
    npc: 'habasi', steps: [{ topic: 'diamond' }, { choice: 1, expectInfo: '14032238021023711406' }], stage: 100,
    takes: [['ingred_diamond_01', 1]], gets: [['p_invisibility_e', 1]],
  },
});

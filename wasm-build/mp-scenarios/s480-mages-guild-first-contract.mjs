// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s480: TWO PLAYERS JOIN THE MAGES GUILD AND RUN AJIRA'S FIRST CONTRACT (MG_BCShrooms), each on
// their own. Ticket OT3-511 (audit Phase 1 exit: the first contract of each faction for two
// players). The skeleton and what it proves: _contract.mjs (join at once, take, A finishes, B
// untouched, the stored record, a relog, B finishes).
// The ids, read from Morrowind.esm (DIAL/INFO), all in Balmora, Guild of Mages:
//   join: Ranis Athrys (Mages Guild rank 7), topic "join the mages guild": the menu INFO
//         (RankRequirement 3, not a member) offers choice 1 = INFO 1733911399141146687
//         PCJoinFaction "Mages Guild".
//   take: Ajira, "duties" (teaches the topic), "mushrooms": INFO 20728261851736471
//         (PC faction Mages Guild) Journal MG_BCShrooms 10.
//   work: one each of ingred_bc_bungler's_bane, ingred_bc_hypha_facia, ingred_coprinus_01,
//         ingred_russula_01 (SEAM: given with give:, not gathered).
//   hand: "mushrooms" (journal >= 10: choice menu), choice 1 = INFO 2599357752391912393:
//         Journal MG_BCShrooms 100, removes one of each, adds p_restore_health_c 4.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a ?start= character meets the Mages Guild rank-0
// requirements (else the join falls back to the faction: hook, logged as WARN); Ajira's
// "duties" line teaches "mushrooms" (else learntopic:, logged).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, give:, learntopic:, faction:). Unrun at commit time.
import { handOver, run as contract } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const SHROOMS = ["ingred_bc_bungler's_bane", 'ingred_bc_hypha_facia', 'ingred_coprinus_01', 'ingred_russula_01'];

export default (ctx) => contract(ctx, {
  tag: 'mg', cell: 'Balmora, Guild of Mages', mark: [81, 82], faction: 'mages guild',
  join: { npc: 'ranis athrys', steps: [{ topic: 'join the mages guild' }, { choice: 1 }] },
  take: { npc: 'ajira', steps: [{ topic: 'duties' }, { topic: 'mushrooms' }], quest: 'mg_bcshrooms', stage: 10 },
  work: async (ctx, c) => { for (const s of SHROOMS) await handOver(ctx, c, s, 1, 'the four mushrooms Ajira asks for'); },
  hand: {
    npc: 'ajira', steps: [{ topic: 'mushrooms' }, { choice: 1, expectInfo: '2599357752391912393' }], stage: 100,
    takes: SHROOMS.map((s) => [s, 1]), gets: [['p_restore_health_c', 4]],
  },
});

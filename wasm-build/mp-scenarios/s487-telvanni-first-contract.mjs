// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s487: TWO PLAYERS JOIN HOUSE TELVANNI AND RUN RAVEN OMAYN'S FIRST CHORE (HT_Muck), each on
// their own. Ticket OT3-511 (audit Phase 1 exit). Skeleton: _contract.mjs. The ids, read from
// Morrowind.esm, all in Sadrith Mora, Telvanni Council House:
//   join: Raven Omayn (Telvanni rank 4; the INFOs filter on that rank and this cell), "join
//         house telvanni": the menu INFO 1824988641169625693 (RankRequirement 3) offers 2/3;
//         choice 2 = INFO 10300177263078510013 offers 1/3/4; choice 1 = INFO 66412384717816339
//         PCJoinFaction "Telvanni".
//   take: "chores" (teaches the topic), "muck": INFO 31773183631688524119 (PC faction
//         Telvanni) Journal HT_Muck 10.
//   work: 5 ingred_muck_01 (SEAM: given with give:, not gathered).
//   hand: "muck" (journal >= 10: menu 1/2), choice 1 = INFO 29192195712933023503 (muck > 4):
//         Journal HT_Muck 100, five muck leave, menu 3/4; choice 3 = INFO 11014158491572615962.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank requirements (else faction: hook, WARN);
// "chores" teaches "muck" (else learntopic:, logged).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import { handOver, run as contract } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const RAVEN = 'raven omayn';

export default (ctx) => contract(ctx, {
  tag: 'ht', cell: 'Sadrith Mora, Telvanni Council House', mark: [95, 96], faction: 'telvanni',
  join: { npc: RAVEN, steps: [{ topic: 'join house telvanni' }, { choice: 2 }, { choice: 1 }] },
  take: { npc: RAVEN, steps: [{ topic: 'chores' }, { topic: 'muck' }], quest: 'ht_muck', stage: 10 },
  work: (ctx, c) => handOver(ctx, c, 'ingred_muck_01', 5, 'the muck Raven Omayn asks for'),
  hand: {
    npc: RAVEN, steps: [{ topic: 'muck' }, { choice: 1, expectInfo: '29192195712933023503' }, { choice: 3 }], stage: 100,
    takes: [['ingred_muck_01', 5]],
  },
});

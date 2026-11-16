// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s488: TWO PLAYERS JOIN HOUSE HLAALU AND RUN NILENO DORVAYN'S FIRST ERRAND (HH_IndEsp1, the
// alchemical formulas), each on their own. s457 covers the join only (one member, one outsider);
// this is the first contract. Ticket OT3-511 (audit Phase 1 exit). Skeleton: _contract.mjs.
// The ids, read from Morrowind.esm, all in Balmora, Hlaalu Council Manor:
//   join: Nileno Dorvayn, "join house hlaalu": the menu INFO 1585629843039518751
//         (RankRequirement 3) offers 1/3; choice 1 = INFO 1733911399141146687 PCJoinFaction "Hlaalu".
//   take: "alchemical formulas": INFO 1959269981540221952 (PC faction Hlaalu) Journal HH_IndEsp1 10
//         (taught with learntopic: when no line of hers taught it, logged).
//   work: bk_auranefrernis1 (SEAM: given with give:, not taken from Aurane Frernis in Vivec).
//   hand: "alchemical formulas" (journal >= 10: menu 1/2), choice 1 = INFO 26010153641561725387
//         (holds bk_auranefrernis1): Journal HH_IndEsp1 100 (the result does not take the book).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank requirements (else faction: hook, WARN, as
// s457).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import { handOver, run as contract } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const NILENO = 'nileno dorvayn';

export default (ctx) => contract(ctx, {
  tag: 'hh', cell: 'Balmora, Hlaalu Council Manor', mark: [97, 98], faction: 'hlaalu',
  join: { npc: NILENO, steps: [{ topic: 'join house hlaalu' }, { choice: 1 }] },
  take: { npc: NILENO, steps: [{ topic: 'alchemical formulas' }], quest: 'hh_indesp1', stage: 10 },
  work: (ctx, c) => handOver(ctx, c, 'bk_auranefrernis1', 1, 'one of Aurane Frernis\'s formula books'),
  hand: { npc: NILENO, steps: [{ topic: 'alchemical formulas' }, { choice: 1, expectInfo: '26010153641561725387' }], stage: 100 },
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s483: TWO PLAYERS JOIN THE IMPERIAL CULT AND RUN SYNNOLIAN TUNIFUS'S FIRST LAY-HEALER TASK
// (IC1_marshmerrow), each on their own. Ticket OT3-511 (audit Phase 1 exit). Skeleton: _contract.mjs.
// The ids, read from Morrowind.esm, all in Ebonheart, Imperial Chapels:
//   join: Lalatia Varian (Imperial Cult rank 6), "join the imperial cult": the menu INFO
//         (RankRequirement 3) offers choice 1 = INFO 72131109139413990: removes 50 gold,
//         PCJoinFaction "Imperial cult", Journal IC0_ImperialCult 1 (each character gets 100
//         gold first with give:gold_100 so the 50-gold INFO answers).
//   take: Synnolian Tunifus's GREETING (PC rank >= 0 in the cult, journal < 1) opens the menu
//         1/2; choice 1 = INFO 90808484166256060: Journal IC1_marshmerrow 1, p_fortify_strength_q.
//   work: 5 ingred_marshmerrow_01 (SEAM: given with give:, not gathered).
//   hand: a new greeting (marshmerrow >= 5, journal 1..49) = INFO 19846296211686415367:
//         Journal IC1_marshmerrow 50 (finished), the five leave, p_restore_health_s and
//         apparatus_a_mortar_01 arrive, Goodbye.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank-0 requirements (else faction: hook, WARN;
// the hook does not write IC0_ImperialCult); a greeting that opens a choice menu is reported by
// talkTo with inChoice; give:gold_100 becomes 100 gold (QUESTBOT.md item 7).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import { countUntil } from './_journey.mjs';
import { handOver, run as contract } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

export default (ctx) => contract(ctx, {
  tag: 'ic', cell: 'Ebonheart, Imperial Chapels', mark: [87, 88], faction: 'imperial cult',
  prepare: async (ctx, c) => {
    await c.cmd('give:gold_100');
    const g = await countUntil(ctx, c, 'gold_001', (n) => n >= 50, 20_000);
    if (g < 50) throw new Error(`${c.name}: holds ${g} gold after give:gold_100; the 50-gold join INFO cannot answer`);
  },
  join: { npc: 'lalatia varian', steps: [{ topic: 'join the imperial cult' }, { choice: 1 }] },
  take: { npc: 'synnolian tunifus', steps: [{ choice: 1, expectInfo: '90808484166256060' }], quest: 'ic1_marshmerrow', stage: 1, gets: [['p_fortify_strength_q', 1]] },
  work: (ctx, c) => handOver(ctx, c, 'ingred_marshmerrow_01', 5, 'the marshmerrow Synnolian asks for'),
  hand: {
    npc: 'synnolian tunifus', steps: [], stage: 50,
    takes: [['ingred_marshmerrow_01', 5]], gets: [['apparatus_a_mortar_01', 1]],
  },
});

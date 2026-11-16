// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s482: TWO PLAYERS JOIN THE IMPERIAL LEGION AND RUN GENERAL DARIUS'S FIRST ORDER
// (IL_WidowLand), each on their own. Ticket OT3-511 (audit Phase 1 exit). Skeleton: _contract.mjs.
// The ids, read from Morrowind.esm, all in Gnisis, Madach Tradehouse (where Darius stands):
//   join: "general darius", "join the imperial legion": the menu INFO (RankRequirement 3) offers
//         choice 1 = INFO 18847342643332070 PCJoinFaction "Imperial Legion" (+ imperial_chain_cuirass).
//   take: "orders" (teaches the topic), "land deed": INFO 3541264951818811442 (PC faction
//         Imperial Legion) Journal IL_WidowLand 10.
//   work: bk_widowdeed (SEAM: given with give:; the widow and Lugrub gro-Ogdum are not played).
//   hand: "land deed" (deed held, no axe: menu 1/3), choice 1 = INFO 28477173912627218819:
//         Journal IL_WidowLand 100, the deed leaves the pack, "imperial broadsword" arrives.
//   dress: a member out of uniform is turned away: Greeting 1 INFO 2350315055279237208 (speaker
//         in the Legion, PC in the Legion, FactionRankDifference <= 1, global WearingLegionUni 0)
//         "You're out of uniform." + Goodbye, so every later conversation with Darius opened
//         goodbye-only (the 2026-11-16 sweep: "bot:topic:orders failed: goodbye-only"). The
//         join's own cuirass carries script LegionUniform (OnPCEquip -> WearingLegionUni 1), so
//         each character puts one on (equip: -> setEquipment sets OnPCEquip) after the join and
//         again after the relog. "orders" (PC in the Legion, disposition >= 30) = INFO
//         22702227993256012156, whose text names the "land deed".
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank-0 requirements (else faction: hook, WARN);
// the WearingLegionUni change reaches the globalVars mirror (else gvar:, logged as a SEAM).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import { hasExpr } from './_journey.mjs';
import { handOver, run as contract, seam } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

/** Into the Legion's uniform: the cuirass slot (1), through setEquipment, which sets the item
 *  script's OnPCEquip as the inventory click does (LegionUniform -> WearingLegionUni 1). */
async function dress(ctx, c) {
  await c.cmd('equip:imperial_chain_cuirass:1');
  const worn = await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, 'uniform').then(() => true, () => false);
  if (!worn) {
    seam(ctx, c, 'the equipped imperial_chain_cuirass did not set WearingLegionUni 1 (LegionUniform OnPCEquip); set with gvar:');
    await c.cmd('gvar:WearingLegionUni:1');
    await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, `${c.name}: WearingLegionUni 1`);
  }
}

export default (ctx) => contract(ctx, {
  tag: 'il', cell: 'Gnisis, Madach Tradehouse', mark: [85, 86], faction: 'imperial legion', dress,
  join: { npc: 'general darius', steps: [{ topic: 'join the imperial legion' }, { choice: 1 }] },
  take: { npc: 'general darius', steps: [{ topic: 'orders' }, { topic: 'land deed' }], quest: 'il_widowland', stage: 10 },
  work: (ctx, c) => handOver(ctx, c, 'bk_widowdeed', 1, 'the widow\'s land deed'),
  hand: {
    npc: 'general darius', steps: [{ topic: 'land deed' }, { choice: 1, expectInfo: '28477173912627218819' }], stage: 100,
    takes: [['bk_widowdeed', 1]], gets: [['imperial broadsword', 1]],
  },
});

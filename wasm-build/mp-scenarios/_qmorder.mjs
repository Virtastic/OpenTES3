// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-2599: WHAT TWO FRIENDS PLAY FIRST. The night before the release has room for about 250 of the 757 plans in
// a party (50 in 33 minutes, trial of 24 December), so what matters most comes first and plain talk last. The same
// command goes on later where the time ran out. Only the order: no plan is left out, and a pair of strangers and a
// character alone keep theirs (_qmfast.mjs pairBlock, priorityOf).
import { PAIR_BLOCKS, pairBlock } from './_qmfast.mjs';

/** Played before anything else: the quests of the last findings (final-matrix.sh `front-party`). */
export const FRONT = ['tr_mhattack', 'bm_skaalattack', 'bm_smugglers', 'co_10', 'a2_2_6thhouse'];
/** Bloodmoon's main quest on both its sides, where the plan list calls a part of it a side quest. */
export const MAIN_TOO = ['bm_bearhunt1', 'bm_bearhunt2'];
/** The first and the last work of each faction, by the order of the original's quest givers. */
export const LADDER_ENDS = Object.freeze({
  'fighters guild': ['fg_rathunt', 'fg_killhardheart', 'fg_killbosses', 'fg_bigbosses'],
  'mages guild': ['mg_bcshrooms', 'mg_guildmaster', 'mg_stopcompetition'],
  'thieves guild': ['tg_diamonds', 'tg_killhardheart', 'tg_grandmasterretort'],
  'imperial legion': ['il_widowland', 'il_grandmaster'],
  'imperial cult': ['ic1_marshmerrow', 'ic30_imperial_veteran'],
  temple: ['tt_compassion', 'tt_llothiscrosier', 'tt_mountkand'],
  'morag tong': ['mt_writoran', 'mt_writbero', 'mt_grandmaster'],
  hlaalu: ['hh_disguisedarmor', 'hh_indesp1', 'hh_wincamonna', 'hh_stronghold'],
  redoran: ['hr_mudcrabnest', 'hr_archmaster', 'hr_stronghold'],
  telvanni: ['ht_muck', 'ht_archmagister', 'ht_stronghold'],
  'east empire company': ['co_1', 'co_choice', 'co_13', 'co_13a'],
});
const ENDS = new Set(Object.values(LADDER_ENDS).flat());

export const PARTY_GROUPS = [
  [1, 'the quests of the last findings'],
  [2, 'the main quests of the three games'],
  [3, 'the first and the last work of each faction'],
  [4, 'a death, somebody who comes along, a private copy, or a choice'],
  [5, 'the rest: errands and talk'],
  [6, 'stopped alone in this folder already'],
];
/** The group of a plan for two friends; the first that fits. */
export function partyGroup(plan, foot, stoppedAlone = false) {
  if (FRONT.includes(plan.id)) return 1;
  if (stoppedAlone) return 6;
  if (plan.line === 'main' || MAIN_TOO.includes(plan.id)) return 2;
  if (ENDS.has(plan.id)) return 3;
  return pairBlock(plan, foot) <= 3 || (plan.steps ?? []).some((s) => s.choices?.length || s.before?.some((x) => x.choices?.length)) ? 4 : 5;
}
/** In a group: what only two can break first (pairBlock), but the escorts after the deaths. An escort ends its bundle, so 45 of
 *  them need 45 pairs of browsers, and in that time all 72 deaths are played. */
const RANK = { 1: 1, 3: 2, 2: 3 };
export function partyOrder(plan, foot, stoppedAlone = false) {
  const b = pairBlock(plan, foot);
  return partyGroup(plan, foot, stoppedAlone) * 10 + (RANK[b] ?? b);
}
/** What the estimate calls a place in that order. */
export function partyOrderName(n) {
  const block = Object.fromEntries(PAIR_BLOCKS), rank = Object.fromEntries(Object.entries(RANK).map(([b, r]) => [r, b]));
  return `${Object.fromEntries(PARTY_GROUPS)[Math.floor(n / 10)]} / ${block[rank[n % 10] ?? n % 10]}`;
}

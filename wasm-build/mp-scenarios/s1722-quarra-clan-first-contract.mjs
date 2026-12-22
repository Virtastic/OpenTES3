// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1722: CLAN QUARRA'S FIRST CONTRACT FOR TWO PLAYERS (VA_VampCult, "The Cult of Lord Irarak"; OT3-1039). Volrina Quarra
// in Druscashti, Lower Level, orders the death of Irarak in Ginith Ancestral Tomb: "use to me" 1989815408250812784 (10),
// choice 1 = 21497226712804026472 (20); irarakScript's OnDeath writes 110 for a killer at 20 or more; Volrina's "brood of
// lord irarak" 1098044641198410150 (Dead irarak >= 1, VampClan 3): 120, the clan's services.
// What it proves, per character: a vampire of the clan is received in the lair, not attacked there (OT3-1454; a leader
// in a fight answers nobody); A's contract, kill and reward leave B's journal alone; Irarak (Fight 30, no hostile) lies
// dead for A only, so B kills an Irarak of its own and its own OnDeath writes 110; clan, stages and records hold a relog.
// SEAMS (logged): the vampirism (_vampclan.mjs), the trips (PositionCell), the kill by hitn: through the holder, toughen.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, hitn:, gvar:). Unrun at commit time.
import playLine from './_guildline.mjs';
import { SHOP, SHOP_CELL, START, stillOf, turnInto } from './_vampclan.mjs';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

/** server/test/vampclan1039.test.ts pins every speaker, topic, choice and INFO id on the retail masters. */
export const STEPS = [
  { quest: 'va_vampcult', act: 'talk', stage: 20, npc: 'volrina quarra', cell: 'druscashti, lower level', pos: [-137, -1556, -1776], topic: 'use to me', expectInfo: '1989815408250812784', choices: [{ n: 1, expectInfo: '21497226712804026472' }], seams: [] },
  { quest: 'va_vampcult', act: 'script', stage: 110, script: 'irarakscript', expectScript: true, seams: [{ k: 'dead', npc: 'irarak', cell: 'ginith ancestral tomb', pos: [1700, 1219, 297], refKey: 'c:440323:0' }] },
  { quest: 'va_vampcult', act: 'talk', stage: 120, npc: 'volrina quarra', cell: 'druscashti, lower level', pos: [-137, -1556, -1776], topic: 'brood of lord irarak', expectInfo: '1098044641198410150', choices: [], seams: [] },
];
export const CELLS = {
  [SHOP]: SHOP_CELL,
  'druscashti, lower level': { name: 'Druscashti, Lower Level', interior: true, via: 'door_dwrv_load00', viaPos: [1896, -1088, -1492] },
  'ginith ancestral tomb': { name: 'Ginith Ancestral Tomb', interior: true, via: 'in_velothismall_ndoor_01', viaPos: [-64, -133, 384] },
};
export const WATCH = ['va_vampcult'];
export const KILLS = { irarak: 'private' };
export default (ctx) => playLine(ctx, {
  tag: 'vq', what: "Clan Quarra's first contract (VA_VampCult) for two players", steps: STEPS, cells: CELLS, watch: WATCH, kills: KILLS,
  start: START, prepare: turnInto('quarra'), afterRelog: stillOf('quarra'),
});

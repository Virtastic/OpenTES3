// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: THE FIRST HOUR AMONG FIFTY STRANGERS, the quests: strangerplaces.test.ts with fifty at once in the places of the first hour, each at another
// step, after somebody on no quest has killed everybody they need. The village itself (creation, the shop, the cave): newcomersfifty.test.ts.
//   OMW_MWDATA=<Data Files> [OMW_PLACES_OUT=<file>] ../ci/capped.sh 4 -- node --import tsx --test test/firsthourfifty.test.ts
const g = globalThis as { strangerPlaces?: [string, string][]; strangerCount?: number };
g.strangerCount = Number(process.env.OMW_COUNT ?? 50);
g.strangerPlaces = [
  ['Seyda Neen, everything', 'ms_fargothring ms_lookout mv_deadtaxman ms_nuccius a1_1_findspymaster'],
  ['Balmora: Caius and the first guilds', 'a1_1_findspymaster fg_rathunt mg_bcshrooms tg_diamonds'],
];
await import('./strangerplaces.test');
export {};

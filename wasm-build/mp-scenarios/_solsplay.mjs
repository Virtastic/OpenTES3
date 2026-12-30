// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 (quest audit): Solstheim for the table-driven two-player quest player (_tribplay.mjs playTwo).
// Used by s1743 to s1746, s1881 and s1882. Library, not a scenario (leading underscore).
import { skipWithoutBloodmoon, tablesEnv } from './_solstheim.mjs';

export { tablesEnv };

/** A static placed once in each Solstheim cell the tables move between (Bloodmoon.esm). Pinned by s1741plan. */
export const SOL_ANCH = {
  "fort frostmoth, carius' chambers": 'furn_com_r_table_01',
  'fort frostmoth, general quarters': 'furn_com_rm_table_03',
  'fort frostmoth, general quarters, upper level': 'furn_c_t_golem_01',
  'fort frostmoth, armory': 'furn_uni_spearholder_01',
  'fort frostmoth, imperial cult shrine': 'furn_de_rug_big_07',
  'solstheim, gandrung caverns': 'furn_com_cauldron_02',
  'solstheim, castle karstaag, caverns of karstaag': 'bm_ic_stalag_06',
  'skaal village, the greathall': 'in_s_mainhall',
  "skaal village, shaman's hut": 'in_s_longhouse_small',
  "skaal village, lassnr's house": 'furn_de_rope_04',
  'solstheim, rimhull': 'bm_ic_room_inner',
  "solstheim, ulfgar the unending's dwelling": 'furn_coals_hot',
  'raven rock, bar': 'furn_com_rm_table_03',
  'solstheim, thirsk': 'furn_firepit00', // not the table: thirskrubble sets it up when the hall is mended (28 December)
  'solstheim, lair of the udyrfrykte': 'bm_ka_bedding',
  "solstheim, hrothmund's barrow": 'furn_pedestal',
  '-19,23': 'terrain_rock_bm_70', // not the plank at the hall's door: it is there only while the hall is under repair (28 December)
  '-20,20': 'terrain_rock_bm_03',
  '-20,23': 'flora_bm_snowstump_01',
};

/** The skip guard of the Solstheim tables: Bloodmoon.esm and a sim peer standing in `cell`. */
export const solSkip = (cell) => (ctx) => {
  if (skipWithoutBloodmoon(ctx)) return true;
  if (!ctx.startSimPeer(cell)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return true; }
  return false;
};

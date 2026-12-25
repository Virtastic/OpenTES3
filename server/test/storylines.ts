// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Lines of quests in an order the game allows (unevenfriends.test.ts, takingturns.test.ts). A helper, not a test.
import type { Leg } from './partydrops';

const all = (...ids: string[]): Leg[] => ids.map((id) => ({ id }));
const MAIN = all('a1_1_findspymaster', 'a1_2_antabolisinformant', 'a1_4_muzgobinformant');
const MAIN2: Leg[] = [{ id: 'a1_v_vivecinformants', to: 1 }, ...all('a1_6_addhiranirrinformant', 'a1_7huleeyainformant', 'a1_10_mehramilo', 'a1_v_vivecinformants', 'a1_11_zainsubaniinformant',
  'a2_1_meetsulmatuul', 'a2_2_6thhouse', 'a2_3_corpruscure', 'a2_4_milogone', 'a2_6_incarnate')];
export const LINE: Record<string, Leg[]> = {
  main: [...MAIN, ...MAIN2],
  mages: all('mg_bcshrooms', 'mg_sabotage', 'mg_flowers', 'mg_stolenreport', 'mg_paydues', 'mg_joinus', 'mg_stopcompetition', 'mg_escortscholar2', 'mg_nchuleftbook', 'mg_potion', 'mg_escortscholar1', 'mg_stealbook', 'mg_apprentice', 'mg_dwarves'),
  // Lorbumol gives the debts after Dro'Sakhar, Hrundi the Dissapla Mine after Nchurdamz.
  fighters: all('fg_rathunt', 'fg_egg_poachers', 'fg_telvanni_agents', 'fg_debtorc', 'fg_orcbounty', 'fg_findpudai', 'fg_vas', 'fg_khajiitbounty', 'fg_debtstoine', 'fg_nchurdamz', 'fg_dissaplamine', 'fg_beneranbounty', 'fg_suranbandits', 'fg_elithpalsupply', 'fg_tonguetoad', 'fg_alofsfarm', 'fg_engaerbounty', 'fg_tenimbounty', 'fg_corprusstalker', 'fg_verethigang', 'fg_hungerloose', 'fg_killcronies', 'fg_killbosses'),
  town: all('ms_fargothring', 'ms_lookout'),
  thieves: all('tg_diamonds', 'tg_manorkey', 'tg_ebonystaff', 'tg_vintagebrandy', 'tg_brotherbragor', 'tg_brotherthief'),
  // Almalexia receives nobody before the Mazed Band is found, and Mournhold is attacked the day after she has it. She talks of the missing hand again after Bamz-Amschend.
  tribunal: [...all('tr_dbattack', 'tr_killgoblins', 'tr_shrinedead', 'tr_mazedband', 'tr_mhattack', 'tr_bamz', 'tr_missinghand_02', 'tr_assassins'), { id: 'tr_champion', to: 100 }, ...all('tr_showpower', 'tr_blade', 'tr_sothasil', 'tr_champion')],
  bloodmoon: [...all('bm_rumors'), { id: 'bm_smugglers', to: 40 }, ...all('bm_morale', 'bm_smugglers'), { id: 'bm_cariusgone', to: 20 }, ...all('bm_stones', 'bm_trees', 'bm_earth', 'bm_water', 'bm_beasts', 'bm_sun', 'bm_wind', 'bm_cariusgone', 'bm_trial', 'bm_draugr', 'bm_ceremony1', 'bm_bearhunt1', 'bm_frostgiant1')],
  // Tuveso Beleth asks for the debts after Koal Cave, Athyn Sarethi speaks of Arethan Mandas after Shurinbaal.
  redoran: all('hr_mudcrabnest', 'hr_courier', 'hr_foundershelm', 'hr_guardguarherds', 'hr_guardsarethi', 'hr_koalcave', 'hr_billcollect', 'hr_oldbluefin', 'hr_findgiladren', 'hr_shurinbaal', 'hr_madmilk', 'hr_morvaynmanor', 'hr_ashimanumine', 'hr_rescuesarethi', 'hr_calderacorrupt'),
  // Odral Helvi goes when Segunivus has the ebony (hh_ebonydelivery): his other orders come before it, each after the one before.
  hlaalu: all('hh_disguisedarmor', 'hh_ashlanderebony', 'hh_capturespy', 'hh_replacedocs', 'hh_rentcollector', 'hh_bankcourier', 'hh_retaliation', 'hh_ebonydelivery', 'hh_guardmerchant', 'hh_escortmerchant', 'hh_eggmine', 'hh_nordsmugglers', 'hh_crassius', 'hh_literacycampaign'),
  temple: all('tt_fieldskummu', 'tt_stopmoon', 'tt_palacevivec', 'tt_puzzlecanal', 'tt_maskvivec', 'tt_ruddyman', 'tt_ghostgate', 'tt_diseasecarrier', 'tt_compassion', 'tt_supplymonk', 'tt_falseincarnate', 'tt_pilgrimspath', 'tt_ministryheathen', 'tt_hairshirt', 'tt_felmscleaver'),
  legion: all('il_widowland', 'il_gnisisblight', 'il_rescuepilgrim', 'il_scrapmetal', 'il_rescuehermit', 'il_courtesy', 'il_damsel', 'il_giantnetch', 'il_smuggler', 'il_rescueknight', 'il_maidentoken', 'il_rescueragash', 'il_falseordinator', 'il_protectentius'),
  tong: all('mt_writoran', 'mt_writvendu', 'mt_writsadus', 'mt_writguril', 'mt_writgalasa', 'mt_writmavon', 'mt_writbelvayn', 'mt_writbemis', 'mt_writbrilnosu', 'mt_writvarro'), // without Navil: his script places his brother, whom this model does not show to the friend beside
};

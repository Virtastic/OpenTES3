// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: STRANGERS ON THE CAREERS OF EVERY GUILD AND HOUSE, script classes on. The places, the ten strangers and what is
// judged are strangerplaces.test.ts's: each at another step of the same steward's errands, after somebody on no quest has
// killed the steward, everybody else the errands speak to and every target. Here from the first errand past the early ones
// (which that file plays) to the head of the guild, the writs, the strongholds and the three clans.
//   OMW_MWDATA=<Data Files> [OMW_PLACES_OUT=<file>] [OMW_CAREERS=<part of a place's name>] ../ci/capped.sh 4 -- node --import tsx --test test/strangercareers.test.ts
const CAREERS: [string, string][] = [
  ['Fighters Guild, Balmora: Eydis', 'fg_verethigang fg_hungerloose fg_deseledebt fg_alofsfarm fg_sottilde'],
  ['Fighters Guild, Sadrith Mora: Hrundi', 'fg_corprusstalker fg_duniraisupply fg_tenimbounty fg_nchurdamz fg_findpudai fg_telasero'],
  ['Fighters Guild, Vivec: Lorbumol', 'fg_silencemagistrate fg_silencetaxgirl fg_tonguetoad fg_debtorc'],
  ['Fighters Guild, Ald\'ruhn: Percius', 'fg_elithpalsupply fg_suranbandits fg_vas'],
  ['Fighters Guild: its head falls', 'fg_killhardheart fg_killcronies fg_killbosses fg_bigbosses'],
  ['Thieves Guild: Aengoth, Helende, Habasi', 'tg_dartsjudgement tg_lootaldruhnmg tg_withershins tg_masterhelm tg_cookbookalchemy tg_ebonystaff tg_brotherbragor'],
  ['Thieves Guild: Stacey', 'tg_ss_greedyslaver tg_ss_churchpolice tg_ss_generosity1 tg_ss_generosity2 tg_ss_plutocrats tg_ss_yngling'],
  ['Thieves Guild: against the Fighters Guild', 'tg_killhardheart tg_enemyparley tg_bitterbribe tg_killienith tg_hostage'],
  ['Mages Guild: Ajira, Ranis, Hasphat', 'mg_warlocksring mg_staffmagnus mg_excavation mg_stopcompetition mg_killnecro2 mg_spycatch mg_paydues mg_joinus'],
  ['Mages Guild: Edwinna', 'mg_advancement mg_apprentice mg_returnbook mg_stealbook mg_bethamez mg_science mg_mzuleft mg_potion'],
  ['Mages Guild: Skink and Trebonius', 'mg_vampirecure mg_killnecro1 mg_wisewoman mg_vampvol2 mg_soulgem2 mg_killtelvanni'],
  ['Mages Guild: a new Archmage', 'mg_guildmaster'],
  ['Hlaalu: Nileno Dorvayn', 'hh_disguisedarmor hh_retaliation hh_eggmine hh_indesp1 hh_indesp2 hh_indesp3 hh_indesp4'],
  ['Hlaalu: Edryno Arethi', 'hh_theexterminator hh_buriedtreasure hh_escortmerchant hh_ashlanderebony hh_sunkentreasure hh_guardmerchant hh_bankcourier hh_odirniran'],
  ['Hlaalu: Odral Helvi and Crassius Curio', 'hh_rentcollector hh_ebonydelivery hh_replacedocs hh_capturespy hh_nordsmugglers hh_berosupport hh_bankfraud hh_crassius'],
  ['Hlaalu: the Duke, the rival houses', 'hh_winsaryoni hh_wincamonna hh_destroyindarysmanor hh_destroyteluvirith'],
  ['Hlaalu: the stronghold', 'hh_stronghold'],
  ['Redoran: Neminda', 'hr_guardguarherds hr_foundershelm hr_guardsarethi hr_mudcrabnest hr_finddalobar hr_courier'],
  ['Redoran: Athyn Sarethi and the councillors', 'hr_honorchallenge hr_rescuesarethi hr_clearsarethi hr_shurinbaal hr_madmilk hr_morvaynmanor hr_oldflame hr_taxcollector hr_arobarkidnap hr_calderacorrupt hr_calderadisrupt'],
  ['Redoran: Lloros Sarano, Theldyn Virith, Tuveso Beleth', 'hr_sixthhousebase hr_findgiladren hr_findtharen hr_lostbanner hr_cultelimination hr_ashimanumine hr_shishireport hr_oldbluefin hr_kagouti hr_billcollect hr_koalcave'],
  ['Redoran: Faral Retheran, the rival houses', 'hr_hlaanoslanders hr_cowarddisgrace hr_attackuvirith hr_attackrethan hr_dagothtanis hr_redastomb hr_ransommandas'],
  ['Redoran: a new Archmaster', 'hr_archmaster b5_venimhort'],
  ['Redoran: the stronghold', 'hr_stronghold'],
  ['Telvanni: the Mouths', 'ht_silverdawn ht_sloadsoap ht_theranaclothes ht_slaverebellion ht_fyrmessage ht_cureblight ht_daedraskin ht_nchuleftkey ht_spybaladas ht_blackjinx ht_muck'],
  ['Telvanni: the masters', 'ht_fleshamulet ht_drakepride ht_aurielbow ht_chroniclesnchuleft ht_dahrkmezalf ht_dwemerlaw ht_eddieamulet ht_eddiering ht_fireandfaith'],
  ['Telvanni: Aryon, the rival houses', 'ht_wizardspells ht_recruiteddie ht_baladasally ht_odirniran ht_minecure ht_monopoly ht_shishi ht_attackindarys ht_attackrethan'],
  ['Telvanni: a new Archmagister', 'ht_archmagister b7_gothrenhort'],
  ['Telvanni: the stronghold', 'ht_stronghold'],
  ['Morag Tong: the first writs', 'mt_writoran mt_writyasalmibaal mt_writbrilnosu mt_writnavil mt_writvarro'],
  ['Morag Tong: writs on people others need', 'mt_writbaladas mt_writbero mt_writtherana mt_writsaren mt_writbelvayn'],
  ['Morag Tong: writs with company', 'mt_writgalasa mt_writsadus mt_writvendu mt_writguril mt_writmavon mt_writbemis'],
  ['Morag Tong: the Dark Brotherhood, a new Grandmaster', 'mt_db_assernerairan mt_db_carecalmo mt_db_aldsotha mt_db_contact mt_db_darys mt_grandmaster'],
  ['Legion: Darius', 'il_rescuepilgrim il_gnisisblight il_rescueragash il_talostreason il_blueprints il_widowland'],
  ['Legion: Imsin and Radd', 'il_rescueknight il_maidentoken il_smuggler il_rescuehermit il_necromancer il_scrapmetal il_giantnetch il_damsel'],
  ['Legion: Frald, a new Knight of the Garland', 'il_traitorwarrior il_falseordinator il_protectentius il_courtesy il_knightshield il_grandmaster'],
  ['Imperial Cult: Synnolian, Iulus, Kaye', 'ic3_willow ic4_scrib ic6_rat ic7_netch ic9_argonian_alms ic11_shirt ic12_dinner ic13_rich ic14_ponius ic17_witch ic18_silver_staff ic19_restless_spirit'],
  ['Imperial Cult: Lalatia Varian', 'ic25_jonhawker ic26_amanin ic27_oracle ic28_urjorad ic29_crusher'],
  ['Temple: Endryn Llethan, Tharer Rotheloth, Uvoo Llaren', 'tt_sanctusshrine tt_rilmsshoes tt_dagonfel tt_staralor tt_mountkand tt_galomdeus tt_mawia tt_ministryheathen tt_llothiscrosier tt_felmscleaver tt_supplymonk'],
  ['Temple: Tholer Saryoni', 'tt_alddaedroth tt_assarnibibi tt_aldsotha tt_balur'],
  ['The Hortator: Redoran', 'b5_redoranhort b5_sarethihort b5_morvaynhort b5_llethrihort b5_ramoranhort b5_arobarhort b5_redoranbook'],
  ['The Hortator: Hlaalu', 'b6_curiohort b6_berohort b6_uleshort b6_drenhortator b6_omanihort b6_ynglinghort b6_hlaalubook'],
  ['The Hortator: Telvanni', 'b7_nelothhort b7_aryonhort b7_baladashort b7_theranahort b7_drathahort b7_telvannihort'],
  ['The clans: Aundae', 'va_vamphunter va_vampchild'], ['The clans: Berne', 'va_vampcountess va_vampblood va_vampblood2'], ['The clans: Quarra', 'va_vampamulet va_vampcult'],
  ['Twin Lamps', 'hh_literacycampaign hh_twinlamps3 hh_twinlamps1'],
  // Rival orders in one room: what one is sent to kill, another still needs alive.
  ['Rivals: the Fighters Guild and the Thieves Guild', 'fg_killbosses fg_killcronies fg_killhardheart fg_bigbosses tg_killhardheart tg_killienith tg_bitterbribe tg_enemyparley'],
  ['Rivals: a writ on Baladas, Dram Bero and Therana, whom others still need', 'mt_writbaladas b7_baladashort ht_baladasally ht_spybaladas mt_writbero b6_berohort hh_berosupport mt_writtherana b7_theranahort ht_theranaclothes'],
  ['Rivals: three Houses, each sent against the manor of another', 'hh_destroyindarysmanor hh_destroyteluvirith hr_attackuvirith hr_attackrethan ht_attackindarys ht_attackrethan hh_stronghold hr_stronghold ht_stronghold'],
];
const only = (process.env.OMW_CAREERS ?? '').toLowerCase();
(globalThis as { strangerPlaces?: [string, string][] }).strangerPlaces = CAREERS.filter(([place]) => place.toLowerCase().includes(only));
await import('./strangerplaces.test');
export {};

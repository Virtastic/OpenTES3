// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: STRANGERS OVER THE THINGS OF WHICH THERE IS ONLY ONE, script classes on: the Daedric shrines, the cures, the Threads
// of the Webspinner, the museum, the propylon indices, and the quests of nobody in particular that neither strangerplaces nor
// strangercareers plays. The places, the ten strangers and what is judged are strangerplaces.test.ts's.
//   OMW_MWDATA=<Data Files> [OMW_PLACES_OUT=<file>] [OMW_CAREERS=<part of a place's name>] ../ci/capped.sh 4 -- node --import tsx --test test/strangershrines.test.ts
const THREADS = 'balancedarmor transfiguring martialcraft fluidevasion transcendent stolidarmor safekeeping nimblearmor glibspeech deepbiting sureflight swiftblade fleetness hornyfist '
  + 'impaling stalking sublime leaping smiting denial golden silver unseen hewing green red';
const threads = THREADS.split(' ').map((s) => `mt_s_${s}`);
const SHRINES: [string, string][] = [
  ['Shrine of Azura', 'da_azura'], ['Shrine of Sheogorath', 'da_sheogorath'], ['Shrine of Molag Bal', 'da_molagbal'], ['Shrine of Mehrunes Dagon', 'da_mehrunes'],
  ['Shrine of Mephala', 'da_mephala'], ['Shrine of Boethiah', 'da_boethiah'], ['Shrine of Malacath', 'da_malacath'],
  ['Hircine\'s hunt', 'bm_wildhunt'], ['The cure for vampires', 'ms_vampirecure'], ['The cure for werewolves', 'bm_lycanthropycure'], ['Tel Fyr: the cure for corprus', 'a2_3_corpruscure a2_3_corprussafe a2_3_corpruskiller a2_3_corprus_vistha'],
  ['Threads of the Webspinner, one', threads.slice(0, 10).join(' ')], ['Threads of the Webspinner, two', threads.slice(10, 20).join(' ')], ['Threads of the Webspinner, three', threads.slice(20).join(' ')],
  ['The museum and the propylon indices', 'ms_museum ms_propylon'], ['Umbra, the Dart and the white guar', 'ms_umbra ms_blackdart ms_blackdart_b ms_whiteguar'],
  ['Vampires to serve', 'va_vampmarara va_vampcurse va_vamprich va_vampdust va_rimintil va_shashev'],
  ['Things lost and wanted', 'ms_gold_kanet_flower ms_trerayna_bounty ms_vassirdidanat ms_hentuspants ms_hatandskirt ms_nord_burial ms_arenimtomb ms_ragruzgob ms_apologies'],
  ['Things and people', 'ms_piernette ms_nuccius ms_armor_crafter ms_thief ms_holyelf ms_jobhunt ms_bouncer ms_bouncer_galms ms_adulterer'],
  ['Books and scrolls', 'ms_barbarianbook ms_barbarianbook_b ms_barbarianbookc ms_scrollsales ms_estatesale ms_cluttercollector'],
  ['Mournhold: robots and warlords', 'ms_battlebots1 ms_battlebots2 ms_warlords ms_warlords_a tr_missinghand_01 tr_missinghand_02'],
  ['Mournhold: the Clockwork City', 'tr_dbattack tr_dbhunt tr_sothasil tr_mhattack'],
  ['Wayside: Ashlanders, companions, victims', 'mv_innocentashlanders mv_outcastashlanders mv_missingcompanion mv_monsterdisease mv_cultistvictim mv_victimromance mv_tradermissed mv_banditvictim mv_skoomacorpse mv_lostring'],
  ['Wayside: slaves, healers, pilgrims', 'mv_runawayslave mv_fakeslave mv_abusedhealer mv_bountyhunter mv_poorpilgrim mv_richpilgrim mv_angrytrader mv_richtrader mv_traderlate mv_bugrol'],
  ['Ebonheart and Vivec: errands', 'eb_unrequited eb_invisible eb_shipment eb_tradespy eb_clients eb_deadmen eb_express eb_actor eb_false eb_bone eb_deed eb_pest'],
  ['The Sleepers', 'a1_sleepers_drarayne a1_sleepers_llandras a1_sleepers_vireveri a1_sleepers_rararyn a1_sleepers_dravasa a1_sleepers_eralane a1_sleepers_neldris a1_sleepers_daynasa a1_sleepers_dralas a1_sleepers_vivyne'],
  ['The Incarnate', 'a2_2_6thhouse a2_4_milogone a2_6_incarnate b8_meetvivec cx_backpath c2_sunder c3_destroydagoth'],
  ['The Skaal: stones, trials, hunts', 'bm_stones bm_bearhunt1 bm_bearhunt2 bm_trial bm_ceremony1 bm_ceremony2 bm_wolfgiver bm_skaalattack'],
  ['Solstheim: elements', 'bm_beasts bm_water bm_earth bm_trees bm_wind bm_sun'],
  ['Solstheim: Thirsk and the wrecks', 'bm_meadhall bm_airship bm_sadseer bm_ingmar bm_tymvaul bm_falmer bm_draugr bm_furarmor bm_cursedcaptain'],
  ['Solstheim: giants, brides and rumours', 'bm_womanscorned bm_retribution bm_brodirgrove bm_frostgiant1 bm_frostgiant2 bm_rumors'],
  ['Romance and hospitality', 'romance_ahnassi hospitality_papers fast_eddie'],
];
const only = (process.env.OMW_CAREERS ?? '').toLowerCase();
(globalThis as { strangerPlaces?: [string, string][] }).strangerPlaces = SHRINES.filter(([place]) => place.toLowerCase().includes(only));
// Not faults: the server hands Heart-Fang's key to who killed him and the plan picks it up once more (the original's body has one, and it is
// no use twice); one of the High Fane's four Ordinators, a guard everybody shares, was just killed by a stranger (finding 497); Tharsten's line
// sends Korst to Lake Fjalding, and the server did so for who lost their line in that talk, while the test looks for him at home.
// The plaza guards of TR_MHAttack come back by themselves, in the original too, and are everybody's until then (OT3-3436); anybody else in Mournhold
// has the same line. The contract Dandras Vules carried is paid to who killed him, later than the picture this test compares with.
(globalThis as { strangerFine?: RegExp }).strangerFine = /item key_hircine2: 1 \/ 2$|^the one on no quest: item bk_dbcontract: - \/ 1$|^tr_mhattack 10[05], .*guard_(helseth|highord)_attack lies dead|^b8_meetvivec 20, .*ordinator_high fane lies dead|^bm_draugr .*korst wind-eye does not talk: absent_in_phase/;
await import('./strangerplaces.test');
export {};

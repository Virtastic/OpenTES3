// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-541 / OT3-543: THE WORLD'S NEW GAME. Vanilla sets a new game's base state with scripts that
// run once, before anyone plays, and are the same for every character:
//
//   startup            Morrowind. Started only by Main at CharGenState 1. Disables ~100 quest refs
//                      (the Sarethi Manor assassins, Dagoth Gares, the Ald-ruhn centurions ...).
//   marktrstartscript  Tribunal start script (SSCR). Disables "Shrine Cleanse" (Old Mournhold).
//   bmstartupscript    Bloodmoon start script (SSCR). Disables ~35 Solstheim quest refs at journal
//                      0: the Caenlorn wolves, the Gandrung smugglers, the Hircine aspects ...
//
// Each is gated on nothing a character has at a new game (BMStartUpScript's GetJournalIndex
// checks are all "< stage": true at journal 0; they only exist because vanilla re-runs start
// scripts on every load), so in v2 they are the WORLD's: run once by the sim peer for nobody,
// and their writes land in the shared doc as defaults. The peer never ran Startup (it boots
// with --skip-menu: CharGenState -1), and it does run the SSCR ones at every boot
// (GlobalScripts::addStartup), but an unattributed peer write by a client-class script
// (BMStartUpScript reads the journal) was dropped ([sharing] peerUnattributedPhase), while a
// human's own run became that character's fact: the base world kept every one of those refs
// enabled. The other start scripts (TribunalMain, TribFabAttackCheck, and what these start:
// VampireCheck, CharGen, dbAttackScript, wereCheckScript, bloodmoonScript, dbFixScript) read
// the player and stay per character.

/** Lower-case ids, in the order the world runs them. */
export const WORLD_SETUP_SCRIPTS: readonly string[] = ['startup', 'marktrstartscript', 'bmstartupscript'];
const SET = new Set(WORLD_SETUP_SCRIPTS);

/** An ObjectEnabled (etc.) the engine made while running one of the world's new-game scripts. */
export const isWorldSetupScript = (script: unknown): boolean => typeof script === 'string' && SET.has(script.toLowerCase());

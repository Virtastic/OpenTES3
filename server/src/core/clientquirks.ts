// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1091: THE LEVEL OF A CLIENT'S LOG LINE, and the content quirks every client reports on
// every boot. /clientlog infers the level from the text (a caller could otherwise mark everything
// 'error'); a few warnings are the game data's own, the same on a desktop OpenMW, and arrive from
// every session: live 2026-12-01, 45 script warnings and 468 bone warnings in under an hour, at
// warn, burying the client warnings that mean something. Those are logged at debug.
//
// Each was checked against what vanilla does:
//   * Morrowind.esm fallingScript ("agronian guy", who falls from the sky) ends with a stray
//     `endif` (line 46) after its last block closed. The Construction Set compiled it as shipped
//     (the bytecode is in the .esm), and OpenMW's compiler skips it: every block above is
//     complete, so the script runs as it does in Morrowind.
//   * Morrowind.esm lookoutScript (Fargoth's night walk, MS_Lookout) line 41 tests
//     `GetJournalIndex "MS_Lookout" = 20`. OpenMW compiles `=` as `==`, the comparison the
//     script means (state 1 waits for journal 20, set by the dialogue that starts the walk), so
//     the walk starts as in Morrowind.
//   * the Example Suite demo (`?nomw`, single player): its first-person skeleton
//     (meshes/xbase_anim.1st.nif) lacks bones its first-person animation (xbase_anim.1st.kf) names
//     (Bip01 Spine, the thighs, the fingers, a misspelt "Bio01 Hand L"): addAnimSource skips each.
//     All 468 such lines on 2026-12-01 came from three demo sessions; no retail session said one
//     (Morrowind.bsa's xbase_anim.1st.kf names no "Bio01").
//   * Bloodmoon.esm OutsideBanner (every waving banner outside, Bloodmoon's rewrite of
//     Morrowind.esm's) ends with a stray `endif` (line 38) after its last block closed, the same
//     quirk as fallingScript's: Bloodmoon added the snow branch and one endif too many. OpenMW
//     skips it and the banner animates as in Morrowind (live 2026-12-01 11:29, each Bloodmoon boot
//     that loads a cell with a banner; OT3-1063 pass 11).
//   * the Example Suite demo (`?nomw`) has no weather meshes (ashcloud, blightcloud, snow,
//     blizzard): the engine loads its weather list at start and puts marker_error in their place,
//     as a desktop OpenMW does with the template game; its regions never roll those weathers.
//   * the Example Suite demo (`?nomw`) has no intro video: openmw.cfg's Morrowind fallbacks (shared
//     by every boot) name Movies_New_Game = new_game.webm, so the demo's New Game asks for it, the
//     engine says "Failed to open video" and the game starts without it (live 2026-12-01 12:51 and
//     13:02 UTC on release 4, two demo sessions; no retail session said it in 30 h: the hosted
//     Data Files carry the video). Only that one file: any other missing video keeps its level.
//   * OT3-1497: iOS Chrome injects its own script into every page (__gCrWeb); a page error that
//     names it is that browser's, not the game's (live 2026-12-03 05:50, "window error:
//     ReferenceError: Can't find variable: __gCrWeb").
// A warning about anything else -- another script, another line of these, another mesh -- keeps
// its level.
//
// OT3-1063 finding 029: THE ENGINE'S OWN LEVEL COUNTS. A line the engine tagged E ("[hh:mm:ss.mmm
// E] ...") is an error and one it tagged W a warning, whatever its words: "Failed parsing technique
// 'edgeaa' Line 1 Col 0. unexpected token </>" (finding 026) has no "error" in it, so every live
// client's broken anti-aliasing was logged at info and no warn/error scan saw it for a release.

const QUIRKS: readonly RegExp[] = [
  /Warning: fallingScript(?:\[local variables\])? line 46, column \d+ \(endif\): endif without matching if\/elseif/,
  /Warning: lookoutScript(?:\[local variables\])? line 41, column \d+ \(=\): invalid operator =, treating it as ==/,
  /Warning: addAnimSource: can't find bone '[^']+' in meshes\/xbase_anim\.1st\.nif \(referenced by meshes\/xbase_anim\.1st\.kf\)/,
  /Warning: OutsideBanner(?:\[local variables\])? line 38, column \d+ \(endif\): endif without matching if\/elseif/,
  /Failed to load 'meshes\/(?:ashcloud|blightcloud|snow|blizzard)\.nif': Resource 'meshes\/(?:ashcloud|blightcloud|snow|blizzard)\.nif' not found, using marker_error instead/,
  /Failed to open video: Resource 'video\/new_game\.webm' not found$/,
  /^window error: ReferenceError: Can't find variable: __gCrWeb$/,
];

const HANDLED_NET = /^unhandled rejection: (?:network error|Failed to fetch|Load failed|NetworkError[^\n]*|Network Error: \S*openmw(?:-demo)?\.data)$/i;

// The level the engine's own log prefix gives a line ("[14:05:26.723 E] ..."), if it has one.
const ENGINE_LEVEL = /^\[\d{2}:\d{2}:\d{2}\.\d{3} ([EW])\]/;

/** A known, harmless content quirk (see above). */
export function knownClientQuirk(text: string): boolean {
  return QUIRKS.some((re) => re.test(text));
}

/** The level a /clientlog line is logged at: inferred from the text, a known quirk at debug. */
export function clientLogLevel(text: string): 'error' | 'warn' | 'info' | 'debug' {
  if (knownClientQuirk(text)) return 'debug';
  // OT3-1497: a boot download cut off by the network; the page reloads once on its own, then says so.
  if (HANDLED_NET.test(text)) return 'warn';
  const tag = ENGINE_LEVEL.exec(text)?.[1];
  if (tag === 'E') return 'error';
  if (tag === 'W') return 'warn';
  return /\berror\b|\bABORT\b|\bfatal\b/i.test(text) ? 'error'
    : /\bwarn/i.test(text) ? 'warn' : 'info';
}

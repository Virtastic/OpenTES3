// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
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
// A warning about anything else -- another script, another line of these, another mesh -- keeps
// its level.

const QUIRKS: readonly RegExp[] = [
  /Warning: fallingScript(?:\[local variables\])? line 46, column \d+ \(endif\): endif without matching if\/elseif/,
  /Warning: lookoutScript(?:\[local variables\])? line 41, column \d+ \(=\): invalid operator =, treating it as ==/,
  /Warning: addAnimSource: can't find bone '[^']+' in meshes\/xbase_anim\.1st\.nif \(referenced by meshes\/xbase_anim\.1st\.kf\)/,
];

/** A known, harmless content quirk (see above). */
export function knownClientQuirk(text: string): boolean {
  return QUIRKS.some((re) => re.test(text));
}

/** The level a /clientlog line is logged at: inferred from the text, a known quirk at debug. */
export function clientLogLevel(text: string): 'error' | 'warn' | 'info' | 'debug' {
  if (knownClientQuirk(text)) return 'debug';
  return /\berror\b|\bABORT\b|\bfatal\b/i.test(text) ? 'error'
    : /\bwarn/i.test(text) ? 'warn' : 'info';
}

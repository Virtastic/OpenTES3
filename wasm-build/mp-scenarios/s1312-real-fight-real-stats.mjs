// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1312: s171's REAL FIGHT WITH THE CHARACTER'S REAL STATS (OT3-1078). Live, 2026-12-01: two
// fresh characters swung at Vodunius Nuccius and the Imperial Guards in Seyda Neen and 125 of 127
// connecting avatar blows missed (`[mp] avatar blow: strength=0 success=0`: prepareHit's failed
// evaluateHit). Every fight scenario seams Long Blade to 100 (s171 itself: setskill:longblade:100),
// so none ever rolled at a new character's numbers, and on live the roll line was debug-only.
//
// This runs s171 unchanged except for that seam (S171_REAL_STATS=1): the sword is equipped, the
// skill, Agility and Luck stay the chargen values. It proves:
//   1. the peer's hit roll ('[mp] avatar hit roll: chance=.. skill="LongBlade"=..') reaches the
//      server log (sampled at info, triage.ts, as it now does on live), and
//   2. every roll was made at THIS character's own Long Blade (skillof: on the client): the
//      avatar is the character, not a default body.
// The chance it logs is compared by hand with vanilla: (skill + Agility/5 + Luck/10) x fatigue
// term - the victim's evasion. A miss is vanilla dice and is NOT a failure here; s171's other
// verdicts (the creature tracks, attacks visibly, bars arrive within 250 ms, no rejected claim, no
// real swing on the relay) still hold.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import run171 from './s171-real-fight.mjs';

export const managedPeer = true;
export const timeoutMs = 900_000;

export default async function run(ctx) {
  const was = process.env.S171_REAL_STATS;
  process.env.S171_REAL_STATS = '1';
  try {
    await run171(ctx);
  } finally {
    if (was === undefined) delete process.env.S171_REAL_STATS;
    else process.env.S171_REAL_STATS = was;
  }
}

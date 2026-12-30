// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2678: CORPRUS DOES NOT WORSEN WHILE NOBODY PLAYS. The engine worsens it once in 24 hours of the character's clock, and
// part of each worsening stays for good, also after the cure (finding 1782). The world's clock runs on for whoever is signed out, thirty
// days in a real one, so a week away was two hundred worsenings in the first seconds after the login. In a save the clock stands, and even
// days in prison do not count (ActiveSpells::skipWorsenings).

const DAY = 24;

/** When the next worsening is due for a character who comes back at `now`: as far ahead as it was when they left at `seen`. All three on
 *  the character's own clock, the engine's time stamp (DaysPassed * 24 + GameHour), so what they rest counts and no absence counts twice,
 *  whatever [rules] offlineDays says. `seen` undefined: a record from before this finding; one that is overdue comes a day from now. */
export function corprusDue(next: number, now: number, seen: number | undefined): number {
  if (seen === undefined) return next < now ? now + DAY : next;
  // Never put further off than a day from now: it cannot have been further.
  return Math.min(next + Math.max(0, now - seen), Math.max(next, now + DAY));
}

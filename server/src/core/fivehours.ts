// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2652: FIVE HOURS TO BRING A REPORT, AND THEY RAN ON WHILE THE PLAYER WAS SIGNED OUT. ColonyReportTimer (Raven
// Rock, "Race Against the Clock", CO_9) keeps the hour at which Falco gave the report and asks at every frame how far the clock is
// from it: more than five, and CO_9 is 100, for which Falco dismisses them from the Company. A save keeps the clock, the world's runs
// on, so whoever signed out with the report in hand came back at another hour of the day and had failed, or had hours to spare.
// At the login the start is put so that as much has passed as when the script last looked, and so is that look: the two only mean
// something together, and the record keeps both (quests.ts), or the next login would count the hours away after all. Its ten minutes
// of play are its own.

export const FIVE_HOURS = 'colonyreporttimer';

/** The script's locals for a page that begins at `hour` on the character's own clock. */
export function asTheyLeftIt(vars: Readonly<Record<string, number>>, hour: number): Record<string, number> {
  const start = vars['starthour'], last = vars['currenthour'] ?? 0;
  if (vars['initialized'] !== 1 || start === undefined) return { ...vars }; // not begun, or over
  const ofItsDay = (h: number): number => (h < 10 ? h + 24 : h); // as the script counts: its day begins at ten
  const now = ofItsDay(hour);
  if (last < 10) return { ...vars, starthour: now }; // it has not looked yet: nothing has passed
  return { ...vars, starthour: now - (last - start), currenthour: now };
}

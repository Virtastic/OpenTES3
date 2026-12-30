// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2501: DYING AS A WEREWOLF ENDS THE NIGHT. In the original whoever dies loads a save. Here they came back at
// a temple door in town, still a wolf until six in the morning, and everybody there attacked them, again and again. With
// [rules] wolfDeathEndsNight their own clock goes on to that morning, and the game's own script turns them back.
//
// Only forward, never beyond the next morning, at most nine hours: the same morning they would have come to by waiting. The wolf
// that the Ring of Hircine makes ends by the ring's own hour, not by the morning. Not when
// one of the two quests that count hours or days against the player would run out by it. The world's clock is not touched.

import type { PlayerDoc } from '../persist/playerstore';
import { charGlobal, HIRCINE_RING, isLycanthrope } from './playerstate';
import { calendarAfter } from './worldtime';

const NIGHTFALL = 21, MORNING = 6; // WereChangeScript
/** Hours of their own clock to get out of town before nightfall (four real minutes at time scale 30). */
const BEFORE_NIGHT = 2;
/** Well past six, so that the script's comparison and the page's rounding agree. */
const PAST = 0.25;
type Clock = { gameHour: number; day: number; month: number; year: number };

/** The hours from this character's own time (`ahead` of the world's `t`, or behind it) to the morning that ends their night as a
 *  werewolf; undefined: they are none, it is not that night, or something would run out. */
export function hoursToMorning(doc: PlayerDoc | undefined, t: Clock, ahead: number): number | undefined {
  // The curse only. Under the Ring of Hircine (PCWerewolf -2, or no lycanthrope at all) the ring's own hour ends the form
  // (hoursToRingsEnd), and a clock put past it would leave them a wolf until the next one.
  const curse = charGlobal(doc, 'pcwerewolf');
  if (doc?.appearance?.isWerewolf !== true || ringWorks(doc) || !(curse === 1 || (curse === undefined && isLycanthrope(doc)))) return undefined;
  const h = (((t.gameHour + ahead) % 24) + 24) % 24;
  if (h >= MORNING && h < NIGHTFALL) return undefined;
  const hours = (h < MORNING ? MORNING : MORNING + 24) - h + PAST;
  return runsOut(doc, t, ahead, hours) ? undefined : hours;
}

/** The locals of the ring's script while the ring is on its way through its six hours or a change (1: they have only said yes). */
function ringWorks(doc: PlayerDoc): Record<string, number> | undefined {
  const v = (doc.inventory ?? []).some((i) => String(i.id).toLowerCase() === HIRCINE_RING) ? doc.itemVars?.[HIRCINE_RING] : undefined;
  return v && (v['usering'] ?? 0) > 1 ? v : undefined;
}

/** THE RING OF HIRCINE ENDS BY ITS OWN HOUR (the maintainer, 24 December): the hours to it, for whoever died as the wolf it made.
 *  HircineRingScript has set `hourcheck` to six hours after the change (`changetime` 1: past midnight) and turns them back once
 *  their GameHour is beyond it, the same day; or, past midnight, before six. Put there, the script does the rest, and the ring can
 *  be used again as after any other time. undefined: no such wolf, the script is at it already, or something would run out. */
export function hoursToRingsEnd(doc: PlayerDoc | undefined, t: Clock, ahead: number): number | undefined {
  const ring = doc?.appearance?.isWerewolf === true ? ringWorks(doc) : undefined;
  if (!doc || !ring || ring['usering'] !== 5 || charGlobal(doc, 'pcwerewolf') === 1) return undefined;
  const over = ring['hourcheck'] ?? -1, before = ring['changetime'] === 1 ? MORNING : 24; // it looks between these two hours
  if (over < 0 || before - over < 0.1) return undefined; // (six in the evening sharp: the script itself never finds the hour)
  const h = (((t.gameHour + ahead) % 24) + 24) % 24;
  if (h > over && h < before) return undefined;
  const to = over + Math.min(PAST, (before - over) / 2);
  // A lycanthrope whose ring ends in the night, or shortly before it, is the curse's wolf from nightfall on: moved there, they would turn
  // back and soon into the wolf again before the whole town, and that is seen. Their time as the wolf is left alone, as every other.
  if (isLycanthrope(doc) && (to >= NIGHTFALL - BEFORE_NIGHT || to < MORNING)) return undefined;
  const hours = (((to - h) % 24) + 24) % 24;
  return runsOut(doc, t, ahead, hours) ? undefined : hours;
}

/** "Race Against the Clock" (five hours to bring a report), and Calvus Horatius' thirty days (over in another month, on a later day). */
function runsOut(doc: PlayerDoc, t: Clock, ahead: number, hours: number): boolean {
  if (doc.scripts?.some((s) => s.toLowerCase() === 'colonyreporttimer')) return true;
  const day = charGlobal(doc, 'contractcalvusday'), month = charGlobal(doc, 'contractcalvusmonth');
  if (day === undefined || month === undefined || !doc.scripts?.some((s) => s.toLowerCase() === 'contract_calvus')) return false;
  const over = (at: number): boolean => { const d = calendarAfter(t, at); return d.month - 1 !== month && d.day > day; }; // (the game counts months from 0)
  return !over(ahead) && over(ahead + hours);
}

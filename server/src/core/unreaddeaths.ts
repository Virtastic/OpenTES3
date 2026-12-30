// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1063 finding 2595, second part: WHO WAS LEFT WITHOUT THE STEP BEFORE THE MEND. A death that fell while the player's line was silent was struck
// off as read (deathscene.ts), and the stage its own script writes never came. The row on the character stands there, `done`. Most scripts have a
// reason of their own to write nothing (a writ asks for its order first), and there the record proves nothing. Some write their stage at every
// death, whatever else is true (story-kills.json `sure`, tools/scan-quests.mjs sureDeaths): Dagoth Gares, Almalexia, Golena Sadri, Gaenor and a few more.
// For those a death without the stage can only be one the page never read.
//
// Such a row is opened again, once (`again`), and nothing else is touched: the death is played to them when they are back in that place, and the
// script itself writes the stage, as for a page that was closed in time. The server writes no stage and takes nothing away.
// Left alone: whoever had a stage of that death, had their journal set by staff, is past the stage or not on the quest, whose victim stands, or whose
// quest goes on without the step (GOES_ON).
//
// [persist] unreadDeaths: "report" (the default: one log line, players.unread_deaths, with their number, and nothing written), "apply" or "off".
import type { PlayerDoc } from '../persist/playerstore';
import { layer } from '../phase/layers';
import type { DeathStages } from './deathscene';
import { ci, type StuckRepair, type StuckRepairMode } from './stuckrepair';

/** Victim|quest -> from this stage on the row stays shut, since the step would only take something: Baro Egnatius' errand still pays from 60 on and is
 *  over with 200 (see BY_HAND); Yngling's word is given at 50; and who killed Gaenor at the Temple meets him again. */
const GOES_ON: Readonly<Record<string, number>> = { 'baro egnatius|co_5': 60, 'yngling half-troll|b6_ynglinghort': 50, 'gaenor|ms_natural': 0 };

/** ...and here somebody has to look: with the captain dead, Falco and Carnius give the next errand only from 210 on, which 200 alone leads to. Playing
 *  the death would cost the reward (60, 65) or cannot be relied on (from 70 on his script hides him). Staff can set 210 once they have been paid. */
const BY_HAND: ReadonlySet<string> = new Set(['baro egnatius|co_5']);

export interface UnreadDeathTables {
  /** The stages the script of this record writes at every death, but for those that only end a quest badly. */
  sure(rec: string): readonly (readonly [string, number])[];
  stagesOf(rec: string): DeathStages | undefined;
  finished(quest: string, index: number): boolean;
}

/** Opens those rows of `doc` again and says which ([] = nothing to do). */
export function unreadDeaths(t: UnreadDeathTables, doc: PlayerDoc): StuckRepair[] {
  return search(t, doc).filter((x) => !x.hand).map(({ s, lost }) => {
    delete s.done;
    s.again = true;
    // As at the death: a stage they have now is none that this death wrote (DeathScenes.reached).
    s.had = Object.fromEntries([...t.stagesOf(s.rec)?.quests.keys() ?? []].flatMap((q) => { const now = ci(doc.journal, q); return now === undefined ? [] : [[q, now]]; }));
    return { finding: 2595, what: `${s.rec}: ${lost[0]} ${lost[1]}` };
  });
}

/** Those nothing is done for and staff should look at: victim, quest and where they stand. */
export function unreadByHand(t: UnreadDeathTables, doc: PlayerDoc): string[] {
  return search(t, doc).filter((x) => x.hand).map(({ s, lost }) => `${s.rec}: ${lost[0]} ${ci(doc.journal, lost[0])}`);
}

type Row = NonNullable<PlayerDoc['deathScenes']>[number];
function search(t: UnreadDeathTables, doc: PlayerDoc): { s: Row; lost: readonly [string, number]; hand: boolean }[] {
  const out: { s: Row; lost: readonly [string, number]; hand: boolean }[] = [], log = doc.journalLog;
  if (log === undefined || doc.journalEpoch !== undefined) return out; // no log to ask, or a journal that was set from outside the game
  for (const s of doc.deathScenes ?? []) {
    if (s.done !== true || s.again === true || s.to || s.fx || s.ref.startsWith('spawn:')) continue;
    if (!layer(doc.facts?.[s.cell]?.[s.ref], 'dead') || !((ci(doc.kills, s.rec) ?? 0) > 0)) continue;
    const sure = t.sure(s.rec), had = ([q, i]: readonly [string, number]): boolean => ci(doc.journal, q) === i || log.some((e) => e.i === i && e.q.toLowerCase() === q);
    if (sure.some(had)) continue;
    for (const lost of sure) {
      const [q, i] = lost, now = ci(doc.journal, q), k = `${s.rec.toLowerCase()}|${q}`;
      if (now === undefined || now <= 0 || now >= i) continue;
      const hand = now >= (GOES_ON[k] ?? Infinity);
      if (hand ? !BY_HAND.has(k) : t.finished(q, now)) continue;
      out.push({ s, lost, hand });
      break;
    }
  }
  return out;
}

/** The login step: judged on a copy; written only with "apply", and the line in the log names no player. */
export function unreadDeathsAtLogin(mode: StuckRepairMode, t: UnreadDeathTables, charId: string, doc: PlayerDoc, write: (fn: (d: PlayerDoc) => void) => void,
  logFn: (event: string, fields: Record<string, unknown>) => void): StuckRepair[] {
  if (mode === 'off') return [];
  let repairs: StuckRepair[], hand: string[];
  try { const copy = structuredClone(doc); hand = unreadByHand(t, copy); repairs = unreadDeaths(t, copy); } catch (err) {
    logFn('players.unread_deaths_failed', { charId, error: (err as Error).message }); // never at the cost of the login
    return [];
  }
  if (hand.length > 0) logFn('players.unread_deaths_by_hand', { charId, n: hand.length, at: hand });
  if (repairs.length === 0) return repairs;
  if (mode === 'apply') write((d) => { unreadDeaths(t, d); });
  logFn('players.unread_deaths', { charId, applied: mode === 'apply', n: repairs.length, repairs: repairs.slice(0, 32) });
  return repairs;
}

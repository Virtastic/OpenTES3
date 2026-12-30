// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1063 finding 2547, second part: WHAT THE RECORD CANNOT TELL IS ASKED AGAIN. The login repair (stuckrepair.ts) writes a lost number where the
// record proves it. Two stories stand still where that is not enough, and going on means going a step back:
//   CO_Estate 40       which of three sites was chosen is lost for good. The quest goes back to 20, and Aldam Berendus follows and asks once more.
//   MS_MatchMaker 118  the evening went by without the suitor's number, and his script has ended. Whose evening it was stands in the journal's
//                      log: his number is written and the outcome is drawn again.
// Only for these, and only with proof: whoever cannot be told from healthy play is left alone. [persist] stuckJournal: "report" (the default: one
// log line, players.stuck_journal, nothing written), "apply" or "off". tools/stuck-journal.ts lists the same for a copy of the database.
// A record that was set back is an ordinary one of an earlier step: a second login finds nothing, and an older build plays it on.
import { newJournalEpoch, type PlayerDoc } from '../persist/playerstore';
import { putDocGlobal } from './quests';
import { ci, type StuckRepair, type StuckRepairMode } from './stuckrepair';

/** Stage of MS_MatchMaker that begins the evening -> the suitor's number and script (one name for both), and who he is. */
export const EVENINGS = [[90, 'matchmakefons', 'fons beren'], [100, 'matchmakesunel', 'sunel hlas'], [110, 'matchmakegoval', 'goval ralen']] as const;

/** Sets `doc` back where it must be, and says what it did ([] = nothing to do). */
export function journalBack(doc: PlayerDoc): StuckRepair[] {
  const out: StuckRepair[] = [], global = (g: string): number => ci(doc.globals, g) ?? 0;
  const runs = (script: string): boolean => doc.scripts?.some((s) => s.toLowerCase() === script) === true;

  // The timer has let its two days go by and waits for the site (`done` 1). By then the page has long told us everything it had: not a line that was just said.
  const site = Object.values(doc.memberVars ?? {}).some((refs) => Object.values(refs).some((v) => [1, 2, 3].includes(ci(v, 'factorestate') ?? 0)));
  if (ci(doc.journal, 'co_estate') === 40 && global('colonystate') < 31 && !site && ci(ci(doc.scriptVars, 'colonyestatetimer'), 'done') === 1) {
    for (const q of Object.keys(doc.journal!)) if (q.toLowerCase() === 'co_estate') doc.journal![q] = 20;
    doc.journalEpoch = newJournalEpoch(); // or a page that is still open keeps its 40 and sends it again
    doc.scripts = (doc.scripts ?? []).filter((s) => s.toLowerCase() !== 'colonyestatetimer'); // his answer starts it anew
    for (const s of Object.keys(doc.scriptVars!)) if (s.toLowerCase() === 'colonyestatetimer') delete doc.scriptVars![s];
    out.push({ finding: 2547, what: 'co_estate 40 -> 20: the site is asked for again' });
  }

  if (ci(doc.journal, 'ms_matchmaker') === 118) {
    const heard = EVENINGS.filter(([at]) => doc.journalLog?.some((e) => e.i === at && e.q.toLowerCase() === 'ms_matchmaker'));
    const evening = heard.length === 1 ? heard[0] : undefined, name = evening?.[1], who = evening?.[2];
    const had = name === undefined ? 0 : global(name);
    // His line writes 4 (5, 6 by the answer), the script makes 7 or more of it in the frame the evening ends: 3 is the loss, and 4 to 6 with the
    // script gone before it had drawn is the same loss a moment later.
    if (name !== undefined && who !== undefined && (had === 3 || (had >= 4 && had <= 6 && global('matchmakeswitch') === 3 && !runs(name)))
      && (ci(doc.kills, who) ?? 0) === 0 && (ci(doc.kills, 'marena gilnith') ?? 0) === 0) {
      const globals = (doc.globals ??= {});
      if (had === 3) putDocGlobal(globals, name, 4);
      putDocGlobal(globals, 'matchmakeswitch', 3);
      if (!runs(name)) (doc.scripts ??= []).push(name);
      out.push({ finding: 2547, what: `ms_matchmaker 118: the evening of ${name} is drawn again` });
    }
  }
  return out;
}

/** The login step: judged on a copy; written only with "apply", and the line in the log names no player. */
export function journalBackAtLogin(mode: StuckRepairMode, charId: string, doc: PlayerDoc, write: (fn: (d: PlayerDoc) => void) => void,
  logFn: (event: string, fields: Record<string, unknown>) => void): StuckRepair[] {
  if (mode === 'off') return [];
  let repairs: StuckRepair[];
  try { repairs = journalBack(structuredClone(doc)); } catch (err) {
    logFn('players.stuck_journal_failed', { charId, error: (err as Error).message }); // never at the cost of the login
    return [];
  }
  if (repairs.length === 0) return repairs;
  if (mode === 'apply') write((d) => { journalBack(d); });
  logFn('players.stuck_journal', { charId, applied: mode === 'apply', repairs });
  return repairs;
}

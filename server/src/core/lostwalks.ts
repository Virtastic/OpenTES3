// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1063 finding 2266 (OT3-3627): SENT OFF ON A DEAD LINE. A script on the player's page orders a walk and sets its number to "sent, waiting". The line
// was dead and the page was loaded anew: the next page has the number (finding 1162), the order is lost, and he stands still for good.
// Three people of the East Empire quests, of all 39 scripts that send somebody (docs/sp-with-friends/2266). One less, and the script orders that leg again.
//
// Proof asked for: the exact stage, a number that only waits, he lives, and no walk and no following of this character on record. After a first
// leg that arrived there is a record: then the login says "arrived" once more and the script goes on by itself.
//
// [persist] lostWalks: "report" (the default: one log line, players.lost_walks, with the old and the new number, and nothing written), "apply" or "off".
import type { PlayerDoc } from '../persist/playerstore';
import { layer } from '../phase/layers';
import { ci, type StuckRepairMode } from './stuckrepair';

/** Who is sent off by the script on them, on their own ground: the local, and the values at which it only waits for the arrival. `ends`: where the player
 *  is led to at such a value: a following kept with another end is of the leg before. */
export const SENT_OFF: readonly { npc: string; quests: readonly string[]; stage: number; local: string; waits: readonly number[]; ends?: Record<number, readonly [number, number]> }[] = [
  { npc: 'uryn maren', quests: ['co_6', 'co_6a'], stage: 40, local: 'urynmove', waits: [1, 3, 5, 7, 10, 12, 14, 16, 18, 20] },
  { npc: 'aldam berendus', quests: ['co_6', 'co_6a'], stage: 40, local: 'aldammove', waits: [2, 4, 6] },
  { npc: 'hroldar the strange_b', quests: ['co_9a'], stage: 20, local: 'hroldarmove', waits: [2, 4], ends: { 2: [-175218.828, 144654.516], 4: [-178127.469, 146951.734] } },
];
export interface LostWalk { npc: string; cellKey: string; refKey: string; local: string; was: number; now: number }
type RefsOf = (id: string) => readonly { cellKey: string; refKey: string; home?: string }[];

/** Puts those numbers of `doc` one step back and says which ([] = nothing to do). */
export function lostWalks(refsOf: RefsOf, doc: PlayerDoc): LostWalk[] {
  const out: LostWalk[] = [];
  for (const w of SENT_OFF) {
    if (!w.quests.some((q) => ci(doc.journal, q) === w.stage) || (ci(doc.kills, w.npc) ?? 0) > 0) continue;
    for (const { cellKey, refKey, home } of refsOf(w.npc)) {
      const vars = home === undefined ? doc.memberVars?.[cellKey]?.[refKey] : undefined, name = vars && Object.keys(vars).find((k) => k.toLowerCase() === w.local);
      const was = name === undefined ? undefined : vars![name]!;
      if (was === undefined || !w.waits.includes(was) || layer(doc.facts?.[cellKey]?.[refKey], 'dead') || doc.walkOrders?.[refKey]) continue;
      const wait = doc.escortWaits?.[refKey], to = w.ends?.[was];
      if (wait && !(to && wait.escortTo && Math.hypot(wait.escortTo.x - to[0], wait.escortTo.y - to[1]) > 64)) continue;
      vars![name!] = was - 1;
      out.push({ npc: w.npc, cellKey, refKey, local: w.local, was, now: was - 1 });
    }
  }
  return out;
}

/** The login step: judged on a copy, written only with "apply"; the line in the log has the old number, and names no player. */
export function lostWalksAtLogin(mode: StuckRepairMode, refsOf: RefsOf, charId: string, doc: PlayerDoc, write: (fn: (d: PlayerDoc) => void) => void,
  logFn: (event: string, fields: Record<string, unknown>) => void): LostWalk[] {
  if (mode === 'off') return [];
  let found: LostWalk[];
  try { found = lostWalks(refsOf, structuredClone(doc)); } catch (err) {
    logFn('players.lost_walks_failed', { charId, error: (err as Error).message }); // never at the cost of the login
    return [];
  }
  if (found.length === 0) return found;
  if (mode === 'apply') write((d) => { lostWalks(refsOf, d); });
  logFn('players.lost_walks', { charId, applied: mode === 'apply', walks: found });
  return found;
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1440): THE CONVERSATION A FINE IS PAID IN, kept on the character. A bounty is lowered only out of a
// conversation or an arrest (quests.ts crime), and both were known to the session alone. With the line dead the player goes on,
// pays the guard, and the page says so on its next session, which knew of neither: refused, the bounty handed back,
// the gold and the stolen goods gone. So a wanted character's record holds its last conversation, over a dropped line, a restart and a crash,
// and it admits one lowered bounty in the first minute of the next session.
import type { PlayerDoc } from '../persist/playerstore';

/** `until`: how long after `at` it still stood when it was noted (none: the window was open). `left`: the last word of that session. */
export interface LawTalk { key: string; at: number; until?: number; left?: true }

/** A page says what it has waiting at once; a slow one within this. */
const REPLAY_MS = 60_000;
/** Nobody noted the end of the session (the server died): the restart and the page's way back. */
const CRASH_MS = 10 * 60_000;

export function noteLawTalk(doc: PlayerDoc, key: string, at: number, until?: number): void {
  doc.lawTalk = { key, at, ...(until !== undefined ? { until } : {}) };
}
/** The session ended, last heard at `heardAt`: a conversation over before that admits nothing. `open`: an arrest's window still
 *  stood (finding 1534), however long ago the arrest was. */
export function lawTalkLeft(doc: PlayerDoc, heardAt: number, now = Date.now(), open = false): void {
  const t = doc.lawTalk;
  if (!t || t.left) return; // cut again before the page had said it
  if (!open && t.until !== undefined && heardAt > t.until) delete doc.lawTalk;
  else doc.lawTalk = { key: t.key, at: now, left: true };
}
/** The one the session before this one was cut in, if this one began just now. */
export function lawTalkBefore(doc: PlayerDoc | undefined, joinedAt: number | undefined, now = Date.now()): LawTalk | undefined {
  const t = doc?.lawTalk;
  if (!t || joinedAt === undefined || now - joinedAt > REPLAY_MS) return undefined;
  if (t.at > joinedAt) return undefined; // this session's own: it knows better
  return now - t.at <= CRASH_MS ? t : undefined;
}

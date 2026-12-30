// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M8 session resume. A browser tab that reloads, a flaky wifi hop or a WebSocket idle
// timeout should not cost a player a full argon2id login and a chargen-check round trip.
// When an IN_WORLD session tears down, its sessionToken is parked here with the state
// needed to put the player back where they were; `SessionResume {token}` inside
// [login] resumeWindowSec skips auth and rejoins in place.
//
// IN-MEMORY, except across a GRACEFUL restart (save/load below): a crash still invalidates
// every session, but an update's rolling restart hands the parked tickets to the next
// process so connected players resume instead of being thrown out. Tokens are single-use —
// a resumed session mints a fresh one — so a stolen token cannot be replayed after the owner
// has used it, and never survives past the window it was minted with.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import type { PlayerPose } from '../proto/movement';
import { SEAT_HOLD_MS } from './worldline';

export interface ResumeTicket {
  accountKey: string;
  accountName: string;
  // Character slots: resume goes back to the SAME character the session was playing —
  // never the default — or a reload mid-adventure would swap the player onto whichever
  // character was last played somewhere else.
  charId?: string;
  cellKey?: string;
  pose?: PlayerPose;
  expiresAt: number;
  /** Finding 1257: until then the player's place in a full world is kept for them (core/worldline.ts). */
  seatUntil?: number;
  /** Finding 1540: a simulator's session, which showed the simulator's password at its login. */
  system?: true;
  /** Finding 1562: their last key or action (0: none). The builds before 2026-12-25 do not write it. */
  activeAt?: number;
  /** Finding 2585: came into the Arena Pit for a quest's fight. Same cell, so the door is not asked again, and after the win it would say no. */
  arenaQuest?: true;
}

const HERE_MS = 60 * 60_000; // finding 1562: a file older than that is not of the evening the server was started again

const SPENT_MS = 7 * 24 * 3600_000, SPENT_MAX = 20_000;
const hash = (token: string) => createHash('sha256').update(token).digest('base64');

export class ResumeStore {
  private tickets = new Map<string, ResumeTicket>();
  // OT3-1063 finding 407: tokens whose character was opened afresh elsewhere (revokeChar), until
  // the end of the window they were parked for. A tab that was superseded on a dead link never
  // heard SUPERSEDED; when it redials on its token it must be told so, not AUTH_FAILED (which
  // the client answers with a fresh ticket and a login that kicks the newer tab).
  private superseded = new Map<string, number>();

  // Finding 1719: the same for a computer that slept through that window. Which character a token that is no longer
  // good for anything stood for (its hash: nothing here can be used to get in), and when each character was last
  // opened by a login of its own. `turn` counts both, so a second try on the token of a session that was RESUMED since
  // (the answer was lost on the way) is not taken for one that was replaced.
  private spent = new Map<string, { charId: string; turn: number; until: number }>();
  private opened = new Map<string, number>();
  private turn = 0;

  // Finding 1562: who was playing when the last process stopped, and since when it has stopped.
  private were: (ResumeTicket & { stoppedAt: number })[] = [];

  constructor(private readonly windowSec: number) {}

  /** Once: also those whose ticket ran out while the server was away. */
  whoWasHere(): (ResumeTicket & { stoppedAt: number })[] {
    const were = this.were;
    this.were = [];
    return were;
  }

  get enabled(): boolean {
    return this.windowSec > 0;
  }

  size(): number {
    this.sweep();
    return this.tickets.size;
  }

  /** `seatUntil`: how long the place in a full world is kept; without it, for a player who dropped just now. */
  park(token: string, ticket: Omit<ResumeTicket, 'expiresAt'>): void {
    if (!this.enabled || !token) return;
    this.sweep();
    if (ticket.charId !== undefined) {
      if (this.spent.size >= SPENT_MAX) this.spent.delete(this.spent.keys().next().value!);
      this.spent.set(hash(token), { charId: ticket.charId, turn: ++this.turn, until: Date.now() + SPENT_MS });
    }
    this.tickets.set(token, { seatUntil: Date.now() + SEAT_HOLD_MS, ...ticket, expiresAt: Date.now() + this.windowSec * 1000 });
  }

  /** Finding 1258: a claimed ticket whose player has to wait in line goes back as it was. */
  putBack(token: string, ticket: ResumeTicket): void {
    if (ticket.expiresAt > Date.now()) this.tickets.set(token, ticket);
  }

  /** Finding 1257: the characters whose dropped players may still come back to their place, by account. */
  seatsHeld(): Map<string, string> {
    this.sweep();
    const held = new Map<string, string>(), now = Date.now();
    for (const t of this.tickets.values()) if ((t.seatUntil ?? 0) > now) held.set(t.charId ?? t.accountKey, t.accountKey);
    return held;
  }

  // Single use: a successful claim removes the ticket.
  claim(token: string): ResumeTicket | undefined {
    this.sweep();
    const ticket = this.tickets.get(token);
    if (!ticket) return undefined;
    this.tickets.delete(token);
    return ticket;
  }

  // Account deleted / banned: drop any parked ticket so it cannot be used to get back in.
  revokeAccount(accountKey: string): void {
    for (const [token, ticket] of [...this.tickets]) {
      if (ticket.accountKey === accountKey) this.tickets.delete(token);
    }
  }

  // The character authenticated afresh elsewhere: a ticket parked by its old tab would
  // otherwise resume later and supersede the new session (backlog 408). Per character, not
  // account -- #124 allows two characters per account.
  revokeChar(charId: string, login = true): void {
    if (login) this.opened.set(charId, ++this.turn);
    for (const [token, ticket] of [...this.tickets]) {
      if (ticket.charId === charId) {
        this.tickets.delete(token);
        this.superseded.set(token, ticket.expiresAt);
      }
    }
  }

  // Finding 407: was this token's session replaced by a newer login of its character?
  wasSuperseded(token: string): boolean {
    this.sweep();
    return this.superseded.has(token);
  }

  /** Finding 1719: the character this old token stood for, if a login of its own has opened it since. */
  replacedOn(token: string): string | undefined {
    const e = this.spent.get(hash(token));
    return e && e.until > Date.now() && (this.opened.get(e.charId) ?? 0) > e.turn ? e.charId : undefined;
  }

  clear(): void {
    this.spent.clear();
    this.opened.clear();
    this.tickets.clear();
    this.superseded.clear();
  }

  // ACROSS A GRACEFUL RESTART (s175, #149). A rolling restart -- how an update is applied --
  // shut every world, and every connected player came back to "resume token expired or
  // unknown", then a spent login ticket, and either a full page reboot or (a guest) no way
  // back at all. The tickets parked by that shutdown's own disconnects are handed to the
  // next process instead: still single-use, still bound to the character, still inside the
  // window they were minted with. A crash writes nothing, so it still invalidates everything.
  save(path: string): number {
    this.sweep();
    const live = [...this.tickets];
    if (live.length === 0) return 0;
    writeFileSync(path, JSON.stringify(live), { mode: 0o600 });
    return live.length;
  }

  // Read once and delete: a file left behind must not be replayable by a later boot.
  load(path: string): number {
    if (!this.enabled || !existsSync(path)) return 0;
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { raw = null; }
    try { unlinkSync(path); } catch { /* already gone */ }
    if (!Array.isArray(raw)) return 0;
    const now = Date.now();
    let n = 0;
    for (const e of raw) {
      if (!Array.isArray(e) || typeof e[0] !== 'string' || !e[1] || typeof e[1] !== 'object') continue;
      const t = e[1] as ResumeTicket;
      if (typeof t.accountKey !== 'string' || typeof t.expiresAt !== 'number') continue;
      const stoppedAt = t.expiresAt - this.windowSec * 1000;
      if (Math.abs(now - stoppedAt) <= HERE_MS) this.were.push({ ...t, stoppedAt });
      if (t.expiresAt <= now) continue;
      this.tickets.set(e[0], { ...t, seatUntil: now + SEAT_HOLD_MS }); // the restart itself does not eat into the hold
      n++;
    }
    return n;
  }

  private sweep(): void {
    const now = Date.now();
    for (const [token, ticket] of [...this.tickets]) if (ticket.expiresAt <= now) this.tickets.delete(token);
    for (const [token, until] of [...this.superseded]) if (until <= now) this.superseded.delete(token);
  }
}

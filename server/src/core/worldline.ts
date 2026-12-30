// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WHO GETS THE NEXT PLACE IN A FULL WORLD (OT3-1063 findings 1257, 1258). [server] maxPlayers is judged at the
// login, where the player is known, in the same step that takes the place:
//  - a player who dropped keeps their place for SEAT_HOLD_MS (their parked resume ticket says so), so newcomers
//    see it as taken; somebody who replaces their own session takes no new place at all;
//  - after a restart of the server so does whoever was inside when it stopped, for BACK_INSIDE_MS (InsideBefore);
//  - everybody else is let in in the order they came. The client redials every 4 to 8 s (net.lua): one that has
//    not been heard of for HERE_MS does not hold up the others, and finds their turn again for KEEP_MS.
// The order is by account, so a second tab or more dials win nothing.

import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';

export const SEAT_HOLD_MS = 2 * 60_000;
export const HERE_MS = 20_000;
export const KEEP_MS = 10 * 60_000;
export const BACK_INSIDE_MS = 15 * 60_000; // findings 2155, 2780: so long after a start whoever was inside before it is no newcomer

/** Finding 2780: WHO WAS INSIDE WHEN THE SERVER STOPPED HAS THEIR PLACE UNTIL THEIR PAGE IS BACK. An update sends every page away for a
 *  new engine, which takes minutes on a slow line, and the place was kept for two: then they were newcomers at a world that is full, or
 *  that runs slow because everybody comes back (simhold.ts), and waited for as long as that lasted. */
export class InsideBefore {
  private readonly who = new Map<string, { account: string; until: number; back?: true }>(); // by character
  /** Of the stop before the last one: see `save`. The area valve asks here too (finding 2155). */
  private readonly before = new Map<string, number>();
  private banned = new Set<string>();
  private askedAt = 0;

  /** `seatUntil`: the reconnect's. 0, or over before the stop: they had no place any more. None: a crash, or an old build.
   *  `file`: what the server that stopped had left over (`save`), read once. */
  constructor(were: readonly { accountKey: string; charId?: unknown; seatUntil?: number; left?: true }[], now = Date.now(), file?: string) {
    for (const [charId, account, until] of file === undefined ? [] : readRows(file)) if (until > now) {
      const end = Math.min(until, now + BACK_INSIDE_MS);
      this.who.set(charId, { account, until: end }); this.before.set(charId, end);
    }
    const last = Math.max(0, ...were.map((h) => h.seatUntil ?? 0));
    for (const h of were) if (typeof h.charId === 'string' && !h.left && (h.seatUntil ?? Infinity) > last - SEAT_HOLD_MS && h.seatUntil !== 0) this.who.set(h.charId, { account: h.accountKey, until: now + BACK_INSIDE_MS });
  }

  /** Character -> account key of everybody whose place is kept: not back yet, not inside, not banned (asked every ten seconds), their time not over. */
  kept(inside: (charId: string) => boolean, isBanned: (account: string) => boolean, now = Date.now()): Map<string, string> {
    const out = new Map<string, string>(), ask = now - this.askedAt >= 10_000;
    if (ask) { this.askedAt = now; this.banned = new Set([...this.who.values()].map((w) => w.account).filter(isBanned)); }
    for (const [c, w] of this.who) {
      if (now >= w.until) this.who.delete(c);
      else if (!w.back && !inside(c) && !this.banned.has(w.account)) out.set(c, w.account); // finding 3861: back once, then the two minutes of everybody
    }
    return out;
  }

  cameBack(charId: string): void { const w = this.who.get(charId); if (w) w.back = true; }

  /** Signed out on purpose, or removed: a newcomer like any other. */
  leave(charId: string): void { this.who.delete(charId); this.before.delete(charId); }

  /** Whoever was inside two stops ago and has not been back since. */
  fromBefore(charId: string, now = Date.now()): boolean { return now < (this.before.get(charId) ?? 0); }

  /** A second stop within the fifteen minutes (another update on top, or one taken back to a build that has this too): who is not back yet keeps what is left of their time. */
  save(file: string, now = Date.now()): number {
    const rows = [...this.who].filter(([, w]) => !w.back && w.until > now).map(([c, w]) => [c, w.account, w.until]);
    if (rows.length > 0) writeFileSync(file, JSON.stringify(rows), { mode: 0o600 });
    return rows.length;
  }
}

function readRows(file: string): [string, string, number][] {
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch { /* none, or not one */ }
  try { unlinkSync(file); } catch { /* none */ }
  return (Array.isArray(raw) ? raw : []).filter((r): r is [string, string, number] =>
    Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'string' && typeof r[2] === 'number');
}

export class WorldLine {
  private readonly line = new Map<string, number>(); // account key -> last heard of; insertion order is the line

  /** 0 = come in; n = number n in line. `free` = places nobody has and nobody is coming back to. */
  place(accountKey: string, free: number, now = Date.now()): number {
    for (const [k, at] of this.line) if (now - at > KEEP_MS) this.line.delete(k);
    let ahead = 0;
    for (const [k, at] of this.line) {
      if (k === accountKey) break;
      if (now - at <= HERE_MS) ahead++;
    }
    if (ahead < free) return 0;
    this.line.set(accountKey, now); // a key already there keeps its position
    return ahead - Math.max(0, free) + 1;
  }

  /** How many are waiting now. */
  waiting(now = Date.now()): number {
    let n = 0;
    for (const at of this.line.values()) if (now - at <= HERE_MS) n++;
    return n;
  }

  /** In (or gone for good): out of the line. */
  leave(accountKey: string): void { this.line.delete(accountKey); }
}

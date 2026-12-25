// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WHO GETS THE NEXT PLACE IN A FULL WORLD (OT3-1063 findings 1257, 1258). [server] maxPlayers is judged at the
// login, where the player is known, in the same step that takes the place:
//  - a player who dropped keeps their place for SEAT_HOLD_MS (their parked resume ticket says so), so newcomers
//    see it as taken; somebody who replaces their own session takes no new place at all;
//  - everybody else is let in in the order they came. The client redials every 4 to 8 s (net.lua): one that has
//    not been heard of for HERE_MS does not hold up the others, and finds their turn again for KEEP_MS.
// The order is by account, so a second tab or more dials win nothing.

export const SEAT_HOLD_MS = 2 * 60_000;
export const HERE_MS = 20_000;
export const KEEP_MS = 10 * 60_000;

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

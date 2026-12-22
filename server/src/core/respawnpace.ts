// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-641: HOW SOON A SHARED DEATH IS FORGOTTEN DEPENDS ON HOW MANY PLAYERS USE THE CELL.
//
// One player had the whole world's hostiles; vanilla's 72 game hours (fCorpseRespawnDelay, about
// 2.4 real hours at scale 30) was skipped by resting. In one shared world rest no longer moves
// the clock (OT3-420), and thirty characters empty a starter cave for everyone who comes after.
// The rule (DECISIONS-V2 OT3-641): a cell one character uses keeps vanilla's 72 hours; every
// further character that entered it within the window shortens the delay, linearly, down to
// `busyHours` at `busyVisitors`. Only the server's own clock and the cell's traffic decide: the
// same delay for everyone, on the world clock.
//
// Pure: no I/O. WorldState owns the instances and the death rows (worldstate.ts liveDeaths).

import { parseExterior } from './movement';

/** fCorpseRespawnDelay (vanilla, unmodded): the delay in a cell nobody else uses. The sim peer's
 *  engine reads the same GMST for its own levelled-list timer, so this one is not a setting. */
export const CORPSE_RESPAWN_HOURS = 72;

export interface RespawnRules {
  /** The delay (game hours) in a cell at or over `busyVisitors`. 72 = vanilla everywhere (off). */
  busyHours: number;
  /** Distinct characters within the window at which `busyHours` applies. */
  busyVisitors: number;
  /** How far back (game hours) an entry still counts as traffic. */
  windowHours: number;
  /** A due respawn waits while one of its killers is still in the cell, at most this many game
   *  hours past its due time. 0 = no wait. */
  killerHoldHours: number;
}

export const DEFAULT_RESPAWN_RULES: RespawnRules = { busyHours: 12, busyVisitors: 6, windowHours: 24, killerHoldHours: 24 };

/** The delay for a cell `visitors` distinct characters used within the window: 72 h for one (or
 *  none), `busyHours` from `busyVisitors` up, a straight line between. Never under 1 h or over 72 h. */
export function respawnDelayHours(rules: RespawnRules, visitors: number): number {
  const floor = Math.min(Math.max(rules.busyHours, 1), CORPSE_RESPAWN_HOURS);
  if (floor >= CORPSE_RESPAWN_HOURS || !(visitors > 1)) return CORPSE_RESPAWN_HOURS;
  const full = Math.max(2, rules.busyVisitors);
  const t = Math.min(1, (visitors - 1) / (full - 1));
  return CORPSE_RESPAWN_HOURS - (CORPSE_RESPAWN_HOURS - floor) * t;
}

/** The cell and, for an exterior, its eight neighbours (what a player there has loaded). */
export function cellsAround(cellKey: string): string[] {
  const at = parseExterior(cellKey);
  if (!at) return [cellKey];
  const out: string[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.push(`${at.x + dx},${at.y + dy}`);
  return out;
}

/** Who entered which cell, and when (absolute game hours). Memory only: after a restart every
 *  cell counts as quiet (the vanilla delay) until players walk through it again. Bounded: the
 *  least recently entered cell goes past `maxCells`, the oldest entry of a cell past `maxPerCell`. */
export class CellTraffic {
  private readonly cells = new Map<string, Map<string, number>>(); // cellKey -> charId -> atH

  constructor(private readonly maxCells = 4096, private readonly maxPerCell = 64) {}

  note(cellKey: string, charId: string, nowH: number): void {
    let seen = this.cells.get(cellKey);
    if (seen) this.cells.delete(cellKey); // re-inserted below: most recently entered last
    else {
      if (this.cells.size >= this.maxCells) this.cells.delete(this.cells.keys().next().value!);
      seen = new Map();
    }
    this.cells.set(cellKey, seen);
    seen.delete(charId);
    if (seen.size >= this.maxPerCell) seen.delete(seen.keys().next().value!);
    seen.set(charId, nowH);
  }

  /** Distinct characters that entered `cellKey` (an exterior: it or a neighbour) within
   *  `windowH` game hours of `nowH`. Entries older than the window are dropped on the way. */
  visitors(cellKey: string, nowH: number, windowH: number): number {
    const who = new Set<string>();
    for (const k of cellsAround(cellKey)) {
      const seen = this.cells.get(k);
      if (!seen) continue;
      for (const [charId, atH] of seen) {
        if (Math.abs(nowH - atH) <= windowH) who.add(charId);
        else seen.delete(charId);
      }
      if (seen.size === 0) this.cells.delete(k);
    }
    return who.size;
  }

  get size(): number {
    return this.cells.size;
  }
}

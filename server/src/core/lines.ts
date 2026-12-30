// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1063 finding 1919 (OT3-3089): HOW SLOW A PLAYER'S LINE IS, for the simulator, which strikes the player's blow where
// the enemy is while the player struck at its picture, a round trip older (openmw/apps/openmw/mwmp/lagrewind.hpp).
// The time is the server's own (net/ws.ts: the echo of a stamp only the server knows, every 5 s), never the page's word.
// A page can only answer late, and then it has what a slow line has; [rules] forgivenLineMs is the most anybody has, and
// one late answer is worth nothing: the QUICKEST of the last answers counts.

/** A line quicker than this needs nothing (lagrewind.hpp kLineLeast). */
export const LINE_LEAST_MS = 100;
/** The most that can be set (kLineMost: the simulator forgives no more, whatever it is told). */
export const LINE_MOST_MS = 600;
/** Half a minute of answers. Fewer than LINE_NEEDS: not known yet. */
export const LINE_SAMPLES = 6;
export const LINE_NEEDS = 3;

export class LineClock {
  private readonly last: number[] = [];
  note(rttMs: number): void {
    if (!Number.isFinite(rttMs) || rttMs < 0) return;
    this.last.push(rttMs);
    if (this.last.length > LINE_SAMPLES) this.last.shift();
  }
  /** Milliseconds there and back; undefined: not known. */
  get ms(): number | undefined {
    return this.last.length < LINE_NEEDS ? undefined : Math.min(...this.last);
  }
}

/** Seconds of line to forgive, for whoever needs it ({[playerId]: s}). `mostMs` 0 = the switch is off: nobody. */
export function forgivenLines(players: Iterable<{ id: number; system?: boolean; peer: { readonly lineMs?: number } }>, mostMs: number): Record<string, number> {
  const out: Record<string, number> = {};
  const most = Math.min(mostMs, LINE_MOST_MS);
  if (!(most >= LINE_LEAST_MS)) return out;
  for (const p of players) {
    const ms = p.system === true ? undefined : p.peer.lineMs;
    if (ms !== undefined && ms >= LINE_LEAST_MS) out[p.id] = Math.round(Math.min(ms, most)) / 1000;
  }
  return out;
}

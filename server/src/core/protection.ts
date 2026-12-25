// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The clock of "nothing may hurt this player just now": a revive's window (downed.ts, OT3-294) and a
// story movie (storymovie.ts, finding 1306). One set for both, so every rule that asks (combat.ts,
// pvp-pairs.ts, an arrest) asks once.

type Timer = unknown;
export interface ProtectionDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): Timer;
  clearTimer(t: Timer): void;
  /** OT3-904: a window ended with no event of its own: the peers' PvpPairs table must be pushed now. */
  ended?(id: number): void;
}

export class Protection {
  private readonly until = new Map<number, number>();
  private readonly timers = new Map<number, Timer>();
  constructor(private readonly d: ProtectionDeps) {}

  is(id: number): boolean {
    const t = this.until.get(id);
    return t !== undefined && this.d.now() < t;
  }
  ids(): number[] { return [...this.until.keys()].filter((id) => this.is(id)); }

  /** The window starts now. OT3-904: a timer says when it ends, because nothing else does: the peers'
   *  PvpPairs table keeps refusing every blow on this player until it is pushed again, and the 2 s
   *  pass (the only push before) runs just before the end whenever the revive landed just after a
   *  pass (s204 on f8a771dc: the blow 1.1 s past the window refused). */
  protect(id: number, ms: number): void {
    const until = this.d.now() + ms;
    this.until.set(id, until);
    this.arm(id, until);
  }
  private arm(id: number, until: number): void {
    const old = this.timers.get(id);
    if (old !== undefined) this.d.clearTimer(old);
    this.timers.set(id, this.d.setTimer(() => {
      this.timers.delete(id);
      if (this.until.get(id) !== until) return; // replaced or lifted meanwhile
      // A timer may fire a hair before the clock reaches the end: wait out the rest.
      if (this.is(id)) { this.arm(id, until); return; }
      this.until.delete(id);
      this.d.ended?.(id);
    }, Math.max(1, until - this.d.now())));
  }

  /** Lifted early (staff, a respawn, a disconnect, the movie is over). True = a window was running. */
  lift(id: number, tell: boolean): boolean {
    const had = this.is(id);
    this.until.delete(id);
    const t = this.timers.get(id);
    if (t !== undefined) { this.d.clearTimer(t); this.timers.delete(id); }
    if (had && tell) this.d.ended?.(id);
    return had;
  }
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2031: ONE CELL STATE FOR A ROW OF SWITCHES. A stronghold's building site is a cell where
// every stone has a script that shows or hides it from its player's journal. Each stone is a fact of that
// character, each fact moves their phase key, and with every key the simulator was sent the whole cell again:
// 126 times a player in the ten seconds after two of them came near one (harness log of s2217), 1.5 to 4 ms
// of the simulator's frame each.
//
// The first switch goes at once, as before. More of them for the same cell wait for each other: 100 ms after
// that send, then 200, 400 and at most 500; a second without one starts afresh. What goes out is the cell as it
// stands THEN with the avatars' tags of the same moment, so the simulator never holds a tag without its
// refs: until then it keeps the last pair whole. Anything that is not a plain switch (a death, a move, a
// fork, a party shift, somebody walking in) still goes at once and takes the waiting ones with it.

export const RETAG_GAPS_MS = [100, 200, 400, 500];
export const RETAG_QUIET_MS = 1000;

export interface RetagBurstDeps {
  now(): number;
  /** Runs `fn` once after `ms`; the returned function cancels it. */
  after(ms: number, fn: () => void): () => void;
  send(cellKey: string): void;
}

interface Row { at: number; step: number; cancel?: () => void }

export class RetagBurst {
  private readonly rows = new Map<string, Row>();
  constructor(private readonly deps: RetagBurstDeps) {}

  /** A plain switch moved this cell's phases. */
  gather(cellKey: string): void {
    const now = this.deps.now();
    const row = this.rows.get(cellKey);
    if (row?.cancel) return; // the send that waits reads the cell as it stands then
    const gap = row ? RETAG_GAPS_MS[Math.min(row.step, RETAG_GAPS_MS.length - 1)]! : 0;
    if (!row || now - row.at >= Math.max(gap, RETAG_QUIET_MS)) {
      this.prune(now);
      this.rows.set(cellKey, { at: now, step: 0 });
      this.deps.send(cellKey);
      return;
    }
    row.cancel = this.deps.after(Math.max(0, row.at + gap - now), () => {
      delete row.cancel;
      row.at = this.deps.now();
      row.step++;
      this.deps.send(cellKey);
    });
  }

  /** Whatever else moved it: sent at once, and nothing waits any more. */
  flush(cellKey: string): void {
    const row = this.rows.get(cellKey);
    if (row?.cancel) { row.cancel(); delete row.cancel; row.at = this.deps.now(); }
    this.deps.send(cellKey);
  }

  waits(cellKey: string): boolean { return this.rows.get(cellKey)?.cancel !== undefined; }

  close(): void {
    for (const row of this.rows.values()) row.cancel?.();
    this.rows.clear();
  }

  private prune(now: number): void {
    for (const [k, r] of this.rows) if (!r.cancel && now - r.at >= RETAG_QUIET_MS) this.rows.delete(k);
  }
}

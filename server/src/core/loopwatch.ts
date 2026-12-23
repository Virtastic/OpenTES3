// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-953: A STALLED EVENT LOOP IS SAID. The world serves every socket from one Node event loop,
// and some writes are synchronous by design (persist/atomic.ts commitTogether fsynced until
// OT3-954 moved every fsync to the disk worker, persist/sqlite.ts). In s463 a
// drop's commit held the loop for ~14 s: every client and the sim peer heard nothing for their
// 12 s liveness window (net.lua), hung up and reconnected, and an open trade went with the
// sessions -- and the log said nothing of it (the only hint was actor.relay_stats reporting 43 s
// for its 30 s window). A tick every second that came late by `stallMs` or more is logged as
// server.loop_stalled with how late, so the next one names itself.
// OT3-1063 finding 2077: so is a clock that was SET (server.clock_set: a time service, a machine that slept): every
// deadline and window in the server is reckoned with it, and nothing else in the log says why they all moved at once.
import { log } from '../log';

export const LOOP_TICK_MS = 1_000;
export const LOOP_STALL_MS = 2_000;
export const CLOCK_SET_MS = 500;

export class LoopWatch {
  private last: number;
  private ahead: number | undefined;
  constructor(private readonly now: () => number, private readonly everyMs = LOOP_TICK_MS, private readonly stallMs = LOOP_STALL_MS,
    private readonly wall?: () => number) {
    this.last = now();
    if (wall) this.ahead = wall() - this.last;
  }

  /** Called every `everyMs`; returns how late this tick was when that is a stall. */
  tick(): number | undefined {
    const now = this.now();
    if (this.wall && this.ahead !== undefined) {
      const ahead = this.wall() - now, byMs = Math.round(ahead - this.ahead);
      this.ahead = ahead;
      if (Math.abs(byMs) >= CLOCK_SET_MS) log('warn', 'server.clock_set', { byMs });
    }
    const lateMs = Math.round(now - this.last - this.everyMs);
    this.last = now;
    if (lateMs < this.stallMs) return undefined;
    log('warn', 'server.loop_stalled', { lateMs, note: 'the event loop was blocked: no socket was read or written meanwhile' });
    return lateMs;
  }
}

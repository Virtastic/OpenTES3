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
import { log } from '../log';

export const LOOP_TICK_MS = 1_000;
export const LOOP_STALL_MS = 2_000;

export class LoopWatch {
  private last: number;
  constructor(private readonly now: () => number, private readonly everyMs = LOOP_TICK_MS, private readonly stallMs = LOOP_STALL_MS) {
    this.last = now();
  }

  /** Called every `everyMs`; returns how late this tick was when that is a stall. */
  tick(): number | undefined {
    const now = this.now();
    const lateMs = Math.round(now - this.last - this.everyMs);
    this.last = now;
    if (lateMs < this.stallMs) return undefined;
    log('warn', 'server.loop_stalled', { lateMs, note: 'the event loop was blocked: no socket was read or written meanwhile' });
    return lateMs;
  }
}

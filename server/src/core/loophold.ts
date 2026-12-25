// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// NEWCOMERS WAIT WHILE THIS SERVER'S OWN LOOP IS BEHIND (finding 1026; [server] holdJoinsLoopMs, off by default).
// The admission valve (simadmit.ts) looks at the sim peer only. Everybody's messages go through one Node loop, and
// every player in a crowd costs all the others some of it. When the loop's p99 delay is over the mark in three 10 s
// windows in a row, the world counts as full at the heads it has: newcomers get a number in the line that is there
// for a full world (worldline.ts, connection.ts refuseFull). It lets go after three windows in a row under 60 % of
// the mark, then one more head every RAMP_MS, so the line does not bring the load back at once.
// Nobody inside is touched. A drop keeps its place; staff and party members of somebody inside pass.
// The delay is read as the metric reads it: a timer every 20 ms, so an idle loop shows about 20 ms, not 0.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { log } from '../log';
import { guardedInterval } from './beat';

export const WINDOW_MS = 10_000;
export const WINDOWS = 3;
export const CLEAR = 0.6;
const RAMP_MS = 3_000;

export class LoopHold {
  /** Below this the number of players is not what makes the loop slow, and nobody is turned away for it. */
  minHeads = 100;
  private slow = 0;
  private quiet = 0;
  private holding = false;
  private freed: { at: number; heads: number } | undefined;

  constructor(private readonly markMs: number, private readonly say: (held: boolean, p99Ms: number, heads: number) => void = (held, p99, heads) =>
    log(held ? 'warn' : 'info', held ? 'loop.joins_held' : 'loop.joins_free', { p99Ms: Math.round(p99), heads })) {}

  get held(): boolean { return this.holding; }

  /** The loop's p99 over one window, and the players in the world. */
  feed(p99Ms: number, heads: number, now = Date.now()): void {
    if (this.markMs <= 0) return;
    this.slow = p99Ms > this.markMs ? this.slow + 1 : 0;
    this.quiet = p99Ms < this.markMs * CLEAR ? this.quiet + 1 : 0;
    if (!this.holding && this.slow >= WINDOWS) {
      this.holding = true; this.freed = undefined;
      this.say(true, p99Ms, heads);
    } else if (this.holding && this.quiet >= WINDOWS) {
      this.holding = false; this.freed = { at: now, heads };
      this.say(false, p99Ms, heads);
    }
  }

  /** How many heads the world takes now; undefined = [server] maxPlayers alone decides. */
  cap(heads: number, now = Date.now()): number | undefined {
    if (this.holding) return Math.max(this.minHeads, heads);
    if (!this.freed) return undefined;
    return Math.max(this.minHeads, this.freed.heads + Math.floor((now - this.freed.at) / RAMP_MS));
  }

  /** Measures this process, a window at a time. Answers how to stop. */
  watch(heads: () => number): () => void {
    if (this.markMs <= 0) return () => undefined;
    const delay = monitorEventLoopDelay({ resolution: 20 });
    delay.enable();
    const tick = guardedInterval('loop.hold', () => {
      if (delay.count > 0) this.feed(delay.percentile(99) / 1e6, heads());
      delay.reset();
    }, WINDOW_MS);
    tick.unref();
    return () => { clearInterval(tick); delay.disable(); };
  }
}

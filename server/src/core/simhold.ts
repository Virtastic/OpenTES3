// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// NEWCOMERS WAIT AT THE LOGIN WHILE THE WORLD RUNS SLOW (finding 1038; [server] holdJoinsSimReal, off by default).
// The admission valve (simadmit.ts) judges a login by where the character stands: a new character is made in a room that
// costs nothing, steps out in a town that is always held, and is never judged. When nearly everybody is new, everybody
// comes in and walks apart, and NPCs and fights run in slow motion for all. So the world's speed (game time over real
// time, 1 = right) also works the door of loophold.ts: under the mark in three 10 s windows in a row the world counts as
// full at the heads it has, and newcomers get a number in the line, before they make a character. Nobody inside is touched.
// A READING THAT IS NOT THERE NEVER CLOSES THE DOOR, and three in a row open it: no simulator, one that has just started
// and is loading, one with nothing to stream.
import { log } from '../log';
import { LoopHold } from './loophold';
import { PEER_STEP_MS } from '../peers/peerload';

/** This long after a simulator came, its speed is that of its loading. */
export const PEER_GRACE_MS = 60_000;
/** Fewer players than this are let in whatever the speed: then their number is not what makes the world slow. */
export const MIN_HEADS = 20;
const SAY_MS = 60_000;

export interface RegionSpeed {
  region: string;
  /** Who simulates it; undefined = nobody. */
  peerId?: number;
  /** peerLoad.recent over the window that has just ended. */
  recent?: { frames: number; simReal: number };
}

export class SimHold {
  readonly door: LoopHold;
  private readonly came = new Map<string, { id: number; at: number }>();
  private saidAt = 0;

  /** `mark` 0 = off. The door reads how much is MISSING to full speed: 0.95 holds at 0.05 and lets go under 0.03, at 0.97. */
  constructor(private readonly mark: number, private readonly windowMs: number) {
    this.door = new LoopHold(mark > 0 ? 1 - mark : 0, () => undefined);
    this.door.minHeads = MIN_HEADS;
  }

  /** The slowest simulator's speed over the window, or undefined when none has one to go by. */
  speed(regions: readonly RegionSpeed[], now = Date.now()): { region: string; speed: number } | undefined {
    let worst: { region: string; speed: number } | undefined;
    for (const { region, peerId, recent } of regions) {
      if (peerId === undefined) { this.came.delete(region); continue; }
      const was = this.came.get(region);
      if (was?.id !== peerId) { this.came.set(region, { id: peerId, at: now }); continue; }
      if (now - was.at < PEER_GRACE_MS || !recent || recent.simReal <= 0) continue;
      // The time its frames cover, not their number: a slow world has few of them.
      if (recent.frames * PEER_STEP_MS / recent.simReal < this.windowMs / 2) continue;
      if (!worst || recent.simReal < worst.speed) worst = { region, speed: recent.simReal };
    }
    return worst;
  }

  /** Once a window. `players` in the world, `waiting` in the line. */
  look(regions: readonly RegionSpeed[], players: number, waiting: number, now = Date.now()): void {
    if (this.mark <= 0) return;
    const was = this.door.held, got = this.speed(regions, now);
    this.door.feed(got ? 1 - got.speed : 0, players, now);
    const say = { speed: got ? Math.round(got.speed * 1000) / 1000 : null, mark: this.mark, region: got?.region ?? null, players, waiting };
    if (this.door.held && (!was || now - this.saidAt >= SAY_MS)) { // staff ask why people wait: once a minute, not only at the start
      this.saidAt = now;
      log('warn', was ? 'sim.joins_still_held' : 'sim.joins_held', say);
    } else if (was && !this.door.held) log('info', 'sim.joins_free', say);
  }
}

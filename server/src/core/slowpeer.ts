// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-301: A PEER THAT IS ALIVE BUT FAR TOO SLOW. The silent-peer restart catches a peer that
// sends nothing; one that still streams, but at a fraction of real time, was never restarted:
// its players fight NPCs in slow motion for as long as it lives. This is an OPT-IN policy
// ([simPeer] slowRestart, default off): restart the region's peer when its frame cadence
// (peers/peerload.ts, a server-side proxy) has stayed collapsed for a long, continuous window.
//
// Deliberately hard to trip: the peer must have been in the world for startGraceMs (a cold
// start and its first cell loads are slow by nature), every check over the last RECENT_MS must
// show BOTH a collapsed sim/real ratio and a huge frame p99, with at least MIN_FRAMES frames
// (a region streaming nothing is not judged), and that must hold without a break for forMs. A
// restart per region is allowed at most once per minGapMs. Pure state + an injected clock.

export interface SlowPeerSettings {
  enabled: boolean;
  /** Slow = sim/real ratio below this ... */
  simRealBelow: number;
  /** ... AND frame-interval p99 above this (ms), both over the last RECENT_MS. */
  frameP99AboveMs: number;
  /** Continuously slow this long before a restart. */
  forMs: number;
  /** Never judged until the peer has been in the world this long. */
  startGraceMs: number;
  /** At most one slow restart per region per this period. */
  minGapMs: number;
  now?: () => number;
}

export interface RecentLoad { frames: number; simReal: number; p99Ms: number; lastBatchAgeMs: number }

/** Each check looks at the frames of this window only. */
export const SLOW_RECENT_MS = 30_000;
/** Fewer frames than this in the window = not enough to judge. */
export const SLOW_MIN_FRAMES = 10;
/** A batch older than this = the peer went quiet; that is the silent-peer path, not this one. */
const STREAMING_MS = 10_000;

export type SlowVerdict =
  | { act: 'none' }
  | { act: 'restart'; slowForMs: number; load: RecentLoad }
  | { act: 'capped'; slowForMs: number; load: RecentLoad; nextInMs: number };

export class SlowPeerPolicy {
  private readonly now: () => number;
  private readonly up = new Map<string, { peerId: number; at: number }>();
  private readonly slowSince = new Map<string, number>();
  private readonly lastRestart = new Map<string, number>();
  private readonly cappedNoted = new Set<string>();

  constructor(private readonly s: SlowPeerSettings) { this.now = s.now ?? Date.now; }

  /** One check of a region (every few seconds). peerId undefined = no peer of ours there. */
  observe(region: string, peerId: number | undefined, load: RecentLoad | undefined): SlowVerdict {
    const now = this.now();
    if (!this.s.enabled || peerId === undefined) { this.forget(region); return { act: 'none' }; }
    const up = this.up.get(region);
    if (up?.peerId !== peerId) { this.up.set(region, { peerId, at: now }); this.clear(region); return { act: 'none' }; }
    const slow = now - up.at >= this.s.startGraceMs && load !== undefined
      && load.frames >= SLOW_MIN_FRAMES && load.lastBatchAgeMs < STREAMING_MS
      && load.simReal < this.s.simRealBelow && load.p99Ms > this.s.frameP99AboveMs;
    if (!slow) { this.clear(region); return { act: 'none' }; }
    const since = this.slowSince.get(region) ?? now;
    this.slowSince.set(region, since);
    const slowForMs = now - since;
    if (slowForMs < this.s.forMs) return { act: 'none' };
    const last = this.lastRestart.get(region);
    if (last !== undefined && now - last < this.s.minGapMs) {
      if (this.cappedNoted.has(region)) return { act: 'none' };
      this.cappedNoted.add(region); // said once per slow streak
      return { act: 'capped', slowForMs, load, nextInMs: this.s.minGapMs - (now - last) };
    }
    this.lastRestart.set(region, now);
    this.clear(region);
    return { act: 'restart', slowForMs, load };
  }

  private clear(region: string): void { this.slowSince.delete(region); this.cappedNoted.delete(region); }
  private forget(region: string): void { this.up.delete(region); this.clear(region); }
}

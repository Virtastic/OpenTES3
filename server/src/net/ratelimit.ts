// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Token buckets (per-session msgs+bytes, per-IP login attempts) and per-IP connection caps.
import { msSince } from '../core/clock';

export class TokenBucket {
  private tokens: number;
  private lastRefill = Date.now();

  // burst defaults to one second's worth of tokens.
  constructor(
    private readonly ratePerSec: number,
    private readonly burst = ratePerSec,
  ) {
    this.tokens = this.burst;
  }

  take(n: number): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.burst, this.tokens + (msSince(this.lastRefill, now) / 1000) * this.ratePerSec);
    this.lastRefill = now;
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }

  give(n: number): void { this.tokens = Math.min(this.burst, this.tokens + n); }

  /** Seconds until take(n) would pass; 0 when it would now. Takes nothing. */
  waitSec(n: number): number {
    const have = Math.min(this.burst, this.tokens + (msSince(this.lastRefill, Date.now()) / 1000) * this.ratePerSec);
    return have >= n ? 0 : Math.ceil((n - have) / this.ratePerSec - 1e-6); // 720.0000000000001 is 720
  }
}

/**
 * OT3-278 (false-positives F5): a bucket whose overrun is a KICK only when it is SUSTAINED. A
 * network stall delivers seconds of queued reliable events at once; with burst == rate that
 * disconnected an honest player mid-fight. Over the bucket, take() answers 'over' (the caller
 * still handles the message and counts it) until the overrun has lasted `sustainMs` without the
 * bucket recovering, then 'kick'.
 *
 * OT3-322 (review 2026-11-13): an 'over' message is still HANDLED, so the overrun is also bounded
 * by VOLUME: the bucket runs into debt (negative tokens) and a debt beyond `sustainMs` worth of
 * the rate is a kick at once. Without it a client flooding at socket speed had every message
 * handled for 3 s, rested until the bucket was half full, and did it again (no rate limit).
 * An honest post-stall backlog of up to burst + sustainMs worth of the rate still passes.
 */
export class SustainedBucket {
  private tokens: number;
  private last: number | undefined;
  private overSince: number | undefined;
  private readonly maxDebt: number;
  constructor(private readonly ratePerSec: number, private readonly burst: number, private readonly sustainMs = 3_000) {
    this.tokens = burst;
    this.maxDebt = (ratePerSec * sustainMs) / 1000;
  }
  take(n: number, now = Date.now()): 'ok' | 'over' | 'kick' {
    this.tokens = Math.min(this.burst, this.tokens + (msSince(this.last ?? now, now) / 1000) * this.ratePerSec);
    this.last = now;
    // An overrun ends only when the bucket has refilled to half its burst: a client that keeps
    // the bucket scraped empty (one message per refilled token) is still overrunning.
    if (this.overSince !== undefined && this.tokens >= this.burst / 2) this.overSince = undefined;
    if (this.tokens >= n && this.overSince === undefined) { this.tokens -= n; return 'ok'; }
    this.tokens -= n;
    this.overSince ??= now;
    if (this.tokens < -this.maxDebt) return 'kick';
    return now - this.overSince >= this.sustainMs ? 'kick' : 'over';
  }
}

export class IpConnTracker {
  private counts = new Map<string, number>();

  constructor(private readonly maxPerIp: number) {}

  acquire(ip: string): boolean {
    const n = this.counts.get(ip) ?? 0;
    if (n >= this.maxPerIp) return false;
    this.counts.set(ip, n + 1);
    return true;
  }

  release(ip: string): void {
    const n = this.counts.get(ip) ?? 0;
    if (n <= 1) this.counts.delete(ip);
    else this.counts.set(ip, n - 1);
  }
}

const MAX_BUCKETS = 10_000;

// Per-IP limiter for auth attempts (Register+Login), n per minute.
export class IpRateLimiter {
  private buckets = new Map<string, TokenBucket>();

  // `burst` defaults to a minute's worth. Set it apart for slow budgets: (5 / 60, 5) is five
  // tries, then one every twelve minutes.
  constructor(private readonly perMinute: number, private readonly burst = perMinute) {}

  allow(ip: string): boolean {
    let b = this.buckets.get(ip);
    if (b) {
      // Re-insert to move this key to the end: a Map iterates in insertion order, so deleting
      // from the front then evicts the LEAST RECENTLY USED rather than the oldest-created.
      this.buckets.delete(ip);
      this.buckets.set(ip, b);
    } else {
      b = new TokenBucket(this.perMinute / 60, this.burst);
      this.buckets.set(ip, b);
    }
    // Unbounded-growth guard. This used to be `if (size > 10000) clear()` — which made the
    // guard the BYPASS: 10,001 addresses wiped every bucket including the one throttling an
    // attacker's brute force, and holding the map above the mark turned rate limiting off
    // permanently. Evicting one LRU entry per insert bounds the map without ever resetting the
    // bucket of whoever is actually hammering us, because they are the most recently used.
    while (this.buckets.size > MAX_BUCKETS) {
      const oldest = this.buckets.keys().next();
      if (oldest.done) break;
      this.buckets.delete(oldest.value);
    }
    return b.take(1);
  }

  /** Finding 658: that attempt was a valid one the server itself sent back: it does not count. */
  refund(ip: string): void { this.buckets.get(ip)?.give(1); }

  /** Seconds until this address may try again (0: now). Takes nothing and makes no bucket. */
  waitSec(ip: string): number { return this.buckets.get(ip)?.waitSec(1) ?? 0; }
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1400: THE NINTH WATCHER. A scripted walk moves the player's own copy of the NPC (finding 1360), and a
// cell keeps only so many copies (variants.ts MAX_WALK_VARIANTS). With all of them out the next walk moved the one NPC
// everybody shares: from the ninth watcher of Fargoth on they pulled him off each other's way again. Now that walk waits
// here until a copy is free (a finished walk gives its place up soon then: fork.ts makeWalkRoom), first come, first
// served, and the shared one stays at his post. Nobody's script waits for good: after MAX_WAIT_MS it is told that the NPC
// has arrived and goes on, and its later walks then wait SKIP_WAIT_MS each. A walk belongs to the character, not to the
// connection, so it survives a reload.
import { objRefToJs, type ObjRef } from '../proto/ref';
import { log } from '../log';
import type { Player } from './players';

export type WalkCopy = 'copy' | 'full' | 'none';
export interface WalkQueueDeps {
  /** The character's session in the world, if any. */
  online(charId: string): Player | undefined;
  sees(p: Player, cellKey: string): boolean;
  /** Their own copy for the walk: got it, no place free, or none to be had (the shared one walks). */
  copy(p: Player, refKey: string, cellKey: string): WalkCopy;
  /** Their script waits for this NPC (aiwaits.ts)... */
  waiting(charId: string, ref: ObjRef): void;
  /** ...and is told that it has arrived: now, or when they are given the cell. */
  arrived(charId: string, ref: ObjRef, cellKey: string): void;
}
interface Waiting { charId: string; ref: ObjRef; cellKey: string; since: number; limit: number; go: (p: Player) => void }

export class WalkQueue {
  static MAX_WAIT_MS = 5 * 60_000;
  static SKIP_WAIT_MS = 10_000;
  static MAX_WAITING = 1024;
  /** `charId|refKey`, first come first. */
  private readonly line = new Map<string, Waiting>();
  /** Who has been told once that a walk they never saw is over, and when: their next ones wait only a moment. */
  private readonly skipped = new Map<string, number>();
  constructor(private readonly deps: WalkQueueDeps, private readonly now: () => number = () => Date.now()) {}

  get size(): number { return this.line.size; }
  /** Is this character's walk of the NPC one without a body? What else their script tells it to do then moves nobody. */
  holds(charId: string, refKey: string): boolean { const k = `${charId}|${refKey}`; return this.line.has(k) || this.skipped.has(k); }

  /** No copy is free: `go` sends the walk when there is one. The newest order of a character is the one that counts. */
  add(p: Player, ref: ObjRef, cellKey: string, go: (p: Player) => void): void {
    const k = `${p.charId}|${ref.key}`, had = this.line.get(k), at = this.now();
    if (!had && this.line.size >= WalkQueue.MAX_WAITING) { this.deps.waiting(p.charId, ref); this.deps.arrived(p.charId, ref, cellKey); return; }
    this.line.set(k, { charId: p.charId, ref, cellKey, since: had?.since ?? at, limit: this.skipped.has(k) ? WalkQueue.SKIP_WAIT_MS : WalkQueue.MAX_WAIT_MS, go });
    this.deps.waiting(p.charId, ref);
    log('info', 'world.walk_waits', { from: p.name, cellKey, ref: objRefToJs(ref) as never, before: this.line.size - 1 });
  }

  /** The NPC follows them, fights them or leaves the cell, or they have a copy of it after all. */
  drop(charId: string, refKey: string): void { this.line.delete(`${charId}|${refKey}`); this.skipped.delete(`${charId}|${refKey}`); }

  /** The sim peer's pass, after the walks that ended gave their places back. */
  sweep(): void {
    const at = this.now(), full = new Set<string>();
    for (const [k, t] of this.skipped) if (at - t >= WalkQueue.MAX_WAIT_MS && !this.line.has(k)) this.skipped.delete(k);
    for (const [k, w] of [...this.line]) {
      const p = this.deps.online(w.charId);
      if (p && !full.has(w.cellKey) && this.deps.sees(p, w.cellKey)) {
        const got = this.deps.copy(p, w.ref.key, w.cellKey);
        if (got !== 'full') { this.line.delete(k); this.skipped.delete(k); w.go(p); continue; }
        full.add(w.cellKey); // nor for the others in it
      }
      if (at - w.since < w.limit) continue;
      this.line.delete(k);
      this.skipped.set(k, at);
      log('info', 'world.walk_skipped', { charId: w.charId, cellKey: w.cellKey, ref: objRefToJs(w.ref) as never });
      this.deps.arrived(w.charId, w.ref, w.cellKey);
    }
  }
}

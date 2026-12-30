// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: COMBAT LOGGING. Closing the tab mid-fight used to take the body out of the world at
// once, so a duel loser or someone about to die to a boss came back healthy. Now a player whose
// avatar the PEER reports hurt within `windowMs` (AvatarStatsBatch: health went down; the peer
// simulates every avatar, so this is its word, not the client's) leaves a body behind for
// `lingerMs`: the roster lets go of the session as usual, but PlayerLeaveWorld (which makes the
// peer and every viewer drop the avatar) is held back. The peer keeps simulating it, NPCs keep
// hitting it, and its stat reports are written to the offline character's doc. If it dies, the
// doc is left at hp 0 and flushed: the character's next join arrives dead and takes the normal
// death (one respawn, one penalty: downed.ts onJoin "arrived dead" / the client death report).
//
// Not lingered: a clean exit outside the window (instant, as before); a DOWNED player (downed.ts
// parks the down and the body leaves at once: its own rule); the sim peer and bots. A rejoin of
// the same character during the linger ends it first (the old body leaves, the new session
// spawns from the doc, which already holds the damage taken), so resume never shows two bodies.
// "Targeted by a hostile" is not reported by the peer (no AI-target event reaches the server),
// so the window is damage-only.

import type { Player } from './players';
import { log } from '../log';
import { guardedTimeout } from './beat';

type Timer = ReturnType<typeof setTimeout>;
type Bar = { c: number; b: number };

export interface LingerDeps {
  now(): number;
  windowMs: number;
  /** 0 = off (the body leaves at once, the old behaviour). */
  lingerMs: number;
  downed(id: number): boolean;
  /** Tell the peer and the viewers the body is gone (Roster.announceLeave). */
  announceLeave(id: number): void;
  /** Write the lingering body's bars to the offline character's doc; dead = flush now. */
  writeBars(charId: string, bars: { hp: Bar; mp: Bar; ft: Bar }, dead: boolean): void;
  /** The linger is over and nobody holds the character: let the doc cache go. */
  release(charId: string): void;
  online(charId: string): boolean;
  setTimer?(fn: () => void, ms: number): Timer;
  clearTimer?(t: Timer): void;
}

interface Body { id: number; charId: string; name: string; cellKey?: string; timer: Timer; dead: boolean }

export class CombatLinger {
  private readonly bodies = new Map<number, Body>();
  /** Test/metric seam: bodies that died while lingering. */
  deaths = 0;

  constructor(private readonly d: LingerDeps) {}

  /** Mark a hurt from the peer (playerstate handleAvatarStatsBatch). */
  static noteHurt(p: Player, now: number): void { p.lastHurtAt = now; }

  inCombat(p: Player): boolean {
    const at = p.lastHurtAt;
    return at !== undefined && this.d.now() - at <= this.d.windowMs;
  }

  /** At disconnect, BEFORE Roster.remove. True = linger: the caller must not announce the leave. */
  begin(p: Player): boolean {
    if (this.d.lingerMs <= 0 || p.system === true || p.bot === true || !p.inWorld) return false;
    if (!this.inCombat(p) || this.d.downed(p.id)) return false;
    if (p.resurrectedAt !== undefined) return false; // finding 2600: no living body of theirs since the respawn: what was hurt is the old corpse
    const set = this.d.setTimer ?? ((fn, ms) => { const t = guardedTimeout('combat_linger', fn, ms); t.unref?.(); return t; });
    const body: Body = { id: p.id, charId: p.charId, name: p.name, ...(p.cellKey ? { cellKey: p.cellKey } : {}),
      dead: false, timer: set(() => this.end(p.id, 'expired'), this.d.lingerMs) };
    this.bodies.set(p.id, body);
    log('info', 'combat.logout_linger', { id: p.id, name: p.name, cellKey: p.cellKey, ms: this.d.lingerMs });
    return true;
  }

  isLingering(id: number): boolean { return this.bodies.has(id); }
  count(): number { return this.bodies.size; }

  /** A peer stat report for an id the roster no longer holds. True = it was a lingering body. */
  onStats(id: number, bars: { hp: Bar; mp: Bar; ft: Bar }): boolean {
    const b = this.bodies.get(id);
    if (!b) return false;
    if (b.dead) return true;
    const dead = bars.hp.c <= 0;
    this.d.writeBars(b.charId, bars, dead);
    if (dead) {
      b.dead = true;
      this.deaths++;
      log('info', 'combat.logout_death', { id, name: b.name, cellKey: b.cellKey });
      this.end(id, 'died');
    }
    return true;
  }

  /** The same character is back (any session): the old body leaves before the new one spawns. */
  onRejoin(charId: string): void {
    for (const b of [...this.bodies.values()]) if (b.charId === charId) this.end(b.id, 'rejoined');
  }

  private end(id: number, why: 'expired' | 'died' | 'rejoined'): void {
    const b = this.bodies.get(id);
    if (!b) return;
    this.bodies.delete(id);
    (this.d.clearTimer ?? clearTimeout)(b.timer);
    this.d.announceLeave(id);
    if (why !== 'rejoined' && !this.d.online(b.charId)) this.d.release(b.charId);
    log('info', 'combat.logout_linger_end', { id, name: b.name, why });
  }

  /** Shutdown: every body leaves now. */
  stop(): void {
    for (const id of [...this.bodies.keys()]) this.end(id, 'expired');
  }
}

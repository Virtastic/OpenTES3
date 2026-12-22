// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 860: WHO LANDED BLOWS ON AN ACTOR, KEPT WHERE A DEAD SIM PEER CANNOT TAKE IT. The peer names
// the hitters of the last 30 s with a death or a knockout (actors.lua hitBy), but the list lived only in
// that engine: a peer that crashed, was restarted or handed the actor to another peer took it along, and
// the kill just after credited only who had struck since. The peer reports each fighter's blows as they
// land (ActorHitBy: the first at once, then every 5 s) and the server joins its own list to the peer's.
//
// By character, not player id: a player who reloads the page while the world stands still comes back with
// a new id. The clock stands still while nobody simulates the actor's cell: a fight cannot go on then.

/** The actor's blows: which cell it was struck in, each character's last blow, and since when that cell has no holder. */
interface Fight { cellKey: string; by: Map<string, number>; stillSince?: number }

export class RecentBlows {
  /** A blow this long before a death is an assist (the peer's HIT_CREDIT_S). */
  static WINDOW_MS = 30_000;
  /** A cell without a holder for longer than this is an area everybody left, not an outage. */
  static readonly MAX_STILL_MS = 300_000;
  private static readonly MAX = 4096;
  private readonly fights = new Map<string, Fight>(); // `<refKey>|<private copy's phase, or empty>`

  private key(refKey: string, vphase: string | undefined): string { return `${refKey}|${vphase ?? ''}`; }

  /** `charId` landed a blow on the actor (or its private copy `vphase`) standing in `cellKey`. */
  note(cellKey: string, refKey: string, vphase: string | undefined, charId: string, now = Date.now()): void {
    const k = this.key(refKey, vphase);
    let f = this.fights.get(k);
    if (!f) {
      if (this.fights.size >= RecentBlows.MAX) this.prune(now);
      if (this.fights.size >= RecentBlows.MAX) this.fights.delete(this.fights.keys().next().value as string);
      this.fights.set(k, (f = { cellKey, by: new Map() }));
    }
    f.cellKey = cellKey;
    f.by.set(charId, now);
  }

  /** The characters who struck it within the window, the time without a simulator not counted. */
  of(refKey: string, vphase: string | undefined, now = Date.now()): string[] {
    const f = this.fights.get(this.key(refKey, vphase));
    if (!f) return [];
    const at = f.stillSince === undefined ? now : Math.max(f.stillSince, now - RecentBlows.MAX_STILL_MS);
    return [...f.by].filter(([, t]) => at - t <= RecentBlows.WINDOW_MS).map(([id]) => id);
  }

  /** It died, or was stood up again: that fight is over. */
  forget(refKey: string, vphase: string | undefined): void { this.fights.delete(this.key(refKey, vphase)); }

  /** The actor walked into another cell. */
  moved(refKey: string, toCellKey: string): void {
    const f = this.fights.get(this.key(refKey, undefined));
    if (f) f.cellKey = toCellKey;
  }

  /** Nobody simulates `cellKey` any more: its fights stand still. */
  cellLost(cellKey: string, now = Date.now()): void {
    for (const f of this.fights.values()) if (f.cellKey === cellKey) f.stillSince ??= now;
  }

  /** A peer holds `cellKey` again: its fights go on where they stopped. */
  cellHeld(cellKey: string, now = Date.now()): void {
    for (const f of this.fights.values()) {
      if (f.cellKey !== cellKey || f.stillSince === undefined) continue;
      const still = Math.min(now - f.stillSince, RecentBlows.MAX_STILL_MS);
      for (const [id, t] of f.by) f.by.set(id, t + still);
      delete f.stillSince;
    }
  }

  private prune(now: number): void {
    for (const k of [...this.fights.keys()]) {
      const [refKey, vphase] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
      if (this.of(refKey, vphase || undefined, now).length === 0) this.fights.delete(k);
    }
  }
}

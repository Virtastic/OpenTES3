// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-945: A SHRINE'S BLESSING IS THE SHRINE'S, NOT THE CLIENT'S.
//
// The temple shrines, Imperial altars, Tribunal and daedric shrines and Bloodmoon's standing stones
// bless with their own local script (shrineTemple, shrineImperial, shrineVeloth, stoneUlfgarScript...):
// two message boxes after the activation, `Cast "Lady's Grace Shrine" Player`. That script runs on
// the activating client's engine, so the spell lands on the client's own body as a temporary active
// spell and reaches the server in PlayerActiveSpells -- where #359 wants a source the player HAS (a
// spell in the book, an item in the pack, a recent use, a credit, a restored active). A shrine's
// spell is none of these: the add was counted `active_spell_unknown` and consumed, so the avatar
// (the body that fights) never got the blessing and other players never saw it.
//
// A blessing is now a source, for the spells THIS content ref's script casts at the player
// (blessing-refs.json, tools/scan-quests.mjs blessingRefs) and only after the player activated
// that ref (ObjectActivated, quests.ts activated: in a cell the player sees, and the content ref in
// the named cell and in reach, worldstate.ts refClaim). The client's `rid` is never trusted: the
// spells come from the ref the server knows, so naming a shrine one never used grants nothing.
// Each activation lets each of its spells in ONCE (an honest shrine casts one per choice) within
// BLESSING_MS (the menus: "donate?", then "which blessing?"), at most MAX_PER_SPELL waiting, and
// the add is charged to the magnitude budget like any other.
//
// INVARIANT: THIS MODULE GRANTS NOTHING. It only answers whether a client's own active-spell add
// has a source; the effect is still the engine's cast, bounded by the record (magicbindings.cpp).
import type { Player } from './players';

// Finding 1698: as long as somebody may sit in front of the two boxes. Past the old two minutes the page had the blessing and
// the body that fights did not. It gives nothing away: an activation lets each spell in once, whenever that is.
export const BLESSING_MS = 30 * 60_000;
export const MAX_PER_SPELL = 2;
const MAX_SPELLS = 64;

interface Grant { until: number; n: number }
const grants = new WeakMap<Player, Map<string, Grant>>();

export const blessings = {
  now: () => Date.now(),
  /** The spells a content ref's script casts at the player (server.ts wires ContentTable.blessingCasts). */
  castsOf: undefined as ((cellKey: string, refKey: string) => readonly string[] | undefined) | undefined,

  /** The player activated this content ref (reach-checked by the caller): its spells may land once each. */
  noteActivated(p: Player, cellKey: string, refKey: string): boolean {
    const casts = this.castsOf?.(cellKey, refKey);
    if (!casts || casts.length === 0) return false;
    const now = this.now();
    let m = grants.get(p);
    if (!m) grants.set(p, (m = new Map()));
    for (const [id, g] of m) if (g.until <= now) m.delete(id);
    for (const raw of casts) {
      const id = raw.toLowerCase();
      const g = m.get(id);
      if (!g && m.size >= MAX_SPELLS) continue;
      m.set(id, { until: now + BLESSING_MS, n: Math.min(MAX_PER_SPELL, (g?.n ?? 0) + 1) });
    }
    return true;
  },

  /** How many adds of this spell a shrine the player just used still explains. */
  available(p: Player, id: string): number {
    const g = grants.get(p)?.get(id.toLowerCase());
    return g && g.until > this.now() ? g.n : 0;
  },

  /** Those adds were relayed: each uses up one activation's blessing. */
  take(p: Player, used: ReadonlyMap<string, number>): void {
    const m = grants.get(p);
    if (!m) return;
    for (const [id, k] of used) {
      const g = m.get(id);
      if (!g) continue;
      g.n -= k;
      if (g.n <= 0) m.delete(id);
    }
  },
};

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 192, OT3-1682): AN OBJECT WHOSE SCRIPT RAISES A STAT IS THE CAUSE OF THAT RAISE.
//
// The Bittercup (script bittercup) asks on activation whether to drink; drinking raises the best
// attribute by 20 and lowers the worst by 20 (`Player->Mod<Attr>, 20`). +20 in one declaration is
// past STAT_IMPLAUSIBLE_STEP (15), so an honest drink was noted once as stat_raise. The stats a
// placed object's script raises, and by how much, come from the content (stat-raise-refs.json,
// tools/scan-quests.mjs statRaiseRefs); after the player activated THAT ref (ObjectActivated,
// quests.ts activated: in a cell the player sees, the content ref in reach, worldstate refClaim)
// one raise of one of those stats by at most that amount is explained, within STAT_RAISE_USE_MS
// (the menus). One activation explains one raise; the client's `rid` is never read.
//
// INVARIANT: THIS MODULE GRANTS NOTHING. It only silences the stat_raise signal; the raise is still
// paid from the per-key stat bucket like any other (playerstate.ts spendBucket).
import type { Player } from './players';
import { ACTIVATE_CURE_MS } from './curecheck';

export const STAT_RAISE_USE_MS = ACTIVATE_CURE_MS;
const MAX_GRANTS = 4;

interface Grant { until: number; raises: Readonly<Record<string, number>> }
const grants = new WeakMap<Player, Grant[]>();

export const statRaises = {
  now: () => Date.now(),
  /** {"attributes:<id>" | "skills:<id>": amount} a content ref's script raises (server.ts wires ContentTable.statRaisesOf). */
  raisesOf: undefined as ((cellKey: string, refKey: string) => Readonly<Record<string, number>> | undefined) | undefined,

  /** The player activated this content ref (reach-checked by the caller). */
  noteActivated(p: Player, cellKey: string, refKey: string): boolean {
    const raises = this.raisesOf?.(cellKey, refKey);
    if (!raises) return false;
    const now = this.now();
    const list = (grants.get(p) ?? []).filter((g) => g.until > now);
    if (list.length >= MAX_GRANTS) list.shift();
    list.push({ until: now + STAT_RAISE_USE_MS, raises });
    grants.set(p, list);
    return true;
  },

  /** A one-step raise of `field:key` by `step`: explained by a recent activation? Uses it up. */
  explains(p: Player, field: 'attributes' | 'skills', key: string, step: number): boolean {
    const list = grants.get(p);
    if (!list) return false;
    const now = this.now();
    const k = `${field}:${key.toLowerCase()}`;
    const i = list.findIndex((g) => g.until > now && (g.raises[k] ?? 0) >= step);
    if (i === -1) return false;
    list.splice(i, 1);
    return true;
  },
};

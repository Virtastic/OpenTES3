// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2381: THE FLOOR WENT WITH SOMEBODY ELSE'S WORLD. A friend on the owner's tower falls when the owner signs out. That
// one fall costs nothing: the first their engine reports within GROUND_GONE_MS. Every other fall costs what it did.
import type { Player } from './players';

/** Long enough for the longest such fall (2154 units, 2.6 s), a slow page and the claim's way here. */
const GROUND_GONE_MS = 10_000;
/** Who lost the connection in the air has this long to come back to the same fall. */
const BACK_MS = 60_000;
const away = new Map<string, number>(); // charId -> when they left

const pending = (p: Player, now: number): boolean => p.groundGoneAt !== undefined && now - p.groundGoneAt < GROUND_GONE_MS;

export function groundGone(p: Player): void { p.groundGoneAt = Date.now(); }

/** Their engine claims a fall: is it that one? Asked once per claim, and spent with it. */
export function fallIsFree(p: Player): boolean {
  const free = pending(p, Date.now());
  p.groundGoneAt = undefined;
  return free;
}

export function leftInTheAir(p: Player): void {
  const now = Date.now();
  for (const [c, at] of away) if (now - at > BACK_MS) away.delete(c);
  if (p.system !== true && p.charId && pending(p, now)) away.set(p.charId, now);
}

/** The first cell of a session. */
export function backFromTheAir(p: Player): void {
  const at = away.get(p.charId);
  if (at === undefined) return;
  away.delete(p.charId);
  if (Date.now() - at < BACK_MS) groundGone(p);
}

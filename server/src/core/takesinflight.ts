// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-736: CONTAINER TAKES STILL ON THEIR WAY. A take (ContainerOpRequest) runs on its cell's
// lane, after whatever that lane is doing, and reaches the client's outbox behind anything it
// still holds; the inventory declaration is handled at once. A declaration that overtook its own
// take carried a gain nothing server-seen explained yet (s431: 25,000 gold out of the player's own
// chest, inventory_gold 0 -> 25,000, credit 0), so an honest withdrawal was counted as an
// implausible gain. What a take in flight for an id could explain is now DEFERRED, never granted:
// the declaration stores the count without it, and the take, when it lands, credits the doc by
// the server's own path (valueMoved). A take that is refused credits nothing.
import type { Player } from './players';

/** A take older than this (a lost op, a lane that never ran it) explains nothing. */
export const TAKE_IN_FLIGHT_MS = 30_000;
const MAX_IDS = 64;

/** A take of `n` of `id` was received for `player` (request time, wire order). */
export function takeSent(player: Player, id: string, n: number, now = Date.now()): void {
  if (player.system || n <= 0) return;
  const m = (player.takesInFlight ??= new Map());
  const k = id.toLowerCase();
  const e = m.get(k);
  if (!e && m.size >= MAX_IDS) return;
  m.set(k, { n: (e && now - e.at <= TAKE_IN_FLIGHT_MS ? e.n : 0) + n, at: now });
}

/** That take was decided (landed, refused, parked or dropped): it no longer explains anything. */
export function takeDone(player: Player, id: string, n: number): void {
  const m = player.takesInFlight;
  const k = id.toLowerCase();
  const e = m?.get(k);
  if (!e) return;
  if (e.n > n) e.n -= n; else m!.delete(k);
}

/** How much of `id` the takes still in flight for `player` may bring. */
export function takesInFlight(player: Player, id: string, now = Date.now()): number {
  const e = player.takesInFlight?.get(id.toLowerCase());
  return e && now - e.at <= TAKE_IN_FLIGHT_MS ? e.n : 0;
}

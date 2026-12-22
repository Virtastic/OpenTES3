// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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

// OT3-886: THE OTHER ORDER. A take whose declaration arrives FIRST (the take still in the client's
// outbox, so never received: nothing in flight to defer) has its gain stored by the declaration,
// paid from the budget like any unexplained gain (a barter buy is client-side: s431's 1,000 arrows,
// basis gold_fell). The take then landed and valueMoved credited the doc AGAIN: 2,000 arrows on
// record, 1,000 in the pack, and the pack never changed again, so no declaration put it right.
// What a declaration stored beyond every server-seen credit is remembered here for the same
// window, and a take of that id that lands within it is that same gain: it moves the container,
// never the doc a second time. Spent once. A real second take of the id inside the window is
// under-credited only until the declaration its pack change sends, which the take's own
// server-seen credit (itemsource 'container') then explains.

/** A declaration stored `stored` against `before`; `credit` is what server-seen sources explain. */
export function noteDeclaredAhead(player: Player, before: ReadonlyMap<string, number>, stored: readonly { id: string; n: number }[],
  credit: (id: string) => number, now = Date.now()): void {
  if (player.system) return;
  const after = new Map<string, number>();
  for (const i of stored) after.set(i.id, (after.get(i.id) ?? 0) + i.n);
  for (const [id, n] of after) {
    const ahead = n - (before.get(id) ?? 0) - credit(id);
    if (ahead <= 0) continue;
    const m = (player.declaredAhead ??= new Map());
    const k = id.toLowerCase();
    const e = m.get(k);
    if (!e && m.size >= MAX_IDS) continue;
    m.set(k, { n: (e && now - e.at <= TAKE_IN_FLIGHT_MS ? e.n : 0) + ahead, at: now });
  }
}

/** A take of `n` of `id` landed: how much of it a declaration already stored (spent here). */
export function spendDeclaredAhead(player: Player, id: string, n: number, now = Date.now()): number {
  const m = player.declaredAhead;
  const k = id.toLowerCase();
  const e = m?.get(k);
  if (!e || n <= 0) return 0;
  if (now - e.at > TAKE_IN_FLIGHT_MS) { m!.delete(k); return 0; }
  const use = Math.min(e.n, n);
  if (e.n > use) e.n -= use; else m!.delete(k);
  return use;
}

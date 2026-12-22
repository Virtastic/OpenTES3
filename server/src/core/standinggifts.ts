// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1385): THE GUILD'S THANKS FOR A FRIEND'S STEP, told into a dead line. The live message carries the credit alone
// (`add`, finding 1282), and the page lays it on what it has. A page that comes back with a faction change of its own the
// server has not heard keeps its numbers over the record's, and says them over the record's: the credit was gone. So the
// record lists the credits (`standings`) under the name (`k`) of the live message; the page lays on what it has not had.
import type { PlayerDoc } from '../persist/playerstore';
import type { JsLike } from '../proto/lser';

/** `rank`: the rank the record had with it. `said`: the page has named it. */
export type StandingGift = { k: string; at: number; factionId: string; rank: number; add: Record<string, JsLike>; said?: boolean };

export const STANDING_SETTLE_MS = 10_000;
const MAX_LISTED = 32;
/** How long a rank listed here needs no other cause when the page says it (a restart takes a minute or two). */
const NAMED_MS = 10 * 60_000;

export function listStanding(doc: PlayerDoc, gifts: readonly StandingGift[]): void {
  if (gifts.length > 0) doc.standings = [...(doc.standings ?? []), ...gifts].slice(-MAX_LISTED);
}
/** The page has been heard: what is older than a pack on its way can be is on it. */
export function settleStandings(doc: PlayerDoc, now = Date.now()): void {
  if (!doc.standings) return;
  doc.standings = doc.standings.filter((g) => now - g.at < STANDING_SETTLE_MS);
  if (doc.standings.length === 0) delete doc.standings;
}
/** Whether `rank`, as the page says it, is the credit's: the rank the record had with it, or one the page made of its own rank
 *  and a credit it names (`said`, FactionUpdate.had). The second counts once per credit. */
export function standingNamed(doc: PlayerDoc | undefined, factionId: string, rank: number, said: readonly string[], now = Date.now()): boolean {
  let up = doc?.factions?.[factionId]?.rank ?? 0, best = 0;
  for (const g of doc?.standings ?? []) {
    if (g.factionId !== factionId || now - g.at > NAMED_MS) continue;
    best = Math.max(best, g.rank);
    if (!g.said && said.includes(g.k) && typeof g.add['rank'] === 'number') up += g.add['rank'];
  }
  return best > 0 && (rank <= best || (rank <= up && said.length > 0));
}
export function standingSaid(doc: PlayerDoc, said: readonly string[]): void {
  for (const g of doc.standings ?? []) if (said.includes(g.k)) g.said = true;
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 098): AN ITEM THE SERVER GAVE BY AdminGive IS OWED UNTIL A DECLARATION SHOWS IT.
//
// A party-credited stage item (finding 095: B8_MeetVivec 50's Wraithguard) reaches the member as an
// AdminGive: the client creates it and its 1-2 s inventory diff declares it. The doc does not hold it
// until that declaration lands, while the member's journal (written 'now') and the creditedItems
// ledger (finding 096) already say it was given. A connection that dropped in between (the event never
// applied, or applied and never declared) left the member with neither the item nor any way to get it
// again: no Wraithguard, the main quest unfinishable.
//
// So the give is OWED on the session until a declaration shows it (the id's count reaches what the doc
// held at the give plus the give), or until a declaration arrives SETTLE_MS after it (the socket is in
// order: by then the client applied it and the declaration counts it, even if the player has spent some
// since, the gold case). The logout flush folds what is still owed into the doc and marks the id the
// server's (invSrv), so the next session restores it, cold or warm. Never more than once: settled or
// folded, the entry is gone.
//
// Finding 1161: every write of the row carries the debt as well (`owed`, on disk only: folded into the pack when the row
// is read), so a process that dies has it. And the client reports the item the moment it is in the pack
// (PlayerItemAcquired, a credit of its own): that settles the debt, or a logout before the declaration counted both.
import type { Player } from './players';

export const SETTLE_MS = 5_000;
const MAX_OWED = 64;

export type OwedGive = { id: string; n: number; base: number; at: number };

/** Notes a give sent to `p` now: `base` = how many of `id` the doc (plus pending credits) held. */
export function oweGive(p: Player, id: string, n: number, base: number, now = Date.now()): void {
  const list = (p.owedGives ??= []);
  if (list.length >= MAX_OWED) return;
  const lc = id.toLowerCase();
  for (const g of list) if (g.id.toLowerCase() === lc) base += g.n; // two of one kind: the first to arrive settles one
  list.push({ id, n, base, at: now });
}

/** The client says `n` of `id` came into its pack: that much of the debt is its credit now. */
export function owedArrived(p: Player, id: string, n: number): void {
  const lc = id.toLowerCase();
  for (const g of p.owedGives ?? []) {
    if (n <= 0) break;
    if (g.id.toLowerCase() !== lc) continue;
    const use = Math.min(n, g.n);
    g.n -= use; n -= use;
  }
  p.owedGives = p.owedGives?.filter((g) => g.n > 0);
  if (!p.owedGives?.length) delete p.owedGives;
}

/** An accepted declaration (`declared`: id -> count, ids as declared): settles what it shows. */
export function settleOwedGives(p: Player, declared: ReadonlyMap<string, number>, now = Date.now()): void {
  const list = p.owedGives;
  if (!list || list.length === 0) return;
  const lc = new Map<string, number>();
  for (const [id, n] of declared) lc.set(id.toLowerCase(), (lc.get(id.toLowerCase()) ?? 0) + n);
  p.owedGives = list.filter((g) => !((lc.get(g.id.toLowerCase()) ?? 0) >= g.base + g.n || now - g.at >= SETTLE_MS));
  if (p.owedGives.length === 0) delete p.owedGives;
}

/** The logout flush: what is still owed goes into `inv`; returns the ids it changed. */
export function foldOwedGives(p: Player, inv: { id: string; n: number }[]): string[] {
  const list = p.owedGives;
  delete p.owedGives;
  if (!list || list.length === 0) return [];
  const ids: string[] = [];
  for (const g of list) {
    const lc = g.id.toLowerCase();
    const have = inv.find((i) => i.id.toLowerCase() === lc);
    if (have) have.n += g.n; else inv.push({ id: g.id, n: g.n });
    ids.push(g.id);
  }
  return ids;
}

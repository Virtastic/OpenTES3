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
// Finding 735: EVERY give goes through giveItem. The quest item from a killed NPC's body was marked as paid and sent
// without being owed, and so were a helper's gold, a plugin's reward and what staff hand out: lost with the page.
//
// Finding 1161: A SERVER KILLED OUTRIGHT runs no logout. What is owed stands in the character's row too (`owed`, on disk only:
// folded into the pack when the row is read), written by giveItem before the item is sent.
import type { JsLike } from '../proto/lser';
import type { Player } from './players';

export const SETTLE_MS = 5_000;
const MAX_OWED = 64;

/** The records (PlayerStore). */
export interface GiveStore {
  getCached(key: string): { inventory?: { id: string; n: number }[] } | undefined;
  update(key: string, fn: () => void, flush: 'now'): unknown;
}

export type OwedGive = { id: string; n: number; base: number; at: number };

/** Notes a give sent to `p` now: `base` = how many of `id` the doc (plus pending credits) held. */
export function oweGive(p: Player, id: string, n: number, base: number, now = Date.now()): void {
  const list = (p.owedGives ??= []);
  if (list.length >= MAX_OWED) return;
  const lc = id.toLowerCase();
  for (const g of list) if (g.id.toLowerCase() === lc) base += g.n; // two of one kind: the first to arrive settles one
  list.push({ id, n, base, at: now });
}

/** Puts `n` of `id` into the pack of `p` and owes it until the client shows it, on disk from here on. `note`: more
 *  fields for the event (the coded notice). */
export function giveItem(p: Player, store: GiveStore | undefined, id: string, n: number, note: Record<string, JsLike> = {}): void {
  const lc = id.toLowerCase();
  let base = 0;
  for (const i of store?.getCached(p.charId)?.inventory ?? []) if (i.id.toLowerCase() === lc) base += i.n;
  for (const [k, c] of p.pendingAcquired ?? []) if (k.toLowerCase() === lc) base += c;
  oweGive(p, id, n, base);
  store?.update(p.charId, () => undefined, 'now');
  p.peer.sendEvent('AdminGive', { recordId: id, count: n, ...note });
}

/** The client reports `n` of `id` in its pack: from here Player.pendingAcquired carries them to the record, and a session
 *  that ends before the next declaration must not fold them in a second time (finding 735). */
export function owedArrived(p: Player, id: string, n: number): void {
  const lc = id.toLowerCase();
  let left = n;
  for (const g of p.owedGives ?? []) {
    if (left <= 0) break;
    if (g.id.toLowerCase() !== lc) continue;
    const use = Math.min(left, g.n);
    g.n -= use; g.base += use; left -= use;
  }
  if (left < n) p.owedGives = p.owedGives!.filter((g) => g.n > 0);
  if (p.owedGives?.length === 0) delete p.owedGives;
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

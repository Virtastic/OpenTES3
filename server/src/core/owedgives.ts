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
import type { JsLike } from '../proto/lser';
import type { Player } from './players';

export const SETTLE_MS = 5_000;
const MAX_OWED = 64;

export type OwedGive = { id: string; n: number; base: number; at: number; line?: true };

/** Notes a give sent to `p` now: `base` = how many of `id` the doc (plus pending credits) held. */
export function oweGive(p: Player, id: string, n: number, base: number, now = Date.now(), line = false): void {
  const list = (p.owedGives ??= []);
  if (list.length >= MAX_OWED) return;
  list.push({ id, n, base, at: now, ...(line ? { line } : {}) });
}

/** How many of `id` the record holds, with what the page reported since. */
function heldOf(p: Player, doc: { inventory?: { id: string; n: number }[] } | undefined, id: string): number {
  const lc = id.toLowerCase();
  let base = 0;
  for (const i of doc?.inventory ?? []) if (i.id.toLowerCase() === lc) base += i.n;
  for (const [k, c] of p.pendingAcquired ?? []) if (k.toLowerCase() === lc) base += c;
  return base;
}

/** Puts `n` of `id` into the pack of `p` (`doc`: their record), and owes it until the client shows it. `note`: more fields
 *  for the event (the coded notice). */
export function giveItem(p: Player, doc: { inventory?: { id: string; n: number }[] } | undefined, id: string, n: number, note: Record<string, JsLike> = {}): void {
  oweGive(p, id, n, heldOf(p, doc, id));
  p.peer.sendEvent('AdminGive', { recordId: id, count: n, ...note });
}

/** Finding 737: the item a quest line gives the one who talked. Their page has it and is given nothing; it is owed until
 *  the page shows it, since the page tells the stage at once and looks at its pack up to a quarter of a second later. What
 *  it reported in the seconds before the stage was this item. */
export function oweLineItem(p: Player, doc: { inventory?: { id: string; n: number }[] } | undefined, id: string, n: number, now = Date.now()): number {
  const came = p.gainedLately?.get(id.toLowerCase());
  const left = n - (came && now - came.at < SETTLE_MS ? came.n : 0);
  if (left > 0) oweGive(p, id, left, heldOf(p, doc, id), now, true);
  return Math.max(0, left);
}

/** The client reports `n` of `id` in its pack: from here Player.pendingAcquired carries them to the record, and a session
 *  that ends before the next declaration must not fold them in a second time (finding 735). */
export function owedArrived(p: Player, id: string, n: number, now = Date.now()): void {
  const lc = id.toLowerCase();
  let left = n;
  const lately = (p.gainedLately ??= new Map());
  for (const [k, g] of lately) if (now - g.at >= SETTLE_MS) lately.delete(k);
  if (lately.size < MAX_OWED) lately.set(lc, { n: (lately.get(lc)?.n ?? 0) + n, at: now });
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

/** The logout flush: what is still owed goes into `inv`; returns the ids it changed. `heardAt`: when the page last said
 *  anything. A line's item (finding 737) is on the page from the start, so a page heard SETTLE_MS after the line without a
 *  word of it had shown it before (a line that dropped: the pack first, the replayed stage after), and it is not added twice. */
export function foldOwedGives(p: Player, inv: { id: string; n: number }[], heardAt = Date.now()): string[] {
  const list = p.owedGives;
  delete p.owedGives;
  if (!list || list.length === 0) return [];
  const ids: string[] = [];
  for (const g of list) {
    if (g.line && heardAt - g.at >= SETTLE_MS) continue;
    const lc = g.id.toLowerCase();
    const have = inv.find((i) => i.id.toLowerCase() === lc);
    if (have) have.n += g.n; else inv.push({ id: g.id, n: g.n });
    ids.push(g.id);
  }
  return ids;
}

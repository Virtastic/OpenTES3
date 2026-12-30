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
// since, the gold case). The logout flush folds what is still owed into the doc and lists it
// there (`gives`, finding 1381), so the next session restores it, cold or warm. Never more than once: settled or
// folded, the entry is gone.
//
// Finding 735: EVERY give goes through giveItem. The quest item from a killed NPC's body was marked as paid and sent
// without being owed, and so were a helper's gold, a plugin's reward and what staff hand out: lost with the page.
//
// Finding 1161: A SERVER KILLED OUTRIGHT runs no logout. What is owed stands in the character's row too (`owed`, on disk only:
// folded into the pack when the row is read), written by giveItem before the item is sent and
// by oweLineItem (737) with the note that the line has given it.
//
// Finding 1381: WHAT WAS GIVEN IS TOLD AS A GIVE, not as a count. The page on a line that died plays on for up to 12 s (it
// sells, it pays a trainer), so "the record's count wins" threw that away or gave back what was spent. Each give has a name
// (`k`, in AdminGive); what is folded in stands in the record's `gives` until a declaration, and a page that comes back
// with its own pack adds the ones it has not had. What it reports of them is in the record already (creditListed).
//
// Finding 2220: A CREDITED ITEM WAITS A MOMENT FOR SOMEBODY WHO IS TALKING. Friends who choose the same line in the same moment
// each have its item from their own page; whoever the server heard second had the credited one as well. Their own report of
// the stage is on its way then, and the item behind it. Not sent only when both have come: a stage their own script wrote gives nothing.
// Finding 2203: on a line that stands still for longer than the moment, their report comes later than that. So it is not sent
// before the line has answered once more: what the page had said by then stands in front of the answer.
import { randomBytes } from 'node:crypto';
import { guardedTimeout } from './beat';
import { log } from '../log';
import type { JsLike } from '../proto/lser';
import type { Player } from './players';
import { takesBehind } from './opentakes';

export const SETTLE_MS = 5_000;
/** How long a credited item waits for the page's own line (finding 2220). */
export const LINE_HOLD_MS = 1_500;
/** ...and at the longest for the line to answer (finding 2203); a page is given up after some 12 s. */
export const LINE_ANSWER_MS = 10_000;
const MAX_OWED = 64;

/** The records (PlayerStore). */
export interface GiveStore {
  getCached(key: string): { inventory?: { id: string; n: number }[] } | undefined;
  update(key: string, fn: () => void, flush: 'now'): unknown;
}

/** `behind`: so many of a line's have been reported and stand behind an open pickup already (opentakes.ts takesBehind). */
export type OwedGive = { id: string; n: number; base: number; at: number; k?: string; line?: true; held?: Held; behind?: number };
/** `said`: their own page reported stage `i` of `q` since; `came`: how many of the item it reported as given by a line or a script (finding 2220). */
type Held = { q: string; i: number; said?: true; came: number };
/** An entry of PlayerDoc.gives. `line`: a quest line on the page itself gave it (finding 737); the page has it. */
export type ListedGive = { k?: string; id: string; n: number; line?: true };
export const giveName = (): string => randomBytes(6).toString('base64url');

/** Notes a give sent to `p` now: `base` = how many of `id` the doc (plus pending credits) held. */
export function oweGive(p: Player, id: string, n: number, base: number, now = Date.now(), line = false): string | undefined {
  const list = (p.owedGives ??= []);
  if (list.length >= MAX_OWED) return undefined;
  const lc = id.toLowerCase();
  for (const g of list) if (g.id.toLowerCase() === lc) base += g.n; // two of one kind: the first to arrive settles one
  const k = line ? undefined : giveName();
  list.push({ id, n, base, at: now, ...(line ? { line } : { k: k! }) });
  return k;
}

/** How many of `id` the record holds, with what the page reported since. */
function heldOf(p: Player, store: GiveStore | undefined, id: string): number {
  const lc = id.toLowerCase();
  let base = 0;
  for (const i of store?.getCached(p.charId)?.inventory ?? []) if (i.id.toLowerCase() === lc) base += i.n;
  for (const [k, c] of p.pendingAcquired ?? []) if (k.toLowerCase() === lc) base += c;
  return base;
}

/** Puts `n` of `id` into the pack of `p` and owes it until the client shows it, on disk from here on. `note`: more
 *  fields for the event (the coded notice). */
export function giveItem(p: Player, store: GiveStore | undefined, id: string, n: number, note: Record<string, JsLike> = {}): void {
  const k = oweGive(p, id, n, heldOf(p, store, id));
  store?.update(p.charId, () => undefined, 'now');
  p.peer.sendEvent('AdminGive', { recordId: id, count: n, ...(k ? { k } : {}), ...note });
}

/** Finding 2220: as giveItem, for the item of stage `i` of `q`, credited to somebody who is talking: owed at once, sent after LINE_HOLD_MS. */
export function giveLineItem(p: Player, store: GiveStore | undefined, id: string, n: number, q: string, i: number): void {
  const k = oweGive(p, id, n, heldOf(p, store, id));
  const g = k === undefined ? undefined : p.owedGives!.find((x) => x.k === k);
  if (!g) { p.peer.sendEvent('AdminGive', { recordId: id, count: n }); return; }
  g.held = { q: q.toLowerCase(), i, came: 0 };
  store?.update(p.charId, () => undefined, 'now');
  const send = (): void => {
    if (p.owedGives?.includes(g) !== true) return; // the session ended: folded into the pack
    const left = due(g);
    delete g.held;
    if (left < n) log('info', 'quest.party_credit_own_line', { questId: q, index: i, to: p.name, item: id, count: n, left });
    // What was sent before and is not reported yet counts too, as in oweGive: or its report would settle this one with it.
    const open = p.owedGives.reduce((k, x) => (x !== g && !x.held && x.id.toLowerCase() === id.toLowerCase() ? k + x.n : k), 0);
    if (left > 0) { g.n = left; g.at = Date.now(); g.base = heldOf(p, store, id) + open; } else { p.owedGives = p.owedGives.filter((x) => x !== g); if (p.owedGives.length === 0) delete p.owedGives; }
    store?.update(p.charId, () => undefined, 'now');
    if (left > 0) p.peer.sendEvent('AdminGive', { recordId: id, count: left, k: k! });
  };
  guardedTimeout('line_item', () => (p.peer.whenHeard ? p.peer.whenHeard(LINE_ANSWER_MS, send) : send()), LINE_HOLD_MS).unref();
}
/** Their own page reports stage `i` of `q`. */
export function lineSaid(p: Player, q: string, i: number): void {
  for (const g of p.owedGives ?? []) if (g.held && g.held.q === q.toLowerCase() && g.held.i === i) g.held.said = true;
}
/** What is still to be given of it. */
const due = (g: OwedGive): number => (g.held?.said ? Math.max(0, g.n - g.held.came) : g.n);

/** Finding 737: the item a quest line gives the one who talked. Their page has it and is given nothing; it is owed until
 *  the page shows it, since the page tells the stage at once and looks at its pack up to a quarter of a second later. What
 *  it reported in the seconds before the stage was this item. */
export function oweLineItem(p: Player, store: GiveStore | undefined, id: string, n: number, now = Date.now()): number {
  const came = p.gainedLately?.get(id.toLowerCase());
  const left = n - (came && now - came.at < SETTLE_MS ? came.n : 0);
  if (left > 0) oweGive(p, id, left, heldOf(p, store, id), now, true);
  store?.update(p.charId, () => undefined, 'now'); // with the ledger's note (quests.ts lineItems)
  return Math.max(0, left);
}

/** Finding 1500: `n` of `id` are reported as given (`line`: by a quest line), and takesBehind has them. The report may be spent on what the
 *  server credited (a pickup whose answer nobody heard), and the give stays owed: the session's end must not put it behind that pickup again. */
export function owedBehind(p: Player, id: string, n: number, line: boolean): void {
  const lc = id.toLowerCase();
  for (const g of p.owedGives ?? []) {
    const use = !g.held && (g.line === true) === line && g.id.toLowerCase() === lc ? Math.min(n, g.n - (g.behind ?? 0)) : 0;
    if (use > 0) { g.behind = (g.behind ?? 0) + use; n -= use; }
  }
}

/** Finding 1542: `n` of `id` came out of a container: a give still owed shows only on top of them. A ring taken out of a chest, by a page that
 *  no longer hears the server, passed for the ring that was given, and nobody had that one. */
export function owedBeside(p: Player, id: string, n: number): void {
  const lc = id.toLowerCase();
  if (n > 0) for (const g of p.owedGives ?? []) if (g.id.toLowerCase() === lc) g.base += n;
}

/** Finding 1500: how many of a report of `n` of `id` are what the server gave. It sent the give before it answered any pickup that is
 *  open since (`before`): a page that shows one more has the given one, and may never hear of the other. */
export function ofGive(p: Player, id: string, n: number, before: number): number {
  const lc = id.toLowerCase();
  return Math.min(n, (p.owedGives ?? []).reduce((sum, g) => sum + (!g.line && !g.held && g.at <= before && g.id.toLowerCase() === lc ? g.n - (g.behind ?? 0) : 0), 0));
}

/** The client reports `n` of `id` in its pack: from here Player.pendingAcquired carries them to the record, and a session
 *  that ends before the next declaration must not fold them in a second time (finding 735). */
export function owedArrived(p: Player, id: string, n: number, now = Date.now(), byLine = false): void {
  const lc = id.toLowerCase();
  let left = n;
  const lately = (p.gainedLately ??= new Map());
  for (const [k, g] of lately) if (now - g.at >= SETTLE_MS) lately.delete(k);
  if (lately.size < MAX_OWED) lately.set(lc, { n: (lately.get(lc)?.n ?? 0) + n, at: now });
  if (byLine) { // finding 2164: what a quest line gave is not what the server gave: a gift shows on top of it, and stays owed
    let own = n;
    for (const g of p.owedGives ?? []) {
      if (g.id.toLowerCase() !== lc || g.held) continue;
      if (g.line) own -= Math.min(own, g.n); else g.base += own; // (a line's item owed before the gift is in its base already: oweGive)
    }
  }
  // Its own kind first (finding 1500): a line's report spent on a gift left the line's marked as reported.
  for (const g of [...(p.owedGives ?? [])].sort((a, b) => Number((b.line === true) === byLine) - Number((a.line === true) === byLine))) {
    if (left <= 0) break;
    if (g.id.toLowerCase() !== lc || g.held || (byLine && !g.line)) continue;
    const use = Math.min(left, g.n);
    // Finding 1500: owed before it and still owed, it shows only on top of this one (oweGive counted the earlier ones for the later). A
    // quest's ring, reported and in the pack, passed for the ring the server had given just before and nobody had heard of.
    if (!byLine) for (const e of p.owedGives!) { if (e === g) break; if (e.id.toLowerCase() === lc) e.base += use; }
    g.n -= use; g.base += use; left -= use;
    if (g.behind) g.behind = Math.max(0, g.behind - use);
  }
  // Not sent yet: it is their own, and counts against the credited one if a line gave it, not from the floor or a friend (2220).
  const held = byLine ? (p.owedGives ?? []).filter((g) => g.held && g.id.toLowerCase() === lc) : [];
  for (const g of [...held.filter((x) => x.held!.said), ...held.filter((x) => !x.held!.said)]) { const use = Math.min(left, g.n - g.held!.came); g.held!.came += use; left -= use; }
  if (p.owedGives?.some((g) => g.n <= 0)) p.owedGives = p.owedGives.filter((g) => g.n > 0);
  if (p.owedGives?.length === 0) delete p.owedGives;
}

/** An accepted declaration (`declared`: id -> count, ids as declared): settles what it shows. */
export function settleOwedGives(p: Player, declared: ReadonlyMap<string, number>, now = Date.now()): void {
  const list = p.owedGives;
  if (!list || list.length === 0) return;
  const lc = new Map<string, number>();
  for (const [id, n] of declared) lc.set(id.toLowerCase(), (lc.get(id.toLowerCase()) ?? 0) + n);
  p.owedGives = list.filter((g) => g.held !== undefined || !((lc.get(g.id.toLowerCase()) ?? 0) >= g.base + g.n || now - g.at >= SETTLE_MS));
  if (p.owedGives.length === 0) delete p.owedGives;
}

/** What the character's row says is owed (finding 1161). A line's item its page was heard long enough without is not (as in
 *  foldOwedGives, where `heardAt` is explained), or a killed server would hand out a second one. */
export function owedOnDisk(p: Pick<Player, 'owedGives' | 'peer'> | undefined): OwedGive[] | undefined {
  return p?.owedGives?.filter((g) => !lineOver(g, p.peer.heardAt ?? 0) && due(g) > 0).map((g) => { if (!g.held) return g; const { held: _, ...plain } = g; return { ...plain, n: due(g) }; });
}
const lineOver = (g: OwedGive, heardAt: number): boolean => g.line === true && heardAt - g.at >= SETTLE_MS;

/** The logout flush: what is still owed goes into `inv`; returns them, for the record's `gives`. `heardAt`: when the page last said
 *  anything. A line's item (finding 737) is on the page from the start, so a page heard SETTLE_MS after the line without a
 *  word of it had shown it before (a line that dropped: the pack first, the replayed stage after), and it is not added twice. */
export function foldOwedGives(p: Player, inv: { id: string; n: number }[], heardAt = Date.now()): ListedGive[] {
  const list = p.owedGives;
  delete p.owedGives;
  if (!list || list.length === 0) return [];
  const gives: ListedGive[] = [];
  for (const g of list) {
    if (lineOver(g, heardAt)) continue;
    g.n = due(g);
    if (g.n <= 0) continue;
    const lc = g.id.toLowerCase();
    const have = inv.find((i) => i.id.toLowerCase() === lc);
    if (have) have.n += g.n; else inv.push({ id: g.id, n: g.n });
    gives.push(listed(g));
    takesBehind(p, g.id, g.n - (g.behind ?? 0)); // finding 1500: not a part of what was picked up (closeTakes)
  }
  return gives;
}
export const listed = (g: ListedGive): ListedGive => ({ ...(g.k ? { k: g.k } : {}), id: g.id, n: g.n, ...(g.line ? { line: true } : {}) });

/** Adds to a record's list of gives or raises, the newest kept. */
export const listMore = <T>(had: T[] | undefined, more: readonly T[]): T[] => [...(had ?? []), ...more].slice(-MAX_OWED);

/** At a join: the record counts these, and the page reports each once more (it had it unheard, or adds it now). */
export function creditListed(p: Player, gives: readonly ListedGive[] | undefined): void {
  for (const g of gives ?? []) {
    const sc = g.line ? (p.lineCredited ??= new Map()) : (p.serverCredited ??= new Map()), lc = g.id.toLowerCase();
    sc.set(lc, (sc.get(lc) ?? 0) + g.n);
  }
}

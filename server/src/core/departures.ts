// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-513: THE REDECLARE DUPE. The inventory is client-declared (playerstate.ts handleInventory).
// A trade give, a drop and a put take the item off the server's copy of the pack when the server
// executes them; a modified client then waits out the trade's hold and declares its old pack, item
// included. With no server-seen source that gain used to be paid from the inventory budget
// (INV_BUDGET: any single item, or up to 40k gold, per refill): a duplicate every minute.
//
// This module remembers, per character, what left the pack by a SERVER-EXECUTED transfer (trade
// give, drop, put / sale into a container) for DEPARTURE_MS, net of what came back the same
// server-seen ways (a trade receive, a take, a pickup of a placed object, a put given back). When
// a later declaration gains an id beyond every server-seen credit (budgetInventory's `unexplained`),
// the part of that gain up to the outstanding departure is a REDECLARE:
//   observe (default): it lands as before (paid from the budget) and is counted
//                      (omwmp_item_redeclared_total{mode,basis}); the departure is spent;
//   enforce:           it is refused outright -- not paid, not held for a later payout -- and the
//                      account is flagged; the departure stays outstanding, so declaring it again
//                      is refused again until the window ends;
//   off:               nothing is recorded.
// `basis` says what an honest explanation could have been: a client-reported credit of that id
// (a barter buy, a script grant, a harvest: client_credit), a quest/merchant gold hint (gold_hint),
// gold leaving in the same declaration (gold_fell: a purchase the server does not see), or none.
// A playtest in observe yields exactly the counts that enforce would have refused, split by how
// likely each was honest; moving to enforce is the maintainer's decision (DECISIONS OT3-421).
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { metrics } from '../metrics';
import { log } from '../log';
import type { Player } from './players';

export type RedeclareMode = 'enforce' | 'observe' | 'off';
export type RedeclareBasis = 'none' | 'client_credit' | 'gold_hint' | 'gold_fell';

export const DEPARTURE_MS = 60 * 60_000; // how long a departure is remembered
export const MAX_IDS_PER_CHAR = 256;     // ids kept per character (oldest dropped first)
export const MAX_CHARS = 5_000;          // characters with a ledger (oldest dropped first)
const LOG_EVERY_MS = 10_000;             // per character

// OT3-1522 (finding 080): A WAY BACK THAT LANDS AFTER THE DECLARATION. A drop or a put leaves the
// pack by a server-executed move, and its way back (a take from that chest, a pickup of that drop)
// is a request on the cell's lane: the client's 2 s inventory declaration can reach the server
// first (takesinflight.ts OT3-886, "the other order"). That declaration then gained an id with an
// outstanding departure and nothing server-seen behind it yet, and observe counted it as a
// redeclare at once: an honest "put the katana in the barrel, take it back" logged item.redeclared
// (live: 2 of the 5 warns, basis none; the rest are consistent with it). So the part of an observed
// redeclare that a drop/put departure covers is HELD for OVERTAKE_MS: the take or pickup landing
// on the declaration's stored gain (server.ts valueMoved, spendDeclaredAhead) withdraws it; one
// that never comes counts it, late. A trade's departure has no lagging way back (the receive is
// server-executed with the give): counted at once, as before. Enforce is unchanged (it refuses at
// the declaration; the take that lands later credits the doc by its own path).
export const OVERTAKE_MS = 30_000; // takesinflight.ts TAKE_IN_FLIGHT_MS
interface Held { n: number; at: number; out: number; basis: RedeclareBasis; account?: string; name?: string }
interface Entry { n: number; at: number; moved?: number }
/** A trade ledger row (core/trade.ts LedgerEntry), as far as rebuild() reads it. */
export interface TradeRow { id: number; ts: number; reason?: string;
  a?: { char?: string; gave?: { id: string; n: number }[] }; b?: { char?: string; gave?: { id: string; n: number }[] } }
interface CharLedger { ids: Map<string, Entry>; lastLogAt: number; held?: Map<string, Held> }

export class Departures {
  mode: RedeclareMode = 'observe';
  private chars = new Map<string, CharLedger>();

  /** OT3-1523: enforce's held redeclare whose way back never came: the server flags it then. */
  onLate?: (r: { charId: string; account?: string; id: string; n: number; basis: RedeclareBasis }) => void;

  reset(): void { this.chars.clear(); this.mode = 'observe'; }

  /** What of `id` an observed redeclare holds back for its way back (OT3-1522). Read-only. */
  heldBack(p: Player, id: string): number {
    return (p.charId ? this.chars.get(p.charId)?.held?.get(id.toLowerCase())?.n : 0) ?? 0;
  }

  private ledger(charId: string, create: boolean): CharLedger | undefined {
    let l = this.chars.get(charId);
    if (!l && create) {
      if (this.chars.size >= MAX_CHARS) this.chars.delete(this.chars.keys().next().value!);
      l = { ids: new Map(), lastLogAt: 0 };
      this.chars.set(charId, l);
    }
    return l;
  }

  /** `n` of `id` left `p`'s pack by a server-executed transfer (trade give, drop, put).
   *  `moved`: a drop or a put, whose way back (a take, a pickup) may land after a declaration. */
  depart(p: Player, id: string, n: number, now = Date.now(), moved = false): void {
    if (this.mode === 'off' || p.system === true || !p.charId || !(n > 0)) return;
    this.departChar(p.charId, id, n, now, moved);
  }
  private departChar(charId: string, id: string, n: number, now: number, moved = false): void {
    const l = this.ledger(charId, true)!;
    const lid = id.toLowerCase();
    const e = l.ids.get(lid);
    const fresh = e !== undefined && now - e.at <= DEPARTURE_MS;
    const live = fresh ? e.n : 0;
    const wasMoved = fresh ? Math.min(e.n, e.moved ?? 0) : 0;
    l.ids.delete(lid); // re-inserted last: the map's order is oldest-touched first
    if (l.ids.size >= MAX_IDS_PER_CHAR) l.ids.delete(l.ids.keys().next().value!);
    const m = wasMoved + (moved ? n : 0);
    l.ids.set(lid, m > 0 ? { n: live + n, at: now, moved: m } : { n: live + n, at: now });
  }

  /** `n` of `id` came back to `p` by a server-seen transfer: it nets a departure off. */
  arrive(p: Player, id: string, n: number): void {
    if (p.system === true || !p.charId || !(n > 0)) return;
    this.arriveChar(p.charId, id, n);
  }
  private arriveChar(charId: string, id: string, n: number): void {
    const l = this.ledger(charId, false);
    const lid = id.toLowerCase();
    const e = l?.ids.get(lid);
    if (!l || !e) return;
    if (e.n > n) { e.n -= n; if (e.moved !== undefined) e.moved = Math.min(e.moved, e.n); } else l.ids.delete(lid);
  }

  /** OT3-1522: a take or pickup of `n` of `id` landed on gain a declaration had already stored
   *  (takesinflight.ts spendDeclaredAhead): the redeclare held for it was that way back. */
  overtaken(p: Player, id: string, n: number): void {
    if (p.system === true || !p.charId || !(n > 0)) return;
    const held = this.chars.get(p.charId)?.held;
    const lid = id.toLowerCase();
    const h = held?.get(lid);
    if (!held || !h) return;
    if (h.n > n) h.n -= n; else held.delete(lid);
    metrics.itemRedeclareWithdrawn.inc();
  }

  /** Counts the held redeclares whose way back never came (OT3-1522). `all`: at shutdown. */
  sweep(now = Date.now(), all = false): void {
    for (const [charId, l] of this.chars) {
      if (!l.held) continue;
      for (const [id, h] of l.held) {
        if (!all && now - h.at < OVERTAKE_MS) continue;
        l.held.delete(id);
        this.count(charId, l, id, h.n, h.out, h.basis, h.account, h.name, now, true);
        if (this.mode === 'enforce') this.onLate?.({ charId, account: h.account, id, n: h.n, basis: h.basis });
      }
      if (l.held.size === 0) delete l.held;
    }
  }

  private count(charId: string, l: CharLedger, id: string, n: number, out: number, basis: RedeclareBasis,
    account: string | undefined, name: string | undefined, now: number, late = false): void {
    metrics.itemRedeclared.inc({ mode: this.mode, basis });
    metrics.itemRedeclaredCount.inc({ mode: this.mode }, n);
    if (now - l.lastLogAt >= LOG_EVERY_MS) {
      l.lastLogAt = now;
      log('warn', 'item.redeclared', { char: charId, account, player: name, item: id, n,
        departed: out, basis, mode: this.mode, note: this.mode === 'enforce' ? 'refused' : 'observe only: it landed',
        ...(late ? { late: true } : {}) });
    }
  }

  /** What of `id` left `p`'s pack within the window and has not come back. Read-only. */
  outstanding(p: Player, id: string, now = Date.now()): number {
    const e = p.charId ? this.chars.get(p.charId)?.ids.get(id.toLowerCase()) : undefined;
    return e && now - e.at <= DEPARTURE_MS ? e.n : 0;
  }

  /**
   * One declaration gains `unexplained` of `id` beyond every server-seen credit. Returns how much
   * of it to REFUSE (always 0 unless enforce). Counts every redeclare in every mode but off.
   */
  judge(p: Player, id: string, unexplained: number, basis: RedeclareBasis, now = Date.now(),
    out?: { withheld: number }): number {
    if (out) out.withheld = 0;
    if (this.mode === 'off' || p.system === true || !p.charId || !(unexplained > 0)) return 0;
    const outN = this.outstanding(p, id, now);
    if (outN <= 0) return 0;
    const suspect = Math.min(outN, unexplained);
    const l = this.chars.get(p.charId)!;
    this.sweep(now);
    // What a drop/put departure covers is held for its way back (OT3-1522); the rest (a trade's)
    // is counted now.
    const lid = id.toLowerCase();
    const hold = Math.min(suspect, l.ids.get(lid)?.moved ?? 0);
    if (suspect - hold > 0) this.count(p.charId, l, id, suspect - hold, outN, basis, p.accountKey, p.name, now);
    if (this.mode === 'enforce') {
      // OT3-1523 (finding 081): enforce WITHHOLDS the held part -- not stored, not refused to the
      // client, not flagged -- like a take in flight (playerstate OT3-736): the take or pickup
      // that lands credits the doc itself (valueMoved) and withdraws the hold; one that never comes
      // is counted and flagged late (onLate). The departure stays outstanding, so every later
      // snapshot of the same gain is withheld again: the hold is the snapshot's (max), not a sum.
      if (hold > 0) {
        const held = (l.held ??= new Map());
        const h = held.get(lid);
        held.set(lid, h ? { ...h, n: Math.max(h.n, hold) } : { n: hold, at: now, out: outN, basis, account: p.accountKey, name: p.name });
        if (out) out.withheld = hold;
      }
      return suspect;
    }
    if (hold > 0) {
      const held = (l.held ??= new Map());
      const h = held.get(lid);
      held.set(lid, h ? { ...h, n: h.n + hold } : { n: hold, at: now, out: outN, basis, account: p.accountKey, name: p.name });
    }
    // It landed, so this departure is spent (a later honest gain is not counted twice).
    this.arrive(p, id, suspect);
    return 0;
  }

  // OT3-547: ACROSS A GRACEFUL RESTART. The ledger was memory only, so a restart (every deploy,
  // announced minutes ahead by /restart) forgot every departure: give a stack away, wait out the
  // countdown, declare the old pack in the new process, and the check never saw it (observe: not
  // counted, so the OT3-421 evidence missed exactly the deploy window; enforce: it landed). Like
  // resume tickets and downs (server.ts close), the live entries go to a file at shutdown and the
  // next boot reads it once. Timestamps are wall clock: the downtime counts toward the window.
  // A crash writes nothing (the ledger is then empty, as before).
  save(path: string, now = Date.now(), keepEmpty = false): number {
    const rows: [string, [string, number, number][]][] = [];
    let n = 0;
    for (const [c, l] of this.chars) {
      const ids: [string, number, number][] = [];
      for (const [id, e] of l.ids) if (now - e.at <= DEPARTURE_MS && e.n > 0) ids.push([id, e.n, e.at]);
      if (ids.length) { rows.push([c, ids]); n += ids.length; }
    }
    // keepEmpty (OT3-673, the server's close): the file itself says "this process closed", so
    // the next boot does not take a clean stop with nothing outstanding for a crash (rebuild).
    if (rows.length === 0 && !keepEmpty) { try { unlinkSync(path); } catch { /* none */ } return 0; }
    writeFileSync(path, JSON.stringify({ v: 1, chars: rows }), { mode: 0o600 });
    return n;
  }

  // OT3-673: AFTER A CRASH. Nothing above was written (the file is written at close), so the
  // next process knew of no departure: a giver could declare a traded item back unseen (observe:
  // not counted; enforce: it landed). The trades themselves are on disk, though: each swap's
  // ledger row (trades.db) is written with its two docs. With no file from a clean close, the
  // server replays the rows of the window in order -- what each side gave departs, what it
  // received arrives, a server charge departs -- and holds the result as if it had never stopped.
  // Drops and puts are not in that ledger: a redeclare of those across a crash is still unseen
  // (KNOWN-LIMITS-V2 OT3-557). A character this process already holds entries for is left as it
  // is (a second server in one process, as in the test suite).
  rebuild(rows: Iterable<TradeRow>, now = Date.now()): number {
    if (this.mode === 'off') return 0;
    const fresh = new Departures();
    const items = (v: unknown): { id: string; n: number }[] => (Array.isArray(v) ? v : [])
      .filter((i): i is { id: string; n: number } => typeof i?.id === 'string' && i.id !== '' && Number.isInteger(i?.n) && i.n > 0);
    const char = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' && !v.startsWith('server:') && !v.startsWith('mail:') ? v : undefined);
    for (const e of rows) {
      if (!e || !Number.isFinite(e.ts) || now - e.ts > DEPARTURE_MS || e.ts > now + 60_000) continue;
      const trade = e.id > 0 && e.reason === undefined;
      // OT3-650: a letter's send is a charge (the sender's pack lost it); its collect is an
      // arrival for the recipient (core/trade.ts escrowOut/escrowIn).
      const mailIn = e.id === 0 && typeof e.reason === 'string' && (e.reason.startsWith('mail: collect ') || e.reason.startsWith('refund: ')); // OT3-3807: a fare given back
      if (mailIn) {
        const to = char(e.b?.char);
        if (to) for (const i of items(e.a?.gave)) fresh.arriveChar(to, i.id, i.n);
        continue;
      }
      const charge = e.id === 0 && typeof e.reason === 'string' && (e.reason.startsWith('charge: ') || e.reason.startsWith('mail: send '));
      if (!trade && !charge) continue; // a staff restoration, a helper reward, quest loot: no pack lost anything
      const a = char(e.a?.char), b = char(e.b?.char);
      for (const [from, gave, to] of [[a, items(e.a?.gave), b], [b, items(e.b?.gave), a]] as const) {
        if (!from || (charge && from !== a)) continue;
        for (const i of gave) {
          fresh.departChar(from, i.id, i.n, e.ts);
          if (trade && to) fresh.arriveChar(to, i.id, i.n);
        }
      }
    }
    let n = 0;
    for (const [c, l] of fresh.chars) {
      if (this.chars.has(c)) continue;
      for (const [id, e] of l.ids) { this.departChar(c, id, e.n, e.at); n++; }
    }
    return n;
  }

  /** Read once and delete (a file left behind must not be replayed by a later boot). */
  load(path: string, now = Date.now()): number {
    if (!existsSync(path)) return 0;
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { raw = null; }
    try { unlinkSync(path); } catch { /* already gone */ }
    const chars = (raw as { v?: unknown; chars?: unknown } | null)?.chars;
    if ((raw as { v?: unknown } | null)?.v !== 1 || !Array.isArray(chars)) return 0;
    let n = 0;
    for (const row of chars.slice(-MAX_CHARS)) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || row[0] === '' || !Array.isArray(row[1])) continue;
      for (const e of (row[1] as unknown[]).slice(-MAX_IDS_PER_CHAR)) {
        if (!Array.isArray(e) || typeof e[0] !== 'string' || !(Number(e[1]) > 0) || !Number.isFinite(e[2])) continue;
        const at = Number(e[2]);
        if (now - at > DEPARTURE_MS || at > now + 60_000) continue;
        const l = this.ledger(row[0], true)!;
        if (l.ids.size >= MAX_IDS_PER_CHAR) l.ids.delete(l.ids.keys().next().value!);
        l.ids.set(e[0].toLowerCase(), { n: Math.floor(Number(e[1])), at });
        n++;
      }
    }
    return n;
  }
}

/** The process's one ledger (like `itemSources`). */
export const departures = new Departures();

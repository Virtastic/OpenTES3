// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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
import { metrics } from '../metrics';
import { log } from '../log';
import type { Player } from './players';

export type RedeclareMode = 'enforce' | 'observe' | 'off';
export type RedeclareBasis = 'none' | 'client_credit' | 'gold_hint' | 'gold_fell';

export const DEPARTURE_MS = 60 * 60_000; // how long a departure is remembered
export const MAX_IDS_PER_CHAR = 256;     // ids kept per character (oldest dropped first)
export const MAX_CHARS = 5_000;          // characters with a ledger (oldest dropped first)
const LOG_EVERY_MS = 10_000;             // per character

interface Entry { n: number; at: number }
interface CharLedger { ids: Map<string, Entry>; lastLogAt: number }

export class Departures {
  mode: RedeclareMode = 'observe';
  private chars = new Map<string, CharLedger>();

  reset(): void { this.chars.clear(); this.mode = 'observe'; }

  private ledger(charId: string, create: boolean): CharLedger | undefined {
    let l = this.chars.get(charId);
    if (!l && create) {
      if (this.chars.size >= MAX_CHARS) this.chars.delete(this.chars.keys().next().value!);
      l = { ids: new Map(), lastLogAt: 0 };
      this.chars.set(charId, l);
    }
    return l;
  }

  /** `n` of `id` left `p`'s pack by a server-executed transfer (trade give, drop, put). */
  depart(p: Player, id: string, n: number, now = Date.now()): void {
    if (this.mode === 'off' || p.system === true || !p.charId || !(n > 0)) return;
    const l = this.ledger(p.charId, true)!;
    const lid = id.toLowerCase();
    const e = l.ids.get(lid);
    const live = e && now - e.at <= DEPARTURE_MS ? e.n : 0;
    l.ids.delete(lid); // re-inserted last: the map's order is oldest-touched first
    if (l.ids.size >= MAX_IDS_PER_CHAR) l.ids.delete(l.ids.keys().next().value!);
    l.ids.set(lid, { n: live + n, at: now });
  }

  /** `n` of `id` came back to `p` by a server-seen transfer: it nets a departure off. */
  arrive(p: Player, id: string, n: number): void {
    if (p.system === true || !p.charId || !(n > 0)) return;
    const l = this.ledger(p.charId, false);
    const lid = id.toLowerCase();
    const e = l?.ids.get(lid);
    if (!l || !e) return;
    if (e.n > n) e.n -= n; else l.ids.delete(lid);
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
  judge(p: Player, id: string, unexplained: number, basis: RedeclareBasis, now = Date.now()): number {
    if (this.mode === 'off' || p.system === true || !p.charId || !(unexplained > 0)) return 0;
    const out = this.outstanding(p, id, now);
    if (out <= 0) return 0;
    const suspect = Math.min(out, unexplained);
    metrics.itemRedeclared.inc({ mode: this.mode, basis });
    metrics.itemRedeclaredCount.inc({ mode: this.mode }, suspect);
    const l = this.chars.get(p.charId)!;
    if (now - l.lastLogAt >= LOG_EVERY_MS) {
      l.lastLogAt = now;
      log('warn', 'item.redeclared', { char: p.charId, account: p.accountKey, player: p.name, item: id, n: suspect,
        departed: out, basis, mode: this.mode, note: this.mode === 'enforce' ? 'refused' : 'observe only: it landed' });
    }
    if (this.mode === 'enforce') return suspect;
    // Observe: it landed, so this departure is spent (a later honest gain is not counted twice).
    this.arrive(p, id, suspect);
    return 0;
  }
}

/** The process's one ledger (like `itemSources`). */
export const departures = new Departures();

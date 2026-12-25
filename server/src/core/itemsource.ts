// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278 (re-ticket pending): WHERE DID THAT ITEM COME FROM? An OBSERVE-ONLY attributor.
//
// A character's inventory is DECLARED by its client (PlayerInventory, playerstate.ts). The server
// drops unknown ids and caps counts and gold growth, and otherwise takes any known item
// appearing. This module never refuses anything and never touches the record: it MEASURES how
// many count increases have a server-seen source, so a test-hook `give` (or a modified client)
// stands out on /metrics, in the log and on the admin character list before anything enforces.
//
// How: the events the server already handles leave CREDITS in a small per-character ring
// (`credit()`): a loose item taken (ObjectTakeRequest ok), a container / corpse / merchant-stock
// take (ContainerOpRequest ok), a server-executed trade, an AdminGive (staff /give, plugin and
// helper rewards), a JournalEntry (dialogue/quest rewards: the server never sees the
// player->AddItem itself, so a journal write opens a short wildcard window), a merchant purse
// going UP (the player paid: a purchase). OT3-314: and what the client reports itself
// (reportCredits): the record id of a content pickup, a BarterDone's bought items, an ItemGain's
// script grants (dialogue results, quest scripts), harvests and brews. Each count increase an accepted declaration shows
// (`observe()`) is matched against credits from the last CREDIT_BACK_MS; what is left waits
// PENDING_MS for a credit that arrives after the report (the 2 s diff and the event race), and is
// then `unexplained`.
//
// Classes (the metric's `result`):
//   explained                  a credit (or a known-benign class: chargen, bound_*, an
//                              engine-minted id, the first declaration of a character) covers it;
//   unobservable-source-likely no credit, but a SOUND cheap heuristic says a legitimate source the
//                              server cannot see did it: gold fell in the same declaration, or a
//                              merchant purse rose within the window (purchase);
//   unexplained                nothing at all.
// Wildcard credits (a content-ref pickup from an older client names no record id; a journal
// reward from an older client names none) explain any id, a bounded number of times: they are the
// main hole a cheat could ride. OT3-314: each `explained` is also counted by what it rests on
// (omwmp_item_explained_total{basis=exact|wildcard|class}).
//
// THE INVARIANT (OT3-314): A CREDIT CLASSIFIES, IT NEVER GRANTS. Nothing here is read by the
// code that accepts or refuses a declaration (playerstate.ts handleInventory runs its caps before
// observe() and never asks this module anything), so a credit -- server-seen or client-reported
// -- can at most move an increase from `unexplained` to `explained`. It cannot make a refused
// declaration land, raise a cap, add an item, or outlive CREDIT_BACK_MS. That is why a CLIENT
// may report credits at all (reportCredits: the record id it picked up, what a barter moved, what
// a script gave it): a lying client gains a cleaner tally, never an item, and every client
// report is held to a per-character budget so it cannot flush the ring of the server-seen ones.
import { metrics } from '../metrics';
import { log } from '../log';
import type { Player } from './players';
import { isChargenCell } from './movement';

export type ItemSourceMode = 'observe' | 'off';
export type CreditKind = 'pickup' | 'container' | 'trade' | 'staff' | 'reward' | 'quest' | 'script' | 'purchase'
  | 'sale' // OT3-278: a merchant purse fell (the player was paid) -- carries the gold amount
  | 'barter' | 'grant' | 'harvest' | 'alchemy' // OT3-314: client-reported (reportCredits)
  | 'minted' // finding 399: this character's RecordCreate was acked (m7.ts): its first brew / enchant
  | 'returned'; // findings 059, 902: a refused drop or put the client put back into the pack (classification only)
export type ItemResult = 'explained' | 'unobservable-source-likely' | 'unexplained';
/** OT3-314: what an `explained` rests on (exact id, a wildcard, or a benign class). */
export type ExplainBasis = 'exact' | 'wildcard' | 'class';

export const CREDIT_BACK_MS = 30_000; // the same window economy.ts gives a gold hint
/** OT3-629: a CONJURED bound record (Bound Dagger's bound_dagger, ...): it lives as long as the
 *  effect that made it, so it is never a possession -- not in the pack, not a credit, not a stored
 *  equipment slot. Retail names every one bound_* (the sMagicBound*ID GMSTs). */
export function isConjuredBound(id: string): boolean { return id.toLowerCase().startsWith('bound_'); }
/** Finding 073: A GOLD PILE IS gold_001 IN THE PACK. The world's gold refs are gold_005, gold_010,
 *  gold_025 and gold_100; a take of one (ActionTake, InventoryWindow::pickUpObject: Class::isGold,
 *  count *= value) adds count x value of gold_001 to the inventory, and gold_005..gold_100 never
 *  appear there. A pickup credit named the ref's record and one unit, so it never matched the gold
 *  the declaration showed (live 2026-12-03: two gold_025 piles in Seyda Neen, 50 gold unexplained,
 *  both credits left unspent). Every credit is therefore kept in pack units. Retail's pile values
 *  are their suffixes (Gold_005 = 5 ... Gold_100 = 100). */
export function goldUnits(id: string | undefined, n: number): { id: string | undefined; n: number } {
  const m = id === undefined ? null : /^gold_(005|010|025|100)$/i.exec(id);
  return m ? { id: 'gold_001', n: n * Number(m[1]) } : { id, n };
}
/** Finding 399: units a just-acked record of the character's own may arrive as. The engine makes
 *  the first brews of a new potion (or a new enchanted item) under its local record id, whose
 *  ItemGain names an id no content defines and is dropped; the ack names the server id the pack
 *  then declares. The credit expires with the rest (CREDIT_BACK_MS), and it is classification only (THE INVARIANT).
 *  Finding 1694: not eight: the alchemy window brews as many as its number says in one frame, and a quiver is
 *  enchanted whole. */
export const MINT_CREDIT_N = 1000;
export const PENDING_MS = 10_000;     // a credit may land this long after the declaration
export const RING = 32;               // credits kept per character
export const MAX_PENDING = 16;        // unmatched increases held per character
export const MAX_CHARS = 5_000;       // characters with a tally (oldest dropped first)
const WILDCARD_USES: Partial<Record<CreditKind, number>> = { pickup: 1, quest: 4, purchase: 8 };
const LOG_EVERY_MS = 10_000;          // per character
const LOG_PER_MINUTE = 30;            // whole process
const LAST_CREDITS = 5;
// OT3-314: client-reported credits per character per minute (entries, not messages), and the
// largest count one entry may name. A real session reports a few per minute (a barter, a quest
// reward, a pickup); a client over budget loses the excess, never the declaration.
export const REPORT_ENTRIES_PER_MIN = 60;
export const REPORT_MAX_N = 1000;

interface Credit { kind: CreditKind; id: string | undefined; n: number; at: number; cellKey: string | undefined; client?: boolean }
interface Pending { id: string; n: number; at: number; cellKey: string | undefined; value: number | undefined }
interface CharState {
  ring: (Credit | undefined)[];
  head: number;
  pending: Pending[];
  unexplained: number;
  unexplainedCount: number;
  unexplainedValue: number;
  likely: number;
  explained: number;
  explainedExact: number;
  explainedWildcard: number;
  budget: { at: number; n: number };
  lastLogAt: number;
  suppressed: number;
  accountKey: string;
}

export interface ItemSourceTally {
  unexplained: number; unexplainedItems: number; unexplainedValue: number; likely: number; explained: number;
  explainedExact: number; explainedWildcard: number; // OT3-314 (the rest of `explained` is a benign class)
}

const isGenerated = (id: string) => id.startsWith('$') || id.startsWith('generated:');

export class ItemSources {
  mode: ItemSourceMode = 'observe';
  /** Base value of a record, when the server has record data (it does not today: esm.ts reads headers). */
  valueOf: ((id: string) => number | undefined) | undefined = undefined;
  private chars = new Map<string, CharState>();
  private logWindow = { at: 0, n: 0 };

  reset(): void { this.chars.clear(); this.logWindow = { at: 0, n: 0 }; this.mode = 'observe'; this.valueOf = undefined; }

  private state(charId: string, accountKey: string): CharState {
    let s = this.chars.get(charId);
    if (!s) {
      if (this.chars.size >= MAX_CHARS) this.chars.delete(this.chars.keys().next().value!);
      s = { ring: new Array(RING), head: 0, pending: [], unexplained: 0, unexplainedCount: 0, unexplainedValue: 0,
        likely: 0, explained: 0, explainedExact: 0, explainedWildcard: 0, budget: { at: 0, n: 0 },
        lastLogAt: 0, suppressed: 0, accountKey };
      this.chars.set(charId, s);
    }
    return s;
  }

  /** A server-seen event that can raise `p`'s count of `id` (undefined id = any record). */
  credit(p: Player, kind: CreditKind, id: string | undefined, n: number, cellKey?: string, now = Date.now(), client = false): void {
    if (this.mode === 'off' || p.system === true || !p.charId) return;
    const s = this.state(p.charId, p.accountKey);
    ({ id, n } = goldUnits(id, n));
    const lid = id?.toLowerCase();
    const uses = lid === undefined ? (WILDCARD_USES[kind] ?? 1) : Math.max(1, Math.floor(n));
    // A credit that arrives after the declaration settles what is waiting for it first.
    let left = uses;
    for (let i = 0; i < s.pending.length && left > 0; i++) {
      const pd = s.pending[i]!;
      if (now - pd.at > PENDING_MS) continue;
      if (lid !== undefined && pd.id !== lid) continue;
      const take = lid === undefined ? pd.n : Math.min(pd.n, left);
      pd.n -= take;
      left -= lid === undefined ? 1 : take;
      if (pd.n === 0) {
        s.pending.splice(i--, 1);
        this.count(s, 'explained', kind, lid === undefined ? 'wildcard' : 'exact');
      }
    }
    if (left <= 0) return;
    const slot = s.ring[s.head];
    if (slot) { slot.kind = kind; slot.id = lid; slot.n = left; slot.at = now; slot.cellKey = cellKey; slot.client = client; }
    else s.ring[s.head] = { kind, id: lid, n: left, at: now, cellKey, client };
    s.head = (s.head + 1) % RING;
  }

  /**
   * OT3-1022: `n` of `id` the SERVER itself wrote into `p`'s record (a container take or a pickup
   * landing, server.ts valueMoved; a trade or a letter's escrow). The record holds them now, so
   * the next declaration shows no gain for them, and a credit for them left in the ring explained
   * a gain it never brought: serverCredit() counted it for 30 s, so a declaration that overtook
   * the NEXT take of the id (OT3-886's order, or OT3-736's with that take in flight) stored the
   * gain as explained, noted nothing ahead, deferred nothing -- and that take landed and credited
   * the record again (s1030 leg 2 round 2: a petty gem put away and taken back, 3 on the record
   * of a pack holding 2). A modified client needed no take at all: the same count declared again
   * inside the window was stored as explained. Spent here, newest first (the credit the landing
   * op left a moment ago), server-seen credits only. Returns how many units it spent.
   */
  applied(p: Player, id: string, n: number, now = Date.now()): number {
    if (p.system === true || !p.charId || n <= 0) return 0;
    const s = this.chars.get(p.charId);
    if (!s) return 0;
    const g = goldUnits(id, n);
    const lid = g.id!.toLowerCase();
    const scale = Math.floor(g.n) / Math.max(1, Math.floor(n)); // spent units are reported in the caller's units
    let need = Math.floor(g.n);
    for (let k = 1; k <= RING && need > 0; k++) {
      const c = s.ring[(s.head - k + RING) % RING];
      if (!c || c.client || c.id !== lid || c.n <= 0 || now - c.at > CREDIT_BACK_MS) continue;
      if (c.kind === 'purchase' || c.kind === 'quest') continue;
      const t = Math.min(c.n, need);
      c.n -= t;
      need -= t;
    }
    return Math.floor((Math.floor(g.n) - need) / scale);
  }

  /**
   * OT3-314: credits a CLIENT reported (the record id it picked up, what a barter moved, what a
   * script gave it). Same effect as credit() -- classification only, see THE INVARIANT above --
   * but budgeted: at most REPORT_ENTRIES_PER_MIN entries per character per minute, each entry's
   * count capped at REPORT_MAX_N, an entry without a usable id or count dropped. Returns how
   * many entries were taken.
   */
  reportCredits(p: Player, kind: CreditKind, items: readonly { id: string; n: number }[], cellKey?: string, now = Date.now()): number {
    if (this.mode === 'off' || p.system === true || !p.charId) return 0;
    const s = this.state(p.charId, p.accountKey);
    if (now - s.budget.at >= 60_000) s.budget = { at: now, n: 0 };
    let taken = 0;
    for (const it of items) {
      if (typeof it.id !== 'string' || it.id === '' || !Number.isInteger(it.n) || it.n < 1) {
        metrics.itemCreditReports.inc({ kind, result: 'invalid' });
        continue;
      }
      if (s.budget.n >= REPORT_ENTRIES_PER_MIN) {
        metrics.itemCreditReports.inc({ kind, result: 'over_budget' });
        continue;
      }
      s.budget.n++;
      taken++;
      metrics.itemCreditReports.inc({ kind, result: 'accepted' });
      this.credit(p, kind, it.id, Math.min(it.n, REPORT_MAX_N), cellKey, now, true);
    }
    return taken;
  }

  /**
   * One ACCEPTED declaration: `before` the stored counts, `after` the new ones. Read-only on both.
   * The no-increase path allocates nothing.
   */
  observe(p: Player, before: ReadonlyMap<string, number>, after: readonly { id: string; n: number }[], now = Date.now()): void {
    if (this.mode === 'off' || p.system === true || !p.charId) return;
    const s0 = this.chars.get(p.charId);
    if (s0) this.settle(p.charId, s0, now);
    let goldDelta = -(before.get('gold_001') ?? 0); // gold all spent unless it is still listed
    let anyGain = false;
    for (let i = 0; i < after.length; i++) {
      const e = after[i]!;
      const d = e.n - (before.get(e.id) ?? 0);
      if (e.id === 'gold_001') goldDelta = d;
      if (d > 0) anyGain = true;
    }
    if (!anyGain) return;
    // The first declaration a character makes (chargen kit, or a doc that had none) is the baseline.
    const baseline = before.size === 0;
    const s = s0 ?? this.state(p.charId, p.accountKey);
    for (let i = 0; i < after.length; i++) {
      const e = after[i]!;
      const d = e.n - (before.get(e.id) ?? 0);
      if (d <= 0) continue;
      const id = e.id.toLowerCase();
      if (baseline) { this.count(s, 'explained', 'baseline', 'class'); continue; }
      if (p.inChargen === true) { this.count(s, 'explained', 'chargen', 'class'); continue; }
      // Finding 058: the census office and the prison ship report nothing (objects.lua chargen
      // cells: each character's private opening), so what a character takes there -- the office's
      // silverware, its Firmament book, the barrel's ring -- reaches the server only in the first
      // declarations after the door, with no credit. Likely, never unexplained.
      if (isChargenCell(p.cellKey) || (p.chargenCellLeftAt !== undefined && now - p.chargenCellLeftAt <= CREDIT_BACK_MS)) {
        this.count(s, 'unobservable-source-likely', 'chargen_cell'); continue;
      }
      if (isConjuredBound(id)) { this.count(s, 'explained', 'bound', 'class'); continue; } // conjured, temporary
      if (id === 'werewolfrobe') { this.count(s, 'explained', 'form', 'class'); continue; } // finding 593: the engine's own hide on a werewolf
      if (isGenerated(id)) { this.count(s, 'explained', 'crafted', 'class'); continue; } // brewed / enchanted
      if (id === 'gold_001' && p.goldHint && now - p.goldHint.at <= CREDIT_BACK_MS) { this.count(s, 'explained', `gold_${p.goldHint.source}`, 'class'); continue; }
      const { left, kind, wild } = this.match(s, id, d, now);
      if (left === 0) { this.count(s, 'explained', kind!, wild ? 'wildcard' : 'exact'); continue; }
      // Purchase: the server sees the purse, not the sale. Gold leaving in the same declaration
      // (or a merchant purse that rose within the window) is the sound tell of a barter buy.
      if (id !== 'gold_001' && goldDelta < 0) { this.count(s, 'unobservable-source-likely', 'purchase_gold_fell'); continue; }
      if (id !== 'gold_001' && this.match(s, id, left, now, 'purchase').left === 0) { this.count(s, 'unobservable-source-likely', 'purchase_purse_rose'); continue; }
      if (s.pending.length >= MAX_PENDING) this.unexplained(p.charId, s, { id, n: left, at: now, cellKey: p.cellKey, value: this.valueOf?.(id) }, now);
      else s.pending.push({ id, n: left, at: now, cellKey: p.cellKey, value: this.valueOf?.(id) });
    }
  }

  /**
   * OT3-278 (false-positives F3): how much of `id` the SERVER itself saw arrive for `p` in the last
   * CREDIT_BACK_MS (a container / corpse take, a pickup of a placed object, a trade, a staff give,
   * a reward, a merchant paying out). Read-only: the accepted declaration's observe() spends the
   * same credits. Client-reported credits, wildcards and purchases never count here, so this
   * widens no cap a client can talk itself into (THE INVARIANT above still holds for those).
   */
  serverCredit(p: Player, id: string, now = Date.now()): number {
    const s = p.charId ? this.chars.get(p.charId) : undefined;
    if (!s) return 0;
    const lid = id.toLowerCase();
    let n = 0;
    for (const c of s.ring) {
      if (!c || c.client || c.id !== lid || c.n <= 0 || now - c.at > CREDIT_BACK_MS) continue;
      if (c.kind === 'purchase' || c.kind === 'quest') continue;
      n += c.n;
    }
    return n;
  }

  /**
   * OT3-513: whether `p`'s CLIENT reported a credit naming `id` in the last CREDIT_BACK_MS (a
   * barter buy, a script grant, a harvest). Read-only, and only a LABEL for the redeclare count
   * (core/departures.ts basis): it never widens or narrows what a declaration may store.
   */
  clientCredit(p: Player, id: string, now = Date.now(), kind?: CreditKind): boolean {
    const s = p.charId ? this.chars.get(p.charId) : undefined;
    if (!s) return false;
    const lid = id.toLowerCase();
    for (const c of s.ring) if (c && c.client && c.id === lid && now - c.at <= CREDIT_BACK_MS && (!kind || c.kind === kind)) return true;
    return false;
  }

  /** Expire what waited PENDING_MS: unexplained. Called on each observe and by a periodic sweep. */
  sweep(now = Date.now()): void {
    for (const [charId, s] of this.chars) if (s.pending.length > 0) this.settle(charId, s, now);
  }

  tally(charId: string): ItemSourceTally | undefined {
    const s = this.chars.get(charId);
    return s && { unexplained: s.unexplained, unexplainedItems: s.unexplainedCount, unexplainedValue: s.unexplainedValue,
      likely: s.likely, explained: s.explained, explainedExact: s.explainedExact, explainedWildcard: s.explainedWildcard };
  }

  /** Characters with at least one unexplained increase, worst first (the admin overview). */
  worst(limit = 50): ({ charId: string; account: string } & ItemSourceTally)[] {
    const out: ({ charId: string; account: string } & ItemSourceTally)[] = [];
    for (const [charId, s] of this.chars) if (s.unexplained > 0) out.push({ charId, account: s.accountKey, ...this.tally(charId)! });
    return out.sort((a, b) => b.unexplained - a.unexplained).slice(0, limit);
  }

  private match(s: CharState, id: string, need: number, now: number, only?: CreditKind): { left: number; kind: CreditKind | undefined; wild: boolean } {
    let kind: CreditKind | undefined;
    let wild = false; // any part of it rode a wildcard
    // Exact ids first (newest first), then wildcards: a named credit is spent before a guess.
    for (let pass = 0; pass < 2 && need > 0; pass++) {
      for (let k = 1; k <= RING && need > 0; k++) {
        const c = s.ring[(s.head - k + RING) % RING];
        if (!c || c.n <= 0 || now - c.at > CREDIT_BACK_MS) continue;
        if (only ? c.kind !== only : c.kind === 'purchase') continue;
        if (pass === 0 ? c.id !== id : c.id !== undefined) continue;
        if (pass === 0) { const t = Math.min(c.n, need); c.n -= t; need -= t; } else { c.n -= 1; need = 0; wild = true; }
        kind ??= c.kind;
      }
    }
    return { left: need, kind, wild };
  }

  private settle(charId: string, s: CharState, now: number): void {
    for (let i = 0; i < s.pending.length; i++) {
      const pd = s.pending[i]!;
      if (now - pd.at <= PENDING_MS) continue;
      s.pending.splice(i--, 1);
      this.unexplained(charId, s, pd, now);
    }
  }

  private count(s: CharState, result: ItemResult, source: string, basis?: ExplainBasis): void {
    metrics.itemIncrease.inc({ result, source });
    if (result === 'explained') {
      s.explained++;
      metrics.itemExplained.inc({ basis: basis ?? 'class' });
      if (basis === 'exact') s.explainedExact++;
      else if (basis === 'wildcard') s.explainedWildcard++;
    }
    else if (result === 'unobservable-source-likely') s.likely++;
  }

  private unexplained(charId: string, s: CharState, pd: Pending, now: number): void {
    metrics.itemIncrease.inc({ result: 'unexplained', source: 'none' });
    s.unexplained++;
    s.unexplainedCount += pd.n;
    if (pd.value !== undefined) s.unexplainedValue += pd.value * pd.n;
    if (now - s.lastLogAt < LOG_EVERY_MS) { s.suppressed++; return; }
    if (now - this.logWindow.at >= 60_000) this.logWindow = { at: now, n: 0 };
    if (this.logWindow.n >= LOG_PER_MINUTE) { s.suppressed++; return; }
    this.logWindow.n++;
    s.lastLogAt = now;
    const last: { kind: string; id: string | null; n: number; agoMs: number; cellKey: string | null }[] = [];
    for (let k = 1; k <= RING && last.length < LAST_CREDITS; k++) {
      const c = s.ring[(s.head - k + RING) % RING];
      if (c) last.push({ kind: c.kind, id: c.id ?? null, n: c.n, agoMs: now - c.at, cellKey: c.cellKey ?? null });
    }
    log('warn', 'item.unexplained_increase', {
      char: charId, account: s.accountKey, item: pd.id, delta: pd.n, value: pd.value !== undefined ? pd.value * pd.n : null,
      cellKey: pd.cellKey ?? null, lastCredits: last, suppressed: s.suppressed,
      total: s.unexplained, note: 'observe only: nothing was refused',
    });
    s.suppressed = 0;
  }
}

/** The process's one attributor (like `metrics`): every event site credits it directly. */
export const itemSources = new ItemSources();

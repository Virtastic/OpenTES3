// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 193): AN ITEM HANDED OVER IN DIALOGUE FOR GOLD IS THE CAUSE OF THAT GOLD.
//
// Torasa Aram (the Mournhold museum) buys each unique artifact with one dialogue result:
// `player->RemoveItem "<artifact>" 1` + `player->AddItem "gold_001" 30000`. The server never sees the
// AddItem (a client-side script grant), so 30,000 gold arrived with no server-seen credit: past the
// 20,000 inventory_gold signal (noted as implausible, on the staff list), and a second artifact sold
// within the minute ran past the 40,000 gold bucket and was held with a "held" tell.
//
// The content says which items such a result takes and the most gold it pays for each
// (dialogue-sales.json, tools/scan-quests.mjs dialogueSales). When a declaration shows one of those
// items LEAVING the pack by no server-executed move (a drop, a put or a trade already took it off
// the stored copy, so it is not a declared fall), that fall explains up to its table amount of the
// gold rise in the same declaration or within SALE_MS after it. Each item id explains once per
// character per SALE_REUSE_MS: retail buys each artifact once, and a client that declares the
// artifact back to sell it again gets the normal budget, not this credit.
import type { Player } from './players';

export const SALE_MS = 30_000;
export const SALE_REUSE_MS = 60 * 60_000;
const MAX_PENDING = 16;
const MAX_USED = 64;

interface State { pending: { id: string; gold: number; at: number }[]; used: Map<string, number> }
const states = new WeakMap<Player, State>();

interface DialogueSales {
  now: () => number;
  goldFor: ((id: string) => number | undefined) | undefined;
  noteFell(p: Player, fell: ReadonlyMap<string, number>, now?: number): void;
  spend(p: Player, gold: number, now?: number): number;
  reset(p: Player): void;
}
export const dialogueSales: DialogueSales = {
  now: () => Date.now(),
  /** The most gold one dialogue result pays for this item id (server.ts wires ContentTable.dialogueSaleOf). */
  goldFor: undefined as ((id: string) => number | undefined) | undefined,

  /** Items whose declared count fell (id -> how many), outside any server-executed move. */
  noteFell(p: Player, fell: ReadonlyMap<string, number>, now = dialogueSales.now()): void {
    if (!this.goldFor || fell.size === 0) return;
    let s = states.get(p);
    for (const [id0, n] of fell) {
      if (n <= 0) continue;
      const id = id0.toLowerCase();
      const gold = this.goldFor(id);
      if (!gold || gold <= 0) continue;
      s ??= { pending: [], used: new Map() };
      const usedAt = s.used.get(id);
      if (usedAt !== undefined && now - usedAt < SALE_REUSE_MS) continue;
      if (s.pending.some((e) => e.id === id && now - e.at <= SALE_MS)) continue;
      if (s.pending.length >= MAX_PENDING) s.pending.shift();
      s.pending.push({ id, gold, at: now });
    }
    if (s) states.set(p, s);
  },

  /** Spends recent sales against `gold` of unexplained gold rise; returns how much they explain. */
  spend(p: Player, gold: number, now = dialogueSales.now()): number {
    const s = states.get(p);
    if (!s || gold <= 0) return 0;
    s.pending = s.pending.filter((e) => now - e.at <= SALE_MS);
    let paid = 0;
    while (paid < gold && s.pending.length > 0) {
      const e = s.pending.shift()!;
      paid += Math.min(e.gold, gold - paid);
      for (const [k, at] of s.used) if (now - at >= SALE_REUSE_MS) s.used.delete(k);
      if (s.used.size >= MAX_USED) s.used.delete(s.used.keys().next().value as string);
      s.used.set(e.id, now);
    }
    return paid;
  },

  reset(p: Player): void { states.delete(p); },
};

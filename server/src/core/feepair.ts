// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-668: A SERVICE FEE IS PAID FROM THE PACK. A travel fare, a training session, a spell or a
// repair raises the NPC's purse with no BarterDone behind it, and every travel NPC in
// Morrowind.esm starts with 0 barter gold, so worldstate.ts merchantGold noted every honest trip
// as a merchant_gold_delta anomaly. The fee is now held to the pack instead: a purse rise is
// excused when the server sees the payer's own gold fall by as much within FEE_PAIR_MS, in
// either order (the purse op and the inventory declaration showing the payment travel
// separately: the op at the window's close, the declaration on the 2 s beat). A fee nobody's
// pack paid is noted once the window has passed (at the payer's next declaration or purse op).
//
// Two pools per player:
//  - credit: falls of the pack's gold the server saw that no purse rise has used yet;
//  - owed: the purse rises the pack has not yet been seen to pay for. `paid` is the part a
//    BarterDone already explains (a purchase: never noted, but it soaks up its own fall so the
//    fall cannot excuse a later fee); `fee` is the rest, noted if it is still owed at expiry.
// Every rise uses credit first; every fall pays what is owed first, purchase before fee.
import type { Player } from './players';
import { log } from '../log';

/** How long a purse rise and the pack's fall may be apart and still be one payment. */
export const FEE_PAIR_MS = 30_000;
/** OT3-1063 finding 220: a fall made while talking to an NPC pays that NPC's fee for as long as a
 *  conversation can stay open without a word (quests.ts DIALOGUE_IDLE_MS), plus slack. A service
 *  window sends its purse op only when it closes, so a player who trained (or bought a spell, or
 *  had a repair) and then read the list for more than FEE_PAIR_MS had the fall expire first. */
export const TALK_CREDIT_MS = 5 * 60_000 + 30_000;

function creditLive(c: { at: number; key?: string } | undefined, now: number, key?: string): boolean {
  if (!c) return false;
  const age = now - c.at;
  return age <= FEE_PAIR_MS || (c.key !== undefined && age <= TALK_CREDIT_MS && (key === undefined || key === c.key));
}

export interface FeeOwed { paid: number; fee: number; at: number; cellKey: string; goldDelta: number; goldOrigin?: number }

/** The pack's server-seen gold fell by `n` (playerstate.ts handleInventory). */
export function packGoldFell(p: Player, n: number, now = Date.now()): void {
  if (!(n > 0)) return;
  let left = n;
  const o = p.feeOwed;
  if (o) {
    const a = Math.min(left, o.paid); o.paid -= a; left -= a;
    const b = Math.min(left, o.fee); o.fee -= b; left -= b;
    if (o.paid <= 0 && o.fee <= 0) p.feeOwed = undefined;
  }
  if (left <= 0) return;
  const c = creditLive(p.goldCredit, now) ? p.goldCredit!.n : 0;
  // Finding 220: who the player last talked to (quests.ts dialogue grant): that NPC's fee may come later.
  p.goldCredit = { n: c + left, at: now, ...(p.lastTalkKey !== undefined ? { key: p.lastTalkKey } : {}) };
}

/** A purse rise of `paid + fee` this player made (worldstate.ts merchantGold). `fee` is the part
 *  no BarterDone explains and that would be noted if unpaid; pass 0 for a rise the old rules
 *  never noted (within the merchant's starting purse): it still uses up credit. */
export function purseRose(p: Player, paid: number, fee: number, at: Omit<FeeOwed, 'paid' | 'fee' | 'at'>, now = Date.now(), npcKey?: string): void {
  if (p.goldCredit && !creditLive(p.goldCredit, now, npcKey ?? '')) p.goldCredit = undefined;
  let credit = p.goldCredit?.n ?? 0;
  const a = Math.min(credit, paid); paid -= a; credit -= a;
  const b = Math.min(credit, fee); fee -= b; credit -= b;
  if (p.goldCredit) { if (credit > 0) p.goldCredit.n = credit; else p.goldCredit = undefined; }
  if (paid <= 0 && fee <= 0) return;
  const o = p.feeOwed;
  if (o) { o.paid += Math.max(0, paid); o.fee += Math.max(0, fee); o.cellKey = at.cellKey; o.goldDelta += at.goldDelta; return; }
  p.feeOwed = { paid: Math.max(0, paid), fee: Math.max(0, fee), at: now, ...at };
}

/** The owed fee whose window has passed unpaid (cleared here), to note; undefined when none. */
export function unpaidFee(p: Player, now = Date.now()): FeeOwed | undefined {
  if (p.goldCredit && !creditLive(p.goldCredit, now)) p.goldCredit = undefined;
  const o = p.feeOwed;
  if (!o || now - o.at <= FEE_PAIR_MS) return undefined;
  p.feeOwed = undefined;
  return o.fee > 0 ? o : undefined;
}

/** Note a fee the pack never paid: the same ledger entry and log line as any purse anomaly. */
export function noteUnpaidFee(note: ((accountKey: string, kind: string) => void) | undefined, p: Player, o: FeeOwed): void {
  note?.(p.accountKey, 'merchant_gold_delta');
  log('warn', 'world.merchant_gold_anomaly', { by: p.name, account: p.accountKey, goldDelta: o.goldDelta,
    goldOrigin: o.goldOrigin, unpaid: o.fee, why: 'fee_unpaid', cellKey: o.cellKey });
}

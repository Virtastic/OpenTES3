// OT3-189: where gold enters and leaves player inventories, and which items are being gained
// fastest, so a dupe or an inflation source shows up on /metrics instead of in a forum post.
//
// The inventory is client-declared, so a declaration only says "gold went from A to B". The
// SOURCE is the most recent server-seen event that explains a gold change (a merchant purse
// op, a container take/put of gold, a journal entry, an admin give) within GOLD_HINT_MS;
// nothing recent = 'other'. A dupe therefore lands on 'other' (or on whatever it rode on) as a
// spike. Trades rewrite both docs server-side and are counted where they execute (trade.ts).
// ponytail: last-hint-wins attribution; a sale and a quest reward in the same 30 s both go to
// the later one. Exact per-event accounting needs the client to tag each gold change.

import { metrics } from '../metrics';
import type { Player } from './players';

export type GoldSource = 'loot' | 'merchant' | 'quest' | 'trade' | 'admin' | 'other';
export const GOLD_ID = 'gold_001';
/** OT3-1063 finding 390: the most one record may hold in a pack, as a PlayerInventory declaration
 *  may carry it (core/playerstate.ts MAX_GOLD / MAX_DECLARED_STACK). A server move (trade, mail)
 *  never puts a pack above it: over it, every later declaration of that record is malformed and
 *  the stored count stands for good (spent gold comes back at the next relog). */
export const PACK_GOLD_CAP = 100_000_000;
export const PACK_STACK_CAP = 1_000_000;
export function packCap(id: string): number { return id.toLowerCase() === GOLD_ID ? PACK_GOLD_CAP : PACK_STACK_CAP; }
/** The first record of `inv` (summed per id) above packCap, or undefined. */
export function overPackCap(inv: readonly { id: string; n: number }[]): string | undefined {
  const sum = new Map<string, number>();
  for (const i of inv) sum.set(i.id.toLowerCase(), (sum.get(i.id.toLowerCase()) ?? 0) + i.n);
  for (const [id, n] of sum) if (n > packCap(id)) return id;
  return undefined;
}
export const GOLD_HINT_MS = 30_000;

// OT3-379: lifetime gold into / out of player inventories, every source but player trades
// (those move gold between players). core/econstats.ts turns it into the sink/source ratio.
const flow = { in: 0, out: 0 };
export function goldFlowTotals(): { in: number; out: number } {
  return { in: flow.in, out: flow.out };
}

export function hintGold(p: Player, source: GoldSource, now = Date.now()): void {
  p.goldHint = { source, at: now };
}

// OT3-1063 (finding 156): AN HONEST BUY OF AN ID THAT LEFT THE PACK WITHIN THE HOUR. A trade give,
// a drop or a put is a departure (departures.ts), and the next gain of that id with no server-seen
// source was counted as a redeclare (refused under enforce): 20 iron arrows handed to a friend, then
// 20 bought at the smith, or a stack of bread put in a chest, then bread bought. A purchase IS
// server-seen in part: the merchant's purse rose by what the pack paid (worldstate.ts purse op,
// paired with BarterDone, OT3-539). That gold explains bought units, each priced at least
// BUY_PRICE_FLOOR of the record's base value. Most honest prices are above it (vanilla's
// getBarterOffer); the best buyers can go below it with a trader who is poor at it (Mercantile 100
// and disposition 100 against 25: about a fifth), and are still counted as before. The pool lives PURSE_PAID_MS.
export const PURSE_PAID_MS = 30_000;
export const BUY_PRICE_FLOOR = 0.25;
export function notePursePaid(p: Player, gold: number, now = Date.now()): void {
  if (!(gold > 0)) return;
  const cur = p.pursePaid && now - p.pursePaid.at <= PURSE_PAID_MS ? p.pursePaid.gold : 0;
  p.pursePaid = { gold: cur + gold, at: now };
}
/** Units of an item worth `value` each that the recent purse payments explain; spends their gold.
 *  `value` undefined (no table, an unknown id): none, the gain is judged as before. */
export function spendPursePaid(p: Player, want: number, value: number | undefined, now = Date.now()): number {
  const pool = p.pursePaid;
  if (!(want > 0) || value === undefined || !pool || now - pool.at > PURSE_PAID_MS) return 0;
  const unit = Math.max(1, Math.floor(value * BUY_PRICE_FLOOR));
  const n = Math.min(want, Math.floor(pool.gold / unit));
  if (n > 0) pool.gold -= n * unit;
  return n;
}

// OT3-1063 (finding 2066): ANOTHER ONE OF WHAT WAS SOLD, PICKED UP FROM THE WORLD WITHIN THE HOUR. A basket sold to Arrille, the
// next one taken from a cave's floor: a gain of a departed id, counted as a redeclare (live: six of seven), refused under enforce.
// The pickup IS server-seen: a content ref is granted once a character (worldstate.ts take()). Only its record is the page's word, so
// one pickup explains PICKUP_WORTH of base value at most, unless the server knows the ref (`sure`): what a quest touches
// (phase-refs.json) and, finding 2511, whatever the content places that is worth more (dear-refs.json). It lives PICKUP_MS.
export const PICKUP_MS = 30_000;
export const PICKUP_WORTH = 500;
export function notePickup(p: Player, id: string, n: number, sure: boolean, now = Date.now()): void {
  const at = (p.pickedUp ?? []).filter((e) => now - e.at <= PICKUP_MS);
  at.push({ id, n, sure, at: now });
  p.pickedUp = at.slice(-64);
}
/** Units of `id` (worth `value` each; undefined = not known) that recent pickups explain, at most `want`; spends them. */
export function spendPickup(p: Player, id: string, want: number, value: number | undefined, now = Date.now()): number {
  let left = want;
  for (const e of p.pickedUp ?? []) {
    if (left <= 0) break;
    if (e.id !== id || now - e.at > PICKUP_MS) continue;
    const most = e.sure ? e.n : value === undefined ? 0 : Math.min(e.n, Math.floor(PICKUP_WORTH / Math.max(1, value)));
    const n = Math.min(left, most);
    if (n > 0) { left -= n; e.n = e.sure ? e.n - n : 0; } // a claim is good for one gain
  }
  return want - left;
}

// OT3-1063 (finding 157): AN HONEST BREW OF A POTION ID THAT LEFT THE PACK WITHIN THE HOUR. A brew
// reuses an existing potion record when one matches (OpenMW Alchemy::getRecord), so a potion handed
// to a friend and then brewed again from the same recipe is a gain of a departed id: counted as a
// redeclare (basis client_credit), refused under enforce. The brew IS server-seen in part: its
// ingredients left the pack in the declarations (each brewed potion takes one of each of at least
// two ingredients). The falls of content items with magic effects (ingredients) are pooled
// BREW_FELL_MS, and a gain the client reported as a brew (ItemGain why=alchemy) is explained up to
// the SECOND largest pooled fall; each unit explained spends one of every pooled ingredient.
export const BREW_FELL_MS = 30_000;
export function noteBrewFell(p: Player, fell: ReadonlyMap<string, number>, now = Date.now()): void {
  if (fell.size === 0) return;
  const pool = p.brewFell && now - p.brewFell.at <= BREW_FELL_MS ? p.brewFell.fell : new Map<string, number>();
  for (const [id, n] of fell) if (n > 0) pool.set(id, (pool.get(id) ?? 0) + n);
  p.brewFell = { fell: pool, at: now };
}
/** Units of a brewed potion the pooled ingredient falls explain (at most `want`); spends them. */
export function spendBrewFell(p: Player, potion: string, want: number, now = Date.now()): number {
  const b = p.brewFell;
  if (!(want > 0) || !b || now - b.at > BREW_FELL_MS) return 0;
  b.fell.delete(potion); // the potion's own departure is no ingredient
  const falls = [...b.fell.values()].filter((n) => n > 0).sort((x, y) => y - x);
  const n = Math.min(want, falls[1] ?? 0);
  if (n <= 0) return 0;
  for (const [id, f] of b.fell) { if (f <= n) b.fell.delete(id); else b.fell.set(id, f - n); }
  return n;
}

/** One accepted inventory declaration: count the gold change and every item gained. */
export function countInventory(p: Player, before: Map<string, number>, after: { id: string; n: number }[], now = Date.now()): void {
  for (const { id, n } of after) {
    const gain = n - (before.get(id) ?? 0);
    if (id !== GOLD_ID && gain > 0) metrics.itemMovers.add(id, gain, now);
  }
  const delta = (after.find((i) => i.id === GOLD_ID)?.n ?? 0) - (before.get(GOLD_ID) ?? 0);
  if (delta === 0) return;
  const h = p.goldHint;
  const source: GoldSource = h && now - h.at <= GOLD_HINT_MS ? h.source : 'other';
  if (delta > 0) { metrics.goldIn.inc({ source }, delta); flow.in += delta; }
  else { metrics.goldOut.inc({ source }, -delta); flow.out -= delta; }
}

/** A server-executed trade: each side's gold leaves one inventory and enters the other. */
export function countTrade(offers: { id: string; n: number }[][]): void {
  for (const offer of offers) {
    for (const i of offer) {
      if (i.id !== GOLD_ID) continue;
      metrics.goldOut.inc({ source: 'trade' }, i.n);
      metrics.goldIn.inc({ source: 'trade' }, i.n);
    }
  }
}

/** OT3-379: total, holder count and percentiles over per-character gold (zero balances ignored). */
export function wealthSummary(balances: readonly number[]): { total: number; holders: number; p50: number; p90: number; p99: number; max: number } {
  const v = balances.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  const at = (q: number): number => (v.length ? v[Math.min(v.length - 1, Math.floor(q * v.length))]! : 0);
  return { total: v.reduce((a, b) => a + b, 0), holders: v.length, p50: at(0.5), p90: at(0.9), p99: at(0.99), max: v.length ? v[v.length - 1]! : 0 };
}

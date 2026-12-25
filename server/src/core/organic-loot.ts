// OT3-1063 finding 137 (OT3-1607): A PLANT IS ROLLED FOR EACH CHARACTER, AS VANILLA ROLLS IT AT EACH
// REGROWTH. The scanner (tools/scan-quests.mjs organicLoot) writes organic-loot.json: the levelled
// item lists the organic / respawning containers reach, each such container record's entries, and
// the placed refs of those records. The server rolls a character's own copy of a plant from it when
// it makes the copy (first open, and every open after the 30-day regrowth dropped it); the shared
// row stays as the peer / holder rolled it.
import type { ContainerItems } from '../persist/cellstore';

/** One LEVI record: chance-none (NNAM, 0-100), flags (DATA: 1 Each, 2 AllLevels), entries [id, level]. */
export interface LevList { cn: number; fl: number; e: [string, number][] }
export interface OrganicLoot {
  /** lower-cased LEVI id -> the list */
  lists: Record<string, LevList>;
  /** lower-cased CONT id -> its NPCO entries [count, id] (only containers reaching a levelled list) */
  conts: Record<string, [number, string][]>;
  /** cellKey -> refKey -> lower-cased CONT id */
  refs: Record<string, Record<string, string>>;
  /** OT3-1608 (finding 138): lower-cased NPC_/CREA id -> its restocking levelled entries [count < 0, LEVI id] */
  restock?: Record<string, [number, string][]>;
  /** cellKey -> refKey -> lower-cased actor id, for the actors in `restock` */
  restockRefs?: Record<string, Record<string, string>>;
}

export const LEV_EACH = 1;
export const LEV_ALL_LEVELS = 2;
const MAX_DEPTH = 8;

/** A float in [0, 1): Math.random, or a test's sequence. */
export type Rng = () => number;

/** OpenMW's getLevelledItem (mwmechanics/levelledlist.hpp): chance-none on roll0to99, then the
 *  entries at or below the level -- all of them with AllLevels, else only the highest such level --
 *  one picked at random; a picked levelled list is rolled in turn. undefined = nothing. */
export function rollLevelled(lists: Record<string, LevList>, id: string, level: number, rng: Rng, depth = 0): string | undefined {
  const l = lists[id.toLowerCase()];
  if (!l) return id;
  if (depth > MAX_DEPTH) return undefined;
  if (Math.floor(rng() * 100) < l.cn) return undefined;
  let highest = 0;
  for (const [, lv] of l.e) if (lv > highest && lv <= level) highest = lv;
  const all = (l.fl & LEV_ALL_LEVELS) !== 0;
  const cand = l.e.filter(([, lv]) => level >= lv && (all || lv === highest));
  if (cand.length === 0) return undefined;
  const pick = cand[Math.min(cand.length - 1, Math.floor(rng() * cand.length))]![0];
  return lists[pick.toLowerCase()] ? rollLevelled(lists, pick, level, rng, depth + 1) : pick;
}

/** OpenMW's ContainerStore::fill / addInitialItem: each entry once; a levelled entry with |count| > 1
 *  and the Each flag rolls once per unit, else once for the whole count. Restocking (negative)
 *  counts give |count| units. */
export function rollContainer(entries: readonly [number, string][], lists: Record<string, LevList>, level: number, rng: Rng): ContainerItems {
  const out = new Map<string, { id: string; n: number }>();
  const add = (id: string | undefined, n: number): void => {
    if (!id || n <= 0) return;
    const k = id.toLowerCase();
    const have = out.get(k);
    if (have) have.n += n; else out.set(k, { id, n });
  };
  for (const [count, id] of entries) {
    const n = Math.abs(count);
    const l = lists[id.toLowerCase()];
    if (!l) { add(id, n); continue; }
    if (n > 1 && (l.fl & LEV_EACH) !== 0) for (let i = 0; i < n; i++) add(rollLevelled(lists, id, level, rng), 1);
    else add(rollLevelled(lists, id, level, rng), n);
  }
  return [...out.values()];
}

/** Entries `[count, id]`, ids lower-cased. OT3-1861 (finding 417): the content files write
 *  `Misc_SoulGem_Lesser`, the engine names every item in lower case, and a rolled row is what the
 *  client brings its container to and takes from: one spelling, the engine's. */
const entriesOf = (es: unknown[]): [number, string][] =>
  es.filter((x): x is [number, string] => Array.isArray(x) && typeof x[0] === 'number' && typeof x[1] === 'string')
    .map(([n, id]) => [n, id.toLowerCase()]);

/** The table, read leniently (a bad row is dropped, never thrown). */
export function parseOrganicLoot(raw: unknown): OrganicLoot | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const lists: Record<string, LevList> = {};
  for (const [id, l] of Object.entries((r.lists ?? {}) as Record<string, unknown>)) {
    const v = l as Partial<LevList>;
    if (!v || typeof v.cn !== 'number' || typeof v.fl !== 'number' || !Array.isArray(v.e)) continue;
    lists[id.toLowerCase()] = { cn: v.cn, fl: v.fl, e: v.e.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'number').map(([e, lv]) => [e.toLowerCase(), lv]) };
  }
  const conts: Record<string, [number, string][]> = {};
  for (const [id, es] of Object.entries((r.conts ?? {}) as Record<string, unknown>)) {
    if (!Array.isArray(es)) continue;
    conts[id.toLowerCase()] = entriesOf(es);
  }
  const refs = (r.refs && typeof r.refs === 'object' ? r.refs : {}) as Record<string, Record<string, string>>;
  const restock: Record<string, [number, string][]> = {};
  for (const [id, es] of Object.entries((r.restock ?? {}) as Record<string, unknown>)) {
    if (!Array.isArray(es)) continue;
    restock[id.toLowerCase()] = entriesOf(es);
  }
  const restockRefs = (r.restockRefs && typeof r.restockRefs === 'object' ? r.restockRefs : {}) as Record<string, Record<string, string>>;
  return { lists, conts, refs, restock, restockRefs };
}

// ---------------------------------------------------------------------------------------------
// OT3-1063 finding 138 (OT3-1608): A MERCHANT'S LEVELLED RESTOCK IS ROLLED AGAIN. A restocking
// (negative-count) levelled entry in a merchant's record (random_food, random_scroll_all,
// random_iron_weapon, l_m_potion ...) is re-rolled by vanilla at each restock for the units that
// were sold (ContainerStore::restock: |count| minus what is still held), at the player's level.
// The row tracks, per such entry, what it spawned (`got`); the rest of the stock rules (OT3-126
// restock, OT3-640 fixed stock, OT3-367 sold-in expiry) leave those units alone.

/** One restocking levelled entry of a merchant row: the list, its |count|, what it spawned. */
export interface LevStock { l: string; n: number; got: { id: string; n: number }[] }

/** Every concrete item id a list can give (nested lists followed), lower-cased. */
export function reachableItems(lists: Record<string, LevList>, id: string, out = new Set<string>(), depth = 0): Set<string> {
  const l = lists[id.toLowerCase()];
  if (!l) { out.add(id.toLowerCase()); return out; }
  if (depth > MAX_DEPTH) return out;
  for (const [e] of l.e) reachableItems(lists, e, out, depth + 1);
  return out;
}

/** At the first open: which units of the first-seen stock each restocking levelled entry spawned.
 *  Units are handed out in entry order, at most |count| per entry, from the ids the list can give. */
export function seedLevStock(origin: ContainerItems, entries: readonly [number, string][], lists: Record<string, LevList>): LevStock[] {
  const left = new Map<string, { id: string; n: number }>();
  for (const i of origin) {
    const k = i.id.toLowerCase();
    const h = left.get(k);
    if (h) h.n += i.n; else left.set(k, { id: i.id, n: i.n });
  }
  const out: LevStock[] = [];
  for (const [count, l] of entries) {
    if (count >= 0 || !lists[l.toLowerCase()]) continue;
    const n = Math.abs(count);
    const reach = reachableItems(lists, l);
    const got: { id: string; n: number }[] = [];
    let want = n;
    for (const [k, h] of left) {
      if (want <= 0) break;
      if (!reach.has(k) || h.n <= 0) continue;
      const take = Math.min(h.n, want);
      got.push({ id: h.id, n: take });
      h.n -= take; want -= take;
    }
    out.push({ l: l.toLowerCase(), n, got });
  }
  return out;
}

/** The ids a merchant row's levelled entries hold: the fixed-stock and sold-in rules skip them. */
export function levStockIds(lev: readonly LevStock[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const e of lev ?? []) for (const g of e.got) out.add(g.id.toLowerCase());
  return out;
}

/** The restock: per entry, the units of what it spawned still held (shared ids handed out in
 *  entry order) stay; |count| minus that is rolled afresh at `level` and added to the stock and to
 *  `origin` (so the sold-in expiry keeps them); the sold units leave `origin`. Returns units added. */
export function restockLevelled(items: ContainerItems, origin: ContainerItems | undefined, lev: LevStock[],
  lists: Record<string, LevList>, level: number, rng: Rng): number {
  const held = new Map<string, number>();
  for (const i of items) held.set(i.id.toLowerCase(), (held.get(i.id.toLowerCase()) ?? 0) + i.n);
  const adjustOrigin = (id: string, d: number): void => {
    if (!origin || d === 0) return;
    const k = id.toLowerCase();
    const o = origin.find((x) => x.id.toLowerCase() === k);
    if (o) { o.n += d; if (o.n <= 0) origin.splice(origin.indexOf(o), 1); } else if (d > 0) origin.push({ id, n: d });
  };
  let added = 0;
  for (const e of lev) {
    const kept: { id: string; n: number }[] = [];
    for (const g of e.got) {
      const k = g.id.toLowerCase();
      const have = Math.min(g.n, held.get(k) ?? 0);
      held.set(k, (held.get(k) ?? 0) - have);
      if (have > 0) kept.push({ id: g.id, n: have });
      adjustOrigin(g.id, have - g.n); // the sold units are no longer first-seen stock
    }
    const keptN = kept.reduce((n, g) => n + g.n, 0);
    const missing = e.n - Math.min(e.n, keptN);
    if (missing > 0) {
      for (const r of rollContainer([[-missing, e.l]], lists, level, rng)) {
        const stack = items.find((i) => i.id.toLowerCase() === r.id.toLowerCase());
        if (stack) stack.n += r.n; else items.push({ id: r.id, n: r.n });
        adjustOrigin(r.id, r.n);
        const k = kept.find((g) => g.id.toLowerCase() === r.id.toLowerCase());
        if (k) k.n += r.n; else kept.push({ id: r.id, n: r.n });
        added += r.n;
      }
    }
    e.got = kept;
  }
  return added;
}

/** Finding 451: THE PLANT THE PLAYER SAW IS THE PLANT THEY PICKED. Their engine rolled its own copy
 *  before the server is asked, and a pick puts the item in the pack at once; a second, independent
 *  roll here came up empty for one first pick in eight and took the item back. So the contents an
 *  opener shows are their roll when the record could have given them: every entry of it is levelled
 *  (a supply chest's fixed goods are not a plant), every item is in its lists, no more of it than
 *  the entries hold. undefined = not such a claim, the server rolls; so is an EMPTY one, since a
 *  plant that regrew still stands picked in the engine that picked it. */
export function claimedRoll(entries: readonly [number, string][], lists: Record<string, LevList>, claim: ContainerItems): ContainerItems | undefined {
  if (claim.length === 0 || !entries.every(([, id]) => lists[id.toLowerCase()])) return undefined;
  const gives = entries.map(([count, id]) => ({ n: Math.abs(count), ids: reachableItems(lists, id) }));
  if (claim.reduce((n, i) => n + i.n, 0) > gives.reduce((n, g) => n + g.n, 0)) return undefined;
  for (const i of claim) {
    const k = i.id.toLowerCase();
    if (i.n <= 0 || i.n > gives.reduce((n, g) => n + (g.ids.has(k) ? g.n : 0), 0)) return undefined;
  }
  return claim.map((i) => ({ id: i.id.toLowerCase(), n: i.n }));
}

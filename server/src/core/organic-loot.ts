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

/** The table, read leniently (a bad row is dropped, never thrown). */
export function parseOrganicLoot(raw: unknown): OrganicLoot | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const lists: Record<string, LevList> = {};
  for (const [id, l] of Object.entries((r.lists ?? {}) as Record<string, unknown>)) {
    const v = l as Partial<LevList>;
    if (!v || typeof v.cn !== 'number' || typeof v.fl !== 'number' || !Array.isArray(v.e)) continue;
    lists[id.toLowerCase()] = { cn: v.cn, fl: v.fl, e: v.e.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'number') };
  }
  const conts: Record<string, [number, string][]> = {};
  for (const [id, es] of Object.entries((r.conts ?? {}) as Record<string, unknown>)) {
    if (!Array.isArray(es)) continue;
    conts[id.toLowerCase()] = es.filter((x) => Array.isArray(x) && typeof x[0] === 'number' && typeof x[1] === 'string') as [number, string][];
  }
  const refs = (r.refs && typeof r.refs === 'object' ? r.refs : {}) as Record<string, Record<string, string>>;
  return { lists, conts, refs };
}

// OT3-505: STOLEN STATUS. The engine's stolen-items registry (MechanicsManager::mStolenItems:
// item id -> owner -> count) lived only in a save game, so a relog cleaned every stolen item
// and a trade handed it over clean. The client reports its registry (PlayerStolen, a whole
// snapshot on change, through mp.getStolenItems), it is stored on the character (doc.stolen,
// bounded) and handed back in the join record; a trade moves the entries with the items.
// The registry is per item ID, as in the engine: an owner recognises every copy of an id
// they lost one of. Nothing here is trusted for anything but the owner's own disadvantage
// (a stolen mark only ever costs the holder), so the checks are bounds, not plausibility.
import type { LValue } from '../proto/lser';

export interface StolenEntry { item: string; owner: string; faction?: boolean; count: number }

export const MAX_STOLEN = 256;
const MAX_ID = 128;
const MAX_COUNT = 100000;

function id(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_ID ? v : undefined;
}

/** A client's list (an LSER array of {item, owner, faction?, count}) as bounded entries, one
 *  per (item, owner, faction); undefined when the body is not a list or exceeds the cap. */
export function parseStolen(list: LValue | undefined): StolenEntry[] | undefined {
  if (!(list instanceof Map) || list.size > MAX_STOLEN) return undefined;
  const out = new Map<string, StolenEntry>();
  for (const [, v] of list) {
    if (!(v instanceof Map)) return undefined;
    const item = id(v.get('item')), owner = id(v.get('owner'));
    const n = v.get('count');
    if (!item || !owner || typeof n !== 'number' || !Number.isFinite(n) || n < 1) return undefined;
    const faction = v.get('faction') === true;
    const key = `${item.toLowerCase()}|${owner.toLowerCase()}|${faction ? 1 : 0}`;
    const count = Math.min(MAX_COUNT, Math.floor(n) + (out.get(key)?.count ?? 0));
    out.set(key, { item, owner, ...(faction ? { faction } : {}), count });
  }
  return [...out.values()];
}

/** Move the stolen marks of the given items from `from` to `to` (both replaced, not mutated).
 *  The given copies are taken to be the stolen ones first, so a trade never launders: up to `n`
 *  marks move in all, the owners in list order. OT3-1687 (finding 194): it used to move
 *  min(mark, n) PER OWNER, so one copy stolen from two owners carried both marks (two marks on
 *  one item for the receiver) and the giver's kept copy went clean. `changed` is false when no
 *  given item was marked. */
export function moveStolen(from: readonly StolenEntry[], to: readonly StolenEntry[], items: readonly { id: string; n: number }[]):
{ from: StolenEntry[]; to: StolenEntry[]; changed: boolean } {
  const src = from.map((e) => ({ ...e })), dst = to.map((e) => ({ ...e }));
  let changed = false;
  for (const it of items) {
    const want = it.id.toLowerCase();
    let left = it.n; // the given copies not yet matched to a mark
    for (const e of src) {
      if (left <= 0) break;
      if (e.item.toLowerCase() !== want || e.count <= 0) continue;
      const n = Math.min(e.count, left);
      if (n <= 0) continue;
      e.count -= n;
      left -= n;
      const have = dst.find((d) => d.item.toLowerCase() === want && d.owner.toLowerCase() === e.owner.toLowerCase() && (d.faction === true) === (e.faction === true));
      if (have) have.count = Math.min(MAX_COUNT, have.count + n);
      else dst.push({ item: e.item, owner: e.owner, ...(e.faction ? { faction: true } : {}), count: n });
      changed = true;
    }
  }
  return { from: src.filter((e) => e.count > 0), to: dst.slice(-MAX_STOLEN), changed };
}

/** OT3-574: how long an item that left the registry still counts as stolen for a confiscation
 *  (the engine drops the marks as it moves the goods, and its PlayerStolen snapshot can reach
 *  the server before the Confiscated note does). */
export const UNSTOLEN_GRACE_MS = 120_000;
const MAX_UNSTOLEN = 256;

/** OT3-574: remember (lowercase id -> now) every item whose total mark count went down between
 *  two registry snapshots, so its confiscation is still recognised (worldstate confiscated). */
export function noteUnstolen(at: Map<string, number>, before: readonly StolenEntry[] | undefined,
  after: readonly StolenEntry[], now = Date.now()): void {
  if (!before?.length) return;
  const total = (list: readonly StolenEntry[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const e of list) m.set(e.item.toLowerCase(), (m.get(e.item.toLowerCase()) ?? 0) + e.count);
    return m;
  };
  const was = total(before), left = total(after);
  for (const [id, n] of was) if ((left.get(id) ?? 0) < n) { at.delete(id); at.set(id, now); }
  for (const [id, t] of at) if (now - t > UNSTOLEN_GRACE_MS || at.size > MAX_UNSTOLEN) at.delete(id); else break;
}

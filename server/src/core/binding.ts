// OT3-178: bound items. A quest item (content table questItems) never leaves its holder. A
// notable item (notableItems: artifacts, uniques) taken from loot stays tradeable for 2 hours
// among the party present when it was taken, then binds. Neither may be dropped or put in a
// container (a merchant's stock is a container): the world is how an item reaches anyone.
//
// OT3-445 (decision OT3-410): a quest-reward artifact (content table rewardArtifacts: Goldbrand,
// the Mace of Molag Bal, Hircine's Ring ...) binds at once, looted or given: no loot window, no
// trade. Every character earns its own; it can still be stored in the character's own chests.
//
// Player death drops nothing in this game, so trade, drop and container are the exits.
// Economy fix 9: the windows are also written to the holder's player doc (`store`), so a restart
// no longer binds every open one early; the map is the cache in front of it.

export const LOOT_WINDOW_MS = 2 * 60 * 60 * 1000;
/** Finding 2232: what the engine dresses a werewolf in (setWerewolf) and takes off at dawn. No inventory window shows it: given away,
 *  the wolf stood there without its fur and the other carried its weight for good, with nothing to drop. */
const WOLF_HIDE = 'werewolfrobe';

export type LootWindows = Record<string, { until: number; party: string[] }>; // record id -> window

export interface BindingStore {
  get(charId: string): LootWindows | undefined;
  set(charId: string, windows: LootWindows): void;
}

export class Binding {
  private readonly windows = new Map<string, { until: number; party: Set<string> }>(); // charId|id

  constructor(private readonly quest: ReadonlySet<string>, private readonly notable: ReadonlySet<string>,
    private readonly now: () => number = Date.now, private readonly store?: BindingStore,
    private readonly artifacts: ReadonlySet<string> = new Set()) {}

  private window(charId: string, k: string): { until: number; party: Set<string> } | undefined {
    const hit = this.windows.get(`${charId}|${k}`);
    if (hit) return hit;
    const saved = this.store?.get(charId)?.[k];
    if (!saved || saved.until <= this.now()) return undefined;
    const w = { until: saved.until, party: new Set(saved.party) };
    this.windows.set(`${charId}|${k}`, w);
    return w;
  }

  private put(charId: string, k: string, w: { until: number; party: Set<string> }): void {
    this.windows.set(`${charId}|${k}`, w);
    if (!this.store) return;
    const now = this.now();
    const all: LootWindows = {};
    for (const [id, v] of Object.entries(this.store.get(charId) ?? {})) if (v.until > now) all[id] = v; // expired ones go
    all[k] = { until: w.until, party: [...w.party] };
    this.store.set(charId, all);
  }

  /** May not go to the ground or a container, ever. */
  isBound(id: string): boolean {
    const k = id.toLowerCase();
    return this.quest.has(k) || this.notable.has(k) || this.artifacts.has(k);
  }

  /** A notable item looted by `charId` with these characters (them included) standing there. */
  noteLoot(charId: string, id: string, party: string[]): void {
    const k = id.toLowerCase();
    if (!this.notable.has(k) || this.artifacts.has(k)) return;
    this.put(charId, k, { until: this.now() + LOOT_WINDOW_MS, party: new Set([charId, ...party]) });
  }

  /** May `from` hand this to `to` in a trade? */
  mayTrade(from: string, to: string, id: string): boolean {
    const k = id.toLowerCase();
    if (this.quest.has(k) || this.artifacts.has(k) || k === WOLF_HIDE) return false;
    if (!this.notable.has(k)) return true;
    const w = this.window(from, k);
    return w !== undefined && w.until > this.now() && w.party.has(to);
  }

  /** The window travels with the item: the new holder may pass it on within the same party and time. */
  handedOver(from: string, to: string, id: string): void {
    const k = id.toLowerCase();
    const w = this.window(from, k);
    if (w) this.put(to, k, w);
  }
}

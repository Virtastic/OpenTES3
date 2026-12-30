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

/** Finding 791 ([economy] bindHandedOut): the quest items the game only hands out. They bind like the others, with one way back: one that
 *  was given away before they were bound, or by anybody it does not belong to, goes to whoever's quest it is. */
export interface HandedOut {
  /** item -> the quests it belongs to */
  items: ReadonlyMap<string, readonly string[]>;
  /** Is one of them open for this character: begun and not finished (`questOpen`)? */
  open(charId: string, quests: readonly string[]): boolean;
  /** How many of it the record holds. */
  held(charId: string, id: string): number;
}

/** Finding 791: one of `quests` (lowercase) is begun and has written no stage that finishes it. A later stage does not open a finished quest
 *  again: the engine's own rule. Without the quest tables nothing is known to finish. */
export function questOpen(doc: { journal?: Record<string, number>; journalLog?: readonly { q: string; i: number }[] } | undefined, quests: readonly string[],
  finishes: (quest: string, index: number) => boolean): boolean {
  return Object.entries(doc?.journal ?? {}).some(([name, at]) => {
    const q = name.toLowerCase();
    return at > 0 && quests.includes(q) && !finishes(q, at) && !(doc!.journalLog ?? []).some((e) => e.q.toLowerCase() === q && finishes(q, e.i));
  });
}

/** Finding 3853: a bound item is its holder's own again when every quest it belongs to is finished: to drop, and to sell. Before that it stays:
 *  sold or laid down where anybody takes it, a main quest ends there (the original has one player, and a trader who keeps it for them). */
export interface Release {
  /** item -> the quests it belongs to */
  quests: ReadonlyMap<string, readonly string[]>;
  value(id: string): number | undefined;
  /** Never free, whatever it is worth: the shrines' and the main quest's rewards. */
  never: ReadonlySet<string>;
  /** Of one quest, for this character. */
  state(charId: string, quest: string): 'none' | 'open' | 'finished';
}
/** What is worth more stays with who earned it (DECISIONS-V2 OT3-410): characters made for it would each bring one. */
export const FREE_WORTH = 500;
/** Sold, but never laid down: who clicks it where it lies is asked to drink (+20), each time. Nobody is asked about one they bought. Its quest is
 *  one of the Thieves Guild that most never hear of, so only an open one holds it. */
const SOLD_ONLY: ReadonlySet<string> = new Set(['artifact_bittercup_01']);

/** Finding 3853: where this character is with `quest` (lower case). A later stage does not open a finished quest again: the engine's own rule. */
export function questState(doc: { journal?: Record<string, number>; journalLog?: readonly { q: string; i: number }[] } | undefined, quest: string,
  finishes: (quest: string, index: number) => boolean): 'none' | 'open' | 'finished' {
  const at = Object.entries(doc?.journal ?? {}).find(([q]) => q.toLowerCase() === quest)?.[1] ?? 0;
  if ((at > 0 && finishes(quest, at)) || (doc?.journalLog ?? []).some((e) => e.q.toLowerCase() === quest && finishes(quest, e.i))) return 'finished';
  return at > 0 ? 'open' : 'none';
}

export interface BindingStore {
  get(charId: string): LootWindows | undefined;
  set(charId: string, windows: LootWindows): void;
}

export class Binding {
  private readonly windows = new Map<string, { until: number; party: Set<string> }>(); // charId|id

  constructor(private readonly quest: ReadonlySet<string>, private readonly notable: ReadonlySet<string>,
    private readonly now: () => number = Date.now, private readonly store?: BindingStore,
    private readonly artifacts: ReadonlySet<string> = new Set(), private readonly handedOut?: HandedOut, private readonly release?: Release) {}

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

  /** May not go to the ground or into anybody else's container, but for `mayLeave`. */
  isBound(id: string): boolean {
    const k = id.toLowerCase();
    return this.quest.has(k) || this.notable.has(k) || this.artifacts.has(k) || this.handedOut?.items.has(k) === true;
  }

  /** Finding 3853: may this character lay it down (`drop`) or give it to a merchant (`sell`)? */
  mayLeave(charId: string | undefined, id: string, how: 'drop' | 'sell'): boolean {
    const k = id.toLowerCase();
    if (!this.isBound(k)) return true;
    const r = this.release, quests = r?.quests.get(k);
    if (!r || !charId || !quests?.length) return false;
    if (SOLD_ONLY.has(k)) return how === 'sell' && quests.every((q) => r.state(charId, q) !== 'open');
    if (this.notable.has(k) || r.never.has(k) || (r.value(k) ?? 0) > FREE_WORTH) return false;
    return quests.every((q) => r.state(charId, q) === 'finished');
  }

  /** A notable item looted by `charId` with these characters (them included) standing there. */
  noteLoot(charId: string, id: string, party: string[]): void {
    const k = id.toLowerCase();
    if (!this.notable.has(k) || this.artifacts.has(k)) return;
    this.put(charId, k, { until: this.now() + LOOT_WINDOW_MS, party: new Set([charId, ...party]) });
  }

  /** Finding 791: `to` is on its quest and has none; `from` is not on it (never was, or is done), or keeps one. An item no journal
   *  entry goes with says nothing of whose it is: somebody who has more than one may give one to somebody who has none. */
  private comesHome(from: string, to: string, k: string, n: number): boolean {
    const h = this.handedOut!, quests = h.items.get(k)!;
    if (n !== 1 || h.held(to, k) > 0) return false;
    if (h.held(from, k) > 1) return quests.length === 0 || h.open(to, quests);
    return h.open(to, quests) && !h.open(from, quests);
  }

  /** May `from` hand `n` of this to `to` in a trade? */
  mayTrade(from: string, to: string, id: string, n = 1): boolean {
    const k = id.toLowerCase();
    if (this.quest.has(k) || this.artifacts.has(k) || k === WOLF_HIDE) return false;
    if (this.handedOut?.items.has(k)) return this.comesHome(from, to, k, n);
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

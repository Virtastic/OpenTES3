// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-263: PER-CHARACTER WORLD FACTS AND THE PHASE KEY THEY DERIVE.
//
// A quest-caused change to a ref (the smuggler is dead, the bar is built, the door is locked)
// is stored on the CHARACTER, per cell: PlayerDoc.facts[cellKey][refKey] = Fact. A character's
// phase key for a cell is a stable hash of the facts it holds there, so:
//   - identical fact sets give identical keys (two characters at the same stage share a phase);
//   - the key is order-independent (canonical serialisation, refs and fields sorted);
//   - it depends only on facts about refs in THAT cell (the peer interns keys into 256 bits per
//     process, refcounted by tagged refs: mwmp/phases.cpp);
//   - no facts = the base phase (undefined on the hook, BASE_PHASE on the peer).
//
// The peer's view of a cell is the base plus one overlay per ACTIVE key (a key held by an
// online character who can see the cell). PhaseOverlay can only say "on" or "off", so this
// ticket projects dead/disabled -> disabled and enabled -> enabled. moved / invDelta / lock
// change the key but project to nothing yet (later tickets: per-phase transforms, container
// deltas and locks on the peer body).
//
// OT3-275: TWO KEYS PER (character, cell).
//   viewer key (phaseKeyOf / viewerKeyOf): every fact. Groups the browser frames built per view
//     (sendCellSnapshot), where a lock or a moved crate IS a difference on screen.
//   peer key (peerKeyOf / keyOf): only what the peer can hold differently per phase, i.e. the
//     overlay projection (overlayOf). Two characters whose peer-visible differences are equal
//     share ONE peer phase whatever their other facts; an empty projection is the base. The
//     peer interns phase keys into 256 bits per process (mwmp/phases.cpp), so a key that changes
//     nothing on the peer must not spend one. Everything that tags the peer or the actor stream
//     (playerPhaseKey, phaseOverlays, the stream's phase groups) reads the peer key.
// A ref moved to ANOTHER cell is hidden in its origin on the viewer's screen (applyViewerFacts),
// so it projects to `disabled` there on the peer too: otherwise it would stand on the peer as
// an obstacle the player cannot see.
// Only facts about refs in the cell count: they are filed under the cell they are in (setFact),
// and a key is derived from that one cell's facts, never from the character's others.
//
// Nothing here runs per tick. Keys and overlays are derived once per (character, cell) and
// cached until that character's facts change; membership (who is in or beside the cell) is
// read from the roster at the moment the peer's cell state is built, which is itself an event
// (cell entry, ring join, refresh), never a tick.
import { createHash } from 'node:crypto';
import type { PlayerDoc } from '../persist/playerstore';
import type { PhaseOverlay } from './peertags';
import { rankOfOverlay, type PhaseBudget, type Demand } from './budget';
import { withInvDelta, type Item } from './inventory';
import { deathPosesOf } from './deathposes';
import { arrivalViewerFacts, bodyHere, crossCell, farCell, foreignOf, type ArrivalRow, placedHere } from './relocate';
import { LEVEL, layer, layersOf } from './layers';
import { log } from '../log';

/** One fact about one ref, as THIS character's world has it. A tagged union: extend by `t`.
 *  Finding 760: `under` = what earlier effects left on the same ref (layers.ts): always of a lower
 *  level, never under `dead`; absent when there is nothing. */
export type Fact =
  // Finding 1490: `lies` = a quest's script killed it (Dovor Oren, Tadera Andules): its body lies there for this character,
  // where the script had put it (`cell`, `pos`, `rot`) or at its own spot, with what quests gave it or took (`items`).
  | { t: 'dead'; lies?: Lies }
  | { t: 'disabled'; under?: Fact }
  // Finding 762: `lent` = not of their own quest: the world of a friend who walks with the NPC, for the walk.
  | { t: 'enabled'; lent?: true; under?: Fact }
  // OT3-271: `id` = the escort fork (phase/escort.ts) still walking the NPC: while it is set the
  // destination side is unique to that fork (two escorts of one NPC never share a copy); it is
  // dropped when the escort ends, and the NPC then lives at `cell`/`pos` for the character.
  // Finding 763: `here` = an actor placed within its own cell: the peer runs a copy of it at that place
  // for this character (overlayOf). Absent on a door or a crate, and on the one a shared fight goes on with.
  | { t: 'moved'; cell: string; pos: [number, number, number]; rot: [number, number, number]; id?: string; here?: true; under?: Fact }
  | { t: 'invDelta'; items: Record<string, number> } // recordId -> count added (+) / removed (-)
  // OT3-1458: `items` = the invDelta the character's world also holds for that ref. A ref has one
  // fact per character, and a lock and a quest gift are the same rank: a quest's AddItem into a
  // chest then an Unlock of it (s1124: Aengoth's tanto, then the chest opened) replaced the gift
  // with the lock, and the take of the tanto was refused 'gone'. Both now ride one fact.
  | { t: 'lock'; level: number; items?: Record<string, number> } // 0 = unlocked
  // OT3-269: this character fights its own copy (a phase-only variant, variants.ts) of the actor.
  // `id` names the fork (phase/fork.ts): everyone forked together holds the same id and so the
  // same peer key; two forks of one actor never share a phase. Becomes `dead` when the copy
  // dies, and is cleared when the fight is abandoned (the variant retired) or on a restart.
  // Finding 771: `fell` = their copy is dead already and the fight goes on with somebody else: `dead` as soon as it ends,
  // however it does.
  | { t: 'forked'; id: string; fell?: true; under?: Fact };

export interface Lies { cell?: string; pos?: [number, number, number]; rot?: [number, number, number]; items?: Record<string, number> }
export type CellFacts = Record<string, Fact>;

/** Per-field caps (PlayerDoc has no doc-level cap). A write past one is refused, not trimmed:
 *  dropping an earned fact silently would un-happen a quest step.
 *  OT3-445: MAX_FACTS_PER_CELL is the BASE per-cell cap; the server adds the cell's phase-ref count
 *  (the refs a quest can change, a bounded number from the tables) through setFact's `perCellCap`,
 *  so a quest-heavy cell (Raven Rock's -24,19: 180 phase refs) never refuses a quest's own fact. */
export const MAX_FACTS_PER_CELL = 256;
// Finding 1456: more than the retail game can fill. Its quests change something in 531 cells and people who die per
// character stand in 913, 1,050 together; at 512 a long game stopped there: no later quest changed a new cell again.
export const MAX_FACT_CELLS = 2048;
export const MAX_INV_DELTA_ITEMS = 64;
const MAX_KEY_LEN = 128;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const vec3 = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every(finite);

function validItems(items: unknown): boolean {
  if (!items || typeof items !== 'object') return false;
  const e = Object.entries(items as Record<string, unknown>);
  return e.length <= MAX_INV_DELTA_ITEMS && e.every(([k, v]) => k.length <= MAX_KEY_LEN && Number.isInteger(v));
}

function validLies(l: unknown): boolean {
  if (!l || typeof l !== 'object') return false;
  const o = l as Record<string, unknown>;
  return (o['items'] === undefined || validItems(o['items'])) && (o['cell'] === undefined
    || (typeof o['cell'] === 'string' && o['cell'].length <= MAX_KEY_LEN && vec3(o['pos']) && vec3(o['rot'])));
}

/** Shape check for a fact (callers and a loaded doc both go through it). */
export function validFact(f: unknown): f is Fact {
  if (!f || typeof f !== 'object') return false;
  const o = f as Record<string, unknown>;
  if (o['under'] !== undefined && (o['t'] === 'dead' || !validFact(o['under']) || !(LEVEL[o['under'].t] < LEVEL[o['t'] as Fact['t']]))) return false;
  switch (o['t']) {
    case 'dead': return o['lies'] === undefined || validLies(o['lies']);
    case 'disabled': return true;
    case 'enabled': return o['lent'] === undefined || o['lent'] === true;
    case 'moved': return typeof o['cell'] === 'string' && o['cell'].length <= MAX_KEY_LEN && vec3(o['pos']) && vec3(o['rot'])
      && (o['here'] === undefined || o['here'] === true)
      && (o['id'] === undefined || (typeof o['id'] === 'string' && o['id'].length > 0 && o['id'].length <= 64));
    case 'invDelta': return validItems(o['items']);
    case 'lock': return Number.isInteger(o['level']) && (o['level'] as number) >= 0 && (o['items'] === undefined || validItems(o['items']));
    case 'forked': return typeof o['id'] === 'string' && o['id'].length > 0 && o['id'].length <= 64 && (o['fell'] === undefined || o['fell'] === true);
    default: return false;
  }
}

/** Canonical JSON: object keys sorted at every level, so equal values serialise equally. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** The phase key for one cell's facts: undefined (the base phase) when there are none. Short
 *  enough for the wire, long enough (64 bits) that two distinct fact sets never meet. */
export function phaseKeyOf(facts: CellFacts | undefined): string | undefined {
  if (!facts || Object.keys(facts).length === 0) return undefined;
  return 'f' + createHash('sha256').update(canonical(facts)).digest('hex').slice(0, 16);
}

/** OT3-275: the viewer key (every fact). Same function as phaseKeyOf, named for its role. */
export const viewerKeyOf = phaseKeyOf;

/** What the peer's PhaseOverlay can express of a fact set (see the header for the rest).
 *  With `cellKey`, a ref moved out of that cell projects to disabled (hidden there).
 *  OT3-269: `forked` projects to the fork's id in `forked`: it changes nothing in the peer's
 *  tags by itself (the original stays present in the phase), but it makes the PEER key unique
 *  to the fork, and the variant in that phase (withPeerVariants) then takes the original's place.
 *  OT3-270: the IDS are projected, not the refs, so a second actor joining a running fork (same
 *  id) leaves the key -- and the variants already fighting in it -- where they are. */
export function overlayOf(facts: CellFacts | undefined, cellKey?: string, arrivals?: readonly ArrivalRow[]): PhaseOverlay {
  const enabled: string[] = [];
  const disabled: string[] = [];
  let forked: Set<string> | undefined;
  let arrived: string[] | undefined, at: string[] | undefined;
  const stand = (r: string, pos: readonly number[], rot: readonly number[]): void => {
    (arrived ??= []).push(r);
    // Finding 763: and WHERE, or two characters at two stages share one copy, at one of the two places.
    (at ??= []).push(`${r}@${pos.map((n) => Math.round(n)).join(',')},${Math.round((rot[2] ?? 0) * 100)}`);
  };
  for (const r of Object.keys(facts ?? {}).sort()) {
    const f = facts![r]!;
    if (f.t === 'dead' || f.t === 'disabled') { disabled.push(r); continue; }
    if (f.t === 'moved' && cellKey !== undefined && f.cell !== cellKey) { disabled.push(r); continue; }
    if (layer(f, 'enabled')) enabled.push(r);
    if (f.t === 'forked') (forked ??= new Set()).add(f.id);
    if (cellKey !== undefined && placedHere(cellKey, f)) stand(r, f.pos, f.rot);
  }
  // OT3-271: refs of other cells moved INTO this one (relocate.ts): the key says "R stands here",
  // and an escort still walking R makes it unique to that escort (its fork id).
  for (const a of arrivals ?? []) {
    if (a.id === undefined) { stand(a.refKey, a.pos, a.rot); continue; }
    (arrived ??= []).push(a.refKey); // its place changes as it walks: the id tells it apart
    (forked ??= new Set()).add(a.id);
  }
  const o: PhaseOverlay = {};
  if (enabled.length) o.enabled = enabled;
  if (disabled.length) o.disabled = disabled;
  if (forked) o.forked = [...forked].sort();
  if (arrived) o.arrived = [...new Set(arrived as string[])].sort();
  if (at) o.at = [...new Set(at as string[])].sort();
  return o;
}

/** OT3-275: the PEER phase key: a hash of the overlay projection only; undefined (base) when
 *  the projection is empty, so facts the peer cannot represent never split a peer phase. */
export function peerKeyOf(facts: CellFacts | undefined, cellKey?: string): string | undefined {
  return peerKeyOfOverlay(overlayOf(facts, cellKey));
}
export function peerKeyOfOverlay(o: PhaseOverlay): string | undefined {
  if (!o.enabled && !o.disabled && !o.forked && !o.arrived) return undefined;
  return 'f' + createHash('sha256').update(canonical(o)).digest('hex').slice(0, 16);
}

/** The minimal PlayerStore surface the fact writes need. */
/** Finding 1030: does the fact name a fight (fork.ts) or a walk (escort.ts) that may be over? */
export const namesARun = (f: Fact): boolean => f.t === 'forked' || (f.t === 'moved' && f.id !== undefined);

export function namedIn(facts: Record<string, CellFacts> | undefined): [string, string][] {
  return Object.entries(facts ?? {}).flatMap(([cell, refs]) => Object.entries(refs).filter(([, f]) => namesARun(f)).map(([ref]): [string, string] => [cell, ref]));
}

export interface FactStore {
  update(key: string, fn: (doc: PlayerDoc) => void, flush: 'now' | 'soon' | 'debounced' | 'sweep'): void;
  getCached(key: string): PlayerDoc | undefined;
  /** OT3-278: the cell whose fact row changed (PlayerStore writes only those rows). */
  touchFacts?(key: string, cell: string): void;
}

/** Records (or replaces) one fact. False when it is malformed or a cap would be crossed.
 *  Flushed 'soon' (OT3-278; was the 10 s 'debounced'): a fact is quest progress and must not
 *  wait, while a burst of facts from one stage still collapses into one write. */
export function setFact(store: FactStore, charId: string, cellKey: string, refKey: string, fact: Fact,
  perCellCap = MAX_FACTS_PER_CELL): boolean {
  if (!validFact(fact) || cellKey.length > MAX_KEY_LEN || refKey.length > MAX_KEY_LEN) return false;
  const cap = Math.max(MAX_FACTS_PER_CELL, perCellCap);
  const cur = store.getCached(charId)?.facts;
  const cell = cur?.[cellKey];
  const full = !cell && Object.keys(cur ?? {}).length >= MAX_FACT_CELLS ? 'cells'
    : !(cell && refKey in cell) && Object.keys(cell ?? {}).length >= cap ? 'refs' : undefined;
  if (full) { log('warn', 'phase.facts_full', { charId, cellKey, refKey, fact: fact.t, full }); return false; } // finding 1456: a lost quest step
  let ok = true;
  store.touchFacts?.(charId, cellKey); // before the write: the mark is what tells it which row
  store.update(charId, (doc) => {
    // Re-checked on the doc the store resolved (it may have just been loaded from disk).
    const all = (doc.facts ??= {});
    if (!all[cellKey] && Object.keys(all).length >= MAX_FACT_CELLS) { ok = false; return; }
    const c = (all[cellKey] ??= {});
    if (!(refKey in c) && Object.keys(c).length >= cap) { ok = false; return; }
    c[refKey] = fact;
  }, 'soon');
  return ok;
}

/** Forgets one fact (the ref is back to whatever the base says). Empty containers are pruned so
 *  a character with nothing left is byte-identical to one that never had facts. */
export function clearFact(store: FactStore, charId: string, cellKey: string, refKey: string): boolean {
  const had = store.getCached(charId)?.facts?.[cellKey]?.[refKey] !== undefined;
  if (!had) return false;
  store.touchFacts?.(charId, cellKey);
  store.update(charId, (doc) => {
    const c = doc.facts?.[cellKey];
    if (!c) return;
    delete c[refKey];
    if (Object.keys(c).length === 0) delete doc.facts![cellKey];
    if (Object.keys(doc.facts!).length === 0) delete doc.facts;
  }, 'soon');
  return true;
}

/** Someone the index may count as a phase member: an online, non-system character. */
export interface PhaseMember { id: number; charId: string; cellKey?: string; system?: boolean }

export interface PhaseIndexDeps {
  facts: (charId: string) => Record<string, CellFacts> | undefined;
  /** The online players right now (the roster). */
  members: () => Iterable<PhaseMember>;
  /** Can a player standing in `at` see `cellKey`? (movement.ts cellsVisible) */
  visible: (at: string | undefined, cellKey: string) => boolean;
  /** OT3-273: whose world the member sees in the cell (partyphase.ts worldOf: a stronghold
   *  host, a party anchor, else themselves). Unset = themselves. A member seeing someone
   *  else's world demands THAT key, not their own: a party sharing one phase is one phase. */
  worldOf?: (m: PhaseMember, cellKey: string) => string | undefined;
  /** OT3-271: the character's refs moved INTO `cellKey` from other cells (relocate.ts
   *  MovedIndex), and the cells they stand in. Unset = none. */
  arrivals?: (charId: string, cellKey: string) => readonly ArrivalRow[] | undefined;
  arrivalCells?: (charId: string) => Iterable<string>;
  /** Finding 2401: the other cells `visible` can say yes for from `cellKey` (movement.ts cellsAround). With it and a budget a recount
   *  looks only where somebody stands and where a phase is held, not into every cell a quest ever changed. Unset = every cell. */
  around?: (cellKey: string) => readonly string[];
}

/** One derived (character, cell): the viewer key (all facts), the peer key (overlay only, see
 *  the header) and the overlay itself. Keys undefined = base. */
interface Derived { viewerKey: string | undefined; key: string | undefined; overlay: PhaseOverlay }

const NOTHING: Derived = { viewerKey: undefined, key: undefined, overlay: overlayOf(undefined) };

/** The ACTIVE phases per cell, derived from members' facts. Derivation (hash + projection) is
 *  cached per (character, cell) and redone only after `factsChanged` for that character.
 *  OT3-275: with a budget, which peer keys are active is decided by reconcile() (budget.ts);
 *  keyOf / overlays then answer from that decision, so a capped key reads as base. Without
 *  one (unit tests of the derivation) every member's key is active, as before. */
export class PhaseIndex {
  /** charId -> cellKey -> derived keys and overlay. */
  private cache = new Map<string, Map<string, Derived>>();
  /** cellKey -> peer key -> overlay, for every key demanded at the last reconcile. */
  private known = new Map<string, Map<string, PhaseOverlay>>();
  /** How many derivations ran (tests: no work without a fact change). */
  recomputes = 0;
  /** Facts held by the online character with the most (metrics, counted when asked). */
  get maxFactsPerCharacter(): number {
    let max = 0;
    for (const m of this.deps.members()) {
      if (m.system === true) continue;
      const all = this.deps.facts(m.charId);
      if (all === undefined) continue;
      let c = this.counted.get(m.charId);
      if (c?.of !== all) {
        c = { of: all, n: 0 };
        for (const cellKey of Object.keys(all)) c.n += Object.keys(all[cellKey] ?? {}).length;
        this.counted.set(m.charId, c);
      }
      max = Math.max(max, c.n);
    }
    return max;
  }
  /** The cells with an admitted key when everybody was last counted (finding 2401). */
  private lookedInto = new Set<string>();
  private counted = new Map<string, { of: Record<string, CellFacts>; n: number }>();

  constructor(private deps: PhaseIndexDeps, readonly budget?: PhaseBudget) {}

  private entry(charId: string, cellKey: string): Derived {
    // Finding 767: no facts, or away and their record not loaded. Never remembered: it still said "nothing of
    // their own" when somebody who had dropped out for a moment was back.
    const all = this.deps.facts(charId);
    if (all === undefined) return NOTHING;
    let per = this.cache.get(charId);
    if (!per) { per = new Map(); this.cache.set(charId, per); }
    let e = per.get(cellKey);
    if (!e) {
      this.recomputes++;
      const f = all[cellKey];
      const arr = this.deps.arrivals?.(charId, cellKey);
      const overlay = overlayOf(f, cellKey, arr);
      e = { viewerKey: phaseKeyOf(arr?.length ? arrivalViewerFacts(f, arr) : f), key: peerKeyOfOverlay(overlay), overlay };
      per.set(cellKey, e);
    }
    return e;
  }

  /** WorldState.playerPhaseKey: this character's PEER key for the cell as the peer holds it,
   *  undefined = base (no peer-visible facts, or capped by the budget). */
  keyOf(charId: string, cellKey: string): string | undefined {
    const k = this.entry(charId, cellKey).key;
    if (k === undefined || !this.budget) return k;
    return this.budget.admittedIn(cellKey, k) ? k : undefined;
  }

  /** The peer key the character's facts ask for, before the budget. */
  wantedKeyOf(charId: string, cellKey: string): string | undefined { return this.entry(charId, cellKey).key; }

  /** The viewer key (every fact): what groups browser frames. */
  viewerKeyOf(charId: string, cellKey: string): string | undefined { return this.entry(charId, cellKey).viewerKey; }

  /** WorldState.phaseOverlays: one overlay per active non-base key; undefined when the cell has
   *  none, so the peer body is exactly today's. Members sharing a key have identical
   *  projections, so the union of their overlays is any one of them. */
  overlays(cellKey: string): Record<string, PhaseOverlay> | undefined {
    let out: Record<string, PhaseOverlay> | undefined;
    if (this.budget) {
      const known = this.known.get(cellKey);
      for (const k of this.budget.activeKeys(cellKey)) {
        const o = known?.get(k);
        if (o) (out ??= {})[k] = o;
      }
      return out;
    }
    for (const m of this.deps.members()) {
      if (m.system === true || !this.deps.visible(m.cellKey, cellKey)) continue;
      const e = this.entry(this.deps.worldOf?.(m, cellKey) ?? m.charId, cellKey);
      if (e.key === undefined || out?.[e.key]) continue;
      (out ??= {})[e.key] = e.overlay;
    }
    return out;
  }

  /** OT3-275: recount who demands which peer key where, let the budget admit / release, and
   *  forget the derived entries of characters no longer online. Returns the cells whose
   *  admitted set changed (empty without a budget). Cost: online characters x the cells they
   *  hold facts in; run on events and the 2 s peer pass, never per frame. */
  reconcile(): Set<string> {
    this.demand = new Map();
    this.contrib = new Map();
    this.known = new Map();
    this.lookedInto = new Set(this.budget?.admittedCells());
    const online = new Set<string>();
    for (const m of this.deps.members()) {
      if (m.system === true) continue;
      online.add(m.charId);
      this.add(m.id, this.contributionOf(m));
    }
    for (const charId of [...this.counted.keys()]) if (!online.has(charId)) this.counted.delete(charId);
    for (const charId of [...this.cache.keys()]) if (!online.has(charId)) this.forget(charId);
    return this.budget ? this.budget.reconcile(this.demand) : new Set();
  }

  /** OT3-525: `m` changed cell and nothing else moved: only its own demand is recounted (the
   *  near count and the world it sees in each cell read its position; nobody else's demand
   *  reads it), then the budget runs over the kept totals. Equal to reconcile() as long as no
   *  other member's facts or world changed since the last one -- a fact write, a party shift, a
   *  restore and the 2 s peer pass all run the full reconcile. Offline characters' entries wait
   *  for that full one. Finding 2401: a cell the budget took in since the last full count was not looked into for those far off, so then all are counted. */
  reconcileFor(m: PhaseMember): Set<string> {
    if (this.deps.around && this.budget) for (const c of this.budget.admittedCells()) if (!this.lookedInto.has(c)) return this.reconcile();
    this.sub(m.id);
    if (m.system !== true) this.add(m.id, this.contributionOf(m));
    return this.budget ? this.budget.reconcile(this.demand) : new Set();
  }

  /** The demand totals, and what each member put in them (reconcileFor takes its share back out). */
  private demand = new Map<string, Map<string, Demand>>();
  private contrib = new Map<number, { cellKey: string; key: string; near: boolean }[]>();

  /** What one member demands: every (cell, peer key) it holds, near when it can see the cell.
   *  Finding 2401: the budget asks for two things only: who is near, and whether a key it HOLDS has anybody online. So with
   *  `around` the cells looked into are those in sight and those with an admitted key; a long game has changed 1,050. */
  private contributionOf(m: PhaseMember): { rows: { cellKey: string; key: string; overlay: PhaseOverlay; near: boolean }[] } {
    const all = this.deps.facts(m.charId);
    // OT3-273: in the cells they see through someone else (a party anchor), they demand that
    // character's key: counted below under the anchor's facts, never their own.
    const eff = m.cellKey !== undefined ? this.deps.worldOf?.(m, m.cellKey) : undefined;
    const borrowed = eff !== undefined && eff !== m.charId ? this.deps.facts(eff) : undefined;
    const demands: [string, string][] = [];
    const asked = this.deps.around && this.budget ? new Set(this.budget.admittedCells()) : undefined;
    if (asked && m.cellKey !== undefined) { asked.add(m.cellKey); for (const c of this.deps.around!(m.cellKey)) asked.add(c); }
    const cellsOf = (charId: string, facts: Record<string, CellFacts> | undefined): Set<string> => {
      const arrived = this.deps.arrivalCells?.(charId) ?? []; // OT3-271
      if (!asked) return new Set([...Object.keys(facts ?? {}), ...arrived]);
      const out = new Set<string>();
      for (const c of arrived) if (asked.has(c)) out.add(c);
      if (facts) for (const c of asked) if (facts[c] !== undefined) out.add(c);
      return out;
    };
    const own = cellsOf(m.charId, all);
    for (const cellKey of own) {
      if (this.deps.worldOf && (this.deps.worldOf(m, cellKey) ?? m.charId) !== m.charId) continue;
      demands.push([m.charId, cellKey]);
    }
    const theirs = eff !== undefined && eff !== m.charId ? cellsOf(eff, borrowed) : new Set<string>();
    for (const cellKey of theirs) if (this.deps.worldOf!(m, cellKey) === eff) demands.push([eff!, cellKey]);
    const rows: { cellKey: string; key: string; overlay: PhaseOverlay; near: boolean }[] = [];
    for (const [charId, cellKey] of demands) {
      const e = this.entry(charId, cellKey);
      if (e.key === undefined) continue;
      rows.push({ cellKey, key: e.key, overlay: e.overlay, near: this.deps.visible(m.cellKey, cellKey) });
    }
    return { rows };
  }

  private add(id: number, c: { rows: { cellKey: string; key: string; overlay: PhaseOverlay; near: boolean }[] }): void {
    if (c.rows.length === 0) return;
    for (const r of c.rows) {
      let dc = this.demand.get(r.cellKey);
      if (!dc) this.demand.set(r.cellKey, (dc = new Map()));
      let d = dc.get(r.key);
      if (!d) dc.set(r.key, (d = { near: 0, online: 0, rank: rankOfOverlay(r.overlay) }));
      d.online++;
      if (r.near) d.near++;
      let kc = this.known.get(r.cellKey);
      if (!kc) this.known.set(r.cellKey, (kc = new Map()));
      kc.set(r.key, r.overlay);
    }
    const prev = this.contrib.get(id);
    this.contrib.set(id, prev ? [...prev, ...c.rows] : c.rows);
  }

  private sub(id: number): void {
    for (const r of this.contrib.get(id) ?? []) {
      const dc = this.demand.get(r.cellKey);
      const d = dc?.get(r.key);
      if (!dc || !d) continue;
      d.online--;
      if (r.near) d.near--;
      if (d.online <= 0) {
        dc.delete(r.key);
        if (dc.size === 0) this.demand.delete(r.cellKey);
      }
    }
    this.contrib.delete(id);
  }

  /** Runs a fact write for one character and cell, re-deriving only that entry. Returns the
   *  peer key they asked for before and after (before the budget), so the caller can tell
   *  when it moved. */
  change(charId: string, cellKey: string, write: () => boolean): { ok: boolean; before: string | undefined; after: string | undefined } {
    const before = this.wantedKeyOf(charId, cellKey);
    const ok = write();
    if (!ok) return { ok, before, after: before };
    this.cache.get(charId)?.delete(cellKey);
    this.counted.delete(charId);
    return { ok, before, after: this.wantedKeyOf(charId, cellKey) };
  }

  /** A character went offline: forget their derived entries (facts stay on the doc). Called by
   *  reconcile for everyone not in the roster, so memory follows the online characters, not
   *  characters x cells ever visited. */
  forget(charId: string): void { this.cache.delete(charId); }

  /** OT3-271: one derived entry is stale (a moved fact changed the refs standing in `cellKey`). */
  invalidate(charId: string, cellKey: string): void { this.cache.get(charId)?.delete(cellKey); }

  /** Tests: how many characters have derived entries. */
  get cachedCharacters(): number { return this.cache.size; }
}

// ---------------------------------------------------------------------------------------
// OT3-266: THE VIEWER'S CELL. A human's WorldCellState / CellSnapshotReplace is the shared
// base with the viewing character's facts for that cell laid over it, and a fact that changes
// while they can see the cell reaches them (only them) as the live object events the client
// already applies in place (objects.lua MP_ObjectEnabled / MP_ObjectMove / MP_ObjectLock).
//
// How each kind is presented, and why:
//   dead     -> `disabled` (hidden). NOT `deaths`/`deleted`: both are one-way on the client
//               (a puppet is killed via MP_Kill, a deleted ref is removed), so clearing the
//               fact could not bring the actor back without a reload; and the peer still
//               simulates the base (alive) actor and streams it, which a disabled ref ignores
//               (actors.lua never re-enables) while a killed puppet would slide around as a
//               corpse. A ref already dead in the base stays in `deaths` untouched.
//   disabled -> `disabled`, removed from `enabled`.   enabled -> the reverse.
//   moved    -> same cell (fact.cell === cellKey): `moved[ref]` = {x,y,z,rotZ: rot[2]} (the
//               wire carries yaw only). To another cell: hidden here (`disabled`), and
//               OT3-271 the destination's body lists it in `foreign` (relocate.ts): the client
//               loads the home cell's store and moves its own object there.
//   lock     -> `locks[ref]` = {} (level 0) | {lockLevel}; a shared open swing of a door it
//               locks reads closed (OT3-272).
//   invDelta -> OT3-272: laid over the ref's `containers` row, when the body has one
//               (inventory.ts withInvDelta). No row (nobody ever opened that NPC / chest): the
//               delta itself, in `invDeltas[ref]` = {recordId: signed count}, which the client
//               lays over its own content-file copy once per session (objects.lua).
//               With a row, `gifts[ref]` names what of it was given (finding 2293).
// ---------------------------------------------------------------------------------------

export type Pose = { x: number; y: number; z: number; rotZ: number };

/** OT3-272: an invDelta laid over the ref's `containers` row, or sent as `invDeltas[ref]`. */
function layDelta(body: Record<string, unknown>, r: string, items: Record<string, number>): void {
  const conts = body['containers'] as Record<string, { items: Item[]; stateSeq: number }> | undefined;
  const row = conts?.[r];
  if (row) {
    conts![r] = { ...row, items: withInvDelta(row.items, items) };
    // Finding 2293: which of it a quest gave them (`gifts[ref]`, record ids). The list alone does not say so, and the page dresses them in it.
    const given = Object.keys(items).filter((id) => items[id]! > 0);
    const all = (body['gifts'] ?? {}) as Record<string, string[]>;
    if (given.length) body['gifts'] = { ...all, [r]: [...new Set([...(all[r] ?? []), ...given])] };
  } else ((body['invDeltas'] ??= {}) as Record<string, Record<string, number>>)[r] = { ...items };
}
type Body = Record<string, unknown>;

/** Finding 1473: does this character have a copy of the ref to themselves, alive? */
function ownCopy(cellKey: string, f: Fact | undefined): boolean {
  return layersOf(f).some((l) => (l.t === 'forked' && !l.fell) || (l.t === 'moved' && (l.cell !== cellKey || l.id !== undefined || l.here === true)));
}

/** Lays `facts` over a cellStateBody-shaped body, in place. No facts: the body is untouched
 *  (byte-identical to the base frame). */
export function applyViewerFacts(cellKey: string, body: Body, facts: CellFacts | undefined, arrivals?: readonly ArrivalRow[],
  corpse?: (refKey: string) => boolean | { x: number; y: number; z: number; rotZ: number }): void {
  // OT3-271: the refs of other cells that stand HERE for this viewer (relocate.ts). None: no key.
  const foreign = foreignOf(arrivals);
  if (foreign) body['foreign'] = foreign;
  for (const a of arrivals ?? []) if (a.items) layDelta(body, a.refKey, a.items); // finding 760
  if (!facts) return;
  const refs = Object.keys(facts);
  if (refs.length === 0) return;
  const enabled = new Set(body['enabled'] as string[]);
  const disabled = new Set(body['disabled'] as string[]);
  const deaths = new Set(body['deaths'] as string[]);
  const moved = body['moved'] as Record<string, unknown>;
  const locks = body['locks'] as Record<string, unknown>;
  const hide = (r: string) => { enabled.delete(r); disabled.add(r); };
  let corpses = false;
  for (const r of refs.sort()) for (const l of layersOf(facts[r])) { // finding 760: the lowest layer first
    if (crossCell(cellKey, facts[r]) && l.t === 'invDelta') continue; // it stands elsewhere: named there
    const f: Fact = l.t === 'forked' && l.fell ? { t: 'dead' } : l; // finding 771
    switch (f.t) {
      case 'dead':
        // Finding 690: what their own death script turned stays turned (a pose fact below wins).
        for (const [ref, pose] of deathPosesOf(cellKey, r)) if (!layer(facts[ref], 'moved')) moved[ref] = { ...pose };
        if (deaths.has(r)) break;
        // OT3-1481 (s1221 on 9e83068c, both tries): a ref some script of the cell Enables is shown
        // as the corpse it is, not hidden. hunter3Script ("if GetDisabled == 1 and BM_Ceremony2 >=
        // 10: Enable") turned the hide straight back on a relogged engine, where the content ref
        // is alive: the hunter A killed stood again. A recorded death is killed on arrival with
        // its OnDeath muted (actors.lua killRecorded1), and a corpse reads GetDisabled 0.
        // Finding 1140: so is whoever this viewer killed in a private fight, laid where it fell.
        // Finding 1490: and whoever a quest's script killed, where it left them.
        { const body = bodyHere(cellKey, f) || (corpse?.(r) ?? false);
          if (body === false) { hide(r); break; }
          deaths.add(r); enabled.delete(r); disabled.delete(r); corpses = true;
          if (body !== true) moved[r] = { ...body }; }
        break;
      case 'disabled': hide(r); break;
      case 'enabled': disabled.delete(r); enabled.add(r); break;
      case 'moved':
        if (f.cell === cellKey) moved[r] = { x: f.pos[0], y: f.pos[1], z: f.pos[2], rotZ: f.rot[2] };
        else { delete moved[r]; hide(r); }
        break;
      case 'lock': {
        locks[r] = f.level === 0 ? {} : { lockLevel: f.level };
        // OT3-272: a door their quest locked is not standing open in their world.
        const doors = body['doors'] as Record<string, boolean> | undefined;
        if (f.level > 0 && doors?.[r] === true) doors[r] = false;
        if (f.items) layDelta(body, r, f.items); // OT3-1458
        break;
      }
      case 'invDelta': layDelta(body, r, f.items); break; // OT3-272 (see the header)
      case 'forked': break; // OT3-269: the viewer sees their copy of the actor, puppeting the variant
    }
  }
  // Finding 1473: who has a copy of their own (it walks with them, they fight it, a quest set it down) has it alive, whatever became
  // of the one everybody shares. The page has one object for both: named among the dead, theirs fell dead beside them.
  for (const r of refs) if (deaths.has(r) && ownCopy(cellKey, facts[r])) { deaths.delete(r); corpses = true; }
  // Finding 1460: hidden here because it is in another cell. The client has ONE object for it, and that one may walk
  // beside the player already: "not here" must not switch it off there (objects.lua).
  const away = refs.filter((r) => farCell(cellKey, facts[r]) !== undefined && disabled.has(r));
  if (away.length > 0) body['elsewhere'] = Object.fromEntries(away.map((r) => [r, farCell(cellKey, facts[r])!]));
  body['enabled'] = [...enabled];
  body['disabled'] = [...disabled];
  if (corpses) body['deaths'] = [...deaths];
}

/** The shared state of one ref, as the cell doc has it (undefined = what the content files say,
 *  which the server does not know). */
export interface RefBase { enabled?: boolean; dead: boolean; pose?: Pose; lock?: number | null }
interface RefView { on?: boolean; pose?: Pose; lock?: number | null }

function viewOf(cellKey: string, base: RefBase, fact: Fact | undefined): RefView {
  const v: RefView = { on: base.enabled, pose: base.pose, lock: base.lock };
  for (const f of layersOf(fact)) switch (f.t) {
    case 'dead': if (!base.dead) v.on = false; break;
    case 'disabled': v.on = false; break;
    case 'enabled': v.on = true; break;
    case 'moved':
      if (f.cell === cellKey) v.pose = { x: f.pos[0], y: f.pos[1], z: f.pos[2], rotZ: f.rot[2] };
      else v.on = false;
      break;
    case 'lock': v.lock = f.level === 0 ? null : f.level; break;
    default: break; // invDelta (P10) / forked (their copy stands) / no fact
  }
  return v;
}

/** Finding 812: somebody sees another character's world. Where a ref shows there and in their own world it
 *  does not, or the other way round: how it stands in their OWN (true = it shows). undefined = both agree,
 *  or a fact is about where it stands or a fight, which no script's Enable / Disable undoes. `shows`: how it
 *  is without a fact; `lies`: a killed one is shown as the corpse it is (applyViewerFacts). */
export function heldOwn(cellKey: string, base: RefBase, shows: boolean, lies: boolean, own: Fact | undefined, theirs: Fact | undefined): boolean | undefined {
  for (const f of [...layersOf(own), ...layersOf(theirs)]) if (f.t === 'forked' || (f.t === 'moved' && f.cell !== cellKey)) return undefined;
  const on = (f: Fact | undefined): boolean => (f?.t === 'dead' && lies) || (viewOf(cellKey, base, f).on ?? shows);
  return on(own) === on(theirs) ? undefined : on(own);
}

/** One live event that moves a viewer's screen from one fact to the next. */
export type FactDeltaEvent =
  | { name: 'ObjectEnabled'; enabled: boolean; revive?: true }
  | { name: 'ObjectMove'; pose: Pose }
  | { name: 'ObjectLock'; lockLevel: number | null };

/** The minimal events taking a viewer from `before` to `after` for one ref. `unrestorable`
 *  names what returned to a content-file value the server does not hold (a content ref's
 *  original pose or lock): the client keeps the fact's value until its next cell load.
 *  A visibility return to an unknown base assumes the base is the opposite of what the fact
 *  said (a fact is written because it differs from the world). */
export function factDelta(cellKey: string, base: RefBase, before: Fact | undefined, after: Fact | undefined):
  { events: FactDeltaEvent[]; unrestorable: string[] } {
  // OT3-269: the fork's copy just died on this viewer's screen (ActorDeath reached them). Its
  // corpse stays where it fell until their next load of the cell, which hides it (dead).
  if (before?.t === 'forked' && after?.t === 'dead') return { events: [], unrestorable: [] };
  // Finding 1490: a script took the body away.
  if (before?.t === 'dead' && after?.t === 'dead') return { events: before.lies && !after.lies ? [{ name: 'ObjectEnabled', enabled: false }] : [], unrestorable: [] };
  // Finding 771: their copy is dead and the fight goes on with somebody else. Who was in it saw him fall; for a friend who
  // comes into their world now he is dead, as the cell state says it (applyViewerFacts): he stood there, out of reach.
  if (after?.t === 'forked' && after.fell && !(before?.t === 'forked' && before.id === after.id)) after = { t: 'dead' };
  const a = viewOf(cellKey, base, before);
  const b = viewOf(cellKey, base, after);
  const events: FactDeltaEvent[] = [];
  const unrestorable: string[] = [];
  const pa = a.pose ? canonical(a.pose) : undefined;
  const pb = b.pose ? canonical(b.pose) : undefined;
  if (pa !== pb) {
    if (b.pose) events.push({ name: 'ObjectMove', pose: b.pose });
    else unrestorable.push('pose');
  }
  if (a.lock !== b.lock) {
    if (b.lock !== undefined) events.push({ name: 'ObjectLock', lockLevel: b.lock });
    else unrestorable.push('lock');
  }
  // OT3-277: a per-character death taken back (a staff clear, a dropped fact) on an actor alive
  // in the shared world. The viewer may hold a LOCAL CORPSE, not a hidden ref: a fork's copy that
  // died on their screen is left lying (forked -> dead above sends nothing), and enabling a corpse
  // leaves it dead. `revive` tells the client to stand its body back up (objects.lua).
  const revive = before?.t === 'dead' && !base.dead && after?.t !== 'dead';
  if (a.on !== b.on) {
    const on = b.on ?? !a.on;
    events.push(revive && on ? { name: 'ObjectEnabled', enabled: true, revive: true } : { name: 'ObjectEnabled', enabled: on });
  } else if (before?.t === 'dead' && b.on === false) {
    // Finding 3859: dead in the one world, hidden in the other. Both read as "not shown", but whoever killed them may have the body lying there.
    events.push({ name: 'ObjectEnabled', enabled: false });
  } else if (before?.t === 'forked' && after?.t !== 'forked' && !base.dead && b.on !== false) { // finding 760: what lay under the fight stays
    // OT3-816 (s728 on 991aa2e6): a fork dropped (its end, or the stale sweep clearing a `forked`
    // a relog carried past the fork's end). The viewer's body puppeted a copy that is gone, and a
    // cell entered while they held the fact routed it to that copy's phase: their engine may
    // show it disabled, dead or not at all. Restore the base: switched on and stood up (both are
    // no-ops on a body already standing, objects.lua MP_ObjectEnabled / reviveBody).
    events.push({ name: 'ObjectEnabled', enabled: true, revive: true });
  }
  return { events, unrestorable };
}

/** Does this fact own the field a shared relay of `name` would change on the viewer's screen? */
export function factGoverns(fact: Fact | undefined, name: string, cellKey: string): boolean {
  return layersOf(fact).some((f) => {
    switch (name) {
      case 'ObjectEnabled': return f.t === 'dead' || f.t === 'disabled' || f.t === 'enabled' || (f.t === 'moved' && f.cell !== cellKey);
      case 'ObjectMove': return f.t === 'moved';
      case 'ObjectLock': return f.t === 'lock';
      default: return false;
    }
  });
}

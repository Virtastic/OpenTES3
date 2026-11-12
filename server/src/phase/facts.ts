// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-263: PER-CHARACTER WORLD FACTS AND THE PHASE KEY THEY DERIVE.
//
// A quest-caused change to a ref (the smuggler is dead, the bar is built, the door is locked)
// is stored on the CHARACTER, per cell: PlayerDoc.facts[cellKey][refKey] = Fact. A character's
// phase key for a cell is a stable hash of the facts it holds there, so:
//   - identical fact sets give identical keys (two characters at the same stage share a phase);
//   - the key is order-independent (canonical serialisation, refs and fields sorted);
//   - it depends only on facts about refs in THAT cell (the peer interns keys into 64 bits per
//     process, refcounted by tagged refs: mwmp/phases.cpp);
//   - no facts = the base phase (undefined on the hook, BASE_PHASE on the peer).
//
// The peer's view of a cell is the base plus one overlay per ACTIVE key (a key held by an
// online character who can see the cell). PhaseOverlay can only say "on" or "off", so this
// ticket projects dead/disabled -> disabled and enabled -> enabled. moved / invDelta / lock
// change the key but project to nothing yet (later tickets: per-phase transforms, container
// deltas and locks on the peer body).
//
// Nothing here runs per tick. Keys and overlays are derived once per (character, cell) and
// cached until that character's facts change; membership (who is in or beside the cell) is
// read from the roster at the moment the peer's cell state is built, which is itself an event
// (cell entry, ring join, refresh), never a tick.
import { createHash } from 'node:crypto';
import type { PlayerDoc } from '../persist/playerstore';
import type { PhaseOverlay } from './peertags';

/** One fact about one ref, as THIS character's world has it. A tagged union: extend by `t`. */
export type Fact =
  | { t: 'dead' }
  | { t: 'disabled' }
  | { t: 'enabled' }
  | { t: 'moved'; cell: string; pos: [number, number, number]; rot: [number, number, number] }
  | { t: 'invDelta'; items: Record<string, number> } // recordId -> count added (+) / removed (-)
  | { t: 'lock'; level: number }; // 0 = unlocked

export type CellFacts = Record<string, Fact>;

/** Per-field caps (PlayerDoc has no doc-level cap). A write past one is refused, not trimmed:
 *  dropping an earned fact silently would un-happen a quest step. */
export const MAX_FACTS_PER_CELL = 256;
export const MAX_FACT_CELLS = 512;
export const MAX_INV_DELTA_ITEMS = 64;
const MAX_KEY_LEN = 128;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const vec3 = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every(finite);

/** Shape check for a fact (callers and a loaded doc both go through it). */
export function validFact(f: unknown): f is Fact {
  if (!f || typeof f !== 'object') return false;
  const o = f as Record<string, unknown>;
  switch (o['t']) {
    case 'dead': case 'disabled': case 'enabled': return true;
    case 'moved': return typeof o['cell'] === 'string' && o['cell'].length <= MAX_KEY_LEN && vec3(o['pos']) && vec3(o['rot']);
    case 'invDelta': {
      const items = o['items'];
      if (!items || typeof items !== 'object') return false;
      const e = Object.entries(items as Record<string, unknown>);
      return e.length <= MAX_INV_DELTA_ITEMS && e.every(([k, v]) => k.length <= MAX_KEY_LEN && Number.isInteger(v));
    }
    case 'lock': return Number.isInteger(o['level']) && (o['level'] as number) >= 0;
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

/** What the peer's PhaseOverlay can express of a fact set (see the header for the rest). */
export function overlayOf(facts: CellFacts | undefined): PhaseOverlay {
  const enabled: string[] = [];
  const disabled: string[] = [];
  for (const r of Object.keys(facts ?? {}).sort()) {
    const t = facts![r]!.t;
    if (t === 'dead' || t === 'disabled') disabled.push(r);
    else if (t === 'enabled') enabled.push(r);
  }
  const o: PhaseOverlay = {};
  if (enabled.length) o.enabled = enabled;
  if (disabled.length) o.disabled = disabled;
  return o;
}

/** The minimal PlayerStore surface the fact writes need. */
export interface FactStore {
  update(key: string, fn: (doc: PlayerDoc) => void, flush: 'now' | 'debounced' | 'sweep'): void;
  getCached(key: string): PlayerDoc | undefined;
}

/** Records (or replaces) one fact. False when it is malformed or a cap would be crossed.
 *  Flushed 'debounced', as journal advances are (quests.ts): a fact is quest progress and must
 *  not wait for the 45 s sweep, while a burst of facts from one stage collapses into one write. */
export function setFact(store: FactStore, charId: string, cellKey: string, refKey: string, fact: Fact): boolean {
  if (!validFact(fact) || cellKey.length > MAX_KEY_LEN || refKey.length > MAX_KEY_LEN) return false;
  const cur = store.getCached(charId)?.facts;
  const cell = cur?.[cellKey];
  if (!cell && Object.keys(cur ?? {}).length >= MAX_FACT_CELLS) return false;
  if (!(cell && refKey in cell) && Object.keys(cell ?? {}).length >= MAX_FACTS_PER_CELL) return false;
  let ok = true;
  store.update(charId, (doc) => {
    // Re-checked on the doc the store resolved (it may have just been loaded from disk).
    const all = (doc.facts ??= {});
    if (!all[cellKey] && Object.keys(all).length >= MAX_FACT_CELLS) { ok = false; return; }
    const c = (all[cellKey] ??= {});
    if (!(refKey in c) && Object.keys(c).length >= MAX_FACTS_PER_CELL) { ok = false; return; }
    c[refKey] = fact;
  }, 'debounced');
  return ok;
}

/** Forgets one fact (the ref is back to whatever the base says). Empty containers are pruned so
 *  a character with nothing left is byte-identical to one that never had facts. */
export function clearFact(store: FactStore, charId: string, cellKey: string, refKey: string): boolean {
  const had = store.getCached(charId)?.facts?.[cellKey]?.[refKey] !== undefined;
  if (!had) return false;
  store.update(charId, (doc) => {
    const c = doc.facts?.[cellKey];
    if (!c) return;
    delete c[refKey];
    if (Object.keys(c).length === 0) delete doc.facts![cellKey];
    if (Object.keys(doc.facts!).length === 0) delete doc.facts;
  }, 'debounced');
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
}

/** The ACTIVE phases per cell, derived from members' facts. Derivation (hash + projection) is
 *  cached per (character, cell) and redone only after `factsChanged` for that character. */
export class PhaseIndex {
  /** charId -> cellKey -> { key, overlay } (key undefined = base). */
  private cache = new Map<string, Map<string, { key: string | undefined; overlay: PhaseOverlay }>>();
  /** How many derivations ran (tests: no work without a fact change). */
  recomputes = 0;

  constructor(private deps: PhaseIndexDeps) {}

  private entry(charId: string, cellKey: string): { key: string | undefined; overlay: PhaseOverlay } {
    let per = this.cache.get(charId);
    if (!per) { per = new Map(); this.cache.set(charId, per); }
    let e = per.get(cellKey);
    if (!e) {
      this.recomputes++;
      const f = this.deps.facts(charId)?.[cellKey];
      e = { key: phaseKeyOf(f), overlay: overlayOf(f) };
      per.set(cellKey, e);
    }
    return e;
  }

  /** WorldState.playerPhaseKey: this character's key for the cell, undefined = base. */
  keyOf(charId: string, cellKey: string): string | undefined {
    return this.entry(charId, cellKey).key;
  }

  /** WorldState.phaseOverlays: one overlay per active non-base key; undefined when the cell has
   *  none, so the peer body is exactly today's. Members sharing a key have identical facts, so
   *  the union of their overlays is any one of them. */
  overlays(cellKey: string): Record<string, PhaseOverlay> | undefined {
    let out: Record<string, PhaseOverlay> | undefined;
    for (const m of this.deps.members()) {
      if (m.system === true || !this.deps.visible(m.cellKey, cellKey)) continue;
      const e = this.entry(m.charId, cellKey);
      if (e.key === undefined || out?.[e.key]) continue;
      (out ??= {})[e.key] = e.overlay;
    }
    return out;
  }

  /** Runs a fact write for one character and cell, re-deriving only that entry. Returns the
   *  key they held before and hold after, so the caller can tell the peer when it moved. */
  change(charId: string, cellKey: string, write: () => boolean): { ok: boolean; before: string | undefined; after: string | undefined } {
    const before = this.keyOf(charId, cellKey);
    const ok = write();
    if (!ok) return { ok, before, after: before };
    this.cache.get(charId)?.delete(cellKey);
    return { ok, before, after: this.keyOf(charId, cellKey) };
  }

  /** A character went offline: forget their derived entries (facts stay on the doc). */
  forget(charId: string): void { this.cache.delete(charId); }
}

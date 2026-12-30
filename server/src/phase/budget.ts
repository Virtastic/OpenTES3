// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-275: THE PHASE BUDGET. How many peer phases may be active at once, per cell and per
// region, and who falls back to the base phase when there are more.
//
// WHY A CAP. The peer interns phase keys into a 256-bit mask PER PROCESS (one process per
// region; mwmp/phases.cpp; 64 bits before OT3-1858). Past 256 distinct keys, keys share bits chosen by hash, and two
// phases that share a bit collide with each other: a player starts colliding with, and being
// targeted by, actors outside their phase. Every active phase is also extra refs the peer
// simulates and extra actor batches per frame. So the server, not the engine, decides which
// phases the peer holds, and keeps the region under the engine's 256 with headroom.
// Browsers are unaffected: their cell version is built per viewer by the server.
//
// ACTIVE. A (cell, peer key) is DEMANDED when at least one online character whose peer key for
// that cell is that key stands in or next to the cell (cellsVisible). A demanded key is
// ADMITTED (the peer holds its overlay, avatars are tagged with it) while the caps allow,
// otherwise CAPPED.
//
// THE RULE (deterministic, stable, no flapping):
//   1. An admitted key is never taken away from players who are near it. A newcomer, however
//      many players it has, waits for a free slot: nobody is downgraded to base mid-fight
//      because someone else arrived.
//   2. An admitted key nobody is near any more is released at once when none of its holders
//      is online (logged off, or their facts moved them to another key), and after
//      releaseGraceMs when its holders are online but elsewhere (walking along a cell border
//      must not re-send the cell to the peer on every crossing). An idle slot (nobody near)
//      inside its grace is given up early when a waiter needs it: nobody near loses anything.
//   3. Free slots go to waiters by (rank, rule 4) -> (players near, most first) -> (waiting longest first) ->
//      (cell, key) lexically. Most players first because each slot then fixes the most
//      players' physics; longest-waiting breaks ties so equal waiters are served in order;
//      the lexical last resort makes the outcome independent of Map iteration order.
//   4. STRANGERS CANNOT TAKE THE SLOTS A QUEST STEP NEEDS (OT3-1063 finding 510). Every kill or
//      theft gives its character a world of their own, so the characters standing in a town of
//      100 players ask for more keys than any cap, and a private fight (fork.ts) or an escort
//      (escort.ts) needs a NEW key: it was refused for as long as passers-by whose only
//      difference is a dead villager held the slots. A key has a RANK by what the peer loses
//      without it (rankOfOverlay): 0 only hides refs (its holder, simulated as base, bumps into
//      someone they cannot see), 1 also holds a quest's own actor (enabled / moved in: inert
//      without the slot), 2 is a running private fight or escort (cannot happen at all). Rank 0
//      may fill the cap minus the reserve, rank 1 the cap minus half of it, rank 2 all of it;
//      waiters are served by rank first. Rule 1 still holds: nobody admitted is pushed out.
//   Re-evaluated on every reconcile (fact change, cell change, the 2 s peer pass).
//
// WHAT A CAPPED PLAYER EXPERIENCES. Their screen is unchanged: the viewer key (all facts)
// still builds their cell, so an NPC dead for them stays hidden, a door they unlocked stays
// unlocked. But the peer simulates them in the BASE phase: an NPC dead or disabled for them
// is alive on the peer, so their avatar can bump into it (an invisible obstacle) and its AI
// can see, follow and attack them (hits from an attacker they cannot see); an NPC only THEIR
// facts enable is not on the peer at all, so it stands inert on their screen (no puppet, no
// AI) and requests on it are refused as out-of-phase. It lasts until a slot frees (rule 3).
//
// THE OT3-267 STALE-CACHE GAP. A key is only ever reported (playerPhaseKey, the stream's
// groups) once it is admitted, and admission re-sends the cell to the peer in the same step
// (server.ts syncPhases). So a viewer whose key is new is BASE, and sees the base actors,
// until then -- no longer "no tagged actors at all". What is left is the time between the
// admission and that queued WorldCellState reaching the cell's lane (phaseStream.peerState):
// for that window present() checks the new key against the previous phaseRefs, so tagged
// actors may be hidden from that viewer for one lane turn (milliseconds, no frame normally).

import { log } from '../log';
import { census, metrics } from '../metrics';

/** The engine's phase mask width per peer process (mwmp/phases.cpp). */
export const ENGINE_PHASE_BITS = 256;

export interface PhaseCaps {
  /** Admitted peer phases per cell (the base phase is not counted). */
  perCell: number;
  /** Distinct admitted peer phase keys per region (= per peer process). <= ENGINE_PHASE_BITS. */
  perRegion: number;
  /** A cell whose DEMANDED phase count passes this logs a warning and counts on the alert gauge. */
  alertPerCell: number;
  /** How long an admitted key whose holders are online but not near keeps its slot. */
  releaseGraceMs: number;
  /** Rule 4: slots of the cell / region cap that keys of a lower rank leave free. Never more
   *  than half the cap; absent = none (every key may fill the cap). */
  reservePerCell?: number;
  reservePerRegion?: number;
}

export const DEFAULT_PHASE_CAPS: PhaseCaps = { perCell: 24, perRegion: 240, alertPerCell: 12, releaseGraceMs: 30_000,
  reservePerCell: 12, reservePerRegion: 80 };

/** Rule 4: what the peer loses when a key is not admitted. 2 = a private fight or escort,
 *  1 = a quest's own actor stands in it, 0 = it only hides refs. */
export type PhaseRank = 0 | 1 | 2;
export function rankOfOverlay(o: { enabled?: readonly string[]; forked?: readonly string[]; arrived?: readonly string[] }): PhaseRank {
  return o.forked?.length ? 2 : o.enabled?.length || o.arrived?.length ? 1 : 0;
}

/** One (cell, key) as the roster has it right now. */
export interface Demand {
  /** Online holders of the key standing in or next to the cell. */
  near: number;
  /** Online holders anywhere. */
  online: number;
  /** Rule 4 (absent = 0). A key is a hash of its overlay, so one key always has one rank. */
  rank?: PhaseRank;
}

export interface RegionPhaseStats {
  region: string;
  /** Distinct admitted keys in the region (what the engine's mask holds). */
  active: number;
  /** The most admitted keys in one cell of the region. */
  maxPerCell: number;
  /** The most DEMANDED keys in one cell of the region (admitted + capped). */
  maxDemandPerCell: number;
  /** Cells whose demand passes alertPerCell. */
  overAlert: number;
  /** Players near a capped key (simulated as base on the peer right now). */
  cappedPlayers: number;
}

interface Slot { since: number; idleSince?: number; rank: PhaseRank }
interface Wait { since: number; near: number }

const LOG_EVERY_MS = 10_000;

export class PhaseBudget {
  private admitted = new Map<string, Map<string, Slot>>();
  /** region -> key -> how many cells of the region hold it admitted. */
  private regionKeys = new Map<string, Map<string, number>>();
  /** region -> admitted keys by rank (rule 4). */
  private regionRanks = new Map<string, [number, number, number]>();
  private waiting = new Map<string, Map<string, Wait>>();
  private demandCount = new Map<string, number>();
  private alerted = new Set<string>();
  private lastCapLog = -Infinity;
  private suppressed = 0;
  /** (cell, key) pairs that went from demanded to capped (tests; the counter mirrors it). */
  cappedTotal = 0;

  constructor(readonly caps: PhaseCaps, private readonly deps: { regionOf: (cellKey: string) => string; now?: () => number }) {}

  private now(): number { return this.deps.now?.() ?? Date.now(); }

  admittedIn(cellKey: string, key: string): boolean { return this.admitted.get(cellKey)?.has(key) === true; }

  /** Does the peer hold any phase of this cell? (admittedIn is false for every key of the others.) */
  anyIn(cellKey: string): boolean { return this.admitted.has(cellKey); }

  /** The cells the peer holds any phase of (finding 2401). */
  admittedCells(): Iterable<string> { return this.admitted.keys(); }

  /** The admitted keys of a cell, sorted. Empty: the peer holds only the base. */
  activeKeys(cellKey: string): string[] { return [...(this.admitted.get(cellKey)?.keys() ?? [])].sort(); }

  /** OT3-400: who is capped right now (staff /phases): cell, key, players near, how long it has waited. */
  cappedList(now = Date.now()): { cellKey: string; region: string; key: string; near: number; waitedMs: number }[] {
    const out: { cellKey: string; region: string; key: string; near: number; waitedMs: number }[] = [];
    for (const [cellKey, w] of this.waiting) {
      for (const [key, x] of w) out.push({ cellKey, region: this.deps.regionOf(cellKey), key, near: x.near, waitedMs: now - x.since });
    }
    return out.sort((a, b) => b.near - a.near || b.waitedMs - a.waitedMs);
  }

  /** Does anybody wait for a place in this cell? */
  waitsIn(cellKey: string): boolean { return this.waiting.has(cellKey); }

  isCapped(cellKey: string, key: string): boolean { return this.waiting.get(cellKey)?.has(key) === true; }

  /** Rule 4: how many keys of `rank` or below may be admitted under `cap`. */
  private static limit(cap: number, reserve: number | undefined, rank: PhaseRank): number {
    const kept = Math.min(Math.max(0, reserve ?? 0), Math.floor(cap / 2));
    return rank === 2 ? cap : cap - (rank === 1 ? Math.floor(kept / 2) : kept);
  }

  /** Is there no slot for a new key of `rank`, given the admitted keys by rank? Each rank's limit
   *  counts that rank and all below it, so a new key must fit under its own and every higher one
   *  (else keys that only hide someone would fill what quest actors left for private fights).
   *  Returns the highest rank whose release makes room, undefined = there is room. */
  private static full(by: readonly number[], cap: number, reserve: number | undefined, rank: PhaseRank): PhaseRank | undefined {
    let n = 0;
    for (const r of [0, 1, 2] as const) {
      n += by[r]!;
      if (r >= rank && n >= PhaseBudget.limit(cap, reserve, r)) return r;
    }
    return undefined;
  }

  private cellFull(cellKey: string, rank: PhaseRank): PhaseRank | undefined {
    const by = [0, 0, 0];
    for (const s of this.admitted.get(cellKey)?.values() ?? []) by[s.rank]!++;
    return PhaseBudget.full(by, this.caps.perCell, this.caps.reservePerCell, rank);
  }

  private regionFull(region: string, rank: PhaseRank): PhaseRank | undefined {
    return PhaseBudget.full(this.regionRanks.get(region) ?? [0, 0, 0], this.caps.perRegion, this.caps.reservePerRegion, rank);
  }

  private admit(cellKey: string, key: string, now: number, rank: PhaseRank): void {
    let c = this.admitted.get(cellKey);
    if (!c) this.admitted.set(cellKey, (c = new Map()));
    c.set(key, { since: now, rank });
    const region = this.deps.regionOf(cellKey);
    let r = this.regionKeys.get(region);
    if (!r) this.regionKeys.set(region, (r = new Map()));
    if (!r.has(key)) {
      const by = this.regionRanks.get(region) ?? [0, 0, 0];
      by[rank]++;
      this.regionRanks.set(region, by);
    }
    r.set(key, (r.get(key) ?? 0) + 1);
  }

  private release(cellKey: string, key: string): void {
    const c = this.admitted.get(cellKey);
    const slot = c?.get(key);
    if (!c || !slot) return;
    c.delete(key);
    if (c.size === 0) this.admitted.delete(cellKey);
    const region = this.deps.regionOf(cellKey);
    const r = this.regionKeys.get(region);
    const n = (r?.get(key) ?? 1) - 1;
    if (n > 0) r!.set(key, n);
    else {
      if (r?.delete(key)) this.regionRanks.get(region)![slot.rank]--;
      if (r?.size === 0) { this.regionKeys.delete(region); this.regionRanks.delete(region); }
    }
  }

  /** The oldest idle slot (nobody near) of `cellKey`, of `maxRank` or below. Undefined: none can
   *  be given up. */
  private idleVictim(cellKey: string, maxRank: PhaseRank = 2): [string, string] | undefined {
    let best: [string, string, number] | undefined;
    for (const [key, s] of this.admitted.get(cellKey) ?? []) {
      if (s.idleSince === undefined || s.rank > maxRank) continue;
      if (!best || s.idleSince < best[2] || (s.idleSince === best[2] && key < best[1])) best = [cellKey, key, s.idleSince];
    }
    return best ? [best[0], best[1]] : undefined;
  }

  /** The key of `region` whose release frees an engine bit with nobody near losing anything: idle
   *  in EVERY cell that holds it (OT3-1063 finding 341: a holder who walked off a cell border is
   *  admitted in two or three cells; only single-cell keys used to count, so a newcomer waited out
   *  the whole grace as base). Oldest by when the key last had anyone near. Returns its cells. */
  private regionVictim(region: string, maxRank: PhaseRank = 2): { key: string; cells: string[] } | undefined {
    const byKey = new Map<string, { cells: string[]; idle: number; busy: boolean }>();
    for (const [cellKey, slots] of this.admitted) {
      if (this.deps.regionOf(cellKey) !== region) continue;
      for (const [key, s] of slots) {
        if (s.rank > maxRank) continue;
        let e = byKey.get(key);
        if (!e) byKey.set(key, (e = { cells: [], idle: -Infinity, busy: false }));
        e.cells.push(cellKey);
        if (s.idleSince === undefined) e.busy = true;
        else e.idle = Math.max(e.idle, s.idleSince);
      }
    }
    let best: { key: string; cells: string[]; idle: number } | undefined;
    for (const [key, e] of byKey) {
      if (e.busy) continue;
      if (!best || e.idle < best.idle || (e.idle === best.idle && key < best.key)) best = { key, cells: e.cells.sort(), idle: e.idle };
    }
    return best ? { key: best.key, cells: best.cells } : undefined;
  }

  /** Can (cellKey, key) be admitted now, giving up idle slots if that makes room? Nothing is given
   *  up unless the admission then goes through (OT3-1063 finding 340: a cell victim released for a
   *  waiter the region cap still refused dropped a friend's overlay and re-sent the cell for nothing). */
  private makeRoom(cellKey: string, key: string, rank: PhaseRank, changed: Set<string>): boolean {
    const plan = this.plan(cellKey, key, rank);
    if (!plan) return false;
    for (const [c, k] of plan) {
      if (!this.admitted.get(c)?.has(k)) continue;
      this.release(c, k);
      changed.add(c);
    }
    return true;
  }

  /** The idle slots to give up so (cellKey, key) can be admitted (none = there is room as it is);
   *  undefined = it cannot be. Read-only. */
  private plan(cellKey: string, key: string | undefined, rank: PhaseRank): [string, string][] | undefined {
    const out: [string, string][] = [];
    const cellFull = this.cellFull(cellKey, rank);
    const cellVictim = cellFull !== undefined ? this.idleVictim(cellKey, cellFull) : undefined;
    if (cellFull !== undefined && !cellVictim) return undefined;
    if (cellVictim) out.push(cellVictim);
    const region = this.deps.regionOf(cellKey);
    const r = this.regionKeys.get(region);
    const regionFull = key !== undefined && r?.has(key) ? undefined : this.regionFull(region, rank);
    if (regionFull !== undefined) {
      // The cell victim frees a region bit itself when its key is held by that cell alone.
      const cellFreesBit = cellVictim !== undefined && r?.get(cellVictim[1]) === 1
        && this.admitted.get(cellKey)!.get(cellVictim[1])!.rank <= regionFull;
      if (!cellFreesBit) {
        const v = this.regionVictim(region, regionFull);
        if (!v) return undefined;
        for (const c of v.cells) out.push([c, v.key]);
      }
    }
    return out;
  }

  /** OT3-269: could a NEW key (one no cell of the region holds yet) be admitted in `cellKey`
   *  right now, counting idle slots that would be given up for it? Read-only. Asked for a
   *  private fight or an escort, so of the highest rank unless told otherwise. */
  hasRoom(cellKey: string, rank: PhaseRank = 2): boolean { return this.plan(cellKey, undefined, rank) !== undefined; }

  /** Brings admission in line with `demand` (cell -> key -> Demand). Returns the cells whose
   *  admitted set changed: the peer holding them needs the cell state again and its avatars
   *  their tags. Same demand twice = no change the second time. */
  reconcile(demand: ReadonlyMap<string, ReadonlyMap<string, Demand>>): Set<string> {
    const now = this.now();
    const changed = new Set<string>();
    // 1. Release (rule 2).
    for (const [cellKey, slots] of [...this.admitted]) {
      for (const [key, slot] of [...slots]) {
        const d = demand.get(cellKey)?.get(key);
        if (d && d.near > 0) { slot.idleSince = undefined; continue; }
        if (d && d.online > 0) {
          slot.idleSince ??= now;
          if (now - slot.idleSince < this.caps.releaseGraceMs) continue;
        }
        this.release(cellKey, key);
        changed.add(cellKey);
      }
    }
    // 2. Admit waiters and newcomers (rules 1 and 3).
    const cands: { cellKey: string; key: string; near: number; since: number; rank: PhaseRank }[] = [];
    for (const [cellKey, keys] of demand) {
      for (const [key, d] of keys) {
        if (d.near <= 0 || this.admittedIn(cellKey, key)) continue;
        cands.push({ cellKey, key, near: d.near, rank: d.rank ?? 0, since: this.waiting.get(cellKey)?.get(key)?.since ?? now });
      }
    }
    cands.sort((a, b) => b.rank - a.rank || b.near - a.near || a.since - b.since
      || (a.cellKey < b.cellKey ? -1 : a.cellKey > b.cellKey ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    for (const c of cands) {
      const w = this.waiting.get(c.cellKey);
      if (this.makeRoom(c.cellKey, c.key, c.rank, changed)) {
        this.admit(c.cellKey, c.key, now, c.rank);
        changed.add(c.cellKey);
        if (w?.delete(c.key)) {
          if (w.size === 0) this.waiting.delete(c.cellKey);
          log('info', 'phase.uncapped', { cellKey: c.cellKey, key: c.key, players: c.near, waitedMs: now - c.since });
        }
        continue;
      }
      if (w?.has(c.key)) { w.get(c.key)!.near = c.near; continue; }
      let ww = w;
      if (!ww) this.waiting.set(c.cellKey, (ww = new Map()));
      ww.set(c.key, { since: now, near: c.near });
      this.cappedTotal++;
      metrics.phaseCapped.inc();
      metrics.phaseCappedPlayersTotal.inc({}, c.near); // OT3-440 / OT3-400
      census('phase_capped', { cell: c.cellKey });
      census('phase_capped_players', { cell: c.cellKey }, c.near);
      this.capLog(c.cellKey, c.key, c.near, now);
    }
    // 3. Forget waiters nobody demands any more.
    for (const [cellKey, w] of [...this.waiting]) {
      for (const key of [...w.keys()]) {
        if ((demand.get(cellKey)?.get(key)?.near ?? 0) > 0 && !this.admittedIn(cellKey, key)) continue;
        w.delete(key);
      }
      if (w.size === 0) this.waiting.delete(cellKey);
    }
    // 4. The alert: demand per cell (admitted or not) against alertPerCell.
    this.demandCount.clear();
    for (const [cellKey, keys] of demand) {
      let n = 0;
      for (const d of keys.values()) if (d.near > 0) n++;
      if (n > 0) this.demandCount.set(cellKey, n);
      if (n > this.caps.alertPerCell) {
        if (!this.alerted.has(cellKey)) {
          this.alerted.add(cellKey);
          log('warn', 'phase.cell_over_alert', { cellKey, region: this.deps.regionOf(cellKey), phases: n, alertPerCell: this.caps.alertPerCell, perCell: this.caps.perCell });
        }
      } else this.alerted.delete(cellKey);
    }
    for (const cellKey of [...this.alerted]) if (!this.demandCount.has(cellKey)) this.alerted.delete(cellKey);
    return changed;
  }

  private capLog(cellKey: string, key: string, players: number, now: number): void {
    if (now - this.lastCapLog < LOG_EVERY_MS) { this.suppressed++; return; }
    const region = this.deps.regionOf(cellKey);
    log('warn', 'phase.capped', {
      cellKey, key, players, region,
      cellPhases: this.admitted.get(cellKey)?.size ?? 0, perCell: this.caps.perCell,
      regionPhases: this.regionKeys.get(region)?.size ?? 0, perRegion: this.caps.perRegion,
      suppressed: this.suppressed,
      effect: 'simulated as base on the peer until a slot frees; their screen is unchanged',
    });
    this.lastCapLog = now;
    this.suppressed = 0;
  }

  /** Per-region numbers for the metrics (regions with nothing to say are listed with zeros). */
  stats(regions: readonly string[]): RegionPhaseStats[] {
    const out = new Map<string, RegionPhaseStats>(regions.map((region) => [region, { region, active: 0, maxPerCell: 0, maxDemandPerCell: 0, overAlert: 0, cappedPlayers: 0 }]));
    const ofRegion = (region: string): RegionPhaseStats => {
      let s = out.get(region);
      if (!s) out.set(region, (s = { region, active: 0, maxPerCell: 0, maxDemandPerCell: 0, overAlert: 0, cappedPlayers: 0 }));
      return s;
    };
    const of = (cellKey: string): RegionPhaseStats => ofRegion(this.deps.regionOf(cellKey));
    for (const [region, keys] of this.regionKeys) ofRegion(region).active = keys.size;
    for (const [cellKey, slots] of this.admitted) { const s = of(cellKey); s.maxPerCell = Math.max(s.maxPerCell, slots.size); }
    for (const [cellKey, n] of this.demandCount) { const s = of(cellKey); s.maxDemandPerCell = Math.max(s.maxDemandPerCell, n); }
    for (const cellKey of this.alerted) of(cellKey).overAlert++;
    for (const [cellKey, w] of this.waiting) { const s = of(cellKey); for (const x of w.values()) s.cappedPlayers += x.near; }
    return [...out.values()];
  }
}

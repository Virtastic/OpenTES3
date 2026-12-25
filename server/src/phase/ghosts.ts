// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-274 (P12): GHOSTS. Players always see each other across phases; a player acting on
// something that is not in a viewer's phase, and the actor they act on, are drawn as ghosts.
//
// THE RULE. Player A is ENGAGED with (cell, ref, vphase?) while they fight a phase-only variant,
// talk to an NPC, escort or are followed by one, loot a corpse/container or activate an object.
// For a viewer V near that cell (cellsVisible) whose phase does NOT contain that ref:
//   - V sees A as a GHOST PLAYER (PlayerGhost {id: A, on}) -- translucent, everything else about
//     A unchanged (chat, trade, party, nameplate, collision);
//   - when the ref is an ACTOR, V also sees a GHOST TARGET: a client-local, inert, translucent
//     copy of it (GhostActor {gid, of, cellKey, ref, dead?} ... GhostActorEnd {gid}) driven by
//     a ghost-addressed copy of the actor's pose batch (below). V's own solid copy of the NPC is
//     untouched: V may see it twice, by design.
// A viewer whose phase contains the ref (a party member in A's world, anyone for whom the ref is
// untagged) sees nothing new. Nobody is ever hidden.
//
// PRESENCE. A variant (vphase K, variants.ts) is present only for viewers whose key is K (its
// original is present for everyone else, which is exactly why V needs a ghost). Any other ref:
// refPresentFor (stream.ts tags: party worlds and stronghold views included via viewerPhaseKey).
//
// ENGAGEMENTS (the call sites; no per-tick work):
//   fight  -- requestVariant with a combat target (fork.ts), and every request of a member that
//             variantRouteFor sends to the variant (melee, spell, projectile): OPEN; closed by the
//             variant's death or retirement.
//   talk   -- DialogueLock granted: OPEN; endTalk (Goodbye, idle, cell change, logout): closed.
//   follow -- a follow / escort claim on the actor: OPEN; dismissal or expiry: closed.
//   loot   -- ContainerOpen and each ContainerOpRequest: a PULSE (no close event exists) that
//             lasts LOOT_LINGER_MS from the last one.
//   use    -- ObjectActivated / ScriptActivate: a PULSE of LINGER_MS.
// A closed engagement LINGERS for LINGER_MS (1.5 s) so the ghost does not flicker between
// swings or between the fight and the loot. One timer (the earliest expiry) drives it.
//
// WHEN IT IS RECOMPUTED. On those events, on a viewer's cell change (Interest.moved), on a
// phase regroup (Interest.trackPhases / rephase: a fact, a party shift, the peer's phase set),
// on a variant's death, and on logout. Each recompute walks the engagements (zero in an
// unphased world: one size check) and their near viewers, diffs against what each viewer was
// last told and sends only the changes. A late joiner / a viewer arriving in the cell is
// covered by the same recompute (they are new in the diff). When a viewer's phase comes to
// contain the ref (they killed their own copy, joined A's party), the recompute ends the ghost:
// PlayerGhost off + GhostActorEnd, and their own solid stream carries on.
//
// THE POSE STREAM. The actor rides some tag set's ActorMoveBatch under its content ref (a
// variant under its ORIGINAL's ref, in set [K]). V's client already uses that ref for its own
// SOLID copy, so the ghost copy cannot reuse it. For each (cell, tag set) with ghost subscribers
// the relay builds ONE extra payload per distinct subscription (normally one per batch): only
// the subscribed entries, each ref rewritten to the net form (index = gid >= GHOST_ID_BASE,
// contentFile = -2). The client decodes it as `net = gid` and hands it to ghosts.lua. Cost:
// nothing unless a tagged batch has ghost subscribers (one Map lookup per tagged batch); then
// one O(entries) pass and one Buffer per subscription group per batch -- the same order as the
// tag-strip copy the relay already makes. The ghost copy obeys the same LOD/cull as the
// original stream, and is only sent to viewers near the cell.
//
// THE CAP. At most `cap` ghost targets per viewer ([phases] maxGhostTargetsPerViewer, default 6),
// nearest engaged player first (positions read at recompute time); the farthest are dropped.
// Ghost players are not capped (they are a flag on a puppet the viewer already has). Ghosts
// never consume peer phase slots: they are a relay/view feature only (budget.ts untouched).
//
// REFUSALS. A ghost target has no server ref: it is a client-local object, and every request
// naming its gid (net id >= GHOST_ID_BASE) is refused (isGhostNetRef). On the viewer's client it
// is inert (scripts/mp/ghosts.lua).

import type { Player } from '../core/players';
import type { JsLike } from '../proto/lser';
import { contentRefKey, netRefKey } from '../proto/ref';

/** Ghost target ids live in the net-id space above every id the cell store ever allocates. */
export const GHOST_ID_BASE = 0xf000_0000;
const GHOST_ID_SPAN = 0x0fff_ffff;
export const LINGER_MS = 1_500;
export const LOOT_LINGER_MS = 5_000;
export const DEFAULT_MAX_GHOST_TARGETS = 6;

export type EngageKind = 'fight' | 'talk' | 'follow' | 'loot' | 'use';

export const isGhostNetId = (n: unknown): boolean => typeof n === 'number' && n >= GHOST_ID_BASE && n <= 0xffff_ffff;
/** A refKey naming a ghost ('n:<gid>'): never a server object. */
export const isGhostNetRef = (refKey: string): boolean => refKey.startsWith('n:') && isGhostNetId(Number(refKey.slice(2)));

interface Engagement {
  kind: EngageKind;
  cellKey: string;
  refKey: string;
  vphase?: string;
  actor: boolean;
  /** Infinity while open; else the time the engagement (and its ghosts) end. */
  until: number;
}

export interface GhostTarget {
  gid: number;
  cellKey: string;
  refKey: string;
  vphase?: string;
  of: number;
  setId: number;
  dead: boolean;
}

/** One distinct subscription of a (cell, tag set): its ref -> gid map and who gets it. */
export interface GhostGroup { gids: Map<string, number>; players: Player[] }

export interface GhostDeps {
  /** Online players by id. */
  get(id: number): Player | undefined;
  /** The players near `cellKey` (cellsVisible), system peers included (they are skipped). */
  near(cellKey: string, fn: (p: Player) => void): void;
  /** Is the ref (a variant when vphase is set) in the phase `v` sees the cell in? */
  present(v: Player, cellKey: string, refKey: string, vphase: string | undefined): boolean;
  /** Finding 1035: is the ref (no variant) in everybody's phase? Then nobody near it is asked. Absent = everybody is. */
  forAll?(cellKey: string, refKey: string): boolean;
  /** The tag-set id the actor's poses ride in this cell; undefined = untagged (never a ghost). */
  setIdOf(cellKey: string, refKey: string, vphase: string | undefined): number | undefined;
  /** Is the actor (a variant when vphase is set) a corpse? */
  dead?(cellKey: string, refKey: string, vphase: string | undefined): boolean;
  /** The ref as an event body ({ref}|{net}). */
  refBody(refKey: string): Record<string, JsLike> | undefined;
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(t: unknown): void;
}

const engKey = (kind: EngageKind, cellKey: string, refKey: string, vphase?: string): string =>
  `${kind}|${cellKey}|${refKey}|${vphase ?? ''}`;
const targetKey = (cellKey: string, refKey: string, vphase?: string): string => `${cellKey}|${refKey}|${vphase ?? ''}`;

export class Ghosts {
  cap = DEFAULT_MAX_GHOST_TARGETS;
  private engaged = new Map<number, Map<string, Engagement>>();
  /** viewer id -> the player ids they were told are ghosts. */
  private shownPlayers = new Map<number, Set<number>>();
  /** viewer id -> gid -> the target they were told about. */
  private shownTargets = new Map<number, Map<number, GhostTarget>>();
  private gidOf = new Map<string, number>();
  private nextGid = 0;
  /** cellKey -> tag-set id -> subscription groups. Empty in an unphased world. */
  private subs = new Map<string, Map<number, GhostGroup[]>>();
  private timer: unknown;
  private timerAt = Infinity;
  /** Diagnostics / tests. */
  recomputes = 0;
  droppedByCap = 0;

  constructor(private deps: GhostDeps) {}

  /** Anyone engaged at all? (the unphased fast path) */
  get active(): boolean { return this.engaged.size > 0 || this.shownPlayers.size > 0 || this.shownTargets.size > 0; }

  /** Start (open) or refresh an engagement. `pulse`: it ends `linger` ms from now unless refreshed. */
  engage(playerId: number, kind: EngageKind, cellKey: string, refKey: string,
    opts: { vphase?: string; actor?: boolean; pulse?: boolean; linger?: number } = {}): void {
    if (!cellKey || !refKey) return;
    const p = this.deps.get(playerId);
    if (!p || p.system === true) return;
    let mine = this.engaged.get(playerId);
    if (!mine) this.engaged.set(playerId, (mine = new Map()));
    const k = engKey(kind, cellKey, refKey, opts.vphase);
    const was = mine.get(k);
    const until = opts.pulse ? this.deps.now() + (opts.linger ?? LINGER_MS) : Infinity;
    const actor = opts.actor === true || was?.actor === true;
    mine.set(k, { kind, cellKey, refKey, ...(opts.vphase !== undefined ? { vphase: opts.vphase } : {}), actor,
      until: was && was.until === Infinity && opts.pulse ? Infinity : until });
    if (until !== Infinity) this.arm(until);
    if (!was || was.actor !== actor) this.recompute();
  }

  /** Close engagements of a player: all of `kind` (optionally only that ref). They linger. */
  release(playerId: number, kind: EngageKind, refKey?: string, linger = LINGER_MS): void {
    const mine = this.engaged.get(playerId);
    if (!mine) return;
    const until = this.deps.now() + linger;
    let any = false;
    for (const e of mine.values()) {
      if (e.kind !== kind || (refKey !== undefined && e.refKey !== refKey) || e.until <= until) continue;
      e.until = until;
      any = true;
    }
    if (any) this.arm(until);
  }

  /** Close every engagement on (cell, ref, vphase) of any player: a variant died or was retired. */
  releaseRef(cellKey: string, refKey: string, vphase: string | undefined, linger = LINGER_MS): void {
    if (this.engaged.size === 0) return;
    const until = this.deps.now() + linger;
    let any = false;
    for (const mine of this.engaged.values()) {
      for (const e of mine.values()) {
        if (e.cellKey !== cellKey || e.refKey !== refKey || e.vphase !== vphase || e.until <= until) continue;
        if (e.kind !== 'fight') continue; // a conversation or a loot on the corpse goes on
        e.until = until;
        any = true;
      }
    }
    if (any) this.arm(until);
    this.recompute(); // a death flips the ghost target to a corpse at once
  }

  /** A player left the world: no linger, every ghost of and for them ends now. */
  forget(playerId: number): void {
    const had = this.engaged.delete(playerId);
    const sawP = this.shownPlayers.delete(playerId);
    const sawT = this.shownTargets.delete(playerId);
    if (had || sawP || sawT) this.recompute();
  }

  /** A viewer moved or regrouped (Interest): recompute only when something is engaged or shown. */
  touch(): void { if (this.active) this.recompute(); }

  private arm(at: number): void {
    if (at >= this.timerAt) return;
    if (this.timer !== undefined) this.deps.clearTimer(this.timer);
    this.timerAt = at;
    this.timer = this.deps.setTimer(() => {
      this.timer = undefined;
      this.timerAt = Infinity;
      this.expire();
    }, Math.max(0, at - this.deps.now()));
  }

  /** Drop the expired engagements, recompute, re-arm for the next. */
  expire(): void {
    const now = this.deps.now();
    let next = Infinity;
    for (const [id, mine] of this.engaged) {
      for (const [k, e] of mine) {
        if (e.until <= now) mine.delete(k);
        else if (e.until < next) next = e.until;
      }
      if (mine.size === 0) this.engaged.delete(id);
    }
    this.recompute();
    if (next !== Infinity) this.arm(next);
  }

  private gid(cellKey: string, refKey: string, vphase?: string): number {
    const k = targetKey(cellKey, refKey, vphase);
    let g = this.gidOf.get(k);
    if (g === undefined) {
      g = GHOST_ID_BASE + 1 + this.nextGid;
      this.nextGid = (this.nextGid + 1) % GHOST_ID_SPAN;
      this.gidOf.set(k, g);
    }
    return g;
  }

  /** The heart: who should see which ghosts now; send the differences; rebuild the relay groups. */
  recompute(): void {
    this.recomputes++;
    const now = this.deps.now();
    const wantPlayers = new Map<number, Set<number>>();
    const candidates = new Map<number, { t: GhostTarget; d2: number }[]>();
    const viewers = new Map<number, Player>();
    for (const [aId, mine] of this.engaged) {
      const a = this.deps.get(aId);
      if (!a || !a.inWorld) continue;
      for (const e of mine.values()) {
        if (e.until <= now || (e.vphase === undefined && this.deps.forAll?.(e.cellKey, e.refKey) === true)) continue;
        const setId = e.actor ? this.deps.setIdOf(e.cellKey, e.refKey, e.vphase) : undefined;
        this.deps.near(e.cellKey, (v) => {
          if (v.id === aId || v.system === true || !v.inWorld) return;
          if (this.deps.present(v, e.cellKey, e.refKey, e.vphase)) return;
          viewers.set(v.id, v);
          let ps = wantPlayers.get(v.id);
          if (!ps) wantPlayers.set(v.id, (ps = new Set()));
          ps.add(aId);
          if (setId === undefined) return;
          const dx = (v.pose?.x ?? 0) - (a.pose?.x ?? 0);
          const dy = (v.pose?.y ?? 0) - (a.pose?.y ?? 0);
          let list = candidates.get(v.id);
          if (!list) candidates.set(v.id, (list = []));
          if (list.some((c) => c.t.cellKey === e.cellKey && c.t.refKey === e.refKey && c.t.vphase === e.vphase)) return;
          list.push({ d2: dx * dx + dy * dy, t: { gid: this.gid(e.cellKey, e.refKey, e.vphase), cellKey: e.cellKey,
            refKey: e.refKey, ...(e.vphase !== undefined ? { vphase: e.vphase } : {}), of: aId, setId,
            dead: this.deps.dead?.(e.cellKey, e.refKey, e.vphase) === true } });
        });
      }
    }
    // Ghost players: diff per viewer.
    for (const vId of new Set([...this.shownPlayers.keys(), ...wantPlayers.keys()])) {
      const had = this.shownPlayers.get(vId) ?? new Set<number>();
      const want = wantPlayers.get(vId) ?? new Set<number>();
      const v = viewers.get(vId) ?? this.deps.get(vId);
      for (const id of want) if (!had.has(id)) v?.peer.sendEvent('PlayerGhost', { id, on: true });
      for (const id of had) if (!want.has(id)) v?.peer.sendEvent('PlayerGhost', { id, on: false });
      if (want.size > 0) this.shownPlayers.set(vId, want);
      else this.shownPlayers.delete(vId);
    }
    // Ghost targets: cap (nearest first), diff per viewer.
    const inUse = new Set<number>();
    for (const vId of new Set([...this.shownTargets.keys(), ...candidates.keys()])) {
      const had = this.shownTargets.get(vId) ?? new Map<number, GhostTarget>();
      const list = (candidates.get(vId) ?? []).sort((x, y) => x.d2 - y.d2 || x.t.gid - y.t.gid);
      if (list.length > this.cap) this.droppedByCap += list.length - this.cap;
      const want = new Map(list.slice(0, Math.max(0, this.cap)).map((c) => [c.t.gid, c.t] as const));
      const v = viewers.get(vId) ?? this.deps.get(vId);
      for (const [gid, t] of want) {
        inUse.add(gid);
        const before = had.get(gid);
        if (before && before.dead === t.dead && before.of === t.of && before.setId === t.setId) continue;
        const ref = this.deps.refBody(t.refKey);
        if (!ref) { want.delete(gid); continue; }
        v?.peer.sendEvent('GhostActor', { gid, of: t.of, cellKey: t.cellKey, ...ref, ...(t.dead ? { dead: true } : {}) } as JsLike);
      }
      for (const gid of had.keys()) if (!want.has(gid)) v?.peer.sendEvent('GhostActorEnd', { gid });
      if (want.size > 0) this.shownTargets.set(vId, want);
      else this.shownTargets.delete(vId);
    }
    for (const [k, g] of this.gidOf) if (!inUse.has(g)) this.gidOf.delete(k);
    this.rebuildSubs(viewers);
  }

  private rebuildSubs(viewers: Map<number, Player>): void {
    this.subs.clear();
    for (const [vId, targets] of this.shownTargets) {
      const v = viewers.get(vId) ?? this.deps.get(vId);
      if (!v) continue;
      // per (cell, set): this viewer's gids
      const mine = new Map<string, Map<string, number>>();
      for (const t of targets.values()) {
        const k = `${t.cellKey}\0${t.setId}`;
        let m = mine.get(k);
        if (!m) mine.set(k, (m = new Map()));
        m.set(t.refKey, t.gid);
      }
      for (const [k, gids] of mine) {
        const [cellKey, setStr] = k.split('\0') as [string, string];
        const setId = Number(setStr);
        let bySet = this.subs.get(cellKey);
        if (!bySet) this.subs.set(cellKey, (bySet = new Map()));
        let groups = bySet.get(setId);
        if (!groups) bySet.set(setId, (groups = []));
        const sig = [...gids].sort().join(',');
        const g = groups.find((x) => [...x.gids].sort().join(',') === sig);
        if (g) g.players.push(v);
        else groups.push({ gids, players: [v] });
      }
    }
  }

  /** The relay's question for a tagged batch: who gets a ghost copy of it. Undefined = nobody
   *  (the common case: one Map lookup). */
  groupsFor(cellKey: string, setId: number): readonly GhostGroup[] | undefined {
    if (this.subs.size === 0) return undefined;
    return this.subs.get(cellKey)?.get(setId);
  }

  // ------------------------------------------------------------------ tests / metrics

  shownPlayersTo(viewerId: number): number[] { return [...(this.shownPlayers.get(viewerId) ?? [])].sort((a, b) => a - b); }
  shownTargetsTo(viewerId: number): GhostTarget[] { return [...(this.shownTargets.get(viewerId)?.values() ?? [])]; }
  engagementsOf(playerId: number): { kind: EngageKind; cellKey: string; refKey: string; vphase?: string; open: boolean }[] {
    return [...(this.engaged.get(playerId)?.values() ?? [])].map((e) => ({ kind: e.kind, cellKey: e.cellKey, refKey: e.refKey,
      ...(e.vphase !== undefined ? { vphase: e.vphase } : {}), open: e.until === Infinity }));
  }
  stats(): { engaged: number; ghostPlayers: number; ghostTargets: number; maxTargetsPerViewer: number; subscribers: number } {
    let ghostPlayers = 0, ghostTargets = 0, maxTargets = 0, subscribers = 0;
    for (const s of this.shownPlayers.values()) ghostPlayers += s.size;
    for (const s of this.shownTargets.values()) { ghostTargets += s.size; maxTargets = Math.max(maxTargets, s.size); }
    for (const bySet of this.subs.values()) for (const gs of bySet.values()) for (const g of gs) subscribers += g.players.length;
    let engaged = 0;
    for (const m of this.engaged.values()) engaged += m.size;
    return { engaged, ghostPlayers, ghostTargets, maxTargetsPerViewer: maxTargets, subscribers };
  }
}

/** ActorMoveBatch payload (PROTOCOL.md 0x0200: [u32 epoch][u8 count] + count x (8-byte ref +
 *  20-byte pose)) cut down to the entries `gids` names, each ref rewritten to the net form
 *  (u32 gid, i32 -2). Undefined when no entry is subscribed. */
export function ghostBatch(payload: Buffer, gids: ReadonlyMap<string, number>): Buffer | undefined {
  const count = payload.readUInt8(4);
  let hits = 0;
  const idx: number[] = [];
  for (let i = 0, off = 5; i < count; i++, off += 28) {
    const file = payload.readInt32LE(off + 4);
    const key = file === -2 ? netRefKey(payload.readUInt32LE(off)) : contentRefKey(payload.readUInt32LE(off), file);
    const g = gids.get(key);
    if (g === undefined) continue;
    idx.push(i, g);
    hits++;
  }
  if (hits === 0) return undefined;
  const out = Buffer.allocUnsafe(5 + hits * 28);
  payload.copy(out, 0, 0, 4);
  out.writeUInt8(hits, 4);
  for (let j = 0; j < idx.length; j += 2) {
    const src = 5 + idx[j]! * 28;
    const dst = 5 + (j / 2) * 28;
    payload.copy(out, dst, src, src + 28);
    out.writeUInt32LE(idx[j + 1]! >>> 0, dst);
    out.writeInt32LE(-2, dst + 4);
  }
  return out;
}

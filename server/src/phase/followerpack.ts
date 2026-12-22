// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 740: WHAT A FOLLOWER CARRIES BELONGS TO WHO IT FOLLOWS.
//
// An NPC who follows one character is that character's own copy (escort.ts), but its inventory was the
// container row (cell, NPC) like any actor's: one row for every player's copy of it in that cell and
// for the NPC everyone else meets there, and another one behind the next door. A sword handed to a
// hired companion was in every other player's companion too, and gone from their own in the next room.
//
// The pack is kept on the character (PlayerDoc.followerPacks, by content-ref key) from the first time
// anybody opens it while the NPC walks with them. It has no cell: doors, a relog, a peer restart and a
// "wait here" change nothing in it. Party members on the same walk open the owner's pack (there is one
// copy, so one pack). It ends with the NPC's death.
//
// WHOSE PACK an open is about (`of`): the owner's of the walk the opener is on; else the pack of the
// character whose world they stand in, while that world has the NPC away from its place, or while
// the NPC back at its place still shares its pack with them (their own `companion` local is set).
// Any other open is about the NPC everybody meets: the shared row, as before.
import type { CellDoc } from '../persist/cellstore';
import type { PlayerDoc } from '../persist/playerstore';
import type { Escort } from './escort';
import { wireItems } from '../core/containerstates';

export type FollowerPack = CellDoc['containers'][string] & { home: string };
/** `cellKey` and `phase`: the running copy that carries it (none: the NPC waits, or is at home). */
export interface PackOf { owner: string; home: string; cellKey?: string; phase?: string }
export interface PackViewer { id: number; charId: string; system?: boolean; bot?: boolean; cellKey?: string }
/** A character's packs are few: retail has three NPCs who share theirs. */
export const MAX_FOLLOWER_PACKS = 32;

export interface FollowerPackDeps {
  walkOf(charId: string, refKey: string): Escort | undefined;
  walks(): Iterable<Escort>;
  /** The character whose world `p` stands in. */
  worldOf(p: PackViewer, cellKey: string): string;
  /** The peer phase `p` sees `cellKey` in. */
  phaseOf(p: PackViewer, cellKey: string): string | undefined;
  online(): Iterable<PackViewer>;
  near(p: PackViewer, cellKey: string): boolean;
  doc(charId: string): PlayerDoc | undefined;
  update(charId: string, fn: (doc: PlayerDoc) => void): void;
}

export class FollowerPacks {
  constructor(private deps: FollowerPackDeps) {}

  of(p: PackViewer, cellKey: string, refKey: string): PackOf | undefined {
    if (p.system === true || !p.charId || refKey.charCodeAt(0) !== 99 /* c */) return undefined;
    const world = this.deps.worldOf(p, cellKey);
    const e = this.deps.walkOf(p.charId, refKey) ?? this.deps.walkOf(world, refKey);
    if (e) return { owner: e.owner, home: e.home, cellKey: e.cellKey, phase: e.phase };
    const pack = this.row(world, refKey);
    if (!pack) return undefined;
    const doc = this.deps.doc(world);
    const f = doc?.facts?.[pack.home]?.[refKey];
    if (f ? f.t !== 'moved' : !Object.values(doc?.memberVars ?? {}).some((c) => (c[refKey]?.['companion'] ?? 0) !== 0)) return undefined;
    return { owner: world, home: pack.home };
  }

  /** The running walk `owner` started. */
  walk(owner: string, refKey: string): Escort | undefined { return this.deps.walkOf(owner, refKey) ?? [...this.deps.walks()].find((e) => e.owner === owner && e.refKey === refKey); }

  row(owner: string, refKey: string): FollowerPack | undefined { return this.deps.doc(owner)?.followerPacks?.[refKey]; }

  /** The copy's own things, as its holder reads them the first time somebody looks. */
  seed(owner: string, refKey: string, pack: FollowerPack): void {
    this.deps.update(owner, (doc) => {
      const all = (doc.followerPacks ??= {});
      if (all[refKey] === undefined && Object.keys(all).length >= MAX_FOLLOWER_PACKS) return;
      all[refKey] = pack;
    });
  }

  /** The pack was changed in place. */
  touch(owner: string): void { this.deps.update(owner, () => {}); }

  /** The walk whose copy stands at (cellKey, refKey, phase). */
  walkAt(cellKey: string, refKey: string, phase: string): Escort | undefined {
    for (const e of this.deps.walks()) if (e.refKey === refKey && e.cellKey === cellKey && e.phase === phase) return e;
    return undefined;
  }

  /** What the copy (cellKey, refKey, phase) is stood up with: its walk's pack; for one that waits, the
   *  pack of the one character in that phase (two of them there: neither's). */
  carried(cellKey: string, refKey: string, phase: string): FollowerPack | undefined {
    const e = this.walkAt(cellKey, refKey, phase);
    if (e) return this.row(e.owner, refKey);
    const chars = new Set<string>();
    for (const p of this.deps.online()) {
      if (p.system !== true && p.bot !== true && this.deps.near(p, cellKey) && this.deps.phaseOf(p, cellKey) === phase) chars.add(this.deps.worldOf(p, cellKey));
    }
    return chars.size === 1 ? this.row([...chars][0]!, refKey) : undefined;
  }

  /** Everybody who opens the same pack where they stand. */
  sharers(owner: string, refKey: string): number[] {
    const out: number[] = [];
    for (const p of this.deps.online()) if (p.cellKey && this.of(p, p.cellKey, refKey)?.owner === owner) out.push(p.id);
    return out;
  }

  /** The packs `p` sees, and the cell each one's carrier stands in. */
  private shown(p: PackViewer, cellKey: string): { refKey: string; at: string; pack: FollowerPack }[] {
    const refs = new Set(Object.keys(this.deps.doc(this.deps.worldOf(p, cellKey))?.followerPacks ?? {}));
    for (const e of this.deps.walks()) if (e.members.includes(p.charId)) refs.add(e.refKey);
    const out: { refKey: string; at: string; pack: FollowerPack }[] = [];
    for (const refKey of refs) {
      const v = this.of(p, cellKey, refKey);
      const pack = v && this.row(v.owner, refKey);
      if (!v || !pack) continue;
      const f = this.deps.doc(v.owner)?.facts?.[v.home]?.[refKey];
      out.push({ refKey, pack, at: v.cellKey ?? (f?.t === 'moved' ? f.cell : v.home) });
    }
    return out;
  }

  /** A viewer's cell state: every engine lays a container row on the actor it names wherever that actor
   *  stands, so the shared row of an NPC who walks with them is left out and its own pack is named in
   *  the cell it stands in. The body may be shared between viewers: a copy when anything changes. */
  inCellState<T extends Record<string, unknown>>(p: PackViewer, cellKey: string, body: T): T {
    if (p.system === true || !p.charId) return body;
    const had = (body['containers'] ?? {}) as Record<string, unknown>;
    let next: Record<string, unknown> | undefined;
    for (const { refKey, at, pack } of this.shown(p, cellKey)) {
      if (at !== cellKey && had[refKey] === undefined) continue;
      next ??= { ...had };
      if (at === cellKey) next[refKey] = { items: wireItems(pack.items), stateSeq: pack.stateSeq };
      else delete next[refKey];
    }
    return next ? { ...body, containers: next } : body;
  }
}

/** The peer's variant row: record id -> count. */
export function packCounts(pack: FollowerPack): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of pack.items) if (i.n > 0) out[i.id] = (out[i.id] ?? 0) + i.n;
  return out;
}

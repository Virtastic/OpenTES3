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
// copy, so one pack).
//
// ITS DEATH (finding 743). What the copy carried is on its body for who it followed, where it fell and,
// after the next load, at the NPC's own place (dead there in their world). Everybody else who walked
// along finds the NPC's own gear on it, one copy each as on any body (OT3-82), less what the owner had
// taken out: what the owner gave it is the owner's. A guest of the walk (finding 496) finds nothing: the
// death is not theirs. Unless no quest names the NPC (a hireling, finding 1425): then a guest who stood by finds
// its gear as well, until they leave and have it alive at its place again (750). The NPC's own quest items are not on it: questloot.ts pays them at the death, as
// for a private fight's kill (finding 645). An item its death script adds is on it once (findings 482, 646).
//
// WHOSE PACK an open is about (`of`): the owner's of the walk the opener is on; else the pack of the
// character whose world they stand in, while that world has the NPC away from its place, or while
// the NPC back at its place still shares its pack with them (their own `companion` local is set).
// Any other open is about the NPC everybody meets: the shared row, as before.
import type { CellDoc } from '../persist/cellstore';
import type { PlayerDoc } from '../persist/playerstore';
import type { Escort } from './escort';
import type { StolenEntry } from '../core/stolen';
import { stands } from './relocate';
import { variantInvDelta } from './inventory';
import { wireItems } from '../core/containerstates';

export interface StolenLot { from: string; marks: StolenEntry[] }
export type FollowerPack = CellDoc['containers'][string] & { home: string;
  /** Finding 743: its body fell in this cell. The pack counts while the character's fact says `dead`. */
  dead?: string;
  /** Finding 1142: and at this place there. */
  fell?: { x: number; y: number; z: number; rotZ: number };
  /** What its own death script put on the body, each item once (finding 482). */
  gifts?: string[];
  /** Finding 1861: the stolen marks of what lies in it, by whose hand (worldstate.ts packMarks). */
  stolen?: StolenLot[];
  /** The holder read this body after the death: with script classes off it ran the death script too. */
  read?: true };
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
  questItem(id: string): boolean;
  /** Finding 708: what this character's quests gave the NPC (+) or took from it (-), and the write. */
  given?(charId: string, home: string, refKey: string): Record<string, number> | undefined;
  setGiven?(charId: string, home: string, refKey: string, items: Record<string, number>): void;
}

export class FollowerPacks {
  constructor(private deps: FollowerPackDeps) {}

  of(p: PackViewer, cellKey: string, refKey: string): PackOf | undefined {
    const v = this.find(p, cellKey, refKey);
    if (v) this.settle(v, refKey);
    return v;
  }

  /** Finding 708: once there is a pack, what a quest gives the NPC is in it, and no longer on the owner's
   *  record of the NPC as well: Calvus' 250 gold could be taken out twice. */
  private settle(v: PackOf, refKey: string): void {
    const pack = this.row(v.owner, refKey);
    if (!pack || pack.dead !== undefined) return;
    const gifts = this.gifts(v, refKey);
    if (!gifts.length) return;
    for (const [id, n] of gifts) add(pack.items, id, n);
    pack.stateSeq += 1;
    this.touch(v.owner);
    this.given(v, refKey);
  }
  private gifts(v: PackOf, refKey: string): [string, number][] {
    return Object.entries(this.deps.given?.(v.owner, v.home, refKey) ?? {}).filter(([, n]) => n > 0);
  }
  /** The owner's gifts are in the pack now; what a quest took from the NPC stays on record. */
  private given(v: PackOf, refKey: string): void {
    const all = this.deps.given?.(v.owner, v.home, refKey) ?? {};
    this.deps.setGiven?.(v.owner, v.home, refKey, Object.fromEntries(Object.entries(all).filter(([, n]) => n < 0)));
  }

  /** The holder read the walking copy: its pack. The copy carries what any of the walkers' quests gave it
   *  (inventory.ts variantInvDelta): the owner's goes into the pack, a friend's stays on the friend's record. */
  open(e: Pick<Escort, 'owner' | 'home' | 'members'>, refKey: string, pack: FollowerPack): void {
    const v: PackOf = { owner: e.owner, home: e.home };
    const mine = new Map(this.gifts(v, refKey));
    const laid = variantInvDelta(e.members.map((c) => this.deps.given?.(c, e.home, refKey))) ?? {};
    const own = pack.items.map((i) => ({ ...i }));
    for (const [id, n] of Object.entries(laid)) if (n > 0 && held(own, id) >= n) add(own, id, -n);
    const items = own.map((i) => ({ ...i }));
    for (const [id, n] of mine) add(items, id, n);
    this.seed(e.owner, refKey, { ...pack, items, origin: own });
    if (mine.size && this.row(e.owner, refKey)) this.given(v, refKey);
  }

  private find(p: PackViewer, cellKey: string, refKey: string): PackOf | undefined {
    if (p.system === true || !p.charId || refKey.charCodeAt(0) !== 99 /* c */) return undefined;
    const world = this.deps.worldOf(p, cellKey);
    const e = this.deps.walkOf(p.charId, refKey) ?? this.deps.walkOf(world, refKey);
    if (e) return { owner: e.owner, home: e.home, cellKey: e.cellKey, phase: e.phase };
    const body = this.row(p.charId, refKey);
    if (body?.dead !== undefined && (cellKey === body.dead || cellKey === body.home)
      && this.deps.doc(world)?.facts?.[body.home]?.[refKey]?.t === 'dead') return { owner: p.charId, home: body.home };
    const pack = this.row(world, refKey);
    if (!pack || pack.dead !== undefined) return undefined;
    const doc = this.deps.doc(world);
    const f = doc?.facts?.[pack.home]?.[refKey];
    if (f?.t !== 'moved' && (!stands(pack.home, f) || !Object.values(doc?.memberVars ?? {}).some((c) => (c[refKey]?.['companion'] ?? 0) !== 0))) return undefined; // finding 760: a gift is no absence
    return { owner: world, home: pack.home };
  }

  /** The running walk `owner` started. */
  walk(owner: string, refKey: string): Escort | undefined { return this.deps.walkOf(owner, refKey) ?? [...this.deps.walks()].find((e) => e.owner === owner && e.refKey === refKey); }

  row(owner: string, refKey: string): FollowerPack | undefined {
    const doc = this.deps.doc(owner);
    const pack = doc?.followerPacks?.[refKey];
    return pack && spent(doc!, refKey, pack) ? undefined : pack;
  }

  /** The copy's own things, as its holder reads them the first time somebody looks. */
  seed(owner: string, refKey: string, pack: FollowerPack): void {
    this.deps.update(owner, (doc) => {
      const all = (doc.followerPacks ??= {});
      for (const [k, had] of Object.entries(all)) if (spent(doc, k, had) || (had.dead !== undefined && had.items.length === 0)) delete all[k];
      if (all[refKey] === undefined && Object.keys(all).length >= MAX_FOLLOWER_PACKS) return;
      all[refKey] = pack;
    });
  }

  /** The walk's copy died in `at`: what each of its members finds on the body. Called before their `dead`
   *  facts are written. False = nobody ever looked into it: its holder has to be asked (then `read`). */
  bury(e: Pick<Escort, 'owner' | 'home' | 'refKey' | 'members'>, at: string, read?: FollowerPack['items'], fell?: FollowerPack['fell']): boolean {
    if (!read) this.settle({ owner: e.owner, home: e.home }, e.refKey);
    const had = read ? undefined : this.row(e.owner, e.refKey);
    const items = read ?? had?.items, own = read ?? had?.origin;
    if (!items || !own) return false;
    const left = new Map<string, number>(), paid = new Map<string, number>();
    for (const i of own) if (this.deps.questItem(i.id)) paid.set(i.id, (paid.get(i.id) ?? 0) + i.n);
    const body = items.map((i) => {
      const n = Math.min(i.n, paid.get(i.id) ?? 0);
      if (n > 0) paid.set(i.id, paid.get(i.id)! - n);
      return { ...i, n: i.n - n };
    }).filter((i) => i.n > 0);
    for (const i of body) left.set(i.id, (left.get(i.id) ?? 0) + i.n);
    const gear = own.filter((i) => !this.deps.questItem(i.id)).map((i) => ({ ...i, n: Math.min(i.n, left.get(i.id) ?? 0) })).filter((i) => i.n > 0);
    const given = beyond(body, gear); // finding 2212: what is not his own
    for (const c of new Set(e.members)) {
      if (read && this.deps.doc(c)?.facts?.[e.home]?.[e.refKey]?.t !== 'dead') continue; // the answer came after a guest had left
      const again = this.deps.doc(c)?.stoodUp?.[e.refKey]; // finding 2212: his own things were on the first body
      const mine = (again ? [...again, ...(c === e.owner ? given : [])] : c === e.owner ? body : gear).map((i) => ({ ...i }));
      this.deps.update(c, (doc) => { if (doc.followerPacks) delete doc.followerPacks[e.refKey]; if (again) doc.stoodUp![e.refKey] = []; });
      this.seed(c, e.refKey, { home: e.home, dead: at, ...(fell ? { fell: { ...fell } } : {}), items: mine, stateSeq: (had?.stateSeq ?? 0) + 1, origin: again ? [] : mine.map((i) => ({ ...i })), ...(c === e.owner && had?.stolen ? { stolen: had.stolen } : {}), ...(read ? { read: true } : {}) });
    }
    return true;
  }

  /** Finding 1425: a guest of the walk went away from the body and has the NPC alive again. Left on record, this
   *  body would be there once more when they killed that NPC themselves. */
  leave(charId: string, refKey: string): void {
    if (this.deps.doc(charId)?.followerPacks?.[refKey]?.dead === undefined) return;
    this.deps.update(charId, (doc) => { delete doc.followerPacks![refKey]; });
  }

  /** The NPC's own death script puts `n` of `item` on the body this character finds (finding 482's rule). */
  gift(charId: string, refKey: string, item: string, n: number): boolean {
    const pack = this.row(charId, refKey);
    if (pack?.dead === undefined || pack.gifts?.includes(item) || (pack.gifts?.length ?? 0) >= MAX_FOLLOWER_PACKS) return false;
    (pack.gifts ??= []).push(item);
    const held = pack.read ? (pack.origin ?? []).reduce((sum, i) => sum + (i.id.toLowerCase() === item ? i.n : 0), 0) : 0;
    if (held >= n) { this.touch(charId); return false; } // finding 646: the holder's answer had it already
    const stack = pack.items.find((i) => i.id.toLowerCase() === item && !i.st);
    if (stack) stack.n += n; else pack.items.push({ id: item, n });
    pack.stateSeq += 1;
    this.touch(charId);
    return true;
  }

  /** The pack was changed in place. */
  touch(owner: string): void { this.deps.update(owner, () => {}); }

  /** The walk whose copy stands at (cellKey, refKey, phase). */
  walkAt(cellKey: string, refKey: string, phase: string): Escort | undefined {
    for (const e of this.deps.walks()) if (e.refKey === refKey && e.cellKey === cellKey && e.phase === phase) return e;
    return undefined;
  }

  /** What the copy (cellKey, refKey, phase) is stood up with. */
  carried(cellKey: string, refKey: string, phase: string): FollowerPack | undefined {
    const owner = this.carriedFor(cellKey, refKey, phase);
    return owner === undefined ? undefined : this.row(owner, refKey);
  }
  /** Whose pack that is: its walk's; for one that waits, the one character's in that phase (two of them
   *  there: neither's). */
  private carriedFor(cellKey: string, refKey: string, phase: string): string | undefined {
    const e = this.walkAt(cellKey, refKey, phase);
    if (e) return e.owner;
    const chars = new Set<string>();
    for (const p of this.deps.online()) {
      if (p.system !== true && p.bot !== true && this.deps.near(p, cellKey) && this.deps.phaseOf(p, cellKey) === phase) chars.add(this.deps.worldOf(p, cellKey));
    }
    return chars.size === 1 ? [...chars][0]! : undefined;
  }

  /** Finding 751: the copy itself shot, drank or read `used` (record id -> count). -> whose pack it was and what
   *  came off it, never more than it held. */
  used(cellKey: string, refKey: string, phase: string, used: [string, number][]): { owner: string; pack: FollowerPack; off: [string, number][] } | undefined {
    const owner = this.carriedFor(cellKey, refKey, phase);
    const pack = owner === undefined ? undefined : this.row(owner, refKey);
    if (owner === undefined || !pack || pack.dead !== undefined) return undefined;
    const off: [string, number][] = [];
    for (const [id, want] of used) {
      const n = Math.min(want, held(pack.items, id.toLowerCase()));
      if (n <= 0) continue;
      add(pack.items, id.toLowerCase(), -n);
      off.push([id, n]);
    }
    if (off.length) { pack.stateSeq += 1; this.touch(owner); }
    return { owner, pack, off };
  }

  /** Everybody who opens the same pack where they stand. */
  sharers(owner: string, refKey: string): number[] {
    const out: number[] = [];
    for (const p of this.deps.online()) if (p.cellKey && this.of(p, p.cellKey, refKey)?.owner === owner) out.push(p.id);
    return out;
  }

  /** The packs `p` sees, and the cell each one's carrier stands in. */
  private shown(p: PackViewer, cellKey: string): { refKey: string; at: string; pack: FollowerPack }[] {
    const refs = new Set([p.charId, this.deps.worldOf(p, cellKey)].flatMap((c) => Object.keys(this.deps.doc(c)?.followerPacks ?? {})));
    for (const e of this.deps.walks()) if (e.members.includes(p.charId)) refs.add(e.refKey);
    const out: { refKey: string; at: string; pack: FollowerPack }[] = [];
    for (const refKey of refs) {
      const v = this.of(p, cellKey, refKey);
      const pack = v && this.row(v.owner, refKey);
      if (!v || !pack) continue;
      const f = this.deps.doc(v.owner)?.facts?.[v.home]?.[refKey];
      out.push({ refKey, pack, at: v.cellKey ?? (pack.dead !== undefined ? cellKey : f?.t === 'moved' ? f.cell : v.home) });
    }
    return out;
  }

  /** Finding 1142: the bodies of those who walked with `p` and fell in this cell, while something is left on them. */
  fallen(p: PackViewer, cellKey: string): { refKey: string; home: string; fell: NonNullable<FollowerPack['fell']> }[] {
    if (p.system === true || !p.charId) return [];
    const out: { refKey: string; home: string; fell: NonNullable<FollowerPack['fell']> }[] = [];
    for (const [refKey, pack] of Object.entries(this.deps.doc(p.charId)?.followerPacks ?? {})) {
      if (pack.dead !== cellKey || !pack.fell || pack.items.length === 0) continue;
      const v = this.of(p, cellKey, refKey);
      if (v?.owner === p.charId && v.phase === undefined) out.push({ refKey, home: pack.home, fell: pack.fell });
    }
    return out;
  }

  /** Finding 1142: a frame of `cellKey` with the bodies that belong to another cell laid in it (`foreign`, as an NPC a
   *  quest moved there, and dead). One at home is worldstate.ts corpseFor's. */
  withFallen<T extends Record<string, unknown>>(p: PackViewer, cellKey: string, body: T): T {
    return layBodies(body, this.fallen(p, cellKey).filter((b) => b.home !== cellKey));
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
    return this.withFallen(p, cellKey, next ? { ...body, containers: next } : body);
  }
}

/** A frame with these bodies, whose home is another cell, lying in it. */
export function layBodies<T extends Record<string, unknown>>(body: T, bodies: { refKey: string; home: string; fell: NonNullable<FollowerPack['fell']> }[]): T {
  if (bodies.length === 0) return body;
  const foreign = { ...(body['foreign'] as Record<string, unknown> | undefined) }, deaths = new Set(body['deaths'] as string[] | undefined);
  for (const b of bodies) { foreign[b.refKey] = { from: b.home, ...b.fell }; deaths.add(b.refKey); }
  return { ...body, foreign, deaths: [...deaths] };
}

/** A body's pack once the NPC is no longer dead in that character's world (it respawned, or the death was
 *  not theirs to keep). */
const spent = (doc: PlayerDoc, refKey: string, pack: FollowerPack): boolean =>
  pack.dead !== undefined && doc.facts?.[pack.home]?.[refKey]?.t !== 'dead';

/** What lies in `items` over what `own` accounts for. */
function beyond(items: FollowerPack['items'], own: FollowerPack['items']): FollowerPack['items'] {
  const less = new Map<string, number>();
  for (const i of own) less.set(i.id.toLowerCase(), (less.get(i.id.toLowerCase()) ?? 0) + i.n);
  return items.map((i) => {
    const id = i.id.toLowerCase(), n = Math.min(i.n, less.get(id) ?? 0);
    less.set(id, (less.get(id) ?? 0) - n);
    return { ...i, n: i.n - n };
  }).filter((i) => i.n > 0);
}
/** Finding 2212: he stands up again for them: what they had laid on this body. */
export const laidOnBody = (pack: FollowerPack | undefined): FollowerPack['items'] => (pack?.dead === undefined ? [] : beyond(pack.items, pack.origin ?? []));

const held = (items: FollowerPack['items'], id: string): number => items.reduce((sum, i) => sum + (i.id.toLowerCase() === id ? i.n : 0), 0);
/** `n` more (or fewer, the caller knows there are enough) of `id` in the list. */
function add(items: FollowerPack['items'], id: string, n: number): void {
  if (n > 0) {
    const i = items.find((x) => x.id.toLowerCase() === id);
    if (i) i.n += n; else items.push({ id, n });
    return;
  }
  for (let k = items.length - 1; k >= 0 && n < 0; k--) {
    const i = items[k]!;
    if (i.id.toLowerCase() !== id) continue;
    const off = Math.min(i.n, -n);
    i.n -= off; n += off;
    if (i.n === 0) items.splice(k, 1);
  }
}

/** The peer's variant row: record id -> count. */
export function packCounts(pack: FollowerPack): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of pack.items) if (i.n > 0) out[i.id] = (out[i.id] ?? 0) + i.n;
  return out;
}

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-268: A PHASE-ONLY VARIANT OF A CONTENT ACTOR.
//
// A phase tag (peertags.ts) can say "this content ref exists in phases {A,B}". It cannot make the
// SAME NPC fight in phase K while it stands untouched in every other phase: a content ref is one
// object with one health, one AI, one position. A variant is a runtime copy of that actor on the
// sim peer (same record, its own RefNum, health, AI, inventory, position) tagged ONLY with K,
// while the original is tagged with every active phase except K.
//
// IDENTITY. The server never names a variant with a net id: a net id makes every client build its
// own copy (ObjectPlace actor=true), and a K viewer already HAS the object for that NPC -- its copy
// of the original content ref, which is what quest scripts, dialogue filters and saved facts name.
// So a variant is addressed everywhere by (original refKey, phase K):
//   - the peer streams the variant's poses UNDER THE ORIGINAL'S REF inside the K-tagged batch
//     (actors.lua / variants.lua), so the server relays the 20 Hz stream byte-for-byte to K
//     viewers (stream.ts tag sets) and they puppet their copy of the original. The original's own
//     batch carries the "every phase but K" set, so K viewers never get it. No per-frame rewrite.
//   - discrete events from the peer about the variant carry the original's ref plus
//     `vphase: K`; the server relays them to K viewers only, with `vphase` stripped, so a client
//     never learns that a variant exists.
//   - a request from a viewer in K that names the original (a hit, a spell, an AI claim) is
//     routed to the variant: the server adds `vphase: K` on the way to the peer. One from any
//     other viewer reaches the original, exactly as before. A client-supplied `vphase` is dropped.
//
// LIFECYCLE. A variant is server state (this registry) rendered into the peer's WorldCellState
// (`variants`, plus the original's retag in `phaseRefs`), so requesting, retiring, a peer
// restart, a cell reload and a region handoff are all the same thing: the peer that holds the
// cell is sent the cell state and reconciles. A variant is retired when nobody in phase K is in
// or beside the cell (the same membership rule as PhaseIndex.overlays). Its death is exposed as
// (original refKey, phase K) and is NOT written to the shared cell doc.
//
// Not here, by ticket: P7 decides WHEN to fork a story fight (and removes the respawn stopgap);
// P8 records the per-character death fact from onVariantDeath; P9 (OT3-271) variants in other
// cells (`from`/`pose`: a relocated NPC at rest) and escort variants that cross cells (rehome,
// relocate.ts / escort.ts); P10 (OT3-272) gives a live variant's row
// the inventory delta its phase's quests made (`inv`), but a dead variant's corpse still cannot
// be looted: container requests on the original stay phase-checked (OT3-678: except a copy that
// stands in ANOTHER cell, a relocated NPC: its container row there is seeded from the copy,
// worldstate.ts foreignVariantFor / seedVariantCorpse);
// P11 parties sharing a phase; P12 ghosts (an out-of-phase viewer seeing the variant translucent:
// subscribe them to the variant's K tag set, see stream.ts).
import { steadyNow } from '../core/clock';
import { BASE_PHASE } from './peertags';
import type { EscortOrder } from './walkend';

/** The event field that names the variant (its phase key) between the server and the peer. */
export const VARIANT_FIELD = 'vphase';
/** The tag an original carries when EVERY active phase has a variant of it: present nowhere. */
export const NO_PHASE = '~none';
export const MAX_VARIANTS_PER_CELL = 16;
/** Finding 1360: with this many copies in a cell, no further scripted walk gets one: the rest are for fights. */
export const MAX_WALK_VARIANTS = 8;
export const MAX_VARIANTS = 512;
const MAX_KEY = 128;

export interface Bar { c: number; b: number }
export interface VariantStats { hp?: Bar; mp?: Bar; ft?: Bar }

export interface Variant {
  cellKey: string;
  /** The ORIGINAL content actor's refKey ('c:<index>:<file>'). */
  refKey: string;
  /** The one phase key the variant exists in ('base' is a valid key). */
  phase: string;
  state: 'live' | 'dead';
  /** A player id the variant starts fighting when it is stood up (P7 sets it). */
  combat?: number;
  /** The bars the peer last reported: a restarted peer stands the variant up with them. */
  stats?: VariantStats;
  /** OT3-3405: which of them the peer has reported of this copy; not here: they are what it was asked for with. */
  heard?: Set<keyof VariantStats>;
  /** OT3-3405: the whole health it was asked for with, and what the orders kept for it (core/scriptmade.ts) take from that, by script. */
  askedHp?: number;
  taken?: Map<string, number>;
  deathNo?: number;
  since: number;
  /** OT3-271: the ORIGINAL's home cell when the variant stands in another one (`cellKey`): a
   *  relocated NPC at rest, or an escort that crossed a cell. Unset = the original's own cell. */
  from?: string;
  /** OT3-271: where a foreign variant is stood up (the moved fact's pose / the crossing point). */
  pose?: { x: number; y: number; z: number; rotZ: number };
  /** Finding 745: where the holder last streamed an escort's copy in this cell: stood up there again. */
  seenAt?: { x: number; y: number; z: number; rotZ: number };
  /** Finding 2461: where the holder last streamed a copy at rest: only the start of a walk with a player (server.ts onEscortOrder). A
   *  quest's AiTravel takes it anywhere in its cell, and its `pose` stays the place the quest last filed. */
  restAt?: { x: number; y: number; z: number; rotZ: number };
  /** Finding 1491: a quest's walk made it, so its place is kept (`seenAt`) as an escort's is. */
  walks?: boolean;
  /** OT3-271: an escort in progress (escort.ts): the player id it follows, and AiEscort's
   *  destination when the order was an escort. The sweep leaves escort variants to escort.ts. */
  follow?: number;
  escortTo?: EscortOrder;
  kind?: 'rest' | 'escort';
  /** OT3-547: the player whose withheld first blow forked this fight (fork.ts, a blow only; a
   *  script-ordered fight, OT3-358, has none). The peer notes the fork assault only for them, so
   *  killing an NPC that attacked first is not a murder. Kept for the life of the variant. */
  struck?: number;
  /** OT3-540: the first stand-up after that blow still has to replay its consequences on the copy
   *  (OnPCHitMe, the vanilla fight-back rule and, with `crime`, the assault report). One-shot: cleared
   *  by the holder's first report about the variant (noteStood), so a restarted peer that stands
   *  it up again never reports the assault twice. */
  blow?: boolean;
  /** OT3-540: with `blow`, the replay commits the assault crime ([phases] forkAssaultCrime). */
  crime?: boolean;
  /** Finding 1615: the original was in a fight when `struck` hit it. Kept as long as `struck`. */
  fought?: Fought;
  /** OT3-679: the holder last reported the copy fighting (ActorAI with a combat target), and the
   *  humans (player ids) its fight was relayed to. Each of them holds a mirrored Combat package
   *  on their copy of the original, which only an explicit `combat = false` removes: a retire
   *  sends that (worldstate.ts calmVariantFight). */
  fighting?: boolean;
  /** OT3-1614: the player id the copy fights, when its foe is a player (ActorAI `combat`). */
  foe?: number;
  /** Finding 1435: the other players it fights (ActorAI `also`). */
  also?: number[];
  fightSeenBy?: number[];
  /** Finding 864: how the copy was in the holder's last snapshot (its place is `pose`): its own mood where it
   *  differs from the original's, and the timed effects on it. */
  seen?: VariantSeen;
  /** OT3-900: the ash vampire weakening the copy is stood up with (its row's `weaken`). */
  weaken?: VariantWeaken;
  /** Finding 740: it was stood up with one character's pack, and this is what the NPC itself had: what
   *  the holder reads off this body is not anybody else's to be handed. */
  ownThings?: { id: string; n: number }[];
  /** Finding 2594: what players had sold to a trader while the holder was told of his copy (worldstate.ts soldBeside). */
  sold?: { items: { id: string; n: number }[]; own: Record<string, number> };
  /** Finding 765, a copy at rest: the characters who see it, and where their quest put it. When a quest
   *  effect gives them another key, the body goes with them (worldstate.ts rekeyRest). */
  viewers?: Set<string>;
  place?: string;
  /** Finding 765: when it died: it stands up again for those whose kill it was not. */
  diedAt?: number;
  /** Finding 567: the characters whose kill it was: theirs to search, and it does not rise while they look on. */
  owners?: Set<string>;
}

export type VariantPose = NonNullable<Variant['pose']>;
/** Finding 864. */
export interface VariantSeen { ai?: Record<string, number>; disp?: number; fx?: unknown[] }

export type VariantRefusal = 'not_content_ref' | 'bad_phase' | 'cell_full' | 'full';

export interface VariantDeath {
  cellKey: string;
  refKey: string;
  phase: string;
  recordId?: string;
  killerId?: number;
  witnesses: number[];
  /** Finding 1180: who stood by with their own story with the dead unfinished: they see it, it is not theirs. */
  spared?: number[];
  /** Finding 2265: of the witnesses, who only walked along and struck it: the death is theirs all the same. */
  struck?: number[];
  deathNo: number;
  /** OT3-678: the original's home cell when the copy stood in another one (a relocated NPC). */
  from?: string;
}

const slot = (refKey: string, phase: string): string => `${refKey}|${phase}`;

export class VariantRegistry {
  private cells = new Map<string, Map<string, Variant>>();
  private total = 0;

  get size(): number { return this.total; }

  /** Stand a variant up (or keep the one there: a repeat request refreshes `combat`). */
  request(cellKey: string, refKey: string, phase: string, opts: { combat?: number; now?: number } & BlowOpts & ForeignOpts = {}):
    { ok: true; variant: Variant; created: boolean } | { ok: false; reason: VariantRefusal } {
    if (!/^c:\d+:\d+$/.test(refKey)) return { ok: false, reason: 'not_content_ref' };
    if (typeof phase !== 'string' || phase.length === 0 || phase.length > MAX_KEY || phase === NO_PHASE || phase.includes('+')) {
      return { ok: false, reason: 'bad_phase' };
    }
    let cell = this.cells.get(cellKey);
    const have = cell?.get(slot(refKey, phase));
    if (have) {
      if (opts.combat !== undefined) have.combat = opts.combat;
      applyForeign(have, opts);
      return { ok: true, variant: have, created: false };
    }
    if ((cell?.size ?? 0) >= MAX_VARIANTS_PER_CELL) return { ok: false, reason: 'cell_full' };
    if (this.total >= MAX_VARIANTS) return { ok: false, reason: 'full' };
    if (!cell) this.cells.set(cellKey, (cell = new Map()));
    const v: Variant = { cellKey, refKey, phase, state: 'live', since: opts.now ?? Date.now(),
      ...(opts.combat !== undefined ? { combat: opts.combat } : {}),
      // OT3-540/547: only a NEW variant replays a blow; a repeat request is the same fight.
      ...(opts.struck !== undefined ? { struck: opts.struck, blow: true, ...(opts.crime === true ? { crime: true } : {}), ...(opts.fought ? { fought: opts.fought } : {}) } : {}),
      ...(opts.weaken ? { weaken: { steps: opts.weaken.steps, attributes: { ...opts.weaken.attributes } } } : {}) };
    applyForeign(v, opts);
    cell.set(slot(refKey, phase), v);
    this.total++;
    return { ok: true, variant: v, created: true };
  }

  /** Forget a variant; returns it (undefined when there was none). */
  retire(cellKey: string, refKey: string, phase: string): Variant | undefined {
    const cell = this.cells.get(cellKey);
    const v = cell?.get(slot(refKey, phase));
    if (!cell || !v) return undefined;
    cell.delete(slot(refKey, phase));
    if (cell.size === 0) this.cells.delete(cellKey);
    this.total--;
    return v;
  }

  get(cellKey: string, refKey: string, phase: string): Variant | undefined {
    return this.cells.get(cellKey)?.get(slot(refKey, phase));
  }

  /** The cell's variants, in a stable order (refKey, then phase). */
  inCell(cellKey: string): Variant[] {
    const cell = this.cells.get(cellKey);
    if (!cell) return [];
    return [...cell.values()].sort((a, b) => (a.refKey === b.refKey ? (a.phase < b.phase ? -1 : 1) : a.refKey < b.refKey ? -1 : 1));
  }

  hasAny(cellKey: string): boolean { return this.cells.has(cellKey); }

  cellKeys(): string[] { return [...this.cells.keys()]; }

  /** The phase a request from a viewer in `viewerKey` (undefined = base) about `refKey` is routed
   *  to: the variant's K when one exists for exactly that phase, else undefined (the original). */
  route(cellKey: string, refKey: string, viewerKey: string | undefined): string | undefined {
    if (this.total === 0) return undefined;
    const k = viewerKey ?? BASE_PHASE;
    return this.cells.get(cellKey)?.has(slot(refKey, k)) ? k : undefined;
  }

  /** OT3-540: the holder reported on the variant, so it stood it up and replayed the blow: the
   *  one-shot replay is not asked of any later stand-up (a restarted or another peer). */
  noteStood(cellKey: string, refKey: string, phase: string): void {
    const v = this.get(cellKey, refKey, phase);
    if (v?.blow) { delete v.blow; delete v.crime; }
  }

  /** Finding 864: where the copy stands and how it is, for the next stand-up. */
  noteSeen(cellKey: string, refKey: string, phase: string, pose: NonNullable<Variant['pose']>, seen: VariantSeen): void {
    const v = this.get(cellKey, refKey, phase);
    if (!v || v.state !== 'live') return;
    v.pose = pose;
    v.seen = seen;
  }

  /** `asked` (OT3-3405): not the peer's word, but what the copy is to be stood up with. */
  noteStats(cellKey: string, refKey: string, phase: string, stats: VariantStats, asked = false): void {
    const v = this.get(cellKey, refKey, phase);
    if (!v) return;
    v.stats = { ...v.stats, ...stats };
    if (!asked) hear(v, stats); else if (stats.hp) v.askedHp = stats.hp.b;
  }

  /** The health a copy has, and how much of it the kept orders have taken so far (OT3-3405): a copy made from it is given them again. */
  health(cellKey: string, refKey: string, phase: string): (Bar & { taken?: number }) | undefined {
    const v = this.get(cellKey, refKey, phase), hp = v?.stats?.hp;
    if (!v || !hp) return undefined;
    const orders = [...(v.taken?.values() ?? [])].reduce((a, b) => a + b, 0);
    const taken = v.askedHp === undefined ? orders : Math.min(orders, Math.max(0, v.askedHp - hp.b)); // told, and not done yet: it has it still
    return taken > 0 ? { ...hp, taken } : hp;
  }

  /** The peer says the variant died. False for a duplicate (same or older deathNo) or an unknown variant. */
  /** `at` (finding 1140): where it fell; absent, where it was last seen. */
  noteDeath(cellKey: string, refKey: string, phase: string, deathNo: number, at?: VariantPose): boolean {
    const v = this.get(cellKey, refKey, phase);
    if (!v || (v.deathNo ?? -Infinity) >= deathNo) return false;
    v.deathNo = deathNo;
    v.state = 'dead';
    if (at) v.pose = at;
    v.diedAt = steadyNow();
    return true;
  }

  /** A scripted Resurrect on the peer stood the variant up again. */
  noteRevive(cellKey: string, refKey: string, phase: string): boolean {
    const v = this.get(cellKey, refKey, phase);
    if (!v) return false;
    v.state = 'live';
    delete v.deathNo; // finding 864: a new life; the peer counts from 1 again on a new body
    delete v.taken; // OT3-3405: and all its health
    return true;
  }

  clear(): void { this.cells.clear(); this.total = 0; }

  /** OT3-271: a variant walked from `fromCell` into `toCell` (an escort crossing a door or a
   *  border) and is now in phase `toPhase` there. Same (original, phase) identity, new home:
   *  the row moves, `from` keeps naming the ORIGINAL's home cell, the body is not recreated.
   *  A variant already standing in the target slot (an at-rest copy) is replaced by it. */
  rehome(fromCell: string, refKey: string, phase: string, toCell: string, toPhase: string,
    pose?: { x: number; y: number; z: number; rotZ: number }): Variant | undefined {
    const v = this.get(fromCell, refKey, phase);
    if (!v) return undefined;
    if (fromCell === toCell && phase === toPhase) return v;
    this.retire(fromCell, refKey, phase);
    if (this.get(toCell, refKey, toPhase)) this.retire(toCell, refKey, toPhase);
    const home = v.from ?? fromCell;
    v.cellKey = toCell;
    v.phase = toPhase;
    if (home !== toCell) v.from = home; else delete v.from;
    if (pose) v.pose = pose;
    if (fromCell !== toCell) { delete v.seenAt; delete v.restAt; }
    let cell = this.cells.get(toCell);
    if (!cell) this.cells.set(toCell, (cell = new Map()));
    cell.set(slot(refKey, toPhase), v);
    this.total++;
    return v;
  }

  /** Every variant (any cell). */
  all(): Variant[] { return [...this.cells.values()].flatMap((c) => [...c.values()]); }
}

/** Finding 1615: who struck somebody who was in a fight already: the player, or (finding 1616) a creature of theirs. */
export type Fought = 'self' | 'creature';

/** OT3-540/547: a variant forked by a player's withheld first blow (fork.ts), not by a script. */
export interface BlowOpts {
  /** The player whose blow it was. */
  struck?: number;
  /** The replay commits the assault crime ([phases] forkAssaultCrime). */
  crime?: boolean;
  /** Finding 1615. */
  fought?: Fought;
  /** OT3-900: the copy is stood up weakened by its fork's ash vampire kills (core/deathweakens.ts). */
  weaken?: VariantWeaken;
}

/** OT3-900: attribute offsets from the record (strength -35 ...) the copy's own script applies. */
export interface VariantWeaken { steps: number; attributes: Record<string, number> }

/** OT3-271: where and how a variant that does not stand in its original's cell is stood up. */
export interface ForeignOpts {
  from?: string;
  pose?: { x: number; y: number; z: number; rotZ: number };
  follow?: number;
  escortTo?: EscortOrder;
  kind?: 'rest' | 'escort';
  walks?: boolean; // finding 1491
  forGood?: boolean; // finding 1064: it follows, and to no place any more
  stats?: VariantStats; // finding 745: the bars it had
}

function hear(v: Variant, stats: VariantStats): void {
  for (const k of ['hp', 'mp', 'ft'] as const) if (stats[k]) (v.heard ??= new Set()).add(k);
}

function applyForeign(v: Variant, o: ForeignOpts): void {
  if (o.from !== undefined && o.from !== v.cellKey) v.from = o.from;
  if (o.pose) v.pose = o.pose;
  if (o.stats) { v.stats = { ...o.stats }; hear(v, o.stats); }
  if (o.follow !== undefined) v.follow = o.follow;
  if (o.escortTo) v.escortTo = o.escortTo;
  else if (o.forGood) delete v.escortTo;
  if (o.kind) v.kind = o.kind;
  if (o.walks) v.walks = true;
}

/** Finding 864: what the last holder said about a copy, for the one that stands it up next. */
const lastSeen = (v: Variant): Pick<PeerVariantRow, 'fight' | 'ai' | 'disp' | 'fx'> =>
  ({ ...(v.fighting !== undefined ? { fight: (v.fighting && v.foe) || false } : {}), ...v.seen });

/** The peer's WorldCellState row for one live variant. */
export interface PeerVariantRow { ref: string; phase: string; combat?: number; seed?: VariantStats;
  /** OT3-547: the player whose blow forked it; OT3-540: replay that blow now (one-shot), with the crime. */
  struck?: number; blow?: boolean; crime?: boolean; fought?: Fought;
  /** OT3-900: attribute offsets the copy's own script applies once it stands (companion.lua). */
  weaken?: VariantWeaken;
  /** Finding 864: whom the holder last reported it fighting (false: nobody, or no player). Absent: nothing
   *  reported yet, `combat` stands. And its mood and effects when last seen. */
  fight?: number | false; ai?: Record<string, number>; disp?: number; fx?: unknown[];
  /** OT3-272: recordId -> count the copy carries beyond (+) / short of (-) the original's
   *  inventory: what its phase's quests gave to / took from the NPC (inventory.ts). */
  inv?: Record<string, number>;
  /** Finding 740: recordId -> count the copy carries instead of the original's inventory: the pack of
   *  the character it follows (followerpack.ts). */
  pack?: Record<string, number>;
  /** OT3-271: the original's home cell (the variant stands in another one) and the pose to stand
   *  it up at; an escort's player and AiEscort destination (re-applied by any peer that stands
   *  it up: a region handoff or a peer restart keeps the escort going). */
  from?: string; pose?: { x: number; y: number; z: number; rotZ: number };
  follow?: number; escort?: { x: number; y: number; z: number; duration: number };
  /** Finding 2533: at home, but no fight (an escort, one at rest): it is filed where it goes. A fight's copy stays its fight's cell's. */
  roams?: true }

/**
 * Lays the cell's variants over the PEER's body, after withPeerPhases. `activeKeys` are the cell's
 * active non-base phase keys (the overlay keys); base is always a phase. For each variant whose
 * phase is active and whose original is present in that phase:
 *   - the original's tag becomes (its tags, or every active phase) minus K -- NO_PHASE if that
 *     leaves nothing -- so K avatars do not collide with it, K viewers do not get its stream and
 *     AI in K ignores it;
 *   - a live variant gets a `variants` row (the peer stands it up tagged [K]); a dead one keeps
 *     the original excluded from K (its corpse is K's) but is not stood up again.
 * `invOf` (OT3-272) names the inventory delta a live variant's row carries; the original never
 * carries any. Returns the variants in force. None: the body is untouched (byte-identical to today's).
 */
export function withPeerVariants(body: Record<string, unknown>, variants: readonly Variant[], activeKeys: readonly string[],
  invOf?: (refKey: string, phase: string) => Record<string, number> | undefined,
  packOf?: (v: Variant) => Record<string, number> | undefined): Variant[] {
  if (variants.length === 0) return [];
  const active = [...new Set([BASE_PHASE, ...activeKeys])].sort();
  const prior = (body['phaseRefs'] as Record<string, string[]> | undefined) ?? {};
  const phaseRefs: Record<string, string[]> = { ...prior };
  const disabled = new Set((body['disabled'] as string[] | undefined) ?? []);
  const deaths = new Set((body['deaths'] as string[] | undefined) ?? []);
  const inForce: Variant[] = [];
  const rows: PeerVariantRow[] = [];
  for (const v of variants) {
    if (!active.includes(v.phase)) continue; // nobody in K here: the sweep retires it
    if (v.from !== undefined) {
      // OT3-271: the original lives in another cell (its tag there is that cell's business):
      // only the copy is stood up here, at its pose, tagged [K].
      inForce.push(v);
      if (v.state === 'live') {
        const inv = invOf?.(v.refKey, v.phase), pack = packOf?.(v); // finding 566: what a quest gave him came along
        rows.push({ ref: v.refKey, phase: v.phase, from: v.from, ...(inv ? { inv } : {}), ...(pack ? { pack } : {}), ...(v.seenAt ?? v.pose ? { pose: v.seenAt ?? v.pose } : {}),
          ...(v.follow !== undefined ? { follow: v.follow } : {}), ...(v.escortTo ? { escort: v.escortTo } : {}),
          ...(v.stats ? { seed: v.stats } : {}), ...lastSeen(v) });
      }
      continue;
    }
    const tagged = phaseRefs[v.refKey];
    // An untagged original disabled or dead in the shared cell is absent from every phase.
    if (!tagged && (disabled.has(v.refKey) || deaths.has(v.refKey))) continue;
    const present = tagged ?? active;
    if (!present.includes(v.phase)) continue; // the original is not in K: nothing to fork
    const rest = present.filter((k) => k !== v.phase);
    phaseRefs[v.refKey] = rest.length > 0 ? [...rest].sort() : [NO_PHASE];
    inForce.push(v);
    if (v.state === 'live') {
      const inv = invOf?.(v.refKey, v.phase), pack = packOf?.(v);
      rows.push({ ref: v.refKey, phase: v.phase, ...(pack ? { pack } : {}), ...(v.combat !== undefined ? { combat: v.combat } : {}),
        ...(v.struck !== undefined ? { struck: v.struck } : {}), ...(v.blow ? { blow: true } : {}), ...(v.blow && v.crime ? { crime: true } : {}), ...(v.fought ? { fought: v.fought } : {}),
        ...(v.pose ? { pose: v.pose } : {}), ...lastSeen(v),
        ...(v.stats ? { seed: v.stats } : {}), ...(inv ? { inv } : {}), ...(v.weaken ? { weaken: v.weaken } : {}),
        ...(v.follow !== undefined ? { follow: v.follow, ...(v.seenAt ?? v.pose ? { pose: v.seenAt ?? v.pose } : {}) } : {}), // finding 745: not at its post
        ...(v.escortTo ? { escort: v.escortTo } : {}), ...(v.kind !== undefined ? { roams: true as const } : {}) });
    }
  }
  if (inForce.length === 0) return [];
  if (Object.keys(phaseRefs).length > 0 || 'phaseRefs' in body) body['phaseRefs'] = phaseRefs;
  if (rows.length > 0) body['variants'] = rows;
  return inForce;
}

/** The tag sets the variants in force stream under (one per phase): stream.ts must name them. */
export function variantTagSets(inForce: readonly Variant[]): string[][] {
  return [...new Set(inForce.map((v) => v.phase))].sort().map((k) => [k]);
}

/** The variant an event body names: its `vphase`, when it is a bounded string. */
export function variantPhaseOf(body: unknown): string | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const v = (body as Record<string, unknown>)[VARIANT_FIELD];
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_KEY ? v : undefined;
}

/** The body a K viewer receives: the same event without the variant's name. */
export function withoutVariantField<T extends Record<string, unknown>>(body: T): T {
  if (!(VARIANT_FIELD in body)) return body;
  const { [VARIANT_FIELD]: _drop, ...plain } = body;
  return plain as T;
}

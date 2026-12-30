// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-271 (P9): AN ESCORT OR FOLLOW QUEST FORKS THE NPC FOR THE CHARACTER WHO STARTED IT.
//
// THE TRIGGER. A client-class quest script orders a PHASE-RELEVANT NPC (phase-refs.json lists it
// in its home cell) to AiFollow / AiEscort "player" (OT3-291 ScriptOrder). Instead of the one
// shared actor following the first claimant (worldstate.ts claimFollowByOrder, first wins), the
// NPC forks for that character and the party members who share their world here
// (PartyPhase.sharers), exactly as a fight forks (fork.ts):
//   - a fact gives them a peer phase nobody else holds: `forked{id}` on the ref in its home cell
//     while the copy is still there; `moved{cell, pos, rot, id}` once it walked into another cell
//     (relocate.ts: the home hides it, the cell it is in holds it, unique to the escort by `id`);
//   - a VARIANT of the NPC stands in that phase (variants.ts, kind 'escort'), its row carrying
//     `follow` = the player and AiEscort's destination: whichever peer stands it up (a region
//     handoff, a peer restart) re-applies the order, so the order is never forwarded to the
//     shared original. A second player starting the same escort gets their own fork and copy;
//     everyone else still finds the original where it always stood.
// Non-phase-relevant followers (a hired mercenary, companions) keep the shared one-owner rule.
//
// WHAT THE QUEST HAD DONE BEFORE (OT3-1063 finding 762). An NPC brought in by the quest, given something
// or set down in its own cell walks like any other: a walk is one layer of the member's fact (layers.ts
// `walked`), laid over the rest and taken off again. An anchor whose own world lacks the NPC is lent the
// `enabled` for the walk.
//
// CROSSING CELLS. The variant follows its player's avatar through doors (actors.lua follower
// list). The peer reports ActorCellChange for it (original ref + vphase); onCellChange writes the
// members' fact to the new cell (quietly: the screens already follow the copy's stream), re-files
// the variant under the members' key there (VariantRegistry.rehome + VariantRehome to the peer)
// and the new cell's state carries the row. A border to another peer's region: that peer stands
// the copy up from the row at the crossing point, still escorting; the old peer drops its body.
//
// ARRIVAL. The escort ends for a member when their fact on the ref stops being this escort's:
//   - the quest script positions the NPC (PositionCell / MoveWorld): the `move` capture writes
//     an at-rest `moved` fact (no id) for the causer and sharers -> the variant is retired and the
//     at-rest variant of the destination (worldstate.ts syncArrivalVariants) stands there;
//   - the quest script gives the NPC a non-follow order (AiWander, AiTravel: "the escort is
//     over, stay here") -> orderOnEscorted converts the escort where the copy stands into an
//     at-rest `moved` fact;
//   - the copy dies -> `dead` for the members (the escort failed, as in vanilla).
// No engine signal for "AiEscort completed" reaches the server: only the client's quest script
// knows, and what it does next (a position or an order) is the signal above.
//
// ABANDONMENT. Nobody of the escort online in or beside the copy's cell for ESCORT_GRACE_MS (the
// player ran off, logged out, died and respawned elsewhere): the escort ends where the copy
// stands as an at-rest `moved` fact --
// vanilla leaves an abandoned NPC standing where it was left, and a fact is the one thing that
// survives relog -- unless it never left its home cell, in which case the fork is simply dropped
// and the NPC is back at its place for them (its wait keeps where it was, finding 745).
// Vanilla's NPC still holds its AiFollow there and walks on when the player is back, and most quests
// order the follow ONCE (no topic re-issues it): see THE WAIT.
//
// THE WAIT (OT3-1063 finding 414). Each member's doc keeps, per escorted NPC, that it still follows
// them and where the server last placed it (EscortWait: written at the start and at each crossing).
// It outlives the copy: an abandonment, a logout, a restart, a full budget. The sweep starts the
// escort again when that character is in or beside the cell and their fact still has the NPC at that
// place. Only a real end drops it: arrival (their fact changed), a non-follow order, a death, staff.
//
// THE GUEST (OT3-1063 finding 496). A party member who walks along but whose own journal has no entry
// of a quest that moves this NPC is a member like the others while it runs (one copy, one phase), but
// the escort's end is not theirs: kept, the NPC stood at the destination, or was dead, in their world
// for good, and their own quest could not start it (`refused`: it is not where the quest orders it).
// Their record keeps a mark (EscortGuest). Once the escort is over and they have left the place, the
// fact goes and the NPC is home again for them. Not sooner: a party that follows the guest's world
// (partyphase.ts, the anchor) still needs it there for the quest holder's last line.
//
// THE PARTY'S WORLD (OT3-1063 finding 683). A party stands in its anchor's world, so that world must
// hold the copy, or the NPC is gone for the one walking it as soon as the leader is near. The anchor
// takes the walk's fact when a member who walks it stands in their world (gather), as a guest when it
// is not their quest, and is out of it when they part. Lending the world is all they do: they never lead the NPC on.
//
// GONE FOR A MOMENT (OT3-1063 finding 741). A logout or a dropped connection takes a member out of the
// escort (their record is not loaded) while the copy walks on with a friend. Their record still names
// the escort: back in the world they are a member again, with the NPC where it is now (rejoin), and
// the copy follows its owner again once they are beside it (rebindFollow).
//
// WHO LETS THEM IN (OT3-1063 finding 2211). A door opens only beside Krish (`letsIn`). He goes through it with whoever is
// first; for a friend still at the door he comes back to it (partWays), and for whoever is out again he waits at home.
//
// WHERE IT STANDS (OT3-1063 finding 745). A crossing is the only place an escort's facts are written at,
// so "wait here", an abandonment or a relog put the NPC back at the door it last came in by. The sim
// peer's own stream says where it is (worldstate.ts notes a copy's pose once a second): the end of
// an escort puts it there, and the waits keep it (`last`, with its bars), for the next start.
//
// WITH THEM, OUT OF SIGHT (OT3-1063 finding 747). A friend stands in the leader's world. One that says
// nothing about the NPC is lent the walk (gather, start). One with a story of its own about the NPC (the
// leader hired the same one, or saw it die) has no place for the friend's: the walk rests, its wait says
// `aside`, and the NPC stands beside the friend again as soon as the world they stand in has room for it.
//
// RESTART. Variants are runtime state: on a restart every escort is gone. The fact sweep then
//   - clears a `forked` fact no live fork owns (fork.ts sweep, ownsId): the NPC is home again;
//   - drops the `id` from a `moved` fact no live escort owns: the NPC stays at the last
//     crossing point for that character (consistent with abandonment), waiting for them.
//
// THE BUDGET. An escort needs a new peer phase in the cell like a fight. No slot: the escort is
// refused (ScriptOrderRefused escort_capped, the player is told, counted), no fact is written,
// the shared NPC is untouched; the order is kept as a wait and tried again by the sweep (finding
// 515), or by the script's next order (talking to the NPC again).
import { msg, type Msg } from '../l10n';
import { randomBytes } from 'node:crypto';
import { log } from '../log';
import { metrics } from '../metrics';
import { namedIn, type CellFacts, type Fact } from './facts';
import { layer, sameStand, standing } from './layers';
import { stands } from './relocate';
import type { ForeignOpts, Variant, VariantDeath, VariantStats } from './variants';
import type { ForkPlayer } from './fork';
import { readEnd, storedEnd, type EscortOrder, type StoredEnd } from './walkend';

export const ESCORT_REFUSED_TEXT = msg('srv.escort.refused');
export const ESCORT_GRACE_MS = 120_000;
/** Finding 414: how long after a copy was lost, or a restart of the escort refused, before the next try. */
export const REATTACH_RETRY_MS = 15_000;
/** Finding 1600: how long after a walk was ended its journal line may still come. */
export const BEHIND_MS = 10_000;
/** Finding 296: how long the followed leader may be away from the copy before a member beside it takes it on. */
export const LEAD_AWAY_MS = 15_000;
/** Finding 1186: how long somebody who left the party may be out of reach of the walk before it is no longer theirs. */
export const PARTED_MS = 8_000;
/** Finding 2211: how long somebody stands before a door that the NPC has gone through with a friend, before it is back beside them. */
export const DOOR_MS = 3_000;
const CONTENT_REF = /^c:\d+:\d+$/;

export type Pose = { x: number; y: number; z: number; rotZ: number };
export type EscortOutcome = 'forked' | 'already' | 'capped' | 'refused' | 'not_relevant';

/** Finding 414: an NPC that still follows this character (PlayerDoc.escortWaits, by refKey). `at` =
 *  where the server last placed it; absent = it never left its home cell. `last` (finding 745) = where
 *  it was last seen since, and its bars. */
export interface EscortWait extends StoredEnd { home: string; at?: { cell: string } & Pose; last?: EscortLast;
  /** Finding 747: it is with them, out of sight: the world they stand in tells another story about the NPC. */
  aside?: true;
  /** Finding 1929: which walk it is (Escort.walk): the friends who were on it have the same one. */
  walk?: string }
export type EscortLast = { cell: string } & Pose & { stats?: VariantStats };
/** Finding 745: how far it walks, and how long, before a wait is written again. */
const LAST_STEP = 200, LAST_EVERY_MS = 10_000;
/** Finding 1463: within this of where it was first seen, it has not left its post. */
const AT_POST = 64;

/** Finding 496: this character only walked along (PlayerDoc.escortGuests, by refKey). `died` = the
 *  cell the copy died in. */
export interface EscortGuest { home: string; died?: string;
  /** Finding 683: a guest only because a member stood in their world: theirs when their journal says so,
   *  not when the tables name no quest for the NPC. */
  joined?: true;
  /** Finding 1929: as in EscortWait. */
  walk?: string }

export interface Escort {
  id: string;
  /** Finding 1929: the id of the start the quest ordered. `id` is new each time the walk begins again (a logout, a restart). */
  walk: string;
  /** The NPC's home cell (where its fact lives) and its refKey. */
  home: string;
  refKey: string;
  /** Where the copy is now, and its phase there. */
  cellKey: string;
  phase: string;
  members: string[];
  /** Who started it. */
  owner: string;
  /** The player whose avatar it follows. */
  playerId: number;
  escortTo?: EscortOrder;
  /** The pose its members' facts name (the last crossing point; the start of a relocation). */
  pose?: Pose;
  /** Finding 745: where the peer last streamed it in `cellKey`, and its bars; when the waits were told. */
  last?: EscortLast;
  /** Finding 1463: where it was first seen on this walk, when that began at its own post (no `pose` then). */
  first?: EscortLast;
  lastSaved?: { t: number; x: number; y: number; z: number };
  since: number;
  awaySince?: number;
  /** Finding 296: since when the followed leader is away from the copy (undefined = beside it). */
  leadAwaySince?: number;
  /** Finding 683: anchors who took the walk's fact because a member stood in their world (gather). */
  joined?: Set<string>;
  /** Finding 1186: where the NPC stood when each of them was last beside it, and since when somebody who is no
   *  longer in the party of those beside it is away. */
  beside?: Map<string, EscortLast>;
  partedAt?: Map<string, number>;
}

export interface EscortDeps {
  player(id: number): ForkPlayer | undefined;
  online(): Iterable<ForkPlayer>;
  facts(charId: string, cellKey: string): CellFacts | undefined;
  allFacts(charId: string): Record<string, CellFacts> | undefined;
  /** Finding 1030: [cell, ref] of their facts that name a fight or a walk. Absent = found by walking through allFacts. */
  namedFacts?(charId: string): [string, string][];
  /** Finding 683: the character whose world `charId` stands in here. Absent = their own. */
  worldOf?(charId: string, cellKey: string): string;
  /** Lays the walk's own layer over each listed character's fact, or takes it off (layers.ts `walked`,
   *  finding 762): what each one's quests did to the NPC stays theirs. quiet: no screen deltas; skipPlayerId:
   *  none for this player, whose screen follows the copy already. */
  writeFacts(charIds: string[], cellKey: string, refKey: string, fact: Fact | undefined | 'home', quiet: boolean, skipPlayerId?: number): boolean;
  keyOf(charId: string, cellKey: string): string | undefined;
  wantedKeyOf(charId: string, cellKey: string): string | undefined;
  hasRoom?(cellKey: string): boolean;
  isPhaseRef(home: string, refKey: string): boolean;
  requestVariant(cellKey: string, refKey: string, phase: string, opts: ForeignOpts): { ok: boolean; reason?: string };
  retireVariant(cellKey: string, refKey: string, phase: string, why: string): boolean;
  /** Re-files a variant under (toCell, toPhase), tells `peerId` (VariantRehome), re-sends both cells. */
  rehomeVariant(peerId: number, fromCell: string, refKey: string, phase: string, toCell: string, toPhase: string, pose?: Pose): boolean;
  variantState(cellKey: string, refKey: string, phase: string): 'live' | 'dead' | undefined;
  /** Finding 745: the copy's row: where the peer last streamed it, and its bars. */
  variant?(cellKey: string, refKey: string, phase: string): Variant | undefined;
  /** Who escorts with `p` (PartyPhase.sharers): starts with p.charId. */
  sharers?(p: ForkPlayer): string[];
  /** Finding 1186: are these two characters in one party now? */
  together?(a: string, b: string): boolean;
  /** Is any online session of this character in or beside `cellKey`? */
  near(charId: string, cellKey: string): boolean;
  /** The peer holding `cellKey` (its VariantRehome re-tags a re-keyed copy). */
  holderOf?(cellKey: string): number | undefined;
  /** Finding 414: the character's waits, and the write of one (undefined = drop it). */
  waits?(charId: string): Record<string, EscortWait> | undefined;
  setWait?(charId: string, refKey: string, w: EscortWait | undefined): void;
  /** Finding 496: does this character's own journal hold a quest that moves this NPC? undefined = no quest
   *  names it (finding 750: whose it is, is who told it to follow). No such dep = yes. */
  onQuest?(charId: string, home: string, refKey: string): boolean | undefined;
  /** Finding 1928: does their journal stand exactly where the line was that had this NPC follow them? */
  orderedHere?(charId: string, home: string, refKey: string): boolean;
  /** Finding 1600: has a quest that moves this NPC, which both hold, gone further for `a` than for `b`? */
  ahead?(a: string, b: string, home: string, refKey: string): boolean;
  /** Finding 2211: does a door open only for who stands beside this NPC? */
  letsIn?(home: string, refKey: string): boolean;
  /** Finding 496: the character's guest marks, and the write of one (undefined = drop it). */
  guests?(charId: string): Record<string, EscortGuest> | undefined;
  setGuest?(charId: string, refKey: string, g: EscortGuest | undefined): void;
  /** Finding 1425: a guest left the body behind; the NPC is alive for them again. */
  bodyLeft?(charId: string, refKey: string): void;
  tell?(playerId: number, m: Msg): void; // OT3-721: a coded server line
  now?(): number;
}

export class EscortForks {
  private escorts = new Map<string, Escort>();
  private told = new Map<number, number>();
  /** Finding 414: `charId refKey` -> no new try to resume that escort before this time. */
  private retryAt = new Map<string, number>();

  /** Finding 1600: the others of the walk when `by` ended it, and the wait they had. */
  private behind: { c: string; by: string; refKey: string; w: EscortWait; until: number }[] = [];

  constructor(private deps: EscortDeps) {}

  private now(): number { return this.deps.now?.() ?? Date.now(); }
  get size(): number { return this.escorts.size; }
  all(): Escort[] { return [...this.escorts.values()]; }
  /** fork.ts sweep: a `forked` fact with this id belongs to a live escort, not a stale fight. */
  owns(id: string): boolean { return this.escorts.has(id); }

  private count(result: string): void { metrics.phaseForks.inc({ result: `escort_${result}` }); }

  /** Finding 1463: `charId` leads it, and `to` is not where it is going already (their page says that again at a door). */
  sentOn(charId: string, refKey: string, to: Pick<EscortOrder, 'x' | 'y' | 'z' | 'cell'>): boolean {
    const e = this.of(charId, refKey), now = e?.escortTo;
    return e?.members[0] === charId && now !== undefined && (Math.hypot(now.x - to.x, now.y - to.y, now.z - to.z) > 1 || now.cell !== to.cell);
  }
  /** The escort `charId` runs on `refKey`, if any. */
  of(charId: string, refKey: string): Escort | undefined {
    for (const e of this.escorts.values()) if (e.refKey === refKey && e.members.includes(charId)) return e;
    return undefined;
  }

  /** Finding 414: `charIds` are still followed by the NPC, last placed at `pose` in `cellKey`. */
  private keepWait(charIds: string[], home: string, refKey: string, cellKey: string, pose?: Pose, escortTo?: EscortOrder, walk?: string): void {
    for (const c of charIds) {
      if (!this.theirs(c, home, refKey)) continue; // finding 496: it never followed them
      this.deps.setWait?.(c, refKey, { home, ...(cellKey !== home && pose ? { at: { cell: cellKey, ...pose } } : {}), ...storedEnd(escortTo), ...(walk ? { walk } : {}) });
    }
  }

  /** Finding 1928: A WALK THE BUILD OF 16 NOVEMBER LEFT IN THE RECORD. It kept no wait and no guest mark, only the walk's id on the
   *  fact, and that stays when somebody logs out on the way or the server stops: the NPC was following them. Written down
   *  as this build would have. Without a wait it stood there for good: most quests order the follow once. */
  private unkept(c: string, home: string, refKey: string, walk: string, f?: Extract<Fact, { t: 'moved' }>): void {
    if (!this.deps.waits || this.deps.waits(c)?.[refKey] || this.guest(c, refKey)) return;
    // No quest names the NPC (a hireling): nobody can tell who hired it from who only lent the walk their world (finding 683).
    const quest = this.deps.onQuest?.(c, home, refKey);
    if (quest === undefined || (!quest && !f)) return;
    if (!quest) this.mark(c, refKey, { home, walk }); // finding 496
    else this.keepWait([c], home, refKey, f?.cell ?? home, f && { x: f.pos[0], y: f.pos[1], z: f.pos[2], rotZ: f.rot[2] }, undefined, walk);
    log('info', 'phase.escort_unkept', { charId: c, home, refKey, at: f?.cell ?? home, guest: !quest });
  }
  /** ...and one still in its own cell looks like a fight that is over (fork.ts returned): a walk, if the journal stands at the
   *  line that ordered it. */
  staleFork(c: string, home: string, refKey: string, id: string): void {
    if (this.deps.orderedHere?.(c, home, refKey) === true) this.unkept(c, home, refKey, id);
  }

  /** Finding 745: reads where the copy stands now; false = no live copy. */
  private look(e: Escort): boolean {
    const v = this.deps.variant?.(e.cellKey, e.refKey, e.phase);
    if (v?.state !== 'live' || !v.seenAt) return false;
    e.last = { cell: e.cellKey, ...v.seenAt, ...(v.stats ? { stats: { ...v.stats } } : {}) };
    e.first ??= e.last;
    return true;
  }
  /** Finding 745: the waits of `charIds` keep where the copy stands. */
  private keepLast(e: Escort, charIds: string[]): void {
    for (const c of charIds) {
      const w = this.deps.waits?.(c)?.[e.refKey];
      if (w && e.last) this.deps.setWait?.(c, e.refKey, { ...w, last: e.last });
    }
  }
  /** Finding 745: a character is leaving the world; their record is still loaded. */
  leaving(charId: string): void {
    for (const e of this.escorts.values()) if (e.members.includes(charId) && this.look(e)) this.keepLast(e, [charId]);
  }

  private dropWait(charId: string, refKey: string): void {
    this.retryAt.delete(`${charId} ${refKey}`);
    this.leftBy.delete(`${charId} ${refKey}`);
    if (this.deps.waits?.(charId)?.[refKey]) this.deps.setWait?.(charId, refKey, undefined);
  }

  private leftBy = new Map<string, string>(); // `charId refKey` it waits for since then -> who ended the walk
  /** Finding 1600: the quest of who ended the walk went on with it, and theirs did not: the NPC still waits for them. */
  private leftBehind(): void {
    const now = this.now();
    this.behind = this.behind.filter(({ c, by, refKey, w, until }) => {
      if (this.of(c, refKey) || this.deps.waits?.(c)?.[refKey]) return false;
      if (!this.deps.ahead?.(by, c, w.home, refKey)) return now < until;
      this.deps.setWait?.(c, refKey, w);
      if (this.leftBy.size >= 512) this.leftBy.delete(this.leftBy.keys().next().value!);
      this.leftBy.set(`${c} ${refKey}`, by);
      this.count('left_behind');
      log('info', 'phase.escort_left_behind', { charId: c, refKey, at: w.at?.cell ?? w.home });
      return false;
    });
  }

  /** Finding 414: starts again every escort whose character is back beside the NPC. */
  private resumeWaits(): number {
    const now = this.now();
    let n = 0;
    for (const [k, t] of this.retryAt) if (t <= now) this.retryAt.delete(k);
    for (const p of this.deps.online()) {
      if (p.system === true || p.bot === true) continue;
      for (const [refKey, w] of Object.entries(this.deps.waits?.(p.charId) ?? {})) {
        if (this.of(p.charId, refKey)) continue;
        const f = this.deps.facts(p.charId, w.home)?.[refKey];
        if (f?.t === 'forked') continue; // a fight, or a stale fork the next fork.ts sweep clears
        const still = w.at
          ? f?.t === 'moved' && f.cell === w.at.cell && f.pos[0] === w.at.x && f.pos[1] === w.at.y && f.pos[2] === w.at.z
          : stands(w.home, f); // findings 708, 762: given something, brought in or set down there, it still waits
        if (!still) { this.dropWait(p.charId, refKey); continue; } // the quest moved it on, or it died
        if (w.at && !this.deps.near(p.charId, w.at.cell) && this.deps.letsIn?.(w.home, refKey)) { // finding 2211: behind the door that opens only beside it
          this.deps.writeFacts([p.charId], w.home, refKey, 'home', false);
          this.deps.setWait?.(p.charId, refKey, { home: w.home, ...storedEnd(readEnd(w)) });
          this.count('back_at_the_door');
          log('info', 'phase.escort_back_at_door', { charId: p.charId, home: w.home, refKey, was: w.at.cell });
          continue;
        }
        // Finding 2200: they came out of the door later than that, and the step the walk ended with was kept for them: it is over for them too.
        const by = this.leftBy.get(`${p.charId} ${refKey}`);
        if (by !== undefined && this.deps.allFacts(by) !== undefined && !this.deps.ahead?.(by, p.charId, w.home, refKey)) { this.dropWait(p.charId, refKey); continue; }
        if (this.sameWalk(p.charId, refKey, w.walk)) { n++; continue; }
        const at = w.aside ? p.cellKey : w.at?.cell ?? w.home;
        const k = `${p.charId} ${refKey}`;
        if (at === undefined || !this.deps.near(p.charId, at)) continue;
        if (!this.hosts(p.charId, at, w.home, refKey)) {
          if (!w.aside) this.deps.setWait?.(p.charId, refKey, { ...w, aside: true });
          continue;
        }
        if (this.retryAt.has(k)) continue;
        const last = w.aside ? this.bring(p, at, refKey, w) : w.last;
        if (this.start(p.id, w.home, at, refKey, readEnd(w), true, last?.cell === at ? last : undefined, w.walk) !== 'forked') { this.retryAt.set(k, now + REATTACH_RETRY_MS); continue; }
        this.count('resumed');
        log('info', 'phase.escort_resumed', { charId: p.charId, home: w.home, refKey, at });
        n++;
      }
    }
    return n;
  }

  /** Finding 1929: a friend in their party has begun this walk again already: they are in it once more, wherever the NPC is by now
   *  (as after a dropped connection, finding 741). Begun a second time it was two walks: a copy nobody saw, or theirs `aside`,
   *  which came back to them when the quest had long left the NPC at its goal. */
  private sameWalk(c: string, refKey: string, walk: string | undefined): boolean {
    if (walk === undefined || !this.deps.together) return false;
    const e = [...this.escorts.values()].find((x) => x.refKey === refKey && x.walk === walk && !x.members.includes(c)
      && x.members.some((m) => this.along(x, m) && this.deps.together!(m, c)));
    return e !== undefined && this.take(e, c);
  }

  /** Finding 747: has the world `c` stands in a place for the NPC as `c` has it: their own world, one that
   *  has it standing there too, or one with nothing to say about it (it is lent the walk)? */
  private hosts(c: string, cellKey: string, home: string, refKey: string): boolean {
    const w = this.world(c, cellKey);
    const has = this.deps.facts(w, home)?.[refKey];
    return w === c || stands(home, has) || sameStand(has, this.deps.facts(c, home)?.[refKey]);
  }

  /** Finding 747: the NPC that was with `p` out of sight stands beside them, for the friends it walked with too. */
  private bring(p: ForkPlayer, cell: string, refKey: string, w: EscortWait): EscortLast | undefined {
    if (!p.pose) return w.last;
    const pose: Pose = { x: p.pose.x, y: p.pose.y, z: p.pose.z, rotZ: w.last?.rotZ ?? w.at?.rotZ ?? 0 };
    const last: EscortLast = { cell, ...pose, ...(w.last?.stats ? { stats: w.last.stats } : {}) };
    const who = (this.deps.sharers?.(p) ?? [p.charId]).filter((c) => c === p.charId || (this.deps.waits?.(c)?.[refKey]?.aside && this.deps.near(c, cell)));
    this.deps.writeFacts(who, w.home, refKey, cell === w.home ? 'home' : { t: 'moved', cell, pos: [pose.x, pose.y, pose.z], rot: [0, 0, pose.rotZ] }, false);
    for (const c of who) this.deps.setWait?.(c, refKey, { home: w.home, ...(cell === w.home ? {} : { at: { cell, ...pose } }), ...storedEnd(readEnd(w)), ...(w.walk ? { walk: w.walk } : {}), last });
    return last;
  }

  /** The world `w` takes a friend's walk for as long as they stand in it (finding 683). Finding 762: where only
   *  the walker's quest brought the NPC in, the world is lent that too. */
  private lend(w: string, home: string, refKey: string, fact: Fact, skipPlayerId?: number): void {
    const brought = layer(fact, 'enabled') !== undefined && !layer(this.deps.facts(w, home)?.[refKey], 'enabled');
    const { under: _u, ...walk } = fact as Fact & { under?: Fact };
    this.deps.writeFacts([w], home, refKey, brought ? { ...walk, under: { t: 'enabled', lent: true } } as Fact : walk as Fact, false, skipPlayerId);
  }

  /** A quest script of `playerId` ordered `refKey` (home cell `home`, standing in `cellKey` for
   *  them) to follow / escort them. `resume`: the sweep's own try (finding 414), nobody is told; `last`:
   *  where it stood when they were parted, and its bars (finding 745). */
  start(playerId: number, home: string, cellKey: string, refKey: string, escortTo?: EscortOrder, resume = false, last?: EscortLast, walk?: string): EscortOutcome {
    const p = this.deps.player(playerId);
    if (!p || p.system === true || p.bot === true || !CONTENT_REF.test(refKey) || !this.deps.isPhaseRef(home, refKey)) return 'not_relevant';
    const running = this.of(p.charId, refKey);
    if (running) {
      // The leader's script re-ordering (a relog gives them a new player id): the copy follows them.
      // Finding 1064: "follow me" for good after a follow to a place: that end is no longer theirs. (A new login repeats the walk
      // it finds without naming it: that one goes on where it was going.)
      const forGood = running.playerId === p.id && !escortTo && running.escortTo?.follow === true;
      if (running.members[0] === p.charId && (running.playerId !== p.id || escortTo || forGood)) {
        running.playerId = p.id;
        if (forGood) {
          delete running.escortTo;
          this.keepWait(running.members, home, refKey, running.cellKey, running.pose, undefined, running.walk);
        }
        if (escortTo) {
          running.escortTo = escortTo;
          this.keepWait(running.members, home, refKey, running.cellKey, running.pose, escortTo, running.walk);
        }
        this.deps.requestVariant(running.cellKey, refKey, running.phase, { follow: p.id, ...(escortTo ? { escortTo } : {}), ...(forGood ? { forGood } : {}) });
      }
      this.guestsOwn(running);
      this.count('already');
      return 'already';
    }
    // Finding 683: the NPC they talk to is the one of the world they stand in, and its copy stands
    // under that world's key. By their own key the escort was refused ("no slot") as soon as the two
    // differed: the leader had killed somebody in this town once.
    const world = this.world(p.charId, cellKey);
    let cur = standing(this.deps.facts(world, home)?.[refKey]); // finding 708: a gift is no absence
    const own = this.deps.facts(p.charId, home)?.[refKey];
    // Finding 747: the NPC that waits for them here, in a world with nothing to say about it: it is lent.
    const lent = resume && world !== p.charId && !sameStand(own, cur) && stands(home, cur);
    if (lent) cur = standing(own);
    if (!sameStand(own, cur)) { // it stands otherwise in their own story: that one is not here
      this.count('refused');
      log('info', 'phase.escort_refused', { charId: p.charId, home, refKey, has: own?.t ?? null, party: cur?.t ?? null });
      return 'refused';
    }
    let fact: Fact;
    let pose: Pose | undefined;
    const id = randomBytes(6).toString('hex');
    let prior: Fact | undefined; // the walk's layer as it was, for `restore`
    if (stands(home, cur) && layer(cur, 'moved')?.id === undefined) {
      // At home, as itself: untouched, or (finding 762) brought in, given something,
      // set down here (finding 709: a slave bought from Savile Imayn: PositionCell, AiFollow).
      if (cellKey !== home) { this.count('refused'); return 'refused'; } // nothing stands there for them
      fact = { t: 'forked', id };
      const at = layer(cur, 'moved');
      if (last) pose = { x: last.x, y: last.y, z: last.z, rotZ: last.rotZ };
      else if (at) pose = { x: at.pos[0], y: at.pos[1], z: at.pos[2], rotZ: at.rot[2] };
    } else if (cur?.t === 'moved' && cur.id === undefined && cur.cell === cellKey && cur.cell !== home) {
      // Relocated earlier (or left there by an abandoned escort / a restart): it walks on from there.
      const { under: _u, ...at } = cur;
      prior = at;
      pose = last ? { x: last.x, y: last.y, z: last.z, rotZ: last.rotZ } : { x: cur.pos[0], y: cur.pos[1], z: cur.pos[2], rotZ: cur.rot[2] };
      fact = { ...at, pos: [pose.x, pose.y, pose.z], rot: [0, 0, pose.rotZ], id };
    } else {
      this.count('refused'); // dead, disabled, in a fight, or escorted by another fork of theirs
      log('info', 'phase.escort_refused', { charId: p.charId, home, refKey, has: cur?.t });
      return 'refused';
    }
    // Finding 515: most dialogues order the follow once. Refused for want of a slot, the order is kept
    // as a wait (finding 414), and the sweep starts the escort when a slot frees.
    const full = (why: string): EscortOutcome => {
      if (!resume) this.keepWait([p.charId], home, refKey, cellKey, pose, escortTo, id);
      return this.capped(p, home, refKey, why, resume);
    };
    if (this.deps.hasRoom && !this.deps.hasRoom(cellKey)) return full('budget');
    const mine = this.deps.wantedKeyOf(world, cellKey);
    // Who left a moment ago still counts as together (partyphase.ts): not one of the walkers any more.
    const listed = (this.deps.sharers?.(p) ?? [p.charId]).filter((c) => c === p.charId || this.deps.near(c, cellKey));
    const members = [...new Set([p.charId, ...(lent ? [] : [world]), ...listed.filter((c) => c !== p.charId && !this.of(c, refKey)
      && this.deps.wantedKeyOf(this.world(c, cellKey), cellKey) === mine
      && sameStand(this.deps.facts(c, home)?.[refKey], cur))])];
    const undo = (): void => {
      if (lent) this.restore([world], home, refKey, id, undefined);
      this.restore(members, home, refKey, id, prior);
    };
    if (!this.deps.writeFacts(members, home, refKey, fact, true)) {
      undo();
      this.count('refused_write');
      return 'refused';
    }
    if (lent) this.lend(world, home, refKey, this.deps.facts(p.charId, home)?.[refKey] ?? fact);
    const phase = this.deps.keyOf(world, cellKey);
    if (phase === undefined) { undo(); return full('not_admitted'); }
    const v = this.deps.requestVariant(cellKey, refKey, phase, { kind: 'escort', follow: p.id,
      ...(escortTo ? { escortTo } : {}), ...(cellKey !== home ? { from: home } : {}), ...(pose ? { pose } : {}), ...(last?.stats ? { stats: last.stats } : {}) });
    if (!v.ok) { undo(); return full(v.reason ?? 'variant_refused'); }
    if (lent) members.push(world);
    const e: Escort = { id, walk: walk ?? id, home, refKey, cellKey, phase, members, owner: p.charId, playerId: p.id, since: this.now(),
      ...(escortTo ? { escortTo } : {}), ...(pose ? { pose } : {}), ...(last ? { last } : {}) };
    this.escorts.set(id, e);
    for (const c of members) {
      const joined = c === world && (lent || !listed.includes(c)); // finding 683: away from the keyboard: only their world
      if (joined) (e.joined ??= new Set()).add(c); // out of it when they part (gatherAt)
      this.mark(c, refKey, c === p.charId || (!joined && this.onQuest(c, home, refKey)) ? undefined : { home, ...(joined ? { joined: true } : { walk: e.walk }) });
    }
    this.keepWait(members, home, refKey, cellKey, pose, escortTo, e.walk);
    this.keepLast(e, members);
    this.count('forked');
    log('info', 'phase.escort', { id, home, cellKey, refKey, phase, player: p.id, members: members.length, escort: escortTo !== undefined });
    return 'forked';
  }

  private capped(p: ForkPlayer, home: string, refKey: string, why: string, resume: boolean): EscortOutcome {
    this.count('capped');
    if (resume) return 'capped'; // the sweep tries again: no log or chat line each time
    log('warn', 'phase.escort_capped', { home, refKey, player: p.id, why, effect: 'no escort started; the shared NPC is untouched; tried again when a slot frees' });
    const now = this.now();
    if (this.told.size > 256) for (const [k, t] of this.told) if (t <= now - 10_000) this.told.delete(k); // finding 350
    if ((this.told.get(p.id) ?? -Infinity) <= now - 10_000) { this.told.set(p.id, now); this.deps.tell?.(p.id, ESCORT_REFUSED_TEXT); }
    return 'capped';
  }

  private world(charId: string, cellKey: string): string { return this.deps.worldOf?.(charId, cellKey) ?? charId; }

  /** The key `c` stands under in `cellKey`, when the world they stand in holds this walk. */
  private keyIn(e: Escort, c: string, cellKey: string): string | undefined {
    const w = this.world(c, cellKey);
    return this.deps.keyOf(this.holds(w, e.home, e.refKey, e.id) ? w : c, cellKey);
  }

  /** Is the walk this character's own (finding 496: not a guest's)? */
  private theirs(c: string, home: string, refKey: string): boolean {
    const g = this.guest(c, refKey);
    return !g || (g.joined ? this.deps.onQuest?.(c, home, refKey) === true : this.onQuest(c, home, refKey));
  }
  private walks(e: Escort, c: string): boolean { return this.theirs(c, e.home, e.refKey); }
  /** Does `c` go along with the NPC: whose quest it is, or a friend who set out with them (they walk him
   *  on when the other drops or dies, findings 210 and 296). Not an anchor who only lends their world. */
  private along(e: Escort, c: string): boolean { return !e.joined?.has(c) || this.walks(e, c); }

  /** Finding 683 (THE PARTY'S WORLD). A party or a cell change calls this before the peer is told the
   *  new keys; the 2 s sweep catches the rest. */
  gather(): void {
    if (this.escorts.size === 0 || !this.deps.worldOf) return;
    for (const e of this.escorts.values()) this.gatherAt(e, e.cellKey);
  }

  private gatherAt(e: Escort, cellKey: string): void {
    const near = e.members.filter((c) => this.deps.near(c, cellKey));
    const worlds = new Set(near.filter((c) => this.along(e, c)).map((c) => this.world(c, cellKey)));
    for (const c of [...(e.joined ?? [])]) {
      if (near.includes(c) || worlds.has(c) || this.walks(e, c)) continue;
      e.joined!.delete(c);
      e.members = e.members.filter((m) => m !== c);
      this.mark(c, e.refKey, undefined);
      if (this.holds(c, e.home, e.refKey, e.id)) this.deps.writeFacts([c], e.home, e.refKey, undefined, false);
      log('info', 'phase.escort_left', { id: e.id, refKey: e.refKey, charId: c });
    }
    const fact = near.map((c) => this.deps.facts(c, e.home)?.[e.refKey]).find((f) => (f?.t === 'forked' || f?.t === 'moved') && f.id === e.id);
    if (!fact) return;
    for (const w of worlds) {
      if (e.members.includes(w) || this.of(w, e.refKey) || this.rejoin(e, w)) continue;
      const has = this.deps.facts(w, e.home)?.[e.refKey];
      // A story of their own about the NPC (dead, hidden, in a fight, elsewhere): no place for this one.
      if (!this.holds(w, e.home, e.refKey, e.id) && !stands(e.home, has)) continue;
      e.members.push(w);
      (e.joined ??= new Set()).add(w);
      this.mark(w, e.refKey, { home: e.home, joined: true });
      this.lend(w, e.home, e.refKey, fact, e.playerId);
      this.count('gathered');
      log('info', 'phase.escort_gathered', { id: e.id, refKey: e.refKey, cellKey, charId: w });
    }
  }

  /** Finding 741: a character just entered a cell (a login too): the escorts their record names have them
   *  back at once, before the peer is told their key and the copy can cross without them. */
  returned(charId: string): void {
    for (const e of this.escorts.values()) if (!e.members.includes(charId)) this.rejoin(e, charId);
  }

  /** Finding 741: `c` is not in `e` while their record says so: they logged out of it, or lost the
   *  connection. A member again, their record at the place the copy is now. False: the walk was never
   *  theirs (finding 683's joined anchor, whose mark went with the logout), or not named at all. */
  private rejoin(e: Escort, c: string): boolean {
    if (!this.holds(c, e.home, e.refKey, e.id)) return false;
    if (this.deps.waits && !this.deps.waits(c)?.[e.refKey] && !this.guest(c, e.refKey)) return false;
    return this.take(e, c);
  }
  private take(e: Escort, c: string): boolean {
    const fact = e.members.map((m) => this.deps.facts(m, e.home)?.[e.refKey]).find((f) => (f?.t === 'forked' || f?.t === 'moved') && f.id === e.id);
    if (fact && !sameStand(this.deps.facts(c, e.home)?.[e.refKey], fact)) {
      const { under: _u, ...walk } = fact as Fact & { under?: Fact };
      this.deps.writeFacts([c], e.home, e.refKey, walk as Fact, false);
    }
    if (!this.holds(c, e.home, e.refKey, e.id)) return false;
    if (c === e.owner) e.members.unshift(c); else e.members.push(c); // the first one's script re-orders the walk (start)
    this.keepWait([c], e.home, e.refKey, e.cellKey, e.pose, e.escortTo, e.walk);
    this.count('rejoined');
    log('info', 'phase.escort_rejoined', { id: e.id, refKey: e.refKey, cellKey: e.cellKey, charId: c });
    return true;
  }

  /** Puts back `prior` wherever the escort's fact `id` was written. */
  private restore(charIds: string[], home: string, refKey: string, id: string, prior: Fact | undefined): void {
    const holding = charIds.filter((c) => this.holds(c, home, refKey, id));
    if (holding.length) this.deps.writeFacts(holding, home, refKey, prior, true);
  }

  private holds(charId: string, home: string, refKey: string, id: string): boolean {
    const f = this.deps.facts(charId, home)?.[refKey];
    return (f?.t === 'forked' && f.id === id) || (f?.t === 'moved' && f.id === id);
  }

  /** Finding 3865: who has the escort's copy in `phase` of `cellKey` with them. */
  beside(cellKey: string, refKey: string, phase: string): string[] {
    const e = [...this.escorts.values()].find((x) => x.cellKey === cellKey && x.refKey === refKey && x.phase === phase);
    return e ? e.members.filter((c) => this.holds(c, e.home, refKey, e.id)) : [];
  }

  /** The peer says the escort's copy walked from `cellKey` into `toCell`. True = ours. */
  onCellChange(peerId: number, cellKey: string, refKey: string, phase: string, toCell: string, pose: Pose): boolean {
    const e = [...this.escorts.values()].find((x) => x.cellKey === cellKey && x.refKey === refKey && x.phase === phase);
    if (!e) return false;
    if (toCell === cellKey) return true;
    const holding = e.members.filter((c) => this.holds(c, e.home, refKey, e.id));
    const fact: Fact = toCell === e.home ? { t: 'forked', id: e.id }
      : { t: 'moved', cell: toCell, pos: [pose.x, pose.y, pose.z], rot: [0, 0, pose.rotZ], id: e.id };
    this.deps.writeFacts(holding, e.home, refKey, fact, true);
    this.keepWait(holding, e.home, refKey, toCell, pose, e.escortTo, e.walk);
    this.gatherAt(e, toCell); // finding 683: the leader may stand there already
    const stats = this.deps.variant?.(cellKey, refKey, phase)?.stats;
    e.last = e.lastSaved = undefined; // it stands at `pose`
    const lead = this.deps.player(e.playerId)?.charId;
    const toPhase = this.keyIn(e, lead !== undefined && e.members.includes(lead) ? lead : e.members[0]!, toCell);
    if (toPhase === undefined) {
      // No slot for them in the new cell: the escort stops at the door, where it stands now. Finding 747:
      // or no place in the world they stand in: it stays with them, out of sight.
      const aside = holding.filter((c) => this.deps.near(c, toCell) && !this.hosts(c, toCell, e.home, refKey));
      if (aside.length === 0) log('warn', 'phase.escort_capped', { id: e.id, refKey, toCell, why: 'no phase slot in the new cell' });
      this.deps.retireVariant(cellKey, refKey, phase, aside.length ? 'escort_aside' : 'escort_capped_cell');
      e.cellKey = toCell; e.pose = pose;
      e.last = { cell: toCell, ...pose, ...(stats ? { stats } : {}) };
      this.end(e, aside.length ? 'aside' : 'capped_cell', true);
      for (const c of aside) {
        const w = this.deps.waits?.(c)?.[refKey];
        if (w) this.deps.setWait?.(c, refKey, { ...w, aside: true });
      }
      return true;
    }
    this.deps.rehomeVariant(peerId, cellKey, refKey, phase, toCell, toPhase, pose);
    e.cellKey = toCell; e.phase = toPhase; e.pose = pose;
    this.count('crossed');
    log('info', 'phase.escort_crossed', { id: e.id, refKey, from: cellKey, to: toCell, phase: toPhase });
    return true;
  }

  /** OT3-1063 finding 342: a fact the members wrote in the copy's cell (a quest stage's
   *  Enable/Disable there) moved their peer key; the copy follows them into it (same cell, new
   *  phase: VariantRehome re-tags the body). While a member near it still stands under the old key
   *  the copy stays (a party that split); else it goes with whom it follows. Finding 683: a
   *  member's key is the one of the world they stand in. */
  /** At once on a fact write that moved a key in `cellKey` (server.ts changeFact), so the copy
   *  is not gone from its player's screen until the 2 s sweep. Finding 766: also when the write is another
   *  walk's (a second NPC told to follow); `but` = the walk that is writing, which files its own copy. */
  rekeyCell(cellKey: string, but?: string): void {
    for (const e of this.escorts.values()) if (e.cellKey === cellKey && e.id !== but) this.rekey(e);
  }

  private rekey(e: Escort): void {
    const here = e.members.filter((c) => this.along(e, c) && this.deps.near(c, e.cellKey));
    const owners = here.filter((c) => this.walks(e, c));
    const near = owners.length > 0 ? owners : here;
    const keys = (near.length > 0 ? near : e.members).map((c) => this.keyIn(e, c, e.cellKey));
    if (keys.includes(e.phase)) return;
    const lead = this.deps.player(e.playerId)?.charId;
    const want = near.length > 0 ? keys[Math.max(0, near.indexOf(lead ?? ''))] ?? keys.find((k) => k !== undefined)
      : keys.every((k) => k === keys[0]) ? keys[0] : undefined;
    if (want === undefined) return;
    const peer = this.deps.holderOf?.(e.cellKey);
    if (peer === undefined) return;
    if (!this.deps.rehomeVariant(peer, e.cellKey, e.refKey, e.phase, e.cellKey, want, e.pose)) return;
    log('info', 'phase.escort_rekeyed', { id: e.id, refKey: e.refKey, cellKey: e.cellKey, phase: e.phase, toPhase: want });
    e.phase = want;
  }

  /** A member's quest script gave the escorted NPC a non-follow order (the escort is over). */
  /** `spoken` false = their client only reports that its puppet follows nobody: true of a copy at
   *  rest, so it ends a running escort but not a waiting one (finding 414). */
  orderOnEscorted(charId: string, refKey: string, spoken = true): boolean {
    const e = this.of(charId, refKey);
    if (!e) {
      if (spoken) {
        this.dropWait(charId, refKey);
        // Finding 1928: told so before the first pass after their login: the id still on their record is no walk any more.
        for (const [home, k] of this.deps.namedFacts?.(charId) ?? namedIn(this.deps.allFacts(charId))) {
          const f = k === refKey ? this.deps.facts(charId, home)?.[k] : undefined;
          if (f?.t !== 'moved' || f.id === undefined || this.escorts.has(f.id)) continue;
          const { id: _over, under: _u, ...rest } = f;
          this.deps.writeFacts([charId], home, k, rest, false);
        }
      }
      return false;
    }
    if (!this.look(e) && !e.last && e.escortTo && !e.escortTo.follow && e.cellKey !== e.home) e.pose = { x: e.escortTo.x, y: e.escortTo.y, z: e.escortTo.z, rotZ: e.pose?.rotZ ?? 0 };
    this.deps.retireVariant(e.cellKey, refKey, e.phase, 'escort_order_end');
    this.end(e, 'order_end', true); // the waits have where it stands now
    // Finding 1600: a friend on the quest who fell behind was not there when it moved on (the NPC arrived), or stood beside it away from
    // the keyboard and got no credit (finding 1603): for them the walk is not over, and it waits for them where it stands. Half of the scripts stop the NPC first and write the line after that
    // (Falura, Mirpal, Huleeya), so the next sweeps look again (leftBehind).
    for (const c of e.members) {
      const w = this.deps.waits?.(c)?.[refKey];
      this.dropWait(c, refKey);
      if (w && c !== charId) this.behind.push({ c, by: charId, refKey, w, until: this.now() + BEHIND_MS });
    }
    return true;
  }

  /** Finding 645: whose escort this copy is: the body is theirs to search (followerpack.ts bury, before
   *  onDeath writes their `dead` fact). A guest's journal lacks the quest: not theirs. `beside` (finding 1425):
   *  the guests who stood by when an NPC died that no quest names (a friend's hireling, 750). There is no quest
   *  to keep from them, so they find its own gear, and it is alive at its place again once they leave.
   *  `walkOn` (finding 2265): for whom nobody died: no body either. */
  walkersOf(d: Pick<VariantDeath, 'cellKey' | 'refKey' | 'phase'> & Partial<Pick<VariantDeath, 'struck' | 'spared'>>): { id: string; chars: string[]; beside?: string[]; walkOn?: string[]; owner: string; home: string } | undefined {
    const e = [...this.escorts.values()].find((x) => x.cellKey === d.cellKey && x.refKey === d.refKey && x.phase === d.phase);
    if (!e) return undefined;
    const chars: string[] = [], beside: string[] = [];
    const theirs = this.charsOf(d.struck), walkOn = this.charsOf(d.spared); // finding 2265
    for (const c of e.members) {
      if (walkOn.has(c) || !this.holds(c, e.home, e.refKey, e.id)) continue;
      if (theirs.has(c) || !this.guestOf(c, d.cellKey, d.refKey, d.phase)) chars.push(c);
      else if (this.deps.onQuest?.(c, e.home, e.refKey) === undefined && this.deps.near(c, e.cellKey)) beside.push(c);
    }
    return { id: e.id, chars, ...(beside.length ? { beside } : {}), ...(walkOn.size ? { walkOn: [...walkOn] } : {}), owner: e.owner, home: e.home };
  }

  private charsOf(ids: readonly number[] | undefined): Set<string> { return new Set((ids ?? []).flatMap((id) => this.deps.player(id)?.charId ?? [])); }
  /** Finding 2265: whose own walk this copy is, when `charId` is on it. */
  walkersWith(charId: string, cellKey: string, refKey: string, phase: string): string[] | undefined {
    const e = this.of(charId, refKey);
    return e && e.cellKey === cellKey && e.phase === phase ? e.members.filter((c) => this.walks(e, c)) : undefined;
  }

  /** world.onVariantDeath: the escorted copy died: `dead` for the members. True = ours.
   *  Finding 2265: WHOSE DEATH IT IS. Felled by somebody else's blow it is dead for whoever struck, a guest too (`struck`), and for those who share
   *  it. For those whose story with it goes on, and who goes along with them (`spared`), the walk only stopped here: it starts again
   *  at once, as after a lost copy (finding 414), whole, with a new one. */
  onDeath(d: VariantDeath): boolean {
    const e = [...this.escorts.values()].find((x) => x.cellKey === d.cellKey && x.refKey === d.refKey && x.phase === d.phase);
    if (!e) return false;
    this.escorts.delete(e.id);
    const theirs = this.charsOf(d.struck), spared = this.charsOf(d.spared);
    const walkOn = e.members.filter((c) => spared.has(c) && this.holds(c, e.home, e.refKey, e.id));
    const holding = e.members.filter((c) => !walkOn.includes(c) && this.holds(c, e.home, e.refKey, e.id));
    for (const c of holding) this.dropWait(c, e.refKey);
    for (const c of holding) { const g = this.guest(c, e.refKey); if (g) this.mark(c, e.refKey, theirs.has(c) || this.walks(e, c) ? undefined : { ...g, died: e.cellKey }); }
    if (holding.length) this.deps.writeFacts(holding, e.home, e.refKey, { t: 'dead' }, false);
    this.count('killed');
    log('info', 'phase.escort_end', { id: e.id, refKey: e.refKey, why: 'killed', ...(walkOn.length ? { walkOn: walkOn.length } : {}) });
    if (walkOn.length > 0) {
      e.members = walkOn;
      const at = this.deps.variant?.(e.cellKey, e.refKey, e.phase)?.seenAt ?? e.last ?? e.pose;
      e.last = at ? { cell: e.cellKey, x: at.x, y: at.y, z: at.z, rotZ: at.rotZ } : undefined; // where it fell, without its last bars
      this.end(e, 'not_theirs', true);
      this.resumeWaits();
    }
    return true;
  }

  /** Finding 1463: told to stop in its own cell, away from its post (Hroldar at his second halt, a companion who waits down the
   *  road): it stays there, as in another cell, by the mark a quest's placing in the own cell has (763). At its post it needs none. */
  private stopsHere(e: Escort): Fact | undefined {
    const at = e.last, from = e.first;
    if (e.cellKey !== e.home || at?.cell !== e.home) return undefined; // nobody saw it move
    if (!e.pose && (!from || Math.hypot(at.x - from.x, at.y - from.y, at.z - from.z) < AT_POST)) return undefined;
    return { t: 'moved', cell: e.home, pos: [at.x, at.y, at.z], rot: [0, 0, at.rotZ], here: true };
  }

  /** The escort ends: `keep` = the NPC stays where it stands (an at-rest `moved` fact when that is
   *  another cell, or when it was told to stop: stopsHere), else / at home the fork is dropped (the NPC is back at its place). */
  private end(e: Escort, why: string, keep: boolean): void {
    this.escorts.delete(e.id);
    const holding = e.members.filter((c) => this.holds(c, e.home, e.refKey, e.id));
    const at = e.last ?? e.pose;
    const fact: Fact | undefined = keep && e.cellKey !== e.home && at
      ? { t: 'moved', cell: e.cellKey, pos: [at.x, at.y, at.z], rot: [0, 0, at.rotZ] }
      : undefined;
    const stays = why === 'order_end' ? this.stopsHere(e) : undefined;
    if (holding.length) this.deps.writeFacts(holding, e.home, e.refKey, stays ?? fact, false);
    for (const c of holding) { // finding 414: it waits where its fact has it now
      const w = this.deps.waits?.(c)?.[e.refKey];
      if (w) this.deps.setWait?.(c, e.refKey, { home: w.home, ...(fact && at ? { at: { cell: e.cellKey, x: at.x, y: at.y, z: at.z, rotZ: at.rotZ } } : {}), ...storedEnd(readEnd(w)), ...(w.walk ? { walk: w.walk } : {}), ...(e.last ? { last: e.last } : {}) });
    }
    // Finding 414: a copy that was lost (not left behind) is not stood up again at once.
    if (why !== 'abandoned' && why !== 'aside' && why !== 'not_theirs') for (const c of holding) this.retryAt.set(`${c} ${e.refKey}`, this.now() + REATTACH_RETRY_MS);
    this.count(why);
    log('info', 'phase.escort_end', { id: e.id, refKey: e.refKey, why, at: fact ? e.cellKey : 'home', ...(stays ? { stays: true } : {}), members: holding.length });
  }

  /** OT3-1063 finding 210: the copy follows a SESSION id. When that session is gone (the leader
   *  relogged with a new id, or logged out while a party member walks on with the copy), the copy
   *  stood frozen and, with a member beside it, never counted as abandoned. Vanilla's follower
   *  follows "the player" again after a load. The copy is handed to the leader's live session in
   *  or beside its cell, else to another member's there (the party walks it on). */
  private rebindFollow(e: Escort): void {
    const cur = this.deps.player(e.playerId);
    const beside = (p: ForkPlayer): boolean => p.system !== true && p.bot !== true
      && e.members.includes(p.charId) && this.along(e, p.charId) && this.deps.near(p.charId, e.cellKey);
    // Finding 741: a friend only had it while its owner was away: it goes on with the owner.
    const owner = cur?.charId === e.owner ? undefined : [...this.deps.online()].find((p) => p.charId === e.owner && beside(p));
    if (cur && !owner && cur.system !== true && e.members.includes(cur.charId)) {
      // OT3-1063 finding 296: a leader who died mid-escort and respawned far away (same session)
      // left the copy following them across the world while a member beside it stood with a
      // frozen escort that never counted as abandoned. Vanilla's escort follows "the player",
      // the one beside it: after LEAD_AWAY_MS away (a door crossing reports the copy's new cell
      // within a sweep or two), a member beside the copy takes it on.
      if (this.deps.near(cur.charId, e.cellKey)) { e.leadAwaySince = undefined; return; }
      e.leadAwaySince ??= this.now();
      if (this.now() - e.leadAwaySince < LEAD_AWAY_MS) return;
    }
    const live = [...this.deps.online()].filter(beside);
    const lead = owner ?? live.find((p) => p.charId === e.members[0]) ?? live[0];
    if (!lead || lead.id === e.playerId) return;
    e.playerId = lead.id;
    e.leadAwaySince = undefined;
    this.deps.requestVariant(e.cellKey, e.refKey, e.phase, { follow: lead.id });
    this.count('rebound');
    log('info', 'phase.escort_rebound', { id: e.id, refKey: e.refKey, player: lead.id, charId: lead.charId });
  }

  /** The 2 s pass (after world.sweepVariants, before fork.ts sweep). */
  sweep(): number {
    const now = this.now();
    let n = 0;
    this.gather();
    for (const e of [...this.escorts.values()]) {
      // A member whose fact moved on (the quest positioned the NPC, a staff reset) is out of it.
      // One who logged out has no facts loaded: out of it too, but the NPC still waits for them.
      e.members = e.members.filter((c) => {
        if (this.holds(c, e.home, e.refKey, e.id)) return true;
        if ([...this.deps.online()].some((p) => p.charId === c)) this.dropWait(c, e.refKey);
        return false;
      });
      if (e.members.length === 0) {
        this.escorts.delete(e.id);
        this.deps.retireVariant(e.cellKey, e.refKey, e.phase, 'escort_arrived');
        this.count('arrived');
        log('info', 'phase.escort_end', { id: e.id, refKey: e.refKey, why: 'arrived' });
        n++;
        continue;
      }
      if (this.arrivedWithoutThem(e)) { n++; continue; }
      this.guestsOwn(e);
      const st = this.deps.variantState(e.cellKey, e.refKey, e.phase);
      if (st === undefined) { this.end(e, 'variant_gone', true); n++; continue; }
      this.rekey(e);
      this.partWays(e);
      if (this.arrivedWithoutThem(e)) { n++; continue; } // its owner went, only guests stand there
      this.rebindFollow(e);
      const said = e.lastSaved;
      if (this.look(e) && (!said || (now - said.t >= LAST_EVERY_MS && Math.hypot(e.last!.x - said.x, e.last!.y - said.y, e.last!.z - said.z) >= LAST_STEP))) {
        e.lastSaved = { t: now, x: e.last!.x, y: e.last!.y, z: e.last!.z };
        this.keepLast(e, e.members);
      }
      if (e.members.some((c) => this.along(e, c) && this.deps.near(c, e.cellKey))) { e.awaySince = undefined; continue; }
      e.awaySince ??= now;
      if (now - e.awaySince >= ESCORT_GRACE_MS) {
        this.deps.retireVariant(e.cellKey, e.refKey, e.phase, 'escort_abandoned');
        this.end(e, 'abandoned', true);
        n++;
      }
    }
    // A restart (or a write that outlived its escort): a `moved` fact still naming an escort that
    // no longer exists drops its id -- the NPC stays at the last place the server recorded.
    for (const p of this.deps.online()) {
      if (p.system === true || p.bot === true) continue;
      for (const [home, refKey] of this.deps.namedFacts?.(p.charId) ?? namedIn(this.deps.allFacts(p.charId))) {
        const f = this.deps.facts(p.charId, home)?.[refKey];
        const e = (f?.t === 'moved' || f?.t === 'forked') && f.id !== undefined ? this.escorts.get(f.id) : undefined;
        if (e) {
          // Finding 741: a running escort they are no longer in. Not theirs: the NPC is home for them.
          if (e.members.includes(p.charId) || this.rejoin(e, p.charId)) continue;
          this.deps.writeFacts([p.charId], home, refKey, undefined, false);
          this.count('stale');
          log('info', 'phase.escort_stale', { charId: p.charId, home, refKey, at: 'home' });
          n++;
          continue;
        }
        if (f?.t !== 'moved' || f.id === undefined) continue;
        const { id, under: _u, ...rest } = f;
        this.unkept(p.charId, home, refKey, id, f);
        this.deps.writeFacts([p.charId], home, refKey, rest, false);
        this.count('stale');
        log('info', 'phase.escort_stale', { charId: p.charId, home, refKey, at: f.cell });
        n++;
      }
    }
    this.leftBehind();
    return n + this.releaseGuests() + this.resumeWaits();
  }

  /** OT3-1063 finding 1186: SOMEBODY LEFT THE PARTY IN THE MIDDLE OF THE WALK. Their record went on with it: the NPC
   *  was gone from their world for as long as the others walked (a guest), or was led across the map and left there by
   *  people they no longer play with (their own quest). Once they are away from it, and nobody beside it is in their
   *  party, a guest has the NPC back at home, and one whose quest it is finds it where it was when they last stood by it:
   *  it waits for them there (finding 414). While they are beside it nothing changes on anybody's screen.
   *  Finding 2069: unless their worlds differ (one of them has killed somebody here): each sees their own world again as the party ends, and the
   *  copy stands in one of them. For the others he was nowhere, for as long as they stayed. They part at once. */
  private partWays(e: Escort): void {
    if (!this.deps.together) return;
    const along = e.members.filter((c) => this.along(e, c));
    const near = along.filter((c) => this.deps.near(c, e.cellKey));
    // Left behind by all of them: ESCORT_GRACE_MS, for a lost connection or a death on the way. But not for who stands before the door that opens only beside
    // it (finding 2211): that one is back from wherever they were, and stood there for two minutes.
    const back = near.length === 0 ? along.filter((c) => this.shutOut(e, c)) : along;
    if (back.length === 0) return;
    this.look(e);
    const at = e.last ?? (e.pose && { cell: e.cellKey, ...e.pose });
    for (const c of near) { if (at) (e.beside ??= new Map()).set(c, at); e.partedAt?.delete(c); }
    const key = new Map(near.map((c) => [c, this.deps.keyOf(this.world(c, e.cellKey), e.cellKey)]));
    const seeing = near.filter((c) => key.get(c) === e.phase);
    const unseen = (c: string): boolean => seeing.length > 0 && key.get(c) !== undefined && key.get(c) !== e.phase && !seeing.some((n) => this.deps.together!(n, c));
    for (const c of back) {
      const apart = near.includes(c) && unseen(c);
      if (near.includes(c) && !apart) continue;
      const shut = !apart && this.shutOut(e, c);
      if (!apart) {
        if (!shut && near.some((n) => this.deps.together!(n, c))) { e.partedAt?.delete(c); continue; }
        const since = e.partedAt?.get(c);
        if (since === undefined) { (e.partedAt ??= new Map()).set(c, this.now()); continue; }
        if (this.now() - since < (shut ? DOOR_MS : PARTED_MS)) continue;
      }
      const stood = e.beside?.get(c), w = this.deps.waits?.(c)?.[e.refKey], own = this.walks(e, c);
      e.members = e.members.filter((m) => m !== c);
      e.partedAt?.delete(c);
      this.mark(c, e.refKey, undefined);
      const place = own && stood && stood.cell !== e.home && !shut ? stood : undefined;
      this.deps.writeFacts([c], e.home, e.refKey, place ? { t: 'moved', cell: place.cell, pos: [place.x, place.y, place.z], rot: [0, 0, place.rotZ] } : own && !shut ? undefined : 'home', false);
      if (own && w) {
        this.deps.setWait?.(c, e.refKey, { home: w.home, ...(place ? { at: { cell: place.cell, x: place.x, y: place.y, z: place.z, rotZ: place.rotZ } } : {}),
          ...storedEnd(readEnd(w)), ...(stood ? { last: stood } : {}) });
      }
      this.count('parted');
      log('info', 'phase.escort_parted', { id: e.id, refKey: e.refKey, charId: c, own, at: place?.cell ?? 'home' });
    }
  }

  /** Finding 2211: the NPC went through the door that opens only beside it, and `c`, whose quest it is as well, stands before it. */
  private shutOut(e: Escort, c: string): boolean {
    return e.cellKey !== e.home && this.deps.letsIn?.(e.home, e.refKey) === true && this.deps.near(c, e.home) && this.walks(e, c);
  }

  /** Finding 683: the one whose quest it is is done with the walk (their quest put the NPC somewhere),
   *  and only guests still hold it. The copy went on with one of them, away from the last line of the
   *  quest and, when the party stands in the guest's world, for everybody. The NPC now stands for
   *  the guests where it stands for the owner, until they leave the place (releaseGuests). */
  private arrivedWithoutThem(e: Escort): boolean {
    if (e.members.some((c) => this.walks(e, c)) || !e.owner) return false;
    if (![...this.deps.online()].some((p) => p.charId === e.owner)) return false; // away: the copy waits for them
    const f = this.deps.facts(e.owner, e.home)?.[e.refKey];
    const rest: Fact | undefined = f?.t === 'moved' && f.id === undefined ? { t: 'moved', cell: f.cell, pos: f.pos, rot: f.rot, ...(f.here ? { here: f.here } : {}) } : undefined;
    this.escorts.delete(e.id);
    this.deps.retireVariant(e.cellKey, e.refKey, e.phase, 'escort_arrived');
    this.deps.writeFacts(e.members, e.home, e.refKey, rest, false);
    this.count('arrived');
    log('info', 'phase.escort_end', { id: e.id, refKey: e.refKey, why: 'arrived', at: rest ? rest.cell : 'home', guests: e.members.length });
    return true;
  }

  /** Asked of whoever did not start the walk. Finding 750: an NPC no quest names (the slaves) is theirs only who
   *  told it to follow; taken as everybody's, a friend's slave was gone from its place for all who stood by. */
  private onQuest(charId: string, home: string, refKey: string): boolean { return this.deps.onQuest ? this.deps.onQuest(charId, home, refKey) === true : true; }
  private guest(charId: string, refKey: string): EscortGuest | undefined { return this.deps.guests?.(charId)?.[refKey]; }
  private mark(charId: string, refKey: string, g: EscortGuest | undefined): void {
    if (g || this.guest(charId, refKey)) this.deps.setGuest?.(charId, refKey, g);
  }

  /** Finding 496: is this character a guest of the escort whose copy is (cellKey, refKey, phase), their
   *  own journal still without the quest? Its death is not theirs (worldstate.ts variantDeath). */
  guestOf(charId: string, cellKey: string, refKey: string, phase: string): boolean {
    const e = this.of(charId, refKey);
    return e !== undefined && e.cellKey === cellKey && e.phase === phase
      && !this.walks(e, charId);
  }

  /** Finding 2068: SOMEBODY WHO CAME ALONG HAS THE LINE THEMSELVES NOW (they spoke to him too, or party credit): the walk is theirs as well.
   *  They got their wait only with the next cell border; when the walk ended before one, he stood at home and followed nobody. */
  private guestsOwn(e: Escort): void {
    if (!this.deps.guests || !this.deps.waits) return;
    for (const c of e.members) {
      if (!this.guest(c, e.refKey) || this.deps.waits(c)?.[e.refKey] || this.deps.onQuest?.(c, e.home, e.refKey) !== true || !this.holds(c, e.home, e.refKey, e.id)) continue;
      this.mark(c, e.refKey, undefined);
      this.keepWait([c], e.home, e.refKey, e.cellKey, e.pose, e.escortTo, e.walk);
      this.keepLast(e, [c]);
      this.count('guest_own');
      log('info', 'phase.escort_guest_own', { id: e.id, refKey: e.refKey, charId: c });
    }
  }

  /** Finding 2516: they saw the copy fall in `at`, in a friend's world, and something of theirs is on the body. As a guest who stood by
   *  (finding 1425): dead for them too until they leave the place, then alive at its place again. */
  sawFall(charId: string, home: string, refKey: string, at: string): void {
    this.mark(charId, refKey, { home, joined: true, died: at });
    this.deps.writeFacts([charId], home, refKey, { t: 'dead' }, false);
    log('info', 'phase.escort_saw_fall', { charId, home, refKey, at });
  }

  /** Finding 496: the escorts that are over: a guest who has left the place gets the NPC back home. */
  private releaseGuests(): number {
    let n = 0;
    for (const p of this.deps.online()) {
      if (p.system === true || p.bot === true) continue;
      for (const [refKey, g] of Object.entries(this.deps.guests?.(p.charId) ?? {})) {
        const f = this.deps.facts(p.charId, g.home)?.[refKey];
        if (f && (f.t === 'forked' || f.t === 'moved') && f.id !== undefined) continue; // it still runs (or the sweeps above and fork.ts clear it)
        const at = f?.t === 'dead' ? g.died : f?.t === 'moved' && (f.cell !== g.home || f.here === true) ? f.cell : undefined; // here: finding 1463
        // Another fact, their own kill, or a quest of theirs by now (a death they saw is still not theirs).
        if (at === undefined || (f?.t === 'moved' && this.theirs(p.charId, g.home, refKey))) { this.mark(p.charId, refKey, undefined); continue; }
        if (f?.t === 'moved' && this.sameWalk(p.charId, refKey, g.walk)) continue; // not one they saw die
        if (this.deps.near(p.charId, at)) continue;
        this.mark(p.charId, refKey, undefined);
        this.deps.writeFacts([p.charId], g.home, refKey, 'home', false);
        if (f!.t === 'dead') this.deps.bodyLeft?.(p.charId, refKey);
        this.count('guest_home');
        log('info', 'phase.escort_guest_home', { charId: p.charId, home: g.home, refKey, was: f!.t, at });
        n++;
      }
    }
    return n;
  }

  /** OT3-323 staff (/forks end): end a stuck escort. Its copy is retired on the peer; `here` keeps
   *  the NPC where the server last placed it (an at-rest `moved` fact, as an abandoned escort),
   *  else it is back at its own place for the members. */
  staffEnd(id: string, by: string, here: boolean): { cellKey: string; home: string; members: number; at: string } | undefined {
    const e = this.escorts.get(id);
    if (!e) return undefined;
    this.look(e);
    this.deps.retireVariant(e.cellKey, e.refKey, e.phase, 'staff');
    const members = e.members.length;
    for (const c of e.members) this.dropWait(c, e.refKey);
    this.end(e, 'staff', here);
    log('warn', 'phase.escort_staff_end', { id, refKey: e.refKey, cellKey: e.cellKey, by, here });
    return { cellKey: e.cellKey, home: e.home, members, at: here && e.cellKey !== e.home && e.pose ? e.cellKey : e.home };
  }

  clear(): void { this.escorts.clear(); this.retryAt.clear(); }
}

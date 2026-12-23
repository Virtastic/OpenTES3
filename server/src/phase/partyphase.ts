// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-273 (P11): A PARTY TOGETHER SHARES ONE WORLD: THE ANCHOR'S.
//
// THE RESOLVER. "Whose world does player P see and act in, in cell C?" (worldOf):
//   1. a stronghold host's, when the stronghold plugin says P is a guest there (viewAs,
//      OT3-198; read-only). Inside a stronghold the stronghold view wins;
//   2. else the party ANCHOR's character, while P FOLLOWS the anchor and can see C;
//   3. else P's own character. The anchor never follows anybody.
// The anchor is Social.phaseAnchorOf(party): the member the leader synced to, else the leader
// (OT3-84). P FOLLOWS while it is in a party of two or more whose anchor is someone else, the
// anchor is online in the world, and the two are co-present by partyNear -- the same predicate
// party credit uses (quests.ts creditEligible: cellsVisible, i.e. the same cell or exteriors
// within one cell). Losing co-presence ends following only after GRACE_MS of being apart
// (hysteresis), so walking along the edge of the 3x3 does not flap the world; anything else
// (left the party, anchor changed, anchor offline) ends it at once.
//
// INDOORS (finding 2380). An interior is in sight of nothing, so the anchor who opened a door and went in was "apart", and 1.5 s
// later the friend behind them stood in their own world: the manor, the Factor's Estate or the tomb the anchor's quest had
// opened was gone, its door with it. While the anchor is indoors beyond a door of the place where P stands, and quests have built or
// opened something in that place for one of the two only, P goes on following (`beyondDoor`). Elsewhere (a shop, a guild) nothing changes,
// and credit and shared effects still ask for partyNear. So whom P kills there alone is dead for P only, and in the anchor's world he
// would stand again: P's fight goes on in P's own world, as when the anchor walks off (finding 682), and P stays there after a kill.
//
// Following is STATE, recomputed by refresh() on events (a party change, a cell change, the
// 2 s peer tick) and never per call: every reader (cell state, snapshots, fact deltas, the
// avatar's peer tag, the stream's phase groups, refPresentFor, variant routing, the budget)
// therefore sees the same answer between two refreshes. A refresh returns the shifts it made;
// the server turns each into the minimal deltas (worldstate.pushViewShift), the avatar's new
// peer tag, regrouped streams and one PhaseShift event for the client.
//
// A follower's OWN facts are never touched by following: the view is a read of the anchor's
// facts, and when following ends the deltas go from the anchor's facts back to the player's.
//
// ACTING IN THE PARTY'S WORLD (sharers). An effect a member causes is written to the causer
// (their own progress, checked by capture/effectcheck as before) and to every OTHER member who
// is eligible by the party credit rule (Quests.creditEligible: co-present, online, at the
// keyboard) AND whose own story has the effect too (effectcheck sharedEffect: at the causer's
// step, findings 1182 and 1183). This deliberately drops the ticket's "else only to the leader":
// a member's client runs quest scripts against ITS journal, so an effect only the member's
// quest state allows would otherwise be written into the anchor's character (a member could
// disable the leader's quest giver for good). Nobody but the causer eligible -> the causer
// only, and a causer following someone else is corrected back to the world it sees
// (server.ts writeFacts). Inventory deltas (additem/removeitem) are never shared: the causer's
// accumulated counts are not anybody else's.
//
// WHO STILL HAS SOMEBODY TO KILL HERE (finding 1802, [rules] partyTarget = "needed"; "leader", the default, leaves all this
// out). "I have done this one, I will help you": the leader killed the writ's target last week, and the friend who follows
// them finds the leader's world in the room, and in it a corpse. So the room is lent: while a member stands beside the
// leader whose own quest asks for the death of somebody who stands here in THEIR world and not in the leader's, everybody
// there is in that member's world, the leader too, exactly as if the leader had synced to them (Sync Up), for as long as
// that member stays. The fight, the body and the credit are then what they are after a Sync Up: one actor, the leader can
// strike it, and whoever had killed it before is not credited again (642).
// partyTarget = "story" (finding 2270) lends it as well while somebody stands there who has the next word of a quest of that
// member's, or would begin one in the very room they are in, and who is dead or gone in the leader's world.
import { cellsVisible } from '../core/movement';
import type { Player } from '../core/players';
import type { CaptureEvent } from './capture';

/** How long co-presence may be lost before a follower drops back to their own world. */
export const GRACE_MS = 1500;
/** More refs than this differ in one cell between the two views: one per-viewer
 *  CellSnapshotReplace instead of per-ref events. */
export const SHIFT_DIFF_CAP = 48;

/** THE party co-presence predicate (party credit, effect sharing and the shared view). */
export function partyNear(a: { cellKey?: string }, b: { cellKey?: string }): boolean {
  return a.cellKey !== undefined && b.cellKey !== undefined && cellsVisible(a.cellKey, b.cellKey);
}

/** OT3-1063 (finding 105): the party members standing with `p` (p included when online): each
 *  member account's active character that is in the world and partyNear p. The loot binding's
 *  party window (OT3-178) took only the looter's own cellKey, so a friend a step across an
 *  exterior border (Seyda Neen, Balmora, Vivec straddle one) had no share of the item. */
export function partyAround<P extends Player>(p: P, accounts: readonly string[], active: (acct: string) => P | undefined): P[] {
  return accounts.map(active).filter((m): m is P => m !== undefined && m.inWorld && partyNear(p, m));
}

export interface PartyRef { id: number; leader: string; members: string[] }

export type ShiftReason = 'joined' | 'anchor_changed' | 'left_party' | 'anchor_offline' | 'apart' | 'you_anchor';

export interface Shift { player: Player; from: string | undefined; to: string | undefined; reason: ShiftReason }

export interface PartyPhaseDeps {
  /** The online players (roster.inWorld()). */
  players: () => Iterable<Player>;
  partyOf: (acct: string) => PartyRef | undefined;
  /** Social.phaseAnchorOf. */
  anchorOf: (party: PartyRef) => string;
  online: (acct: string) => Player | undefined;
  /** The stronghold view (worldstate viewAs). */
  viewAs?: (p: Player, cellKey: string) => { charId: string; readOnly: boolean } | undefined;
  /** Quests.creditEligible: the presence half of the party credit rule. */
  eligible?: (from: Player, m: Player) => boolean;
  /** Does `ev` apply to this character's journal (effectcheck: staged / near)? */
  applies?: (ev: CaptureEvent, charId: string, causer: string) => boolean;
  now?: () => number;
  /** Finding 1802: does a quest of `who` still ask for the death of somebody who stands where `who` is in their own world,
   *  and not in the world of `than`? Unset = rooms are never lent. */
  needsHere?: (who: Player, than: Player) => number; // finding 2270: 2 = for a quest under way, 1 = to begin one, 0 = nobody
  /** Finding 1802: have they just killed the one they came for, and not searched the body yet? */
  searching?: (p: Player) => boolean;
  /** Finding 1802: neither fighting nor talking: their world may change now. */
  settled?: (p: Player) => boolean;
  /** Finding 2380: `a` is indoors, beyond a door of the place where `p` stands, and that place is built otherwise in their two worlds.
   *  Not when somebody there is dead for `p` alone: in `a`'s world he would stand up again before them, kill after kill.
   *  Outdoors only, and not (finding 2206) when a quest of `p` still needs somebody there who is dead, or not there, in `a`'s world: then `p` stays in their own.
   *  'home' = and `p` is in a fight there: it is theirs alone, so it goes on in their own world, now. */
  beyondDoor?: (p: Player, a: Player) => boolean | 'home';
  /** Finding 2098: holds a talk with somebody now. Whoever does begins to follow when it is over. */
  talking?: (p: Player) => boolean;
}

/** Finding 1802: the member the leader's place is lent to, where, and since when they are apart. */
interface Lent { anchor: string; acct: string; charId: string; cell: string; lostAt?: number }

interface Follow { anchorId: number; anchorChar: string; lostAt?: number }

export class PartyPhase {
  /** player id -> whom they follow. */
  private follows = new Map<number, Follow>();
  /** party id -> its anchor's account at the last refresh (an ex-anchor who now follows shifts
   *  with reason anchor_changed, not joined: their world changed because the anchor did). */
  private lastAnchor = new Map<number, string>();
  private lent = new Map<number, Lent>();
  constructor(private deps: PartyPhaseDeps) {}

  private now(): number { return this.deps.now?.() ?? Date.now(); }

  /** The anchor character `p` follows right now (any cell they can see), if any. */
  anchorCharOf(p: { id: number }): string | undefined { return this.follows.get(p.id)?.anchorChar; }

  /** The party part of the resolver alone (worldstate's partyWorld hook: viewAs is checked
   *  before it there). Undefined = not following, or `cellKey` is out of their sight. */
  partyWorldOf(p: Player, cellKey: string): string | undefined {
    if (p.system === true) return undefined;
    const f = this.follows.get(p.id);
    return f && cellsVisible(p.cellKey, cellKey) ? f.anchorChar : undefined;
  }

  /** THE RESOLVER (see the header). Undefined for a system peer (it holds every phase). */
  worldOf(p: Player, cellKey: string): string | undefined {
    if (p.system === true) return undefined;
    return this.deps.viewAs?.(p, cellKey)?.charId ?? this.partyWorldOf(p, cellKey) ?? p.charId;
  }

  /** Recompute who follows whom; returns the players whose world changed. */
  refresh(): Shift[] {
    const now = this.now();
    const shifts: Shift[] = [];
    const seen = new Set<number>();
    if (this.deps.needsHere) this.lendAll(now);
    for (const p of this.deps.players()) {
      if (p.system === true || p.bot === true) continue;
      seen.add(p.id);
      this.step(p, now, shifts);
    }
    for (const id of [...this.follows.keys()]) if (!seen.has(id)) this.follows.delete(id);
    const anchors = new Map<number, string>();
    for (const p of this.deps.players()) {
      const party = p.system === true ? undefined : this.deps.partyOf(p.accountKey);
      if (party && !anchors.has(party.id)) anchors.set(party.id, this.deps.anchorOf(party));
    }
    this.lastAnchor = anchors;
    return shifts;
  }

  /** OT3-525: `mover` changed cell. Following reads the follower's and the anchor's positions
   *  only, so the one move can change the follow state of the mover and of its party's members
   *  (when it is their anchor) and nobody else's: re-derived for those, as refresh() would. What
   *  else refresh() also catches (a grace window running out elsewhere) waits for the next full
   *  refresh (the 2 s peer pass, a party change) instead of riding on any player's hop. */
  refreshFor(mover: Player): Shift[] {
    if (mover.system === true) return [];
    const now = this.now();
    const shifts: Shift[] = [];
    const party = this.deps.partyOf(mover.accountKey);
    const who: Player[] = [mover];
    if (party && this.deps.needsHere) this.lend(party, now);
    if (party) {
      for (const acct of party.members) {
        if (acct === mover.accountKey) continue;
        const m = this.deps.online(acct);
        if (m && m.inWorld && m.system !== true) who.push(m);
      }
    }
    for (const p of who) if (p.bot !== true) this.step(p, now, shifts);
    if (party) this.lastAnchor.set(party.id, this.deps.anchorOf(party));
    return shifts;
  }

  private lendAll(now: number): void {
    const parties = new Map<number, PartyRef>();
    for (const p of this.deps.players()) {
      const party = p.system === true ? undefined : this.deps.partyOf(p.accountKey);
      if (party) parties.set(party.id, party);
    }
    for (const id of [...this.lent.keys()]) if (!parties.has(id)) this.lent.delete(id);
    for (const party of parties.values()) this.lend(party, now);
  }

  /** Finding 1802: whose world the leader's place shows now, see the header. */
  private lend(party: PartyRef, now: number): void {
    const needs = this.deps.needsHere!;
    const here = (acct: string): Player | undefined => {
      const p = this.deps.online(acct);
      return p && p.system !== true && p.bot !== true && p.inWorld && p.charId && p.inChargen !== true ? p : undefined;
    };
    const anchor = this.deps.anchorOf(party), a = here(anchor);
    const cur = this.lent.get(party.id);
    const h = cur && cur.anchor === anchor && party.members.includes(cur.acct) ? here(cur.acct) : undefined;
    if (!a || party.members.length < 2) { this.lent.delete(party.id); return; }
    let keep = false;
    if (cur && h && h.charId === cur.charId) {
      if (!partyNear(h, a)) keep = now - (cur.lostAt ??= now) < GRACE_MS;
      else {
        delete cur.lostAt;
        const want = needs(h, a);
        if (want > 0) {
          cur.cell = h.cellKey!;
          // Finding 2270: whoever could only begin a quest here gives way to a friend who is in the middle of one.
          if (want === 2 || !party.members.some((m) => { const p = here(m); return p !== undefined && p !== a && p !== h && partyNear(p, a) && needs(p, a) > want; })) return;
          keep = true;
        } else {
          if (this.deps.searching?.(h)) return; // the next friend's turn comes when they have looked, or gone, or after two minutes
          keep = h.cellKey === cur.cell; // it is done: they may search the body before the room is the leader's again
        }
      }
      // Whoever is in the middle of a talk ends it first: the one they speak to may be dead in the leader's own world.
      if (!keep) keep = party.members.some((m) => { const p = here(m); return p !== undefined && partyNear(p, a) && this.deps.talking?.(p) === true; });
    }
    const near = party.members.map(here).filter((m): m is Player => m !== undefined && partyNear(m, a));
    // Never at the cost of the leader's own quarry.
    const may = (m: Player, want: number): boolean => m !== a && needs(m, a) === want && needs(a, m) < want;
    const next = near.find((m) => may(m, 2)) ?? near.find((m) => may(m, 1));
    if (next && near.every((m) => this.deps.settled?.(m) ?? true)) {
      this.lent.set(party.id, { anchor, acct: next.accountKey, charId: next.charId, cell: next.cellKey! });
    } else if (!keep) this.lent.delete(party.id);
  }

  /** Finding 1802: the account whose world `p` is shown because the leader's place is lent to it (`p` itself, for them). */
  lentTo(p: Player): string | undefined {
    if (this.lent.size === 0) return undefined;
    const party = this.deps.partyOf(p.accountKey), l = party && this.lent.get(party.id);
    if (!l) return undefined;
    if (p.accountKey === l.acct || p.accountKey === l.anchor) return l.acct;
    const h = this.deps.online(l.lostAt === undefined ? l.acct : l.anchor); // they have just gone: with the leader, until it is taken back
    return h && partyNear(p, h) ? l.acct : undefined;
  }

  /** One player's follow state, re-derived (refresh, refreshFor). */
  private step(p: Player, now: number, shifts: Shift[]): void {
    const cur = this.follows.get(p.id);
    const { next, reason } = this.wanted(p, cur, now);
    if (next) {
      if (cur && cur.anchorChar === next.anchorChar) { cur.anchorId = next.anchorId; cur.lostAt = next.lostAt; return; }
      if (!cur && this.deps.talking?.(p)) return; // finding 2098: whom they speak to may be dead or elsewhere in that world
      this.follows.set(p.id, next);
      const party = this.deps.partyOf(p.accountKey);
      const wasAnchor = party !== undefined && this.lastAnchor.get(party.id) === p.accountKey;
      shifts.push({ player: p, from: cur?.anchorChar, to: next.anchorChar, reason: (cur || wasAnchor) && !this.lentTo(p) ? 'anchor_changed' : 'joined' });
    } else if (cur) {
      this.follows.delete(p.id);
      shifts.push({ player: p, from: cur.anchorChar, to: undefined, reason });
    }
  }

  private wanted(p: Player, cur: Follow | undefined, now: number): { next?: Follow; reason: ShiftReason } {
    const party = this.deps.partyOf(p.accountKey);
    if (!party || party.members.length < 2 || !party.members.includes(p.accountKey)) return { reason: 'left_party' };
    // Finding 1586: a party belongs to the account, and somebody in it may start a new character. The opening is theirs
    // alone (worldstate.ts authorityEnter): in the leader's world its ship and its dock guard are long gone.
    if (p.inChargen === true) return { reason: 'apart' };
    const anchorAcct = this.lentTo(p) ?? this.deps.anchorOf(party);
    if (anchorAcct === p.accountKey) return { reason: 'you_anchor' };
    const a = this.deps.online(anchorAcct);
    if (!a || a.system === true || !a.inWorld || !a.charId || a.inChargen === true) return { reason: 'anchor_offline' };
    const by = partyNear(p, a) || this.lentTo(p) === anchorAcct || this.deps.beyondDoor?.(p, a);
    if (by === 'home') return { reason: 'apart' };
    if (by) return { next: { anchorId: a.id, anchorChar: a.charId }, reason: 'joined' }; // lent: `lend` says how long
    // Apart: keep following the same anchor for GRACE_MS (hysteresis), then let go.
    if (cur && cur.anchorChar === a.charId) {
      const lostAt = cur.lostAt ?? now;
      if (now - lostAt < GRACE_MS) return { next: { anchorId: a.id, anchorChar: a.charId, lostAt }, reason: 'apart' };
    }
    return { reason: 'apart' };
  }

  /** Finding 1186: are these two characters in the world in one party? */
  together(a: string, b: string): boolean {
    const acct = (c: string): string | undefined => { for (const p of this.deps.players()) if (p.charId === c && p.system !== true) return p.accountKey; return undefined; };
    const x = acct(a), y = acct(b);
    return x !== undefined && y !== undefined && this.deps.partyOf(x)?.members.includes(y) === true;
  }

  /** The characters a capture by `charId` is written for (capture.ts `sharers`), and the set a
   *  story fight forks with (OT3 P7 fork.ts: call it without `ev` to skip the quest-stage half).
   *  Always starts with `charId`. See the header for the rule. */
  sharers(charId: string, ev?: CaptureEvent): string[] {
    const out = [charId];
    if (ev && (ev.kind === 'additem' || ev.kind === 'removeitem')) return out;
    let causer: Player | undefined;
    for (const p of this.deps.players()) if (p.charId === charId && p.system !== true) { causer = p; break; }
    if (!causer) return out;
    const party = this.deps.partyOf(causer.accountKey);
    if (!party) return out;
    for (const acct of party.members) {
      if (acct === causer.accountKey) continue;
      const m = this.deps.online(acct);
      if (!m || m.system === true || !m.charId || out.includes(m.charId)) continue;
      if (!(this.deps.eligible ? this.deps.eligible(causer, m) : partyNear(causer, m))) continue;
      if (ev && !(this.deps.applies?.(ev, m.charId, charId) ?? false)) continue;
      out.push(m.charId);
    }
    return out;
  }

  /** Tests/diagnostics: how many players follow someone. */
  get following(): number { return this.follows.size; }
}

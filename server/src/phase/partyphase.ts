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
// strike it, and whoever had killed it before is not credited again (642). While they fight there, or that member has not searched the body, the
// loan outlasts a leader whose line drops and a change of the lead, also to that member and back; it ends with the fight, or when the member goes.
// partyTarget = "story" (finding 2270) lends it as well while somebody stands there who has the next word of a quest of that
// member's, or would begin one in the very room they are in, and who is dead or gone in the leader's world.
//
// TOGETHER, BUT AWAY FROM THE LEADER (finding 684, [rules] partyAway = "together"; "own", the default, leaves all this out). Members who are not
// with the anchor, or whose anchor is offline, and stand beside each other share a world as well: that of the one the others follow already,
// else of somebody whose quest needs a person who stands there for them alone, else of the first in join order. A chain is no group: whom
// a member follows follows nobody. Whoever would lose somebody their own quest needs that way stays in their own story, as today.
// Nobody's world changes in a fight, in a talk or before the body they came for is searched: they stay where they are, and so does whom they follow.
// And who is needed is asked anew at every step: that somebody is counts at once, that nobody is any more when it has held for AWAY_HOLD_MS, or
// two friends who walk along the border of a cell would change worlds with every crossing.
import { cellsVisible } from '../core/movement';
import type { Player } from '../core/players';
import type { CaptureEvent } from './capture';

/** How long co-presence may be lost before a follower drops back to their own world. */
export const GRACE_MS = 1500;
/** Finding 684: how long nobody here must have been needed any more before that moves anybody. */
export const AWAY_HOLD_MS = 10_000;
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
  /** Finding 684: the same question for members away from the anchor, words and deaths alike, whatever partyTarget says. Unset = they
   *  share no world without the anchor. */
  needsAway?: (who: Player, than: Player) => number;
  /** Findings 1802, 684: have they just killed the one they came for, and not searched the body yet? */
  searching?: (p: Player) => boolean;
  /** Findings 1802, 684: neither fighting nor talking: their world may change now. */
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
interface Lent {
  anchor: string; acct: string; charId: string; cell: string; lostAt?: number;
  /** The leader's line is down (or their page is nowhere yet): the room is not lent from anybody now. */
  away?: boolean;
  /** Handed on to this leader in mid-fight, who was not asked yet whether somebody here is their own quarry. */
  ask?: boolean;
}

interface Follow { anchorId: number; anchorChar: string; lostAt?: number }

export class PartyPhase {
  /** player id -> whom they follow. */
  private follows = new Map<number, Follow>();
  /** party id -> its anchor's account at the last refresh (an ex-anchor who now follows shifts
   *  with reason anchor_changed, not joined: their world changed because the anchor did). */
  private lastAnchor = new Map<number, string>();
  private lent = new Map<number, Lent>();
  /** Finding 684: account -> the account of the member they follow away from the anchor, at the last refresh. */
  private away = new Map<string, string>();
  /** Finding 684: 'who>than' -> the answer that counts, since when it has been a lower one, and when it was asked last. */
  private answers = new Map<string, { n: number; lower?: number; at: number }>();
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
    if (this.deps.needsAway) {
      this.away.clear();
      for (const [k, x] of this.answers) if (now - x.at > AWAY_HOLD_MS) this.answers.delete(k); // no longer beside each other
      for (const party of this.parties().values()) for (const [m, lead] of this.awayGroups(party, now)) this.away.set(m, lead);
    }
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
    if (this.deps.needsAway) {
      for (const acct of party?.members ?? [mover.accountKey]) this.away.delete(acct);
      if (party) for (const [m, lead] of this.awayGroups(party, now)) this.away.set(m, lead);
    }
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

  private parties(): Map<number, PartyRef> {
    const parties = new Map<number, PartyRef>();
    for (const p of this.deps.players()) {
      const party = p.system === true ? undefined : this.deps.partyOf(p.accountKey);
      if (party) parties.set(party.id, party);
    }
    return parties;
  }

  /** The member's active character, when it can share a world. */
  private present(acct: string): Player | undefined {
    const p = this.deps.online(acct);
    return p && p.system !== true && p.bot !== true && p.inWorld && p.charId && p.inChargen !== true ? p : undefined;
  }

  /** Finding 684: who follows whom among the members who are not with the anchor (see the header). Walks no facts for a party that is
   *  together, or of which nobody away has company. */
  private awayGroups(party: PartyRef, now: number): Map<string, string> {
    const out = new Map<string, string>(), asks = this.deps.needsAway;
    if (!asks || party.members.length < 2) return out;
    const needs = (m: Player, o: Player): number => { // a higher answer counts at once, a lower one when it has held
      const n = asks(m, o), k = `${m.charId}>${o.charId}`, x = this.answers.get(k);
      if (!x) { this.answers.set(k, { n, at: now }); return n; }
      x.at = now;
      if (n >= x.n || now - (x.lower ??= now) >= AWAY_HOLD_MS) { x.n = n; delete x.lower; }
      return x.n;
    };
    const still = (m: Player, a: Player): boolean => { // hysteresis: apart for less than GRACE_MS
      const f = this.follows.get(m.id);
      return f?.anchorChar === a.charId && (f.lostAt === undefined || now - f.lostAt < GRACE_MS);
    };
    const own = new Set<Player>(); // in a fight of their own before the anchor's door: nobody else's world for them now
    const group = party.members.map((m) => this.present(m)).filter((m): m is Player => {
      if (!m) return false;
      const anchor = this.lentTo(m) ?? this.deps.anchorOf(party);
      if (anchor === m.accountKey) return false;
      const a = this.present(anchor);
      if (!a) return true;
      if (partyNear(m, a) || still(m, a) || this.lentTo(m) === anchor) return false;
      const by = this.deps.beyondDoor?.(m, a);
      if (by === 'home') own.add(m);
      return by !== true;
    });
    if (!group.some((m) => group.some((o) => o !== m && (partyNear(m, o) || still(m, o))))) return out;
    const followed = new Set(group.map((m) => this.follows.get(m.id)?.anchorChar));
    // In a fight, in a talk, or the one they came for lies there and is not searched yet: their world stays, and so that of whom they follow.
    const busy = new Set(group.filter((m) => !own.has(m) && (this.deps.settled?.(m) === false || this.deps.searching?.(m) === true)));
    const withThem = (m: Player): Player | undefined => group.find((l) => l !== m && this.follows.get(m.id)?.anchorChar === l.charId && (partyNear(m, l) || still(m, l)));
    const held = new Set([...busy].map((m) => withThem(m) ?? m));
    const rank = (m: Player): number => (own.has(m) ? -1 : followed.has(m.charId) ? 0 : held.has(m) ? 1 : group.some((o) => o !== m && partyNear(m, o) && needs(m, o) === 2) ? 2 : 3);
    const leads: Player[] = [];
    for (const [m] of group.map((m) => [m, rank(m)] as const).sort((x, y) => x[1] - y[1])) {
      const stay = busy.has(m) ? withThem(m) : undefined;
      if (stay && leads.includes(stay)) { out.set(m.accountKey, stay.accountKey); continue; }
      const lead = own.has(m) || held.has(m) || busy.has(m) ? undefined : leads.find((l) => still(m, l)) ?? leads.find((l) => partyNear(m, l));
      if (lead && needs(m, lead) === 0) out.set(m.accountKey, lead.accountKey); else leads.push(m);
    }
    return out;
  }

  /** Finding 684: the account `p` follows away from the anchor, or would follow at the next refresh. */
  awayLeadOf(p: Player): string | undefined {
    if (!this.deps.needsAway || p.system === true) return undefined;
    const party = this.deps.partyOf(p.accountKey);
    return party && this.awayGroups(party, this.now()).get(p.accountKey);
  }

  private lendAll(now: number): void {
    const parties = this.parties();
    for (const id of [...this.lent.keys()]) if (!parties.has(id)) this.lent.delete(id);
    for (const party of parties.values()) this.lend(party, now);
  }

  /** Finding 1802: whose world the leader's place shows now, see the header. */
  private lend(party: PartyRef, now: number): void {
    const needs = this.deps.needsHere!;
    const here = (acct: string): Player | undefined => this.present(acct);
    const beside = (p: Player): Player[] => party.members.map(here).filter((m): m is Player => m !== undefined && partyNear(m, p));
    const anchor = this.deps.anchorOf(party), lead = here(anchor), a = lead?.cellKey === undefined ? undefined : lead; // just logged in: nowhere yet
    const cur = this.lent.get(party.id), b = cur && party.members.includes(cur.acct) ? here(cur.acct) : undefined;
    const h = b && b.charId === cur!.charId ? b : undefined; // the borrower
    if (party.members.length < 2) { this.lent.delete(party.id); return; }
    // They fight there, or the borrower has not searched the body: until that is over the room stays the borrower's, whether the lead is handed on
    // (also to the borrower, and back) or the leader's line is down. A new loan would have to wait for the end of the fight, in a world without the enemy.
    const going = h !== undefined && (this.deps.searching?.(h) === true || beside(h).some((m) => this.deps.settled?.(m) === false));
    if (cur && h && going && (!a || a === h || partyNear(h, a))) {
      if (cur.anchor !== anchor) { cur.anchor = anchor; cur.ask = true; }
      if (!a || a === h) { cur.away = !a; delete cur.lostAt; return; }
    }
    if (!a) { this.lent.delete(party.id); return; }
    let keep = false;
    if (cur && h && h !== a && cur.anchor === anchor) {
      if (!partyNear(h, a)) keep = cur.away !== true && now - (cur.lostAt ??= now) < GRACE_MS; // back from a lost line, and elsewhere: at once
      else {
        delete cur.lostAt;
        cur.away = false;
        const want = needs(h, a);
        // Whoever was handed the lead in mid-fight is asked once, when it is over: never at the cost of the leader's own quarry.
        const theirs = cur.ask === true && !going ? needs(a, h) : 0, yields = theirs > 0 && theirs >= want;
        if (!going && !yields) cur.ask = false;
        if (yields) keep = false;
        else if (want > 0) {
          cur.cell = h.cellKey!;
          // Finding 2270: whoever could only begin a quest here gives way to a friend who is in the middle of one.
          if (want === 2 || !party.members.some((m) => { const p = here(m); return p !== undefined && p !== a && p !== h && partyNear(p, a) && needs(p, a) > want; })) return;
          keep = true;
        } else {
          if (this.deps.searching?.(h)) return; // the next friend's turn comes when they have looked, or gone, or after two minutes
          keep = going || h.cellKey === cur.cell; // it is done: they may search the body before the room is the leader's again, and others end their fight
        }
      }
      // Whoever is in the middle of a talk ends it first: the one they speak to may be dead in the leader's own world.
      if (!keep) keep = beside(a).some((p) => this.deps.talking?.(p) === true);
    }
    const near = beside(a);
    // Never at the cost of the leader's own quarry.
    const may = (m: Player, want: number): boolean => m !== a && needs(m, a) === want && needs(a, m) < want;
    // Nobody's world changes in a fight or a talk. But when the leader comes in while a friend who may have the room fights in their own world, it is
    // the loan that keeps it for them: they come before the party's order. Whoever else fights there in a world of their own gets another one either way.
    const worldNow = (m: Player): string => this.follows.get(m.id)?.anchorChar ?? m.charId;
    const calm = (m: Player): boolean => this.deps.settled?.(m) ?? true;
    const fighting = (m: Player): boolean => !calm(m) && worldNow(m) === m.charId;
    const first = (of: Player[]): Player | undefined => of.find((m) => may(m, 2)) ?? of.find((m) => may(m, 1));
    const next = first(near.filter((m) => fighting(m) && this.deps.talking?.(m) !== true)) ?? first(near.filter(fighting)) ?? first(near); // a talk can be begun again
    if (keep && (going || next === h)) return; // nobody else's turn before that fight is over
    const midFight = next !== undefined && fighting(next);
    if (next && near.every((m) => calm(m) || worldNow(m) === next.charId || (midFight && m !== a && worldNow(m) === m.charId))) {
      this.lent.set(party.id, { anchor, acct: next.accountKey, charId: next.charId, cell: next.cellKey! });
    } else if (!keep) this.lent.delete(party.id);
  }

  /** Finding 1802: the account whose world `p` is shown because the leader's place is lent to it (`p` itself, for them). */
  lentTo(p: Player): string | undefined {
    if (this.lent.size === 0) return undefined;
    const party = this.deps.partyOf(p.accountKey), l = party && this.lent.get(party.id);
    if (!l) return undefined;
    if (p.accountKey === l.anchor && l.away === true) return undefined; // back, and nobody knows yet where
    if (p.accountKey === l.acct || p.accountKey === l.anchor) return l.acct;
    const h = this.deps.online(l.lostAt === undefined ? l.acct : l.anchor); // they have just gone: with the leader, until it is taken back
    return h && partyNear(p, h) ? l.acct : undefined;
  }

  /** One player's follow state, re-derived (refresh, refreshFor). */
  private step(p: Player, now: number, shifts: Shift[]): void {
    const cur = this.follows.get(p.id);
    const { next, reason } = this.wanted(p, cur, now);
    if (cur && next?.anchorChar !== cur.anchorChar && this.heldByTalk(p, cur)) return;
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

  /** Finding 2548: the lead is handed over (or somebody lines the party up on another) while `p` talks: they stay in the world they speak in
   *  until the talk is over, as long as they stand beside the one whose world it is, in the same party. */
  private heldByTalk(p: Player, cur: Follow): boolean {
    if (this.deps.talking?.(p) !== true || p.inChargen === true) return false;
    for (const a of this.deps.players()) {
      if (a.charId === cur.anchorChar && a.system !== true) return a.inWorld && a.inChargen !== true && partyNear(p, a) && this.deps.partyOf(p.accountKey)?.members.includes(a.accountKey) === true;
    }
    return false;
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
    if (!a || a.system === true || !a.inWorld || !a.charId || a.inChargen === true) return this.withFriend(p, cur, now) ?? { reason: 'anchor_offline' };
    const by = partyNear(p, a) || this.lentTo(p) === anchorAcct || this.deps.beyondDoor?.(p, a);
    if (by === 'home') return { reason: 'apart' };
    if (by) return { next: { anchorId: a.id, anchorChar: a.charId }, reason: 'joined' }; // lent: `lend` says how long
    // Apart: keep following the same anchor for GRACE_MS (hysteresis), then let go.
    if (cur && cur.anchorChar === a.charId) {
      const lostAt = cur.lostAt ?? now;
      if (now - lostAt < GRACE_MS) return { next: { anchorId: a.id, anchorChar: a.charId, lostAt }, reason: 'apart' };
    }
    return this.withFriend(p, cur, now) ?? { reason: 'apart' };
  }

  /** Finding 684: away from the anchor, beside a friend whose world they share (`awayGroups`, at this refresh). */
  private withFriend(p: Player, cur: Follow | undefined, now: number): { next: Follow; reason: ShiftReason } | undefined {
    const acct = this.away.get(p.accountKey), f = acct === undefined ? undefined : this.present(acct);
    if (!f) return undefined;
    if (partyNear(p, f)) return { next: { anchorId: f.id, anchorChar: f.charId }, reason: 'joined' };
    return cur?.anchorChar === f.charId ? { next: { anchorId: f.id, anchorChar: f.charId, lostAt: cur.lostAt ?? now }, reason: 'apart' } : undefined;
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

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-105 / OT3-278: PRESENT BUT NOT LOOKING. One rule for every state in which a connected
// player cannot act: an engine window or an input-taking page overlay (UiBusy{busy, kind='ui'},
// renewed by the client while it lasts), a hidden tab (ClientVisibility), and a cell load
// (UiBusy{kind='loading'} at the door, ended by the arrival's PlayerCellChange).
//
// WHAT BUSY BUYS (and what it does not). OT3-535 decision 4: BUSY IS SOCIAL ONLY.
//  - It shields from other PLAYERS: no PvP damage lands, no duel can be asked, no trade or
//    invite reaches them (pvpShielded / isBusy at those call sites).
//  - It NEVER shields from NPCs: a menu must not be an invulnerability window in a shared world
//    (OT3-580). The peer is not told (OT3-105's PlayerBusy -> mp.setAvatarBusy, which made
//    actors.cpp skip a busy avatar as a fresh target, is gone); the engine's avatar-busy switch
//    is left only for a revive's protection window (avatars.lua).
//  - Being IN COMBAT cancels it: a player hit, or who attacked/cast, within recentCombatMs is not
//    busy, whatever the client says. So opening the inventory mid-fight protects nothing.
//  - Acting cancels it: a client claiming a window while it sends movement or attack input is
//    not busy (honest clients send zero movement in every UI mode: omw/input/playercontrols.lua
//    controlsAllowed). A hidden tab's input is only counted (stuck keys after alt-tab are
//    honest), unless [presence] hiddenMoveCounts = true.
//  - THE SERVER BOUNDS IT: a window claim not renewed within renewMs lapses; busy with no
//    activity for afkMs becomes AFK (isAfk / afkSince: the timeout policy lives elsewhere).
//  - A hidden tab out of combat for hiddenAwayMs is AWAY (marked; same protection).
//  - ARRIVAL GRACE: from the door (loading claim) until arrivalGraceMs after the arrival's
//    PlayerCellChange, capped at arrivalCapMs from the start, the player is protected even if
//    they were in a fight before the door. Ends early on their first attack or cast.
// Every edge of the flag is told to `notify` (downed holds, the PvP table; never the peers'
// NPCs); viewers get the marks (`marks`: '…' busy, away, afk) for nameplates.

import type { Player } from './players';
import type { ArrivalShield } from './arrivalshield';
import type { LValue } from '../proto/lser';
import { log } from '../log';

export interface PresenceConfig {
  /** A window claim lapses this long after the last UiBusy{busy:true} (the client renews every 20 s). */
  renewMs: number;
  /** Busy with no activity for this long = AFK. */
  afkMs: number;
  /** Hit, or attacked/cast, within this long = in combat: not busy. */
  recentCombatMs: number;
  /** A hidden tab out of combat for this long is away. */
  hiddenAwayMs: number;
  arrivalGraceMs: number;
  arrivalCapMs: number;
  /** Busy/away/arriving players take no PvP damage and receive no duel requests. */
  pvpShield: boolean;
  /** true = movement input from a hidden tab ends its busy state (default: counted only). */
  hiddenMoveCounts: boolean;
  /** OT3-580: a continuous busy stretch longer than this stops shielding (0 = no ceiling; the
   *  AFK mark and [limits] afkKickMin are the default bound). */
  maxBusyMs?: number;
}

export const PRESENCE_DEFAULTS: PresenceConfig = {
  renewMs: 45_000, afkMs: 10 * 60_000, recentCombatMs: 10_000, hiddenAwayMs: 10_000,
  arrivalGraceMs: 3_000, arrivalCapMs: 20_000, pvpShield: true, hiddenMoveCounts: false,
  maxBusyMs: 10 * 60_000, // OT3-535 decision 4: [presence] maxBusyMin = 10
};
/** @deprecated the old fixed cap; a claim now lapses after renewMs without renewal. */
export const BUSY_CAP_MS = PRESENCE_DEFAULTS.renewMs;
/** Movement/attack input within this long = the player is acting. */
export const ACTING_MS = 2_000;
/** OT3-580: a declared position (PlayerMove) this far from the last accepted one is movement. */
export const MOVED_UNITS = 8;
const MARKS_RESEND_MS = 10_000;

export type BusyMark = 'busy' | 'away' | 'afk';

export interface BusyDeps {
  now(): number;
  /** Told on every change of the busy flag (the server's PvP table and downed holds; never the
   *  peer's NPCs: OT3-535 decision 4). */
  notify(player: Player, busy: boolean): void;
  /** The marks viewers draw (full set; sent on change and every 10 s while not empty). */
  marks?(marks: { id: number; mark: BusyMark }[]): void;
  config?: Partial<PresenceConfig>;
  /** Finding 1906: nothing hurts who cannot see yet ([rules] arrivalShield); absent = as decided in OT3-535. */
  arrival?: ArrivalShield;
}

interface State {
  uiUntil?: number;
  hiddenSince?: number;
  loadStart?: number;
  doorAt?: number; // finding 2200: went through a door, not arrived yet (also out of a fight, where no grace is given)
  arriveUntil?: number;
  busySince?: number; // the current busy stretch (for AFK)
  claimSince?: number; // OT3-580: the current unbroken window/hidden claim (for maxBusyMs)
  lastHit?: number;
  lastAct?: number; // attacked / cast
  lastMove?: number; // movement / attack input
  lastActivity?: number; // anything a person at the keyboard does
  flag: boolean; // what the peer was last told
  hiddenMoves: number;
}

export class BusyFlags {
  private readonly st = new Map<number, State>();
  private readonly cfg: PresenceConfig;
  private lastMarks = '';
  private marksAt = 0;
  readonly counters = { hiddenMoves: 0, movedWhileBusy: 0 };

  constructor(private readonly d: BusyDeps) {
    this.cfg = { ...PRESENCE_DEFAULTS, ...(d.config ?? {}) };
  }

  private s(id: number): State {
    let s = this.st.get(id);
    if (!s) { s = { flag: false, hiddenMoves: 0 }; this.st.set(id, s); }
    return s;
  }

  /** Event-tier entry: `UiBusy{busy:boolean, kind?:'ui'|'loading'}` from the owner. */
  handleEvent(p: Player, name: string, value: LValue | undefined): boolean {
    if (name !== 'UiBusy') return false;
    const busy = value instanceof Map ? value.get('busy') : undefined;
    const kind = value instanceof Map ? value.get('kind') : undefined;
    if (typeof busy !== 'boolean') return true;
    if (kind === 'loading') { if (busy) this.loading(p); else this.d.arrival?.picture(p); }
    else this.set(p, busy);
    return true;
  }

  /** A window claim (true renews it). */
  set(p: Player, busy: boolean): void {
    const s = this.s(p.id);
    const now = this.d.now();
    const was = s.uiUntil !== undefined && now < s.uiUntil;
    if (busy !== was) s.lastActivity = now; // an edge is a person opening or closing a window
    if (busy) s.uiUntil = now + this.cfg.renewMs; else s.uiUntil = undefined;
    this.update(p);
  }

  setHidden(p: Player, hidden: boolean): void {
    const s = this.s(p.id);
    const now = this.d.now();
    if (hidden) s.hiddenSince ??= now; else { s.hiddenSince = undefined; s.lastActivity = now; }
    this.update(p);
  }

  /** The door: a cell load starts (the client is about to block). */
  loading(p: Player): void {
    const s = this.s(p.id);
    const now = this.d.now();
    s.doorAt = now;
    // OT3-322 (review 2026-11-13): the load is the client's claim and arriving outranks combat,
    // so an attacker sending UiBusy{loading} after each swing was shielded from every reply. A
    // player who ATTACKED or CAST within recentCombatMs gets no grace from a load; one who was
    // only hit (fleeing through a door) still does.
    if (s.lastAct !== undefined && now - s.lastAct < this.cfg.recentCombatMs) {
      s.lastActivity = now;
      log('info', 'busy.loading_in_combat', { player: p.name });
      return;
    }
    if (!this.inCombat_(s, now)) this.d.arrival?.door(p); // finding 1906
    s.loadStart = now;
    s.arriveUntil = now + this.cfg.arrivalCapMs;
    s.lastActivity = now;
    this.update(p);
  }

  /** The arrival's PlayerCellChange (changedCell: a different cell than before). Grace only
   *  follows a load the client announced (the door: global.lua signalCellLoad); walking across
   *  an exterior border, a teleport by script or an older client gets none. */
  arrived(p: Player, changedCell: boolean): void {
    if (changedCell) this.d.arrival?.arrived(p);
    const s = this.st.get(p.id);
    if (s && changedCell) s.doorAt = undefined;
    if (!s || s.loadStart === undefined || !changedCell) return;
    const now = this.d.now();
    s.arriveUntil = Math.min(s.loadStart + this.cfg.arrivalCapMs, now + this.cfg.arrivalGraceMs);
    s.loadStart = undefined;
    s.lastActivity = now;
    this.update(p);
  }

  /** Finding 2200: when they went through a door whose far side their page is still loading. */
  atDoorSince(id: number): number | undefined { return this.st.get(id)?.doorAt; }
  /** In the world: the loading screen of a login is still up (finding 1906). */
  joined(p: Player): void { this.d.arrival?.login(p); }

  /** A PlayerInput frame: `active` = movement, strafe, jump or attack held. */
  input(p: Player, active: boolean): void {
    if (!active) return;
    this.d.arrival?.acted(p);
    const s = this.s(p.id);
    const now = this.d.now();
    if (s.hiddenSince !== undefined && !this.cfg.hiddenMoveCounts) {
      s.hiddenMoves++;
      this.counters.hiddenMoves++;
      if (s.hiddenMoves === 1 || s.hiddenMoves % 300 === 0) log('info', 'busy.hidden_input', { player: p.name, frames: s.hiddenMoves });
      return;
    }
    if (this.uiClaimed(s, now) && (s.lastMove === undefined || now - s.lastMove > ACTING_MS)) {
      this.counters.movedWhileBusy++;
      log('info', 'busy.moved_while_busy', { player: p.name });
    }
    s.lastMove = now;
    s.lastActivity = now;
    this.update(p);
  }

  /** OT3-580: the client's own PlayerMove put the avatar `dist` units from its last accepted
   *  pose. Under clientAuthority position never comes through PlayerInput, so a client that
   *  claimed a window (or a hidden tab) and walked by PlayerMove alone stayed busy for good:
   *  no NPC started a fight with it and it carried the PvP shield everywhere it walked. A body
   *  that moves is acting, hidden tab or not: a hidden tab's engine does not step, so it sends
   *  no displacement (stuck keys only show up as PlayerInput, counted by input()). */
  moved(p: Player, dist: number): void {
    if (!(dist > MOVED_UNITS)) return;
    this.d.arrival?.moved(p, dist);
    const s = this.s(p.id);
    const now = this.d.now();
    const shielded = this.computeBusy(s, now) && !this.arriving(s, now);
    if (shielded && (s.lastMove === undefined || now - s.lastMove > ACTING_MS)) {
      this.counters.movedWhileBusy++;
      log('info', s.hiddenSince !== undefined ? 'busy.hidden_move' : 'busy.moved_while_busy', { player: p.name, via: 'move' });
    }
    s.lastMove = now;
    s.lastActivity = now;
    this.update(p);
  }

  /** The player attacked or cast (harm): ends arrival grace, cancels busy for recentCombatMs. */
  acted(p: Player): void {
    this.d.arrival?.acted(p);
    const s = this.s(p.id);
    const now = this.d.now();
    s.lastAct = now;
    s.lastActivity = now;
    s.arriveUntil = undefined;
    s.loadStart = undefined;
    this.update(p);
  }

  /** Any other keyboard-only event (dialogue line, chat, container). */
  touch(p: Player): void {
    this.d.arrival?.acted(p);
    const s = this.st.get(p.id);
    if (s) s.lastActivity = this.d.now();
  }

  /** The player took damage: in combat, so not busy for recentCombatMs. */
  damaged(p: Player): void {
    const s = this.s(p.id);
    s.lastHit = this.d.now();
    if (s.flag) log('info', 'busy.cleared_by_damage', { player: p.name });
    this.update(p);
  }

  private uiClaimed(s: State, now: number): boolean { return s.uiUntil !== undefined && now < s.uiUntil; }
  private inCombat_(s: State, now: number): boolean {
    const w = this.cfg.recentCombatMs;
    return (s.lastHit !== undefined && now - s.lastHit < w) || (s.lastAct !== undefined && now - s.lastAct < w);
  }
  private arriving(s: State, now: number): boolean { return s.arriveUntil !== undefined && now < s.arriveUntil; }
  /** `ceiling` false: the claim as made, ignoring [presence] maxBusyMin. The ceiling ends the
   *  SHIELD (isBusy / pvpShielded / the flag), never the AFK clock or the AFK mark: a player
   *  quiet in a window past the ceiling is still AFK (OT3-535 decision 4 ships the ceiling at 10
   *  min, the same as afkMin: with the ceiling on the AFK clock nobody would ever be AFK). */
  private computeBusy(s: State, now: number, ceiling = true): boolean {
    if (this.arriving(s, now)) return true;
    if (this.inCombat_(s, now)) return false;
    if (s.lastMove !== undefined && now - s.lastMove < ACTING_MS) return false; // acting
    const claimed = this.uiClaimed(s, now) || s.hiddenSince !== undefined;
    if (!claimed) return false;
    // OT3-580: the optional hard ceiling on one unbroken claim (renewals do not restart it).
    const max = ceiling ? this.cfg.maxBusyMs ?? 0 : 0;
    return !(max > 0 && s.claimSince !== undefined && now - s.claimSince >= max);
  }

  private update(p: Player): void {
    const s = this.st.get(p.id);
    if (!s) return;
    const now = this.d.now();
    if (this.uiClaimed(s, now) || s.hiddenSince !== undefined) s.claimSince ??= now; else s.claimSince = undefined;
    if (this.computeBusy(s, now, false)) s.busySince ??= now; else s.busySince = undefined;
    const b = this.computeBusy(s, now);
    if (b !== s.flag) { s.flag = b; this.d.notify(p, b); }
  }

  /** Busy (social only, OT3-535 decision 4): trade, invite and duel requests and PvP are held
   *  off; NPCs are never affected. */
  isBusy(id: number): boolean {
    const s = this.st.get(id);
    return s !== undefined && this.computeBusy(s, this.d.now());
  }

  /** OT3-952: why isBusy holds, for log lines: 'arriving' (a door's grace), 'hidden' (a hidden
   *  tab), 'window' (an engine window or a page overlay claimed by UiBusy); '' when not busy. */
  why(id: number): string {
    const s = this.st.get(id);
    const now = this.d.now();
    if (!s || !this.computeBusy(s, now)) return '';
    if (this.arriving(s, now)) return 'arriving';
    return s.hiddenSince !== undefined ? 'hidden' : 'window';
  }

  /** No PvP damage lands, no duel can be asked. */
  pvpShielded(id: number): boolean {
    return this.cfg.pvpShield && this.isBusy(id);
  }

  /** Finding 1534: since when a window (or a hidden tab over one) has been claimed without a break; undefined: none is. */
  windowSince(id: number): number | undefined {
    const s = this.st.get(id);
    return s !== undefined && (this.uiClaimed(s, this.d.now()) || s.hiddenSince !== undefined) ? s.claimSince : undefined;
  }

  /** Hit, or attacked/cast, within recentCombatMs. */
  inCombat(id: number): boolean {
    const s = this.st.get(id);
    return s !== undefined && this.inCombat_(s, this.d.now());
  }

  isArriving(id: number): boolean {
    const s = this.st.get(id);
    return s !== undefined && this.arriving(s, this.d.now());
  }

  /** Hidden tab, out of combat, for hiddenAwayMs. */
  isAway(id: number): boolean {
    const s = this.st.get(id);
    const now = this.d.now();
    return s !== undefined && s.hiddenSince !== undefined && now - s.hiddenSince >= this.cfg.hiddenAwayMs && this.computeBusy(s, now);
  }

  /** ms timestamp since when the player has been AFK (busy with no activity for afkMs), else undefined. */
  afkSince(id: number): number | undefined {
    const s = this.st.get(id);
    const now = this.d.now();
    if (!s || !this.computeBusy(s, now, false) || s.busySince === undefined) return undefined;
    const quietFrom = Math.max(s.busySince, s.lastActivity ?? 0);
    return now - quietFrom >= this.cfg.afkMs ? quietFrom + this.cfg.afkMs : undefined;
  }

  isAfk(id: number): boolean { return this.afkSince(id) !== undefined; }

  /** integration (OT3-278): the idle clock for the AFK timeout ([limits] afkKickMin). `last` is
   *  the caller's raw clock (latest frame or keyboard event); for a player this rule calls AFK it
   *  is no later than the start of the quiet stretch, whatever frames the client still sends. */
  idleFrom(id: number, last: number): number {
    const at = this.afkSince(id);
    return at === undefined ? last : Math.min(last, at - this.cfg.afkMs);
  }

  /** Busy in a window (not a hidden tab, not AFK): counts as presence for party credit. */
  inWindow(id: number): boolean {
    const s = this.st.get(id);
    const now = this.d.now();
    return s !== undefined && s.hiddenSince === undefined && this.uiClaimed(s, now) && this.computeBusy(s, now) && !this.isAfk(id);
  }

  markOf(id: number): BusyMark | undefined {
    if (this.isArriving(id)) return undefined;
    if (this.isAfk(id)) return 'afk'; // past the maxBusyMin ceiling too (not shielded, still AFK)
    if (!this.isBusy(id)) return undefined;
    if (this.isAway(id)) return 'away';
    return 'busy';
  }

  /** Called from the 2 s tick: lapses, combat windows, arrival grace, marks. */
  sweep(byId: (id: number) => Player | undefined): void {
    const now = this.d.now();
    const marks: { id: number; mark: BusyMark }[] = [];
    for (const [id, s] of this.st) {
      const p = byId(id);
      if (!p) { this.st.delete(id); continue; }
      this.update(p);
      if (s.uiUntil !== undefined && now >= s.uiUntil) s.uiUntil = undefined;
      if (s.arriveUntil !== undefined && now >= s.arriveUntil) { s.arriveUntil = undefined; s.loadStart = undefined; }
      const m = this.markOf(id);
      if (m) marks.push({ id, mark: m });
    }
    if (!this.d.marks) return;
    const key = JSON.stringify(marks);
    if (key !== this.lastMarks || (marks.length > 0 && now - this.marksAt >= MARKS_RESEND_MS)) {
      this.lastMarks = key;
      this.marksAt = now;
      this.d.marks(marks);
    }
  }

  forget(p: Player): void { this.d.arrival?.left(p, this.inCombat(p.id)); this.st.delete(p.id); }
}

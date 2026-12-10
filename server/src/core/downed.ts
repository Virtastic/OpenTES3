// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-294: DOWNED, NOT DEAD. With [rules] downed = true a player whose health reaches zero lies
// where they fell with a bleed-out timer; another player walks up and HOLDS revive for
// reviveHoldSec and they stand up with a little health. Nobody comes, or they give up: they
// respawn as before (the respawn plugin owns WHERE). The server owns everything here: the
// state, both timers (on its own clock), the range check (its own poses for both players) and
// completion. The client only says "I started / I let go / I give up / help".
//
// States per downed player:   DOWNED(bleeding) <-> DOWNED(held: bleed paused, hold running)
//   -> REVIVED (hold completes / Restore Health spell)  -> up, protected for reviveProtectSec
//   -> ENDED   (bleed-out / give-up / party wipe) -> respawn (penalty applies)
//   -> AWAY    (the owner's connection dropped) -> the down is PARKED by character: the body
//      leaves the world with the session (no marker, no revive while away), the bleed clock keeps
//      running on the server, and the character's next join (resume, fresh login, coming back
//      from another character) takes it up again with whatever is left -- or, if it ran out while
//      they were away, respawns them once, with the penalty. The server clock decides; when they
//      come back does not (OT3-294 resume).
// In memory, except across a GRACEFUL restart (OT3-294 follow-up, save/load below): the shutdown's
// own disconnects park every down, and the parked downs, the respawns owed and the recent-downs
// history go to a file next to the resume tickets; the next boot reads it once and parks them
// again. A restart is not the player's fault, so the time the server was down does not count
// against the bleed (the clock restarts with what was left at shutdown, never more than the
// longest bleed). A CRASH writes nothing: a character whose body arrives in a session already
// dead (doc hp 0) with no down to take up respawns on its first death report: one plain
// respawn, one penalty, never a second down from scratch.

import { msg, type Msg } from '../l10n';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import type { Player } from './players';
import { cellsVisible } from './movement';
import { log } from '../log';

export type ReviveBy = 'anyone' | 'party';
export type RefuseReason = 'too_far' | 'busy' | 'already' | 'not_downed' | 'not_allowed' | 'self' | 'not_facing' | 'cooldown';
export type EndReason = 'bleedout' | 'giveup' | 'wipe' | 'disconnect' | 'away';
/** Why the reviver's client let go (downed.lua cancelCause + its own presses), for the log only. */
const CLIENT_CAUSES = new Set(['released', 'menu', 'combat', 'knocked', 'too_far', 'down', 'toggle', 'replaced',
  // OT3-294 touch: the page's Hold-to-revive button (downed.lua pageRelease).
  'left', 'pointercancel', 'hidden', 'blur']);
export type CancelReason = 'released' | 'too_far' | 'reviver_down' | 'reviver_moved_cell' | 'reviver_left' | 'busy' | 'replaced';

export interface DownedRules {
  whenAlone: boolean;
  reviveBy: ReviveBy;
  holdMs: number;
  range: number;
  bleedMs: number[];
  windowMs: number;
  hpFraction: number;
  protectMs: number;
  /** Half-angle (degrees) of the cone the reviver must face the body within at ReviveStart
   *  (their pose yaw); 0 = no check. Generous on purpose: lag must never refuse an honest
   *  player. Only the START is checked -- looking away during a hold is not a cancel. */
  facingDeg?: number;
}

export const REVIVE_FATIGUE_FRACTION = 0.25;
export const WIPE_NOTICE_MS = 5_000;
/** A character joining with a dead body is answered by its first death report this soon after
 *  the join (the client re-sends it every 5 s); a down that bled out while they were away is
 *  respawned at this deadline even if no report comes (the penalty is never skipped). */
export const ARRIVED_DEAD_MS = 15_000;
/** A PlayerDeath this soon after a downed player respawned is the client's 5 s resend, unless
 *  it carries a death number other than the one that was taken (OT3-707). */
export const RESEND_GUARD_MS = 10_000;
const HELP_BURST = 2;
/** OT3-322 (M3): a hold pauses the bleed, so start/cancel loops just short of completion kept a
 *  victim down forever (and blocked every other reviver while held). Total paused time per down
 *  is capped at this many full holds; past it a hold still revives but the bleed keeps running. */
export const PAUSE_CAP_HOLDS = 3;
/** ...and the same reviver re-holding the same body after its second cancel waits 1 s, then 2 s,
 *  4 s ... (max 16 s) per repeat (the first re-press after a slip is free). Another reviver is never held up by it. */
export const RECANCEL_BASE_MS = 1_000, RECANCEL_MAX_MS = 16_000;
/** Closer than this (horizontal units) the facing check passes: crouched over the body. */
export const FACING_NEAR = 40;
const HELP_EVERY_MS = 5_000;
/** The graceful-restart file's format (Downed.save / Downed.load). */
export const DOWNED_FILE_VERSION = 1;

interface SavedDown { charId: string; name: string; total: number; cellKey: string; x: number; y: number; z: number; downs: number; left: number }
interface SavedFile { v: number; downs: SavedDown[]; owed: string[]; history: [string, number[]][] }

/** [rules] downed = false: a file a downed = true run left behind is not restored later. */
export function discardDownedFile(path: string): void {
  try { if (existsSync(path)) unlinkSync(path); } catch { /* already gone */ }
}

type Timer = unknown;

export interface DownedDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): Timer;
  clearTimer(t: Timer): void;
  byId(id: number): Player | undefined;
  /** In-world humans (no sim peers). */
  humans(): Player[];
  /** Online party members of this player, themselves excluded. */
  partyOf(id: number): number[];
  isBusy(id: number): boolean;
  send(p: Player, name: string, body: Record<string, unknown>): void;
  chat(p: Player, channel: 'party' | 'server', m: Msg): void; // OT3-721: a coded line
  /** The real respawn (respawn plugin policy + death penalty). */
  respawn(p: Player, reason: EndReason): void;
  maxHealth(id: number): number | undefined;
  /** A completed hold revive (helper reward path, OT3-91). */
  helperCredit?(rescuer: Player, rescued: Player): number | void;
  /** Just went down (end their trade, etc.). */
  onDown?(p: Player): void;
  /** The character's stored body is dead (doc hp <= 0) as this session joins: the engine
   *  restores it dead, so a parked down can be taken up without a living, untouchable body. */
  bodyDead?(p: Player): boolean;
  /** Part 4: every sim peer (all regions). The peer resolves most damage itself, so it hears
   *  PlayerDowned / PlayerRevived / PlayerDownedEnd too; each keeps the set for whatever
   *  avatar body it holds or later spawns (region handoff, restart). */
  peers?(): Player[];
  /** OT3-322 (L3): do these two see `cellKey` in the same phase (the per-character world)?
   *  Absent = one view for everyone. */
  sameView?(a: Player, b: Player, cellKey: string): boolean;
  /** OT3-904: `id`'s revive protection ended (its window ran out, or staff lifted it): untouchable()
   *  turned false with no event, so the peers' PvpPairs table (pvp-pairs.ts) must be pushed now.
   *  The 2 s pass alone left a blow the server accepts refused on the peer for up to 2 s. */
  protectionEnded?(id: number): void;
}

interface Hold { byId: number; timer: Timer; at: number; paused: boolean }
interface Down {
  id: number;
  charId: string;
  /** The public in-world name (Player.name: what nameplates and chat show). */
  name: string;
  /** The full bleed-out this down started with (the ring's fixed size on the clients). */
  total: number;
  cellKey: string;
  x: number; y: number; z: number;
  downs: number;
  /** Bleed remaining as of `since` (running) or frozen (held). */
  left: number;
  since: number;
  bleedTimer?: Timer;
  hold?: Hold;
  wipeTimer?: Timer;
  /** OT3-322 (M3): bleed time paused by holds so far, and each reviver's cancel count/cooldown. */
  pausedMs?: number;
  cancels?: Map<number, { n: number; until: number }>;
}

/** Finding 371: a falling body's sideways drift allowed per frame, and the deepest fall taken. */
const FALL_DRIFT = 48;
const MAX_FALL = 20_000;

export class Downed {
  private readonly downed = new Map<number, Down>();
  private readonly reviving = new Map<number, number>(); // reviverId -> downedId
  private readonly history = new Map<string, number[]>(); // charId -> down times (in memory only)
  private readonly protectUntil = new Map<number, number>();
  private readonly protectTimer = new Map<number, Timer>(); // OT3-904: fires protectionEnded at the window's end
  private readonly ended = new Map<number, number>(); // id -> when they last respawned out of downed
  private readonly takenSeq = new Map<number, number>(); // id -> the client's number of the last death taken (OT3-707)
  private readonly away = new Map<string, Down>(); // charId -> a down whose owner is offline (clock running)
  private readonly owed = new Map<string, number>(); // charId -> bled out while away at (respawn owed)
  private readonly arrivedDead = new Map<number, { until: number; owed: boolean; timer?: Timer }>(); // id -> joined with a dead body
  private readonly help = new Map<number, { tokens: number; at: number }>();

  constructor(private readonly rules: DownedRules, private readonly d: DownedDeps) {}

  // ---------------------------------------------------------------- queries

  isDowned(id: number): boolean { return this.downed.has(id); }
  isProtected(id: number): boolean {
    const t = this.protectUntil.get(id);
    return t !== undefined && this.d.now() < t;
  }
  /** No harmful hit lands: downed, or inside the post-revive protection window. */
  untouchable(id: number): boolean { return this.isDowned(id) || this.isProtected(id); }

  /** The post-revive protection window starts now. OT3-904: a timer says when it ends, because
   *  nothing else does: the peers' PvpPairs table keeps refusing every blow on this player until it
   *  is pushed again, and the 2 s pass (the only push before) runs just before the end whenever the
   *  revive landed just after a pass (s204 on f8a771dc: the blow 1.1 s past the window refused). */
  private protect(id: number): void {
    const until = this.d.now() + this.rules.protectMs;
    this.protectUntil.set(id, until);
    this.armProtectEnd(id, until);
  }
  private armProtectEnd(id: number, until: number): void {
    const old = this.protectTimer.get(id);
    if (old !== undefined) this.d.clearTimer(old);
    this.protectTimer.set(id, this.d.setTimer(() => {
      this.protectTimer.delete(id);
      if (this.protectUntil.get(id) !== until) return; // replaced or lifted meanwhile
      // A timer may fire a hair before the clock reaches the end: wait out the rest.
      if (this.isProtected(id)) { this.armProtectEnd(id, until); return; }
      this.protectUntil.delete(id);
      this.d.protectionEnded?.(id);
    }, Math.max(1, until - this.d.now())));
  }
  /** Protection lifted early (staff, a respawn, a disconnect). True = a window was running. */
  private unprotect(id: number, tell: boolean): boolean {
    const had = this.isProtected(id);
    this.protectUntil.delete(id);
    const t = this.protectTimer.get(id);
    if (t !== undefined) { this.d.clearTimer(t); this.protectTimer.delete(id); }
    if (had && tell) this.d.protectionEnded?.(id);
    return had;
  }
  reviverOf(id: number): number | undefined { return this.downed.get(id)?.hold?.byId; }
  /** A PlayerDeath that is not a new death: the client re-sends it every 5 s while its engine
   *  holds the body dead (identity.lua), and a downed player's engine does for the whole down;
   *  the stand-up can race one too (protection window). server.ts drops these before ANY death
   *  consequence (player.death log, killedBy, dialogue locks, every plugin's onPlayerDeath:
   *  duel result, operator death counters). OT3-294: s204/s205 logged player.death every 5 s. */
  isRepeatDeath(id: number): boolean { return this.isDowned(id) || this.isProtected(id); }
  /** OT3-322 (M2): this character bled out while away (or came back with a dead body) and the
   *  respawn has not run yet: no heal may stand the body back up before it does. */
  respawnOwed(p: Player): boolean { return this.owed.has(p.charId) || this.arrivedDead.has(p.id); }
    bleedLeft(id: number): number | undefined {
    const s = this.downed.get(id);
    return s ? this.left(s) : undefined;
  }

  // ---------------------------------------------------------------- death

  /** A PlayerDeath. 'down' = now downed (everyone told); 'resend' = already handled, ignore;
   *  'respawn' = respawn now (nobody can reach them, downs exhausted, bled out while away, came
   *  back already dead with no down to take up);
   *  'again' = the client's resend after a respawn already went out: send it again, no new
   *  penalty. */
  onDeath(p: Player): 'down' | 'resend' | 'respawn' | 'again' {
    if (this.downed.has(p.id)) return 'resend';
    const now = this.d.now();
    if (this.isProtected(p.id)) return 'resend'; // the 5 s resend racing the stand-up
    const endedAt = this.ended.get(p.id);
    if (endedAt !== undefined && now - endedAt < RESEND_GUARD_MS) {
      // OT3-707: PlayerDeath used to carry nothing, so a NEW death this soon after the respawn
      // (killed again at the respawn point, s205) was taken for the resend and plainly
      // respawned, no down. A numbered death other than the one taken is new; with no number
      // on either side (an older client, or a respawn this session did not take a death for:
      // arrived dead, bled out away) it is still the resend.
      const taken = this.takenSeq.get(p.id);
      if (p.deathSeq === undefined || taken === undefined || p.deathSeq === taken) return 'again';
      log('info', 'downed.new_death_in_guard', { id: p.id, name: p.name, n: p.deathSeq, taken, sinceMs: now - endedAt });
    }
    if (p.deathSeq !== undefined) this.takenSeq.set(p.id, p.deathSeq); else this.takenSeq.delete(p.id);
    this.cancelHoldBy(p.id, 'reviver_down');
    const arrived = this.arrivedDead.get(p.id);
    if (arrived) {
      this.dropArrived(p.id);
      if (now <= arrived.until) { this.owed.delete(p.charId); return this.straight(p, arrived.owed ? 'bled_out_away' : 'arrived_dead'); }
    }
    // Came back alive and died for real while the old down still bleeds: the same down goes on.
    if (this.away.has(p.charId)) { this.takeUp(p, this.away.get(p.charId)!); return 'down'; }
    if (this.owed.has(p.charId)) { this.owed.delete(p.charId); return this.straight(p, 'bled_out_away'); }
    const past = (this.history.get(p.charId) ?? []).filter((t) => now - t < this.rules.windowMs);
    this.history.set(p.charId, past);
    if (past.length >= this.rules.bleedMs.length) return this.straight(p, 'downs_exhausted');
    if (!this.rules.whenAlone && this.candidates(p).length === 0) return this.straight(p, 'alone');
    if (p.cellKey === undefined || !p.pose) return this.straight(p, 'no_pose');

    past.push(now);
    const s: Down = {
      id: p.id, charId: p.charId, name: p.name, total: this.rules.bleedMs[past.length - 1]!, cellKey: p.cellKey,
      x: Math.round(p.pose.x), y: Math.round(p.pose.y), z: Math.round(p.pose.z),
      downs: past.length, left: this.rules.bleedMs[past.length - 1]!, since: now,
    };
    this.downed.set(p.id, s);
    this.runBleed(s);
    this.d.onDown?.(p);
    this.tell(s, 'PlayerDowned', this.downedBody(s));
    this.toPeers('PlayerDowned', this.downedBody(s));
    const secs = Math.round(s.left / 1000);
    for (const t of this.audience(s)) {
      if (t.id === p.id) continue;
      this.d.chat(t, this.isParty(p.id, t.id) ? 'party' : 'server', msg('srv.downed.other_down', { name: p.name, s: secs }));
    }
    // OT3-294: the engine dismisses summons at death (vanilla); a revived player re-summons.
    this.d.chat(p, 'server', msg('srv.downed.you_down', { s: secs }));
    log('info', 'downed.down', { id: p.id, name: p.name, downs: s.downs, bleedMs: s.left, cellKey: s.cellKey });
    this.checkWipe();
    return 'down';
  }

  private straight(p: Player, why: string): 'respawn' {
    log('info', 'downed.straight_respawn', { id: p.id, name: p.name, why });
    this.ended.set(p.id, this.d.now());
    return 'respawn';
  }

  // ---------------------------------------------------------------- client events

  /** ReviveStart / ReviveCancel / DownedGiveUp / DownedHelp. */
  handleEvent(p: Player, name: string, value: unknown): boolean {
    switch (name) {
      case 'ReviveStart': {
        const id = value instanceof Map ? value.get('id') : undefined;
        // s221 (2026-11-27): the reviver's yaw at the press. The prompt is drawn from the client's
        // own facing, but its last pose can be older than the turn that raised it, so a player who
        // turns and presses at once was refused not_facing while facing the body. As client-declared
        // as the pose's own yaw; only ever widens the check (either facing passes).
        const y = value instanceof Map ? value.get('yaw') : undefined;
        const yaw = typeof y === 'number' && Number.isFinite(y) && Math.abs(y) <= 8 ? y : undefined;
        if (typeof id === 'number' && Number.isInteger(id)) this.start(p, id, yaw);
        else this.refuse(p, 0, 'not_downed');
        return true;
      }
      case 'ReviveCancel': {
        // OT3-278: the reviver's own reason (downed.lua cancelCause) is logged, never trusted:
        // to the downed player it is still "let go". s204 could not tell a key release from a
        // menu from a stance change, because every client cancel read 'released' here.
        const c = value instanceof Map ? value.get('cause') : undefined;
        const clientCause = typeof c === 'string' && CLIENT_CAUSES.has(c) ? c : undefined;
        this.cancelHoldBy(p.id, 'released', clientCause);
        return true;
      }
      case 'DownedGiveUp': this.giveUp(p); return true;
      case 'DownedHelp': this.helpPing(p); return true;
      default: return false;
    }
  }

  start(r: Player, targetId: number, declaredYaw?: number): void {
    if (targetId === r.id) return this.refuse(r, targetId, 'self');
    if (this.downed.has(r.id)) return this.refuse(r, targetId, 'not_allowed');
    const s = this.downed.get(targetId);
    const target = this.d.byId(targetId);
    if (!s || !target) return this.refuse(r, targetId, 'not_downed');
    if (this.rules.reviveBy === 'party' && !this.isParty(targetId, r.id)) return this.refuse(r, targetId, 'not_allowed');
    if (s.hold) {
      if (s.hold.byId === r.id) return; // a repeated press: already holding
      return this.refuse(r, targetId, 'already');
    }
    const cd = s.cancels?.get(r.id);
    if (cd && this.d.now() < cd.until) return this.refuse(r, targetId, 'cooldown');
    if (this.d.isBusy(r.id)) return this.refuse(r, targetId, 'busy');
    if (!this.inRange(r, s)) return this.refuse(r, targetId, 'too_far');
    // OT3-322 (L3): a body in another phase of this cell is not one the reviver can see.
    if (this.d.sameView && !this.d.sameView(r, target, s.cellKey)) return this.refuse(r, targetId, 'not_allowed');
    if (!this.facing(r, s, declaredYaw)) return this.refuse(r, targetId, 'not_facing');
    this.cancelHoldBy(r.id, 'replaced'); // one revive per reviver
    const paused = (s.pausedMs ?? 0) + this.rules.holdMs <= PAUSE_CAP_HOLDS * this.rules.holdMs;
    if (paused) this.pauseBleed(s);
    else log('info', 'downed.pause_cap', { id: targetId, by: r.id, pausedMs: s.pausedMs });
    s.hold = { byId: r.id, timer: this.d.setTimer(() => this.complete(targetId), this.rules.holdMs), at: this.d.now(), paused };
    this.reviving.set(r.id, targetId);
    this.tell(s, 'ReviveState', this.holdBody(s, r.name), r);
    log('info', 'downed.revive_start', { id: targetId, by: r.id });
  }

  private refuse(p: Player, id: number, reason: RefuseReason): void {
    log('info', 'downed.revive_refused', { id, by: p.id, reason }); // s204: a silent refusal read as "never sent"
    this.d.send(p, 'ReviveResult', { ok: false, id, reason });
  }

  private cancelHoldBy(reviverId: number, reason: CancelReason, clientCause?: string): void {
    const targetId = this.reviving.get(reviverId);
    if (targetId === undefined) return;
    const s = this.downed.get(targetId);
    this.reviving.delete(reviverId);
    if (!s?.hold) return;
    this.d.clearTimer(s.hold.timer);
    const h = s.hold;
    if (h.paused) s.pausedMs = (s.pausedMs ?? 0) + (this.d.now() - h.at);
    else s.left = this.left(s); // the bleed ran through this hold: fold its time in
    s.hold = undefined;
    if (h.paused) this.resumeBleed(s);
    else { s.since = this.d.now(); if (s.bleedTimer === undefined) this.runBleed(s); }
    if (reason !== 'reviver_down' && reason !== 'reviver_left' && reason !== 'replaced') {
      const c = (s.cancels ??= new Map()).get(reviverId) ?? { n: 0, until: 0 };
      c.n++;
      c.until = c.n < 2 ? 0 : this.d.now() + Math.min(RECANCEL_MAX_MS, RECANCEL_BASE_MS * 2 ** (c.n - 2)); // the first re-press is free
      s.cancels.set(reviverId, c);
    }
    this.tell(s, 'ReviveState', { id: s.id, bleedMs: this.left(s), reason }, this.d.byId(reviverId));
    log('info', 'downed.revive_cancel', { id: s.id, by: reviverId, reason, ...(clientCause ? { clientCause } : {}) });
  }

  private complete(targetId: number): void {
    const s = this.downed.get(targetId);
    if (!s?.hold) return;
    const r = this.d.byId(s.hold.byId);
    if (!r || !this.inRange(r, s)) return this.cancelHoldBy(s.hold.byId, 'too_far');
    this.reviving.delete(r.id);
    this.revive(s, r, 'hold');
  }

  /** A beneficial Restore Health from another player (OT3-174 path): instant. */
  spellRevive(healerId: number, victimId: number): boolean {
    const s = this.downed.get(victimId);
    const healer = this.d.byId(healerId);
    if (!s || !healer || healerId === victimId || this.downed.has(healerId)) return false;
    if (this.rules.reviveBy === 'party' && !this.isParty(victimId, healerId)) return false;
    const victim = this.d.byId(victimId);
    if (this.d.sameView && victim && !this.d.sameView(healer, victim, s.cellKey)) return false; // OT3-322 L3
    if (s.hold) {
      this.reviving.delete(s.hold.byId);
      this.d.clearTimer(s.hold.timer);
      s.hold = undefined;
    }
    this.revive(s, healer, 'spell');
    return true;
  }

  private revive(s: Down, by: Player, method: 'hold' | 'spell'): void {
    const p = this.d.byId(s.id);
    this.clearDown(s);
    if (!p) return;
    this.protect(p.id);
    const max = this.d.maxHealth(p.id);
    const hp = Math.max(1, Math.round((max ?? 40) * this.rules.hpFraction));
    // Up where they lie: standUp skips the client's teleport.
    this.d.send(p, 'PlayerResurrect', {
      cellKey: s.cellKey, x: s.x, y: s.y, z: s.z, standUp: true, hp,
      fatigueFraction: REVIVE_FATIGUE_FRACTION, protectMs: this.rules.protectMs,
    });
    // The helper credit first, so the reviver's own copy can carry it (their toast shows it).
    const credit = method === 'hold' ? this.d.helperCredit?.(by, p) : undefined;
    const reward = typeof credit === 'number' && credit > 0 ? credit : undefined;
    const body = { id: p.id, name: p.name, byId: by.id, byName: by.name, method, protectMs: this.rules.protectMs };
    const to = this.audience(s);
    if (!to.some((t) => t.id === by.id)) to.push(by);
    for (const t of to) this.d.send(t, 'PlayerRevived', t.id === by.id && reward !== undefined ? { ...body, reward } : body);
    this.toPeers('PlayerRevived', body);
    for (const t of this.audience(s)) {
      if (t.id !== p.id) this.d.chat(t, this.isParty(p.id, t.id) ? 'party' : 'server', msg('srv.downed.revived', { by: by.name, name: p.name }));
    }
    log('info', 'downed.revived', { id: p.id, by: by.id, method, hp });
    this.checkWipe();
  }

  giveUp(p: Player): void {
    const s = this.downed.get(p.id);
    if (s) this.end(s, 'giveup');
  }

  // ---------------------------------------------------------------- staff (OT3-159)

  /** Who is down now, and which characters hold a parked down or an owed respawn (offline). */
  staffList(): { down: { id: number; name: string; cellKey: string; bleedMs: number; downs: number; reviver?: number }[];
    parked: { charId: string; name: string; bleedMs: number }[]; owed: string[]; protectedIds: number[] } {
    const now = this.d.now();
    return {
      down: [...this.downed.values()].map((s) => ({ id: s.id, name: s.name, cellKey: s.cellKey, bleedMs: this.left(s), downs: s.downs,
        ...(s.hold ? { reviver: s.hold.byId } : {}) })),
      parked: [...this.away.values()].map((s) => ({ charId: s.charId, name: s.name, bleedMs: this.leftParked(s) })),
      owed: [...this.owed.keys()],
      protectedIds: [...this.protectUntil].filter(([, t]) => t > now).map(([id]) => id),
    };
  }

  /** Staff stand a downed player up where they lie (as a revive spell would, no helper credit).
   *  False = they are not down. */
  staffRevive(p: Player, byName: string): boolean {
    const s = this.downed.get(p.id);
    if (!s) return false;
    if (s.hold) this.cancelHoldBy(s.hold.byId, 'replaced');
    this.clearDown(s);
    this.protect(p.id);
    const hp = Math.max(1, Math.round((this.d.maxHealth(p.id) ?? 40) * this.rules.hpFraction));
    this.d.send(p, 'PlayerResurrect', {
      cellKey: s.cellKey, x: s.x, y: s.y, z: s.z, standUp: true, hp,
      fatigueFraction: REVIVE_FATIGUE_FRACTION, protectMs: this.rules.protectMs,
    });
    const body = { id: p.id, name: p.name, byId: p.id, byName, method: 'spell', protectMs: this.rules.protectMs };
    for (const t of this.audience(s)) this.d.send(t, 'PlayerRevived', body);
    this.toPeers('PlayerRevived', body);
    log('info', 'downed.revived', { id: p.id, by: byName, method: 'staff', hp });
    this.checkWipe();
    return true;
  }

  /** Staff end whatever downed state a character is in and send them to the respawn point:
   *  a live down ends (as giving up does), a parked or owed one is dropped, protection goes.
   *  Online without any of that, it is a plain respawn. What was ended, for the reply. */
  staffRespawn(p: Player | undefined, charId: string): 'down' | 'parked' | 'owed' | 'respawn' | 'none' {
    const parked = this.away.get(charId);
    if (parked) {
      if (parked.bleedTimer !== undefined) this.d.clearTimer(parked.bleedTimer);
      this.away.delete(charId);
    }
    const owed = this.owed.delete(charId);
    if (p) {
      this.dropArrived(p.id);
      this.unprotect(p.id, true);
      const s = this.downed.get(p.id);
      if (s) { this.end(s, 'giveup'); return 'down'; }
      this.ended.set(p.id, this.d.now());
      this.d.respawn(p, 'giveup');
      log('info', 'downed.straight_respawn', { id: p.id, name: p.name, why: 'staff' });
      return parked ? 'parked' : owed ? 'owed' : 'respawn';
    }
    // Offline: the next login is an ordinary one (its saved body is handled by onJoin's dead check).
    return parked ? 'parked' : owed ? 'owed' : 'none';
  }

  /** OT3-323: `/live rules.downed off`. Every live down is stood up where it lies (the staff
   *  revive: usual HP fraction and protection window, no helper credit) -- the player-friendly
   *  end, nobody loses anything to a rule change. Parked downs of offline characters, owed
   *  respawns and arrived-dead marks are dropped: with downed off their next death report is the
   *  plain one (a body saved dead takes one ordinary respawn). Holds are cancelled first. */
  resolveAll(byName: string): { revived: string[]; parked: number; owed: number } {
    const revived: string[] = [];
    for (const s of [...this.downed.values()]) {
      const p = this.d.byId(s.id);
      if (p && this.staffRevive(p, byName)) revived.push(p.name);
      else this.clearDown(s); // the roster lost them between the list and here
    }
    const parked = this.away.size;
    for (const s of this.away.values()) if (s.bleedTimer !== undefined) this.d.clearTimer(s.bleedTimer);
    this.away.clear();
    const owed = this.owed.size;
    this.owed.clear();
    for (const id of [...this.arrivedDead.keys()]) this.dropArrived(id);
    log('warn', 'downed.resolved_all', { by: byName, revived: revived.length, parked, owed });
    return { revived, parked, owed };
  }

  /** Staff lift the post-revive protection window early. False = none was running. */
  staffUnprotect(id: number): boolean {
    return this.unprotect(id, true);
  }

  private helpPing(p: Player): void {
    const s = this.downed.get(p.id);
    if (!s) return;
    const now = this.d.now();
    const b = this.help.get(p.id) ?? { tokens: HELP_BURST, at: now };
    b.tokens = Math.min(HELP_BURST, b.tokens + (now - b.at) / HELP_EVERY_MS);
    b.at = now;
    this.help.set(p.id, b);
    if (b.tokens < 1) return;
    b.tokens -= 1;
    for (const t of this.audience(s)) {
      if (t.id !== p.id) this.d.send(t, 'DownedHelp', { id: p.id, name: s.name, cellKey: s.cellKey, x: s.x, y: s.y, z: s.z });
    }
  }

  /** Finding 371: the downed body's own frame. A body downed in the air (levitating, mid-jump)
   *  is dead in the engine and falls (World::isFlying is false for the dead), so a straight
   *  DROP under the spot moves the spot and the pose down with it: the respawn (bleed-out,
   *  give-up) is not up in the air to die again from the fall, and a reviver beside the body
   *  is in range of it. Anything else (a slide, OT3-859; a rise) stays refused. True = moved. */
  fell(p: Player, pose: { x: number; y: number; z: number }): boolean {
    const s = this.downed.get(p.id);
    if (!s || !p.pose || !Number.isFinite(pose.z)) return false;
    if (Math.hypot(pose.x - s.x, pose.y - s.y) > FALL_DRIFT || pose.z >= s.z - 1 || pose.z < s.z - MAX_FALL) return false;
    s.z = Math.round(pose.z);
    p.pose = { ...p.pose, x: s.x, y: s.y, z: pose.z };
    p.poseVersion++;
    return true;
  }

  // ---------------------------------------------------------------- world changes

  /** An accepted pose of anyone: re-checks the range of an active revive they are part of. */
  onPose(p: Player): void {
    const targetId = this.reviving.get(p.id);
    if (targetId !== undefined) {
      const s = this.downed.get(targetId);
      if (s && !this.inRange(p, s)) this.cancelHoldBy(p.id, 'too_far');
      return;
    }
    // The downed player never moves -- unless the peer slid the body; the marker stays put.
  }

  onCellChange(p: Player): void {
    if (this.reviving.has(p.id)) this.cancelHoldBy(p.id, 'reviver_moved_cell');
    if (this.downed.size > 0) this.checkWipe();
  }

  onBusy(p: Player, busy: boolean): void {
    if (busy && this.reviving.has(p.id)) this.cancelHoldBy(p.id, 'busy');
  }

  /** By id: the roster has already let go of the leaving player. A down in progress is PARKED
   *  (see the header): the viewers and the peers hear it end ('disconnect': the body leaves with
   *  the session), the bleed clock keeps running, and the character's next join takes it up. */
  onDisconnect(id: number): void {
    this.cancelHoldBy(id, 'reviver_left');
    const s = this.downed.get(id);
    if (s) this.park(s);
    this.unprotect(id, false); // gone: the next pass drops their pairs
    this.help.delete(id);
    this.ended.delete(id);
    this.takenSeq.delete(id);
    this.dropArrived(id);
    if (this.downed.size > 0) this.checkWipe();
  }

  /** In the world (handleReady, every join: resume, fresh login, a switch back). Takes up a
   *  parked down of this character when its body comes back dead; marks a dead body with
   *  nothing to take up so its first death report is one plain respawn. */
  onJoin(p: Player): void {
    if (p.system === true) return;
    const dead = this.d.bodyDead?.(p) === true;
    const parked = this.away.get(p.charId);
    if (parked) {
      // Alive (a body the doc does not hold dead): never an untouchable walking body. The
      // parked clock keeps running and resolves it (respawn + penalty) if nothing else does.
      if (dead) this.takeUp(p, parked);
      else log('info', 'downed.away_alive', { id: p.id, charId: p.charId, bleedMs: this.leftParked(parked) });
      return;
    }
    const owed = this.owed.get(p.charId) !== undefined;
    if (!dead && !owed) return;
    // OT3-322 (M2): the debt stays in `owed` until the respawn actually runs (the death report's
    // straight respawn or the backstop below). Deleted here, a second disconnect inside the
    // backstop window (dropArrived clears the timer) skipped the respawn for good.
    const now = this.d.now();
    const mark: { until: number; owed: boolean; timer?: Timer } = { until: now + ARRIVED_DEAD_MS, owed };
    // A respawn owed is owed: the death report normally collects it; this is the backstop.
    if (owed) {
      mark.timer = this.d.setTimer(() => {
        if (this.arrivedDead.get(p.id) !== mark) return;
        this.arrivedDead.delete(p.id);
        const q = this.d.byId(p.id);
        if (!q) { this.owed.set(p.charId, now); return; }
        log('info', 'downed.straight_respawn', { id: q.id, name: q.name, why: 'bled_out_away' });
        this.owed.delete(q.charId);
        this.ended.set(q.id, this.d.now());
        this.d.respawn(q, 'away');
      }, ARRIVED_DEAD_MS);
    }
    this.arrivedDead.set(p.id, mark);
    log('info', 'downed.arrived_dead', { id: p.id, charId: p.charId, owed });
  }

  /** OT3-1076: the respawn this character owed ran (core/deathwait.ts, at the end of its wait):
   *  an arrived-dead mark or an owed respawn it took up is settled, and a resend of its death
   *  is the resend (RESEND_GUARD_MS from now). */
  respawnTaken(p: Player): void {
    this.dropArrived(p.id);
    this.owed.delete(p.charId);
    this.ended.set(p.id, this.d.now());
  }

  private dropArrived(id: number): void {
    const a = this.arrivedDead.get(id);
    if (!a) return;
    if (a.timer !== undefined) this.d.clearTimer(a.timer);
    this.arrivedDead.delete(id);
  }

  private park(s: Down): void {
    if (s.hold) this.cancelHoldBy(s.hold.byId, 'replaced');
    s.left = this.left(s);
    const audience = this.audience(s);
    this.clearDown(s);
    for (const t of audience) if (t.id !== s.id) this.d.send(t, 'PlayerDownedEnd', { id: s.id, reason: 'disconnect' });
    this.toPeers('PlayerDownedEnd', { id: s.id, reason: 'disconnect' });
    this.parkTimer(s);
    log('info', 'downed.away', { id: s.id, charId: s.charId, bleedMs: s.left });
  }

  /** The parked bleed clock: from now, with s.left to go. */
  private parkTimer(s: Down): void {
    s.since = this.d.now();
    s.bleedTimer = this.d.setTimer(() => {
      if (this.away.get(s.charId) !== s) return;
      this.away.delete(s.charId);
      log('info', 'downed.end', { id: s.id, charId: s.charId, reason: 'bleedout', away: true });
      // Back already, alive (onJoin left it parked): the bleed-out respawns them now.
      const back = this.d.humans().find((h) => h.charId === s.charId);
      if (back) { this.ended.set(back.id, this.d.now()); this.d.respawn(back, 'bleedout'); }
      else this.owed.set(s.charId, this.d.now());
    }, s.left);
    this.away.set(s.charId, s);
  }

  // ---------------------------------------------------------------- graceful restart

  /** At graceful shutdown, AFTER the disconnects (which park every live down; a live one still
   *  here is saved as parked, its hold dropped). Writes nothing when there is nothing to keep.
   *  Returns how many downs were saved. Clears the timers: this instance is done. */
  save(path: string): number {
    const now = this.d.now();
    const downs = new Map<string, SavedDown>();
    const owed = new Set(this.owed.keys());
    const keep = (s: Down, left: number) => {
      if (left <= 0) { owed.add(s.charId); return; } // bled out at the bell: the respawn is owed
      downs.set(s.charId, { charId: s.charId, name: s.name, total: s.total, cellKey: s.cellKey, x: s.x, y: s.y, z: s.z, downs: s.downs, left });
    };
    for (const s of this.away.values()) keep(s, this.leftParked(s));
    for (const s of this.downed.values()) if (!downs.has(s.charId)) keep(s, this.left(s));
    for (const c of downs.keys()) owed.delete(c);
    const history: [string, number[]][] = [];
    for (const [c, ts] of this.history) {
      const ages = ts.map((t) => now - t).filter((a) => a >= 0 && a < this.rules.windowMs);
      if (ages.length) history.push([c, ages]);
    }
    for (const s of [...this.downed.values(), ...this.away.values()]) this.clearDown(s);
    this.away.clear();
    if (downs.size === 0 && owed.size === 0 && history.length === 0) return 0;
    const file: SavedFile = { v: DOWNED_FILE_VERSION, downs: [...downs.values()], owed: [...owed], history };
    writeFileSync(path, JSON.stringify(file), { mode: 0o600 });
    log('info', 'downed.saved', { downs: downs.size, owed: owed.size });
    return downs.size;
  }

  /** At boot: read once and delete (a file left behind must not be replayed by a later boot).
   *  Each down is parked again with the bleed it had at shutdown -- the downtime does not count,
   *  and never more than the longest bleed -- and its owner's next join takes it up as after any
   *  disconnect. No file (a crash) = today's fallback. Returns how many downs were restored. */
  load(path: string): number {
    if (!existsSync(path)) return 0;
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { raw = null; }
    discardDownedFile(path);
    const f = raw as Partial<SavedFile> | null;
    if (!f || typeof f !== 'object' || f.v !== DOWNED_FILE_VERSION) return 0;
    const now = this.d.now();
    const maxBleed = Math.max(0, ...this.rules.bleedMs);
    const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    let n = 0;
    for (const e of Array.isArray(f.downs) ? f.downs : []) {
      if (!e || typeof e.charId !== 'string' || typeof e.cellKey !== 'string' || !num(e.left)
        || !num(e.x) || !num(e.y) || !num(e.z) || this.away.has(e.charId)) continue;
      const left = Math.min(maxBleed, e.left);
      if (left <= 0) { this.owed.set(e.charId, now); continue; }
      const s: Down = {
        id: -1, charId: e.charId, name: typeof e.name === 'string' ? e.name : '', cellKey: e.cellKey,
        total: num(e.total) ? Math.min(maxBleed, Math.max(left, e.total)) : left,
        x: e.x, y: e.y, z: e.z, downs: num(e.downs) ? Math.max(1, Math.floor(e.downs)) : 1, left, since: now,
      };
      this.parkTimer(s);
      n++;
    }
    for (const c of Array.isArray(f.owed) ? f.owed : []) if (typeof c === 'string' && !this.away.has(c)) this.owed.set(c, now);
    for (const h of Array.isArray(f.history) ? f.history : []) {
      if (!Array.isArray(h) || typeof h[0] !== 'string' || !Array.isArray(h[1])) continue;
      const ts = h[1].filter((a) => num(a) && a >= 0 && a < this.rules.windowMs).map((a) => now - a);
      if (ts.length) this.history.set(h[0], ts);
    }
    log('info', 'downed.restored', { downs: n, owed: this.owed.size });
    return n;
  }

  private leftParked(s: Down): number { return Math.max(0, s.left - (this.d.now() - s.since)); }

  /** The parked down goes on under the new session's id with the time away already gone. */
  private takeUp(p: Player, s: Down): void {
    if (s.bleedTimer !== undefined) this.d.clearTimer(s.bleedTimer);
    s.bleedTimer = undefined;
    this.away.delete(s.charId);
    s.left = this.leftParked(s);
    s.id = p.id;
    s.name = p.name;
    s.hold = undefined;
    s.wipeTimer = undefined;
    this.downed.set(p.id, s);
    this.runBleed(s);
    this.d.onDown?.(p);
    const body = { ...this.downedBody(s), resumed: true };
    this.tell(s, 'PlayerDowned', body);
    this.toPeers('PlayerDowned', body);
    this.d.chat(p, 'server', msg('srv.downed.still_down', { s: Math.round(s.left / 1000) }));
    log('info', 'downed.taken_up', { id: p.id, charId: s.charId, bleedMs: s.left, downs: s.downs });
    this.checkWipe();
  }

  /** Late joiner / cell entry: the downed states this player can now see. */
  syncTo(viewer: Player): void {
    // A sim peer (join, restart, a region flip) gets every down: it may hold, or come to hold,
    // any of those avatars. No hold state: the peer only needs who is down.
    if (viewer.system === true) {
      for (const s of this.downed.values()) this.d.send(viewer, 'PlayerDowned', this.downedBody(s));
      return;
    }
    for (const s of this.downed.values()) {
      if (s.id === viewer.id) continue;
      if (!cellsVisible(viewer.cellKey, s.cellKey) && !this.isParty(s.id, viewer.id)) continue;
      this.d.send(viewer, 'PlayerDowned', this.downedBody(s));
      if (s.hold) this.d.send(viewer, 'ReviveState', this.holdBody(s, this.d.byId(s.hold.byId)?.name));
    }
  }

  // ---------------------------------------------------------------- internals

  private end(s: Down, reason: EndReason, respawn = true): void {
    const p = this.d.byId(s.id);
    if (s.hold) this.cancelHoldBy(s.hold.byId, 'replaced');
    const audience = this.audience(s);
    this.clearDown(s);
    for (const t of audience) this.d.send(t, 'PlayerDownedEnd', { id: s.id, reason });
    this.toPeers('PlayerDownedEnd', { id: s.id, reason });
    log('info', 'downed.end', { id: s.id, reason });
    if (!p) return;
    this.ended.set(p.id, this.d.now());
    if (respawn) this.d.respawn(p, reason);
    this.checkWipe();
  }

  private clearDown(s: Down): void {
    if (s.bleedTimer !== undefined) this.d.clearTimer(s.bleedTimer);
    if (s.wipeTimer !== undefined) this.d.clearTimer(s.wipeTimer);
    if (s.hold) { this.d.clearTimer(s.hold.timer); this.reviving.delete(s.hold.byId); }
    this.downed.delete(s.id);
  }

  private left(s: Down): number {
    return s.hold?.paused ? s.left : Math.max(0, s.left - (this.d.now() - s.since));
  }

  private runBleed(s: Down): void {
    s.since = this.d.now();
    s.bleedTimer = this.d.setTimer(() => { if (this.downed.get(s.id) === s) this.end(s, 'bleedout'); }, s.left);
  }

  private pauseBleed(s: Down): void {
    s.left = this.left(s);
    if (s.bleedTimer !== undefined) this.d.clearTimer(s.bleedTimer);
    s.bleedTimer = undefined;
  }

  private resumeBleed(s: Down): void { this.runBleed(s); }

  private downedBody(s: Down): Record<string, unknown> {
    return { id: s.id, name: s.name, bleedMs: this.left(s), bleedTotalMs: s.total, downs: s.downs, cellKey: s.cellKey, x: s.x, y: s.y, z: s.z };
  }

  /** An active hold: holdMs is the full hold (old field), holdLeftMs what is left of it on the
   *  server clock now (= holdMs on a fresh start), so a late joiner's ring is in step. */
  private holdBody(s: Down, byName: string | undefined): Record<string, unknown> {
    const h = s.hold!;
    const holdLeftMs = Math.max(0, this.rules.holdMs - (this.d.now() - h.at));
    return { id: s.id, byId: h.byId, ...(byName ? { byName } : {}), holdMs: this.rules.holdMs, holdLeftMs, bleedMs: this.left(s) };
  }

  /** The reviver's pose yaw against the vector to the body. Yaw is the engine's (netmanager.cpp
   *  appendPose): u16 over 0..2pi, 0 = +Y (north), clockwise, so forward = (sin, cos). Standing
   *  on the body counts as facing it. declaredYaw (radians, the same convention) is the yaw the
   *  ReviveStart itself carried: facing by either the pose or the press passes. */
  private facing(r: Player, s: Down, declaredYaw?: number): boolean {
    const deg = this.rules.facingDeg ?? 0;
    if (!(deg > 0) || deg >= 180 || !r.pose) return true;
    const dx = s.x - r.pose.x, dy = s.y - r.pose.y;
    const h = Math.sqrt(dx * dx + dy * dy);
    if (h < FACING_NEAR) return true;
    const cos = Math.cos((deg * Math.PI) / 180);
    const faces = (yaw: number) => (dx * Math.sin(yaw) + dy * Math.cos(yaw)) / h >= cos;
    if (faces(((r.pose.yaw & 0xffff) / 65536) * 2 * Math.PI)) return true;
    return declaredYaw !== undefined && faces(declaredYaw);
  }

  private inRange(r: Player, s: Down): boolean {
    if (!r.pose || r.cellKey === undefined) return false;
    // Exterior cells share one coordinate space; an interior only its own.
    if (r.cellKey !== s.cellKey && !(cellsVisible(r.cellKey, s.cellKey))) return false;
    const dx = r.pose.x - s.x, dy = r.pose.y - s.y, dz = r.pose.z - s.z;
    return dx * dx + dy * dy + dz * dz <= this.rules.range * this.rules.range;
  }

  /** Can actually come: up, and not someone who just respawned away from here. */
  private canHelp(h: Player): boolean {
    if (this.downed.has(h.id)) return false;
    const e = this.ended.get(h.id);
    return e === undefined || this.d.now() - e >= RESEND_GUARD_MS;
  }

  private isParty(a: number, b: number): boolean { return this.d.partyOf(a).includes(b); }

  /** Who could plausibly reach this player: a party member anywhere ('party': only them), or
   *  any human in the same or a visible cell. Downed ones count (a wipe is decided after). */
  private candidates(p: { id: number; cellKey?: string }): Player[] {
    const party = new Set(this.d.partyOf(p.id));
    return this.d.humans().filter((h) => h.id !== p.id
      && (party.has(h.id) || (this.rules.reviveBy === 'anyone' && cellsVisible(h.cellKey, p.cellKey))));
  }

  /** Party wipe: a downed player all of whose possible revivers are downed too hears it, and
   *  respawns WIPE_NOTICE_MS later unless someone who can help turns up. */
  private checkWipe(): void {
    if (this.rules.whenAlone) return;
    for (const s of [...this.downed.values()]) {
      if (this.downed.get(s.id) !== s) continue;
      const reach = this.candidates(s).some((h) => this.canHelp(h));
      if (reach && s.wipeTimer !== undefined) {
        this.d.clearTimer(s.wipeTimer);
        s.wipeTimer = undefined;
      } else if (!reach && s.wipeTimer === undefined) {
        const p = this.d.byId(s.id);
        if (p) this.d.chat(p, 'server', msg('srv.downed.wipe', { s: Math.round(WIPE_NOTICE_MS / 1000) }));
        s.wipeTimer = this.d.setTimer(() => {
          s.wipeTimer = undefined;
          if (this.downed.get(s.id) !== s) return;
          if (this.candidates(s).some((h) => this.canHelp(h))) return;
          this.end(s, 'wipe');
        }, WIPE_NOTICE_MS);
      }
    }
  }

  /** The downed player, the humans who can see their cell, and their party anywhere. */
  private audience(s: Down): Player[] {
    const out = new Map<number, Player>();
    const self = this.d.byId(s.id);
    if (self) out.set(self.id, self);
    for (const h of this.d.humans()) if (cellsVisible(h.cellKey, s.cellKey)) out.set(h.id, h);
    for (const id of this.d.partyOf(s.id)) { const m = this.d.byId(id); if (m) out.set(id, m); }
    return [...out.values()];
  }

  private toPeers(name: string, body: Record<string, unknown>): void {
    for (const peer of this.d.peers?.() ?? []) this.d.send(peer, name, body);
  }

  private tell(s: Down, name: string, body: Record<string, unknown>, also?: Player): void {
    const to = this.audience(s);
    if (also && !to.some((t) => t.id === also.id)) to.push(also);
    for (const t of to) this.d.send(t, name, body);
  }
}

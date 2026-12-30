// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1076: THE WAIT BEFORE A RESPAWN. A death that ends in a respawn lies on the ground for
// [rules] respawnDelaySeconds (default 60) before the respawn plugin sends the player back. The
// maintainer, playing live: "you respawn instantly and there is no notice". The respawn used to be
// sent the moment the death report landed (respawn.ts onPlayerDeath, alone), so the client stood
// up somewhere else within one round trip, with nothing said.
//
// THE SERVER OWNS THE CLOCK. The death's time and its end are written to the character's doc at
// once (PlayerDoc.deathWait, flushed 'now'), so:
//   - a relog, a reconnect or a page reload resumes the REMAINING wait: the stored end is the
//     end, never pushed back (no extension) and never skipped (the body comes back dead and the
//     client's death reports are answered with the time left, not with a respawn);
//   - a graceful restart or a crash keeps it the same way (the doc is the record);
//   - the client only shows it: PlayerDeathWait {leftMs, totalMs} at the start, on every join
//     that resumes it, and again on each of the client's 5 s death resends (a missed one heals).
// Every path that respawns goes through begin(): the plain death (downed off), the downed state
// machine's ends (bleed-out, give-up, wipe, a straight respawn: [rules] downed = true, OT3-294),
// so the 60 s apply after the FINAL death, never to a down that can still be revived.
// A party member's Restore Health during the wait (downed off, OT3-174) still stands the body up
// (cancel); a staff /respawn is immediate (staffNow).
//
// Finding 2600: A DEATH NO PAGE HAS TOLD. The simulator can see a character fall whose page hears nothing any
// more, or whose body only stays behind for the linger (combatlinger.ts). The wait is stored at that moment
// (noteHealth), marked `untold`. The page's own PlayerDeath, or else the next join, takes it as the death it is
// (the fallen line, the penalty, the respawn, once); standing up again takes it away. A record that is at 0
// WITHOUT a stored wait is no death to be waited out, today as before: its wait was over, or an older server wrote it.

import type { Player } from './players';
import { log } from '../log';

export const RESPAWN_DELAY_DEFAULT_SEC = 60;
export const RESPAWN_DELAY_MAX_SEC = 600;
/** A death report this soon after the wait's respawn went out, with the same death number, is
 *  the client's 5 s resend racing the resurrect: the respawn is sent again (as before), never a
 *  new death and a new wait (OT3-707's numbering tells a real new death). */
export const AGAIN_GUARD_MS = 10_000;
/** Finding 2807: a report that comes this soon after a respawn went out was on its way before the respawn could arrive (the page
 *  repeats it every 5 s, the wait is a minute: the twelfth meets the respawn). It says nothing. The next one, 5 s later, does:
 *  the body still lies there. */
export const RACED_MS = 3_000;
/** A wait that ran out while the player was away respawns this soon after they are back (their
 *  world loaded, a pose reported), never in the join's own frame. */
export const RESUME_MIN_MS = 1_500;
/** Finding 722: how long after a resumed wait's respawn this session's first death report is still
 *  the old death: a client that is loading lays its body down (tell's `resume`) seconds late. */
export const RESUMED_REPORT_MS = 30_000;

export interface DeathRecord {
  /** Epoch ms of the death the wait started for. */
  at: number;
  /** Epoch ms the respawn is due. */
  until: number;
  /** Finding 2600: the simulator saw it and nobody has told it yet: what a death does is still to come. */
  untold?: true;
}

/** The part of a PlayerDoc that noteHealth reads and writes. */
interface HealthDoc { deathWait?: DeathRecord; stats?: { dynamic?: { hp?: { c: number } } } }

export interface DeathWaitDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(t: unknown): void;
  byId(id: number): Player | undefined;
  /** The character's stored wait (PlayerDoc.deathWait), if any. */
  load(charId: string): DeathRecord | undefined;
  /** Store (or with undefined, clear) it. Must reach the database at once. */
  save(charId: string, rec: DeathRecord | undefined): void;
  send(p: Player, name: string, body: Record<string, unknown>): void;
  /** The real respawn (respawn.ts policy: where, the penalty, the OT3-788 grace on the peers). */
  respawn(p: Player, reason: string): void;
  /** The body still lies there after the respawn: send the same resurrect again (respawn.ts respawnAgain), no new penalty. */
  again(p: Player): void;
  /** The character's stored body is dead (doc hp <= 0). Undefined = unknown (treated as dead). */
  bodyDead?(p: Player): boolean | undefined;
}

interface Armed { charId: string; rec: DeathRecord; reason: string; timer: unknown }

export type DeathReport = 'new' | 'resend' | 'raced' | 'again';

export class DeathWait {
  private readonly armed = new Map<number, Armed>();
  private readonly ended = new Map<number, { at: number; seq?: number; resumed?: boolean; sent?: number }>(); // sent: when a resurrect last went out (2807)
  private readonly bypass = new Set<string>();
  /** Finding 2600: a session whose untold death is being told right now (tellUntold), with its stored end. */
  private readonly telling = new Map<number, DeathRecord>();

  constructor(private delayMs: number, private readonly d: DeathWaitDeps) {}

  get delay(): number { return this.delayMs; }
  /** /live: a new length applies to the next death; a running wait keeps its stored end. */
  setDelay(ms: number): void { this.delayMs = Math.max(0, Math.min(RESPAWN_DELAY_MAX_SEC * 1000, ms)); }

  isWaiting(id: number): boolean { return this.armed.has(id); }
  leftMs(id: number): number | undefined {
    const a = this.armed.get(id);
    return a ? this.left(a.rec) : undefined;
  }

  /** The respawn is due: wait for it. Idempotent while a wait runs. A stored wait of this
   *  character (a relog, a restart) is resumed with its own end, never restarted. */
  begin(p: Player, reason: string): 'now' | 'waiting' {
    const untold = this.telling.get(p.id); // finding 2600: its minute runs from the fall
    if (this.bypass.delete(p.charId) || (this.delayMs <= 0 && !untold)) {
      this.clear(p.id, p.charId);
      this.respawnNow(p, reason);
      return 'now';
    }
    if (this.armed.has(p.id)) return 'waiting';
    const now = this.d.now();
    let rec = untold ?? valid(this.d.load(p.charId));
    if (rec && rec.until > now + this.delayMs) rec = { at: rec.at, until: now + this.delayMs }; // a shorter delay since: never longer than today's
    if (rec && (untold || rec.untold)) this.d.save(p.charId, rec = { at: rec.at, until: rec.until }); // told now
    if (!rec) {
      rec = { at: now, until: now + this.delayMs };
      this.d.save(p.charId, rec);
    }
    if (untold) this.arm(p, rec, 'resume', RESUME_MIN_MS); else this.arm(p, rec, reason, 0);
    log('info', 'deathwait.start', { id: p.id, name: p.name, reason, leftMs: rec.until - now });
    return 'waiting';
  }

  /** A PlayerDeath arrived (server.ts, before any death consequence). 'resend' = a death we are
   *  already waiting out (told the time left again); 'raced' = it was on its way before the respawn
   *  could arrive (nothing is said); 'again' = the respawn did not stand the body up (sent again);
   *  'new' = a death: everything a death does runs. */
  onDeathReport(p: Player): DeathReport {
    if (this.armed.has(p.id)) { this.tell(p); return 'resend'; }
    const rec = valid(this.d.load(p.charId));
    // Finding 2600: the simulator saw this body fall from life, and this is the first word of it.
    if (rec?.untold) { this.d.save(p.charId, undefined); return 'new'; }
    const e = this.ended.get(p.id);
    // Both numbered and the same (OT3-707): an unnumbered report stays what it always was, a death.
    if (e && this.d.now() - e.at < AGAIN_GUARD_MS && p.deathSeq !== undefined && p.deathSeq === e.seq) {
      const now = this.d.now();
      if (e.sent !== undefined && now - e.sent < RACED_MS) return 'raced'; // finding 2807
      e.sent = now;
      this.d.again(p);
      return 'again';
    }
    // A stored wait with no timer: the join below did not arm it (no record then, or a body the
    // doc held alive) and the body is dead after all. Resume it; it is not a new death.
    if (rec) { this.arm(p, rec, 'resume', RESUME_MIN_MS); this.logResume(p, rec); return 'resend'; }
    return 'new';
  }

  /** Finding 722: is this numbered report the body a resumed wait asked the client to lay down, come
   *  in after that wait's respawn? A wait that ran out while away respawns 1.5 s after the join; a
   *  loading client reports the lay-down later than that, with a number this session never heard. It
   *  read as a new death (a second full wait over a body already stood up) or as one the record
   *  contradicts (an anomaly). Taken once: the next number is a new death.
   *  Finding 2600: also when the page had told the death once more during the wait (its outbox) and gives the
   *  body it lays down the next number. Never when the simulator has seen the body fall anew since. */
  adoptResumed(p: Player): boolean {
    const e = this.ended.get(p.id);
    if (e?.resumed !== true || p.deathSeq === undefined || e.seq === p.deathSeq || this.d.now() - e.at >= RESUMED_REPORT_MS) return false;
    if (this.armed.has(p.id) || this.d.load(p.charId) !== undefined) return false;
    this.ended.set(p.id, { at: this.d.now(), seq: p.deathSeq });
    log('info', 'deathwait.resumed_report_late', { id: p.id, name: p.name, n: p.deathSeq, lateMs: this.d.now() - e.at });
    return true;
  }

  /** In the world (every join: resume, fresh login, a reload). A stored wait goes on from where
   *  the clock says it is; a body the doc holds alive has nothing to wait for. */
  onJoin(p: Player): void {
    if (p.system === true) return;
    const rec = valid(this.d.load(p.charId));
    if (!rec) { if (this.d.load(p.charId) !== undefined) this.d.save(p.charId, undefined); return; }
    if (this.d.bodyDead?.(p) === false) {
      this.d.save(p.charId, undefined);
      log('info', 'deathwait.alive_on_join', { id: p.id, name: p.name });
      return;
    }
    if (this.armed.has(p.id) || rec.untold) return; // untold: tellUntold, a moment later in the same join
    this.arm(p, rec, 'resume', RESUME_MIN_MS);
    this.logResume(p, rec);
  }

  /** Finding 2600: what a death told to nobody does at the join: `die` is all a PlayerDeath would do (server.ts
   *  onPlayerDeath), and the wait it begins runs from the fall. After downed.ts has had its say (`down`: it goes
   *  on with a body of its own). True = the death was told now. */
  tellUntold(p: Player, down: boolean, die: () => void): boolean {
    const rec = p.system === true ? undefined : valid(this.d.load(p.charId));
    if (!rec?.untold || this.armed.has(p.id)) return false;
    if (down) { this.d.save(p.charId, undefined); return false; }
    this.telling.set(p.id, { at: rec.at, until: rec.until });
    log('info', 'deathwait.untold', { id: p.id, name: p.name, agoMs: this.d.now() - rec.at });
    try { die(); } finally { this.telling.delete(p.id); }
    return true;
  }

  /** Finding 2600: the simulator's word on a character's health, BEFORE it is written into the record: a fall
   *  from life to 0 stores the wait there and then; health above 0 takes back one that nobody has told. A
   *  record at 0 already (the page said it first, a body built dead, an old record) is never a new fall. */
  noteHealth(doc: HealthDoc, hp: number): void {
    if (hp > 0) { if (doc.deathWait?.untold) delete doc.deathWait; return; }
    if (doc.deathWait !== undefined || !((doc.stats?.dynamic?.hp?.c ?? 0) > 0)) return;
    const at = this.d.now();
    doc.deathWait = { at, until: at + this.delayMs, untold: true };
  }

  /** The connection dropped: the timer goes, the stored end stays (the next join resumes it). */
  onDisconnect(id: number): void {
    const a = this.armed.get(id);
    if (a) this.d.clearTimer(a.timer);
    this.armed.delete(id);
    this.ended.delete(id);
  }

  /** Stood up another way (a party heal): no respawn. True = a wait was running. */
  cancel(p: Player): boolean {
    const had = this.armed.has(p.id);
    this.clear(p.id, p.charId);
    // Finding 2808: the page's report of this death can be on its way: with nothing to match it, it was a new death and a new minute.
    if (had && p.deathSeq !== undefined) this.ended.set(p.id, { at: this.d.now(), sent: this.d.now(), seq: p.deathSeq });
    if (had) log('info', 'deathwait.cancel', { id: p.id, name: p.name });
    return had;
  }

  /** Staff /respawn: now, not in a minute. Clears a running or stored wait and makes this
   *  character's next begin() immediate (the down machine's staff path calls it). */
  staffNow(charId: string, p?: Player): void {
    if (p) this.clear(p.id, charId); else this.d.save(charId, undefined);
    this.bypass.add(charId);
  }
  /** The staff call that set the bypass is over (it may not have reached begin()). */
  staffDone(charId: string): void { this.bypass.delete(charId); }

  // ---------------------------------------------------------------- internals

  /** Never longer than the wait itself: the end is stored as an hour, and the clock may have been set back (finding 2117). */
  private left(rec: DeathRecord): number { return Math.max(0, Math.min(rec.until - this.d.now(), rec.until - rec.at)); }

  private arm(p: Player, rec: DeathRecord, reason: string, minMs: number): void {
    const ms = Math.max(minMs, this.left(rec));
    const entry: Armed = { charId: p.charId, rec, reason, timer: undefined };
    entry.timer = this.d.setTimer(() => this.fire(p.id, entry), ms);
    this.armed.set(p.id, entry);
    this.tell(p, reason === 'resume');
  }

  private fire(id: number, entry: Armed): void {
    if (this.armed.get(id) !== entry) return;
    const p = this.d.byId(id);
    if (!p || p.charId !== entry.charId) { this.armed.delete(id); return; }
    // A timer may fire a hair early: never respawn before the stored end. A whole second is no hair: the clock was set back.
    const rest = entry.rec.until - this.d.now();
    if (rest > 0 && rest < 1_000) { entry.timer = this.d.setTimer(() => this.fire(id, entry), rest); return; }
    this.armed.delete(id);
    this.d.save(entry.charId, undefined);
    log('info', 'deathwait.end', { id, name: p.name, reason: entry.reason, waitedMs: this.d.now() - entry.rec.at });
    this.respawnNow(p, entry.reason);
  }

  private respawnNow(p: Player, reason: string): void {
    this.ended.set(p.id, { at: this.d.now(), sent: this.d.now(), ...(p.deathSeq !== undefined ? { seq: p.deathSeq } : {}), ...(reason === 'resume' ? { resumed: true } : {}) });
    this.d.respawn(p, reason);
  }

  private clear(id: number, charId: string): void {
    const a = this.armed.get(id);
    if (a) this.d.clearTimer(a.timer);
    this.armed.delete(id);
    this.d.save(charId, undefined);
  }

  /** `resume`: the first word of a wait this session took over from the record (a relog, a
   *  reload, a reconnect). The client lays its body down for it: the join restores a stored corpse
   *  standing at a sliver of health (identity.lua NEVER RESTORE A CORPSE), so the resumed minute
   *  showed "You have died." over a body on its feet (s1300's relog frame on fb7ea79e). Only the
   *  arm's own word carries it, never a resend's answer: a heal standing the body up meanwhile is
   *  never undone by a late message. */
  private tell(p: Player, resume = false): void {
    const a = this.armed.get(p.id);
    if (!a) return;
    this.d.send(p, 'PlayerDeathWait', {
      leftMs: this.left(a.rec),
      totalMs: Math.max(0, a.rec.until - a.rec.at),
      ...(resume ? { resume: true } : {}),
    });
  }

  private logResume(p: Player, rec: DeathRecord): void {
    log('info', 'deathwait.resume', { id: p.id, name: p.name, leftMs: this.left(rec) });
  }
}

function valid(r: DeathRecord | undefined): DeathRecord | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const { at, until } = r;
  if (typeof at !== 'number' || typeof until !== 'number' || !Number.isFinite(at) || !Number.isFinite(until) || until < at) return undefined;
  return { at, until, ...(r.untold === true ? { untold: true as const } : {}) };
}

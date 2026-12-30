// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1906: the original stops the world while it loads; this one goes on, and somebody can be struck behind a
// loading screen. With [rules] arrivalShield = true a character is protected (protection.ts, the shield of a revive and of a
// story movie, server and peer) from the login, or from the door, until their player can see. Off by default: DECISIONS-V2
// OT3-535 decision 4 says that no NPC spares a player who is not looking; this would be the one exception, the maintainer's call.
//
// It ends with the page's word that the picture is there (UiBusy{busy:false, kind:'loading'}), with the first thing the player
// does (a step, a key, a blow, a word), and after a minute (a door: 20 s). So a page that never says it gains nothing: whoever
// is protected does nothing at all. And it does not begin
//   - in a fight, or for ten minutes after one that was left by going offline (a reload in a lost fight);
//   - twice in two minutes at a login, twice in half a minute at doors (from door to door);
//   - at a door for a minute after one that led nowhere (a page that only says it loads);
//   - for the dead and the downed, on top of another protection, or while the character is made (nobody harms those).

import type { Player } from './players';
import type { Protection } from './protection';
import { log } from '../log';

export const LOGIN_MAX_MS = 60_000;
export const DOOR_MAX_MS = 20_000;
/** The peers are told for this long at a time and again every RENEW_MS: a login's body on the peer comes seconds later. */
export const HOLD_MS = 6_000;
const RENEW_MS = 2_000;
export const REST_MS = 30_000;
const LOGIN_REST_MS = 120_000, FOUGHT_MS = 600_000, NOWHERE_MS = 60_000;
/** The last steps into a door; a jump longer than FEET is a place given, not walked to. */
const STEPS_MS = 500, FEET = 1_000;

type Timer = unknown;
export interface ArrivalShieldDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): Timer;
  clearTimer(t: Timer): void;
  protection: Protection;
  /** Struck or was struck a moment ago. */
  fighting(p: Player): boolean;
  down(id: number): boolean;
  toPeers(body: { id: number; ms: number }): void;
  /** Somebody became untouchable: push the peers' PvpPairs table. */
  changed(): void;
}
type Kind = 'login' | 'door';
interface Shield { kind: Kind; from: number; arrived: boolean; placed: boolean; renew?: Timer; end: Timer }

export class ArrivalShield {
  private readonly on = new Map<number, Shield>();
  private readonly notBefore = new Map<string, number>(); // charId + kind -> the next one
  constructor(private readonly d: ArrivalShieldDeps) {}

  login(p: Player): void { this.begin(p, 'login', LOGIN_MAX_MS); }
  /** The page is about to load what is behind a door. */
  door(p: Player): void { this.begin(p, 'door', DOOR_MAX_MS); }
  arrived(p: Player): void { const s = this.on.get(p.id); if (s) { s.arrived = true; s.placed = true; } }
  picture(p: Player): void { this.finish(p, 'picture'); }
  acted(p: Player): void { this.finish(p, 'acted'); }

  moved(p: Player, dist: number): void {
    const s = this.on.get(p.id);
    if (!s || dist > FEET) return;
    if (s.placed) { s.placed = false; return; } // the first word from the new room
    if (s.kind === 'door' && !s.arrived && this.d.now() - s.from < STEPS_MS) return;
    this.finish(p, 'acted');
  }

  /** The page is gone. `fighting`: in the middle of a fight. */
  left(p: Player, fighting: boolean): void {
    if (fighting || this.d.fighting(p)) this.rest(p, 'login', FOUGHT_MS);
    this.finish(p, 'left');
  }

  private rest(p: Player, kind: Kind, ms: number): void {
    const now = this.d.now(), key = p.charId + ' ' + kind;
    if (this.notBefore.size > 1_000) for (const [k, t] of this.notBefore) if (t <= now) this.notBefore.delete(k);
    this.notBefore.set(key, Math.max(this.notBefore.get(key) ?? 0, now + ms));
  }

  private begin(p: Player, kind: Kind, max: number): void {
    if (p.system === true || !p.inWorld || this.on.has(p.id)) return;
    const now = this.d.now();
    const why = p.inChargen === true ? 'opening' : this.d.down(p.id) ? 'down' : this.d.fighting(p) ? 'fighting'
      : this.d.protection.is(p.id) ? 'protected' : now < (this.notBefore.get(p.charId + ' ' + kind) ?? 0) ? 'again' : '';
    if (why) { log('info', 'arrival.unprotected', { id: p.id, kind, why }); return; }
    if (kind === 'login') this.rest(p, kind, LOGIN_REST_MS);
    this.d.protection.protect(p.id, max);
    const s: Shield = { kind, from: now, arrived: false, placed: false, end: this.d.setTimer(() => this.finish(p, 'too_long'), max) };
    this.on.set(p.id, s);
    this.tellPeers(p, s);
    this.d.changed();
  }

  private tellPeers(p: Player, s: Shield): void {
    if (!this.d.protection.is(p.id)) { this.finish(p, 'lifted'); return; } // staff
    this.d.toPeers({ id: p.id, ms: HOLD_MS });
    s.renew = this.d.setTimer(() => this.tellPeers(p, s), RENEW_MS);
  }

  private finish(p: Player, why: 'picture' | 'acted' | 'left' | 'too_long' | 'lifted'): void {
    const s = this.on.get(p.id);
    if (!s) return;
    this.on.delete(p.id);
    this.d.clearTimer(s.end);
    if (s.renew !== undefined) this.d.clearTimer(s.renew);
    if (s.kind === 'door') this.rest(p, 'door', s.arrived ? REST_MS : NOWHERE_MS);
    this.d.protection.lift(p.id, true);
    this.d.toPeers({ id: p.id, ms: 0 });
    log('info', 'arrival.over', { id: p.id, kind: s.kind, why, ms: this.d.now() - s.from });
  }
}

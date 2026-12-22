// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-647: "I'M STUCK". A player wedged in geometry, fallen under the world or trapped behind a
// door that will not open had no way out: the console is off in the shared world, there are no
// saves, and /unstick, /send and /respawn are staff tools. This is the player's own exit.
//
// THE CLIENT ASKS (StuckRequest {}: the page's /stuck and its Stuck? button), THE SERVER DECIDES:
//   1. refused at once: off, in character creation, downed, in a duel, in combat (hit, or
//      attacked or cast, within [presence] recentCombatSec -- any health drop counts, the server
//      cannot tell a blow from drowning), in a conversation (an arrest is one), inside the
//      cooldown (the answer says how long is left), or with nowhere known to go;
//   2. a CHANNEL of [rules] stuckChannelSec: the player holds still. It ends without a move on a
//      walk of more than MOVE_UNITS (horizontal: a body falling under the world is not walking),
//      a cell change, or any of the refusals above turning true;
//   3. the move, by the staff /send path: Player.serverMove (the position check takes the
//      landing: connection.ts serverMoveExplains) and AdminTeleport. Nothing else changes: pack,
//      journal and party are untouched.
//
// WHERE TO. Only to places this character has already stood, nearest first; never forward:
//   a. where they entered the cell they are in, when that was a landing the content placed (a
//      door, travel, a spell, a respawn: Player.arrival). A walk across an exterior border is
//      not one;
//   b. the outdoor side of the last door they used (Player.lastDoor; doc.lastDoor after a relog);
//   c. respawn's own order (plugins/builtin/respawn.ts): the last temple town, the operator's
//      respawn point, the nearest visited shrine.
// A candidate within NEAR_UNITS of where they stand is no way out (stuck AT the door: a blocked
// doorway, a door that refuses them) and the next one is taken; one under an interior's water
// moves to that cell's dry landing or is skipped (OT3-534); a chargen cell is never a destination.
//
// THE COOLDOWN is per character ([rules] stuckCooldownMin) so this is not travel. A hop inside
// the same cell (a) is not travel either and costs HOP_COOLDOWN_MS: a player still trapped at
// that door asks again and gets (b).
// ponytail: the cooldown is in memory (keyed by character, so a relog does not clear it; a
// restart does). Put it in the doc if a restart is ever used to dodge it.
//
// FOR STAFF: every move is one admin_audit row (cmd 'stuck', the actor is the player) and a
// stuck.moved log line with from/to; every outcome is counted (omwmp_stuck_total{result}).

import { msg, type Msg, type MsgCode } from '../l10n';
import type { Player } from './players';
import type { LValue } from '../proto/lser';
import type { AuditRow } from './admin-audit';
import { isChargenCell, parseExterior, cellsVisible } from './movement';
import { log } from '../log';

export type Point = { cellKey: string; x: number; y: number; z: number };

/** Horizontal drift the channel tolerates: a wedged body jitters, a walking one does not stay. */
export const MOVE_UNITS = 96;
/** A destination this close (same cell) to where they stand would free nobody. */
export const NEAR_UNITS = 256;
export const HOP_COOLDOWN_MS = 60_000;

export interface StuckRules {
  enabled: boolean;
  channelMs: number;
  cooldownMs: number;
}

export type StuckRefusal = 'disabled' | 'not_in_world' | 'chargen' | 'downed' | 'duel'
  | 'in_combat' | 'talking' | 'cooldown' | 'channelling' | 'no_destination';
export type StuckCancel = Exclude<StuckRefusal, 'disabled' | 'cooldown' | 'channelling' | 'no_destination'> | 'moved';

export interface StuckDeps {
  now(): number;
  byId(id: number): Player | undefined;
  inCombat(p: Player): boolean;
  downed(p: Player): boolean;
  inDuel(p: Player): boolean;
  talking(p: Player): boolean;
  /** The outdoor side of the last door this character used, from an earlier session (doc.lastDoor). */
  savedDoor?(p: Player): Point | undefined;
  /** Respawn's places for this character, in respawn's order (may be empty). */
  fallbacks(p: Player): { via: string; at: Point }[];
  /** Finding 692: the arrival spot of the place this character was sent into once (questplace.ts), or
   *  undefined. Inside it nothing may take them out: they could not come back. */
  questPlace?(p: Player): Point | undefined;
  /** OT3-534: `at` when dry, the cell's nearest dry landing, or undefined. Absent = all dry. */
  dry?(at: Point): Point | undefined;
  tell(p: Player, m: Msg): void; // OT3-721: a coded server line
  /** The staff /send mechanics: Player.serverMove + AdminTeleport. */
  move(p: Player, at: Point): void;
  audit?(row: AuditRow): void;
  count?(result: string): void;
}

interface Channel { cellKey: string; x: number; y: number; until: number; via: string; to: Point }

const span = (ms: number): Msg => {
  const s = Math.max(1, Math.ceil(ms / 1000));
  return s >= 120 ? msg('srv.time.min', { n: Math.ceil(s / 60) }) : msg('srv.time.s', { n: s });
};
const where = (p: Player): Point | undefined =>
  p.cellKey !== undefined && p.pose ? { cellKey: p.cellKey, x: p.pose.x, y: p.pose.y, z: p.pose.z } : undefined;
const round = (at: Point): Point => ({ cellKey: at.cellKey, x: Math.round(at.x), y: Math.round(at.y), z: Math.round(at.z) });

// OT3-721: message codes (src/l10n/en.json).
const REFUSAL_TEXT: Record<Exclude<StuckRefusal, 'cooldown' | 'channelling'>, MsgCode> = {
  disabled: 'srv.stuck.refuse.disabled',
  not_in_world: 'srv.stuck.refuse.not_in_world',
  chargen: 'srv.stuck.refuse.chargen',
  downed: 'srv.stuck.refuse.downed',
  duel: 'srv.stuck.refuse.duel',
  in_combat: 'srv.stuck.refuse.in_combat',
  talking: 'srv.stuck.refuse.talking',
  no_destination: 'srv.stuck.refuse.no_destination',
};
const CANCEL_TEXT: Record<StuckCancel, MsgCode> = {
  moved: 'srv.stuck.cancel.moved',
  in_combat: 'srv.stuck.cancel.in_combat',
  downed: 'srv.stuck.cancel.downed',
  duel: 'srv.stuck.cancel.duel',
  talking: 'srv.stuck.cancel.talking',
  chargen: 'srv.stuck.cancel.plain',
  not_in_world: 'srv.stuck.cancel.plain',
};

/** OT3-647: one accepted cell change of a human (connection.ts handleCellChange, before the new
 *  pose is stored: `prev` is where they stood in `oldCell`). Keeps Player.arrival and
 *  Player.lastDoor; returns the new lastDoor when it changed (the caller saves it in the doc). */
export function noteArrival(p: Player, oldCell: string | undefined, cellKey: string,
  prev: { x: number; y: number; z: number } | undefined, x: number, y: number, z: number): Point | undefined {
  if (oldCell === cellKey) return undefined;
  // The first cell change of a session is the SAVED position, which may be the very spot they
  // are stuck in: not a landing.
  if (oldCell === undefined) { p.arrival = undefined; return undefined; }
  const wasOut = parseExterior(oldCell) !== null, isOut = parseExterior(cellKey) !== null;
  // A walk across an exterior border is not a landing; a jump between exteriors that cannot see
  // each other is (travel, a spell, a respawn, a staff move).
  const landed = !(wasOut && isOut && cellsVisible(oldCell, cellKey));
  p.arrival = landed ? { cellKey, x, y, z } : undefined;
  if (!landed) return undefined;
  if (isOut) return (p.lastDoor = { cellKey, x, y, z });
  if (wasOut && prev) return (p.lastDoor = { cellKey: oldCell, x: prev.x, y: prev.y, z: prev.z });
  return undefined;
}

export class Stuck {
  private readonly channels = new Map<number, Channel>();
  private readonly readyAt = new Map<string, number>(); // charId -> when /stuck works again

  constructor(private readonly rules: StuckRules, private readonly d: StuckDeps) {}

  /** Event-tier entry: `StuckRequest {}` from the owner. */
  handleEvent(p: Player, name: string, _value: LValue | undefined): boolean {
    if (name !== 'StuckRequest') return false;
    this.request(p);
    return true;
  }

  channelling(id: number): boolean { return this.channels.has(id); }

  /** Why this player may not be moved right now, in the order they are told. */
  private blocked(p: Player): Exclude<StuckRefusal, 'disabled' | 'cooldown' | 'channelling' | 'no_destination'> | undefined {
    if (!p.inWorld || !where(p)) return 'not_in_world';
    if (p.inChargen === true) return 'chargen';
    if (this.d.downed(p)) return 'downed';
    if (this.d.inDuel(p)) return 'duel';
    if (this.d.inCombat(p)) return 'in_combat';
    if (this.d.talking(p)) return 'talking';
    return undefined;
  }

  /** The first place that would free them (see WHERE TO above), or undefined. */
  destination(p: Player): { via: string; to: Point } | undefined {
    const here = where(p);
    if (!here) return undefined;
    const door = p.lastDoor ?? this.d.savedDoor?.(p);
    const held = this.d.questPlace?.(p);
    const candidates = [
      ...(p.arrival && p.arrival.cellKey === here.cellKey ? [{ via: 'arrival', at: p.arrival }] : []),
      ...(held ? [{ via: 'quest_place', at: held }] : [
        ...(door ? [{ via: 'last_door', at: door }] : []),
        ...this.d.fallbacks(p),
      ]),
    ];
    for (const c of candidates) {
      if (isChargenCell(c.at.cellKey)) continue;
      const at = this.d.dry ? this.d.dry(c.at) : c.at;
      if (!at) continue;
      if (at.cellKey === here.cellKey && Math.hypot(at.x - here.x, at.y - here.y, at.z - here.z) <= NEAR_UNITS) continue;
      return { via: c.via, to: { cellKey: at.cellKey, x: at.x, y: at.y, z: at.z } };
    }
    return undefined;
  }

  request(p: Player): StuckRefusal | 'ok' {
    const now = this.d.now();
    const refuse = (why: StuckRefusal, text: Msg): StuckRefusal => {
      this.d.tell(p, text);
      this.d.count?.(`refused_${why}`);
      log('info', 'stuck.refused', { player: p.name, account: p.accountKey, why, cellKey: p.cellKey });
      return why;
    };
    if (p.system === true) return 'not_in_world';
    if (!this.rules.enabled) return refuse('disabled', msg(REFUSAL_TEXT.disabled));
    const running = this.channels.get(p.id);
    if (running) return refuse('channelling', msg('srv.stuck.channelling', { left: span(running.until - now) }));
    const why = this.blocked(p);
    if (why) return refuse(why, msg(REFUSAL_TEXT[why]));
    const ready = this.readyAt.get(p.charId);
    if (ready !== undefined && now < ready) return refuse('cooldown', msg('srv.stuck.cooldown', { in: span(ready - now) }));
    const dest = this.destination(p);
    if (!dest) return refuse('no_destination', msg(REFUSAL_TEXT.no_destination));
    const here = where(p)!;
    this.channels.set(p.id, { cellKey: here.cellKey, x: here.x, y: here.y, until: now + this.rules.channelMs, via: dest.via, to: dest.to });
    this.d.count?.('started');
    this.d.tell(p, msg('srv.stuck.start', { for: span(this.rules.channelMs) }));
    if (this.rules.channelMs <= 0) this.sweep();
    return 'ok';
  }

  /** Once a second (server.ts): cancels a channel that broke its terms, completes one that is due. */
  sweep(): void {
    const now = this.d.now();
    for (const [id, c] of this.channels) {
      const p = this.d.byId(id);
      if (!p || !p.inWorld) { this.channels.delete(id); continue; }
      const here = where(p);
      const why: StuckCancel | undefined = this.blocked(p)
        ?? (here!.cellKey !== c.cellKey || Math.hypot(here!.x - c.x, here!.y - c.y) > MOVE_UNITS ? 'moved' : undefined);
      if (why) {
        this.channels.delete(id);
        this.d.count?.(`cancelled_${why}`);
        this.d.tell(p, msg(CANCEL_TEXT[why]));
        log('info', 'stuck.cancelled', { player: p.name, account: p.accountKey, why });
        continue;
      }
      if (now < c.until) continue;
      this.channels.delete(id);
      this.complete(p, here!, c, now);
    }
    for (const [charId, at] of this.readyAt) if (now >= at) this.readyAt.delete(charId);
  }

  private complete(p: Player, from: Point, c: Channel, now: number): void {
    const hop = c.to.cellKey === from.cellKey;
    const cooldownMs = hop ? Math.min(HOP_COOLDOWN_MS, this.rules.cooldownMs) : this.rules.cooldownMs;
    if (cooldownMs > 0) this.readyAt.set(p.charId, now + cooldownMs);
    this.d.move(p, c.to);
    const text = hop
      ? msg('srv.stuck.moved_hop', { in: span(cooldownMs) })
      : msg('srv.stuck.moved', { in: span(cooldownMs) });
    this.d.tell(p, text);
    this.d.count?.('moved');
    const fields = { via: c.via, from: round(from), to: round(c.to), cooldownMs };
    log('info', 'stuck.moved', { player: p.name, account: p.accountKey, charId: p.charId, ...fields });
    try {
      this.d.audit?.({ ts: now, actor: p.accountKey, actorName: p.name, cmd: 'stuck', target: p.charId, args: '',
        reason: `player /stuck (${c.via})`, outcome: 'ok', result: `${from.cellKey} -> ${c.to.cellKey}`,
        targetKey: p.charId, targetName: p.name, why: '', fields });
    } catch (err) {
      log('error', 'stuck.audit_failed', { player: p.name, error: String(err) });
    }
  }

  /** The session ended: its channel with it. The cooldown is the character's and stays. */
  forget(p: Player): void { this.channels.delete(p.id); }
}

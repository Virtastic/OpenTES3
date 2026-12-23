// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-307: WHAT A WORLD SCRIPT SHOWED OR PLAYED ON THE SIM PEER. With [sharing] scriptClasses on,
// world-class mwscripts run on the headless peer only; its engine notes the effects nobody there
// perceives (mwmp/puppets.hpp ScriptNote pose / sound* / messagebox) and scripts/mp/scriptfx.lua
// sends them here:
//
//   ObjectPose    {ref|net, cellKey, x, y, z, rotX, rotY, rotZ}   the pose a script left an object
//                 at, once it stood still (bardoor's counter gate open or shut). Relayed to the
//                 cell's viewers, and remembered (in memory, per holder epoch) so somebody who
//                 walks in later sees the gate as it stands on the peer.
//   ScriptSound   {mode: once | loop | stop, ref|net, cellKey, sound, volume, pitch}   relayed to
//                 the cell's viewers; a loop is remembered like a pose until its stop.
//                 {mode: 2d, sound, volume, pitch, by}   to the causing player only.
//   ScriptMessage {text, by, cellKey?}   to the causing player only ("This door is blocked.").
//
// Only the system peer that HOLDS the cell sends these; nothing here is persisted: a pose or a
// loop belongs to the peer's run (its script locals reset with it), so a remembered one is
// dropped when the cell's holder epoch moves on. Bounded per cell and rate-limited per cell.

import { msSince } from './clock';
import { finite, str, type LTable, type JsLike } from '../proto/lser';
import { parseObjRef, objRefToJs, type ObjRef } from '../proto/ref';
import { MAX_ABS_COORD } from './movement';
import { causerOf } from './causer';
import { metrics } from '../metrics';
import { log } from '../log';
import type { Player, Roster } from './players';

export const SCRIPT_FX_EVENTS = new Set(['ObjectPose', 'ScriptSound', 'ScriptMessage']);
const SOUND_MODES = new Set(['once', 'loop', 'stop', '2d']);
const MAX_SOUND_ID = 64;
const MAX_TEXT = 512;
const MAX_CELL_KEY = 128;
const MAX_ANGLE = 100; // radians; a pose only ever holds a few turns

export interface ScriptFxDeps {
  holderOf(cellKey: string): number | undefined;
  epochOf(cellKey: string): number | undefined;
  roster: Pick<Roster, 'get'>;
  /** Relay to the cell's viewers except `exceptId`, honouring phase presence (worldstate relayActor). */
  relay(cellKey: string, exceptId: number, name: string, body: Record<string, JsLike>, refKey: string): void;
  /** Is the ref in `p`'s phase of the cell (worldstate refPresentFor)? */
  present(p: Player, cellKey: string, refKey: string): boolean;
  now?(): number;
}

/** `by`: the sim peer that said it. A pose lasts as long as that peer's run: its script remembers the move too, also
 *  while the room stands empty and its next visit gets a new epoch (finding 817). A loop lasts for the epoch. */
type Kept = { body: Record<string, JsLike>; epoch: number | undefined; by?: Player };

export class ScriptFx {
  static MAX_KEPT_PER_CELL = 64;
  static MAX_CELLS = 4096;
  /** Per cell: at most RATE events a second, bursting to BURST. */
  static RATE = 20;
  static BURST = 40;

  /** cellKey -> refKey -> the latest pose. */
  readonly poses = new Map<string, Map<string, Kept>>();
  /** cellKey -> `${refKey}|${sound}` -> a playing loop. */
  readonly loops = new Map<string, Map<string, Kept>>();
  private readonly buckets = new Map<string, { tokens: number; at: number }>();

  constructor(private readonly deps: ScriptFxDeps) {}

  private now(): number { return this.deps.now?.() ?? Date.now(); }

  private count(event: string, result: string): string {
    metrics.scriptFx.inc({ event, result });
    return result;
  }

  private allow(cellKey: string): boolean {
    const now = this.now();
    let b = this.buckets.get(cellKey);
    if (!b) {
      if (this.buckets.size >= ScriptFx.MAX_CELLS) this.buckets.clear();
      b = { tokens: ScriptFx.BURST, at: now };
      this.buckets.set(cellKey, b);
    }
    b.tokens = Math.min(ScriptFx.BURST, b.tokens + (msSince(b.at, now) / 1000) * ScriptFx.RATE);
    b.at = now;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  private keep(store: Map<string, Map<string, Kept>>, cellKey: string, key: string, body: Record<string, JsLike>, by?: Player): void {
    let m = store.get(cellKey);
    if (!m) {
      if (store.size >= ScriptFx.MAX_CELLS) store.clear();
      m = new Map();
      store.set(cellKey, m);
    }
    if (!m.has(key) && m.size >= ScriptFx.MAX_KEPT_PER_CELL) {
      const oldest = m.keys().next().value;
      if (oldest !== undefined) m.delete(oldest);
    }
    m.delete(key); // re-insert: the newest last
    m.set(key, { body, epoch: this.deps.epochOf(cellKey), ...(by ? { by } : {}) });
  }

  /** Does the world still stand as `kept` says? */
  private stands(kept: Kept, cellKey: string): boolean {
    if (!kept.by) return kept.epoch === this.deps.epochOf(cellKey);
    const holder = this.deps.holderOf(cellKey); // none yet: the visitor is through the door before the peer
    return this.deps.roster.get(kept.by.id) === kept.by && (holder === undefined || holder === kept.by.id);
  }

  /** One of SCRIPT_FX_EVENTS from `player`. Returns what became of it (also counted). */
  handle(player: Player, name: string, body: LTable): string {
    if (player.system !== true) return this.count(name, 'not_peer');
    if (name === 'ScriptMessage') return this.message(player, body);
    if (name === 'ScriptSound' && body.get('mode') === '2d') return this.sound2d(player, body);
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (!ref || !cellKey) return this.count(name, 'invalid');
    if (this.deps.holderOf(cellKey) !== player.id) return this.count(name, 'not_holder');
    if (name === 'ObjectPose') return this.pose(player, ref, cellKey, body);
    if (name === 'ScriptSound') return this.sound(player, ref, cellKey, body);
    return this.count(name, 'invalid');
  }

  private pose(player: Player, ref: ObjRef, cellKey: string, body: LTable): string {
    const c = (k: string) => { const v = finite(body.get(k)); return v !== undefined && Math.abs(v) <= MAX_ABS_COORD ? v : undefined; };
    const a = (k: string) => { const v = body.get(k) === undefined ? 0 : finite(body.get(k)); return v !== undefined && Math.abs(v) <= MAX_ANGLE ? v : undefined; };
    const x = c('x'), y = c('y'), z = c('z'), rotX = a('rotX'), rotY = a('rotY'), rotZ = a('rotZ');
    if (x === undefined || y === undefined || z === undefined || rotX === undefined || rotY === undefined || rotZ === undefined) {
      return this.count('ObjectPose', 'invalid');
    }
    const kept = this.poses.get(cellKey)?.get(ref.key); // finding 817: the peer says it again at each grant of the cell
    if (kept && body.get('t') === undefined && this.stands(kept, cellKey) && Object.entries({ x, y, z, rotX, rotY, rotZ }).every(([k, v]) => kept.body[k] === v)) return this.count('ObjectPose', 'duplicate');
    if (!this.allow(cellKey)) return this.count('ObjectPose', 'rate');
    const out = { ...objRefToJs(ref), cellKey, x, y, z, rotX, rotY, rotZ };
    this.keep(this.poses, cellKey, ref.key, out, player);
    // Finding 731: how long the script took over it (s). Those who see it turn it in that time; the kept one has none.
    const took = finite(body.get('t'));
    this.deps.relay(cellKey, player.id, 'ObjectPose', took !== undefined && took > 0 ? { ...out, t: Math.min(3, took) } : out, ref.key);
    log('debug', 'world.script_pose', { cellKey, key: ref.key, script: str(body.get('script'), 64) ?? null });
    return this.count('ObjectPose', 'relayed');
  }

  private soundArgs(body: LTable): { sound: string; volume: number; pitch: number } | undefined {
    const sound = str(body.get('sound'), MAX_SOUND_ID);
    if (!sound) return undefined;
    const clamp = (v: number | undefined, lo: number, hi: number, d: number) => (v === undefined ? d : Math.min(hi, Math.max(lo, v)));
    return { sound, volume: clamp(finite(body.get('volume')), 0, 4, 1), pitch: clamp(finite(body.get('pitch')), 0.1, 4, 1) };
  }

  private sound(player: Player, ref: ObjRef, cellKey: string, body: LTable): string {
    const mode = str(body.get('mode'), 8);
    const args = this.soundArgs(body);
    if (!mode || !SOUND_MODES.has(mode) || !args) return this.count('ScriptSound', 'invalid');
    const key = `${ref.key}|${args.sound.toLowerCase()}`;
    const loops = this.loops.get(cellKey);
    if (mode === 'loop') {
      const kept = loops?.get(key);
      // A loop the peer restarts (a headless GetSoundPlaying) is already playing for everyone.
      if (kept && kept.epoch === this.deps.epochOf(cellKey)) return this.count('ScriptSound', 'duplicate');
    }
    if (!this.allow(cellKey)) return this.count('ScriptSound', 'rate');
    const out = { ...objRefToJs(ref), cellKey, mode, ...args };
    if (mode === 'loop') this.keep(this.loops, cellKey, key, out);
    else if (mode === 'stop') loops?.delete(key);
    this.deps.relay(cellKey, player.id, 'ScriptSound', out, ref.key);
    return this.count('ScriptSound', 'relayed');
  }

  /** The causing player, when the peer named one who is here and in the world. */
  private causer(player: Player, body: LTable): Player | undefined {
    const c = causerOf(player, body, this.deps.roster);
    const p = c.causerId === undefined ? undefined : this.deps.roster.get(c.causerId);
    return p && p.system !== true && p.inWorld !== false ? p : undefined;
  }

  private sound2d(player: Player, body: LTable): string {
    const args = this.soundArgs(body);
    if (!args) return this.count('ScriptSound', 'invalid');
    const to = this.causer(player, body);
    if (!to) return this.count('ScriptSound', 'unattributed');
    to.peer.sendEvent('ScriptSound', { mode: '2d', ...args });
    return this.count('ScriptSound', 'to_causer');
  }

  private message(player: Player, body: LTable): string {
    const text = str(body.get('text'), MAX_TEXT);
    if (!text) return this.count('ScriptMessage', 'invalid');
    const to = this.causer(player, body);
    if (!to) {
      // A world script's message with nobody behind it (a debug line, a timer): shown to no one.
      log('debug', 'world.script_message_unattributed', { script: str(body.get('script'), 64) ?? null });
      return this.count('ScriptMessage', 'unattributed');
    }
    to.peer.sendEvent('ScriptMessage', { text });
    return this.count('ScriptMessage', 'to_causer');
  }

  /** `p` was just sent `cellKey`'s state: the poses and loops the peer's run left there. */
  replay(p: Player, cellKey: string): void {
    if (p.system === true) return;
    for (const [store, name] of [[this.poses, 'ObjectPose'], [this.loops, 'ScriptSound']] as const) {
      const m = store.get(cellKey);
      if (!m) continue;
      for (const [key, kept] of m) {
        if (!this.stands(kept, cellKey)) { m.delete(key); continue; } // a previous peer run's
        const refKey = key.split('|')[0]!;
        if (!this.deps.present(p, cellKey, refKey)) continue;
        p.peer.sendEvent(name, kept.body);
      }
      if (m.size === 0) store.delete(cellKey);
    }
  }
}

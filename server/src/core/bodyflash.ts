// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3667: WHAT A SPELL SHOWS ON THE BODY IT LANDS ON. The simulator says it (openmw/apps/openmw/mwmp/bodyflash.hpp,
// combat.lua pollFlashes) and it goes to whoever sees that body: a light and a sound, nothing that decides anything.
//
//   ActorFlash  {ref|net, cellKey, epoch, ...}   PEER->S->C, on an NPC or a creature (worldstate.ts, in its phase)
//   AvatarFlash {pid, ...}                       PEER->S, on a player's body; relayed as PlayerFlash {pid, ...}
//
// `by` (the player who cast or struck), `own` (their page drew it as they cast) and the place stay here. `t` is this
// server's clock: a page drops a light that comes more than a second late (a hidden tab, a line that stood still).
import { finite, str, tbl, type JsLike, type LTable } from '../proto/lser';
import { fanOut } from '../proto/fanout';
import { TokenBucket } from '../net/ratelimit';
import { metrics } from '../metrics';
import type { Player, Roster } from './players';

/** The original's own processing range: who stands farther away sees and hears nothing of it. */
export const FLASH_REACH = 7168;
/** Ten mages at one body are ten a second. */
const PER_BODY = 12, PER_BODY_BURST = 24;
/** A player in the middle of a big fight; their own blows and what lands on them always pass. About 60 bytes each. */
const PER_WATCHER = 30, PER_WATCHER_BURST = 60;
const MAX_EFFECTS = 8;
const EFFECT_ID = /^[\w :.-]{1,48}$/;
const MAX_BODIES = 1024;
/** 'strike': of a weapon that casts when it strikes; 'catch': a soul goes into a gem (OT3-3668); 'absorb', 'reflect': the
 *  body took the spell in or threw it back, and 'back': there it lands on its caster (OT3-3607). Left out: of a spell. */
const KINDS = new Set(['strike', 'catch', 'absorb', 'reflect', 'back']);
/** These have one picture of their own and name no effects. */
const NO_EFFECTS = new Set(['catch', 'absorb', 'reflect']);
/** The body's own player is told these: nothing else shows it to them (a bolt thrown back struck nobody on its way). */
const TO_BODY = new Set(['absorb', 'reflect', 'back']);

export interface Flash {
  by?: number;
  own: boolean;
  at?: { x: number; y: number; z: number };
  /** What the pages are told, besides the body. */
  out: Record<string, JsLike>;
}

export function parseFlash(body: LTable, now = Date.now()): Flash | undefined {
  const k = body.get('k') === undefined ? undefined : str(body.get('k'), 8);
  if (body.get('k') !== undefined && (!k || !KINDS.has(k))) return undefined;
  const list = body.get('fx') === undefined ? undefined : tbl(body.get('fx'));
  const fx: string[] = [];
  for (const v of list?.values() ?? []) {
    if (typeof v !== 'string' || !EFFECT_ID.test(v) || fx.length >= MAX_EFFECTS) return undefined;
    fx.push(v);
  }
  if ((fx.length === 0) !== (k !== undefined && NO_EFFECTS.has(k))) return undefined;
  const by = finite(body.get('by'));
  const x = finite(body.get('x')), y = finite(body.get('y')), z = finite(body.get('z'));
  return {
    ...(by !== undefined ? { by } : {}), own: body.get('own') === true,
    ...(x !== undefined && y !== undefined && z !== undefined ? { at: { x, y, z } } : {}),
    out: { ...(fx.length > 0 ? { fx } : {}), ...(k ? { k } : {}), t: now },
  };
}

export class BodyFlashes {
  private readonly bodies = new Map<string, TokenBucket>();
  private readonly watchers = new WeakMap<Player, TokenBucket>();

  /** One more light on this body? */
  body(key: string): boolean {
    let b = this.bodies.get(key);
    if (!b) {
      if (this.bodies.size >= MAX_BODIES) this.bodies.clear();
      this.bodies.set(key, (b = new TokenBucket(PER_BODY, PER_BODY_BURST)));
    }
    return b.take(1);
  }

  /** Does `p` get it? `on`: the player whose body it is. What lands on oneself is shown with the spell itself (finding 1893), but for TO_BODY. */
  to(p: Player, f: Flash, on?: number): boolean {
    if (p.system === true || p.inWorld === false) return false;
    if (p.id === on) return typeof f.out['k'] === 'string' && TO_BODY.has(f.out['k']);
    if (p.id === f.by) return !f.own;
    if (f.at && p.pose) {
      const dx = p.pose.x - f.at.x, dy = p.pose.y - f.at.y, dz = p.pose.z - f.at.z;
      if (dx * dx + dy * dy + dz * dz > FLASH_REACH * FLASH_REACH) return false;
    }
    let b = this.watchers.get(p);
    if (!b) this.watchers.set(p, (b = new TokenBucket(PER_WATCHER, PER_WATCHER_BURST)));
    if (b.take(1)) return true;
    metrics.scriptFx.inc({ event: 'BodyFlash', result: 'rate' });
    return false;
  }
}

/** AvatarFlash, from the simulator that has this player's body (`owns`). */
export function handleAvatarFlash(flashes: BodyFlashes, roster: Pick<Roster, 'get' | 'interest'>, owns: (p: Player) => boolean, body: LTable | undefined): void {
  const pid = body && finite(body.get('pid'));
  const p = pid === undefined ? undefined : roster.get(pid);
  const f = body && parseFlash(body);
  if (!p || !f || p.system === true || !p.inWorld || p.cellKey === undefined || !owns(p) || !flashes.body(`p${p.id}`)) return;
  const cellKey = p.cellKey;
  fanOut({ pid: p.id, ...f.out }, (msg) => roster.interest.near(cellKey, (to) => { if (flashes.to(to, f, p.id)) to.peer.sendEvent('PlayerFlash', msg); }));
}

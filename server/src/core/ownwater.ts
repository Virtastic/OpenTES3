// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-943: A SCRIPTED WATER LEVEL IS THE CHARACTER'S (DECISIONS-V2 OT3-943).
//
// Tribunal's water levers (changeWater_-550_400, the two cranks in Old Mournhold: Forgotten
// Sewer; torch_lever in Temple Sewers West) move an interior's water with SetWaterLevel /
// ModWaterLevel. They are quest puzzles, and a quest effect in v2 is the character's who caused
// it: the lever runs on the puller's own client (tools/script-class-overrides.json: client) and
// moves that engine's water only. Nobody else's water moves, and the peer's shared cell keeps
// the content's level.
//
// The peer's body of that player must agree with the water its owner sees: the peer's hp is the
// player's, so a body left under the content's water while its owner stands on the floor the
// crank drained drowns the player (OT3-916 held a body dry against the cell's water only). So the
// client says what its own interior's water stands at (scripts/mp/ownwater.lua):
//
//   CellWater  {cellKey, level}   client -> server, on a change, on entering a wet interior and
//                                 every 10 s unchanged
//   AvatarWater {id, cellKey, level}   server -> the sim peer holding that cell; avatars.lua
//                                 hands it to the engine for that player's avatar alone
//                                 (mp.setAvatarWater: World::isUnderwater, the swim level)
//
// Checked here: a human, its own current cell, an interior the cell-water table lists as wet
// (when a table is loaded), a finite level within MAX_LEVEL, at a hand's pace. TRUST: like the
// declared feet OT3-916 already takes under the WoW model, a lie only changes the liar's own
// body's water -- it cannot move anyone else's, the shared cell's, or an NPC's. Counted per
// result (opentes3_own_water_total). Nothing is stored: the level lives as long as the client's
// cell state does (a relog starts from the content's level, as the lever's own locals do).

import { msSince } from './clock';
import { finite, str, type LValue } from '../proto/lser';
import { parseExterior } from './movement';
import { log } from '../log';
import type { Player } from './players';

export const OWN_WATER_EVENT = 'CellWater';
/** No retail water script goes past a few thousand units; anything beyond is not a level. */
export const MAX_LEVEL = 65_536;
const MAX_CELL_KEY = 128;

export type OwnWaterResult = 'relayed' | 'no_peer' | 'peer' | 'invalid' | 'not_own_cell' | 'exterior'
  | 'dry_cell' | 'rate';

export interface OwnWaterDeps {
  /** The id of the player (a sim peer, or nobody) that holds the cell. */
  holderOf(cellKey: string): number | undefined;
  byId(id: number): Player | undefined;
  /** The content's level of a wet interior from the cell-water table; undefined = not listed.
   *  Absent, or `hasTable()` false: no table, every interior is taken as possibly wet. */
  tableLevel?(cellKey: string): number | undefined;
  hasTable?(): boolean;
  now(): number;
  count(result: OwnWaterResult): void;
}

export class OwnWater {
  /** Per player: RATE declarations a second, bursting to BURST (the client says one a second). */
  static RATE = 2;
  static BURST = 6;

  /** The last level each player declared (id -> {cellKey, level}); a new holder hears it again
   *  from the client's 10 s keepalive. */
  readonly declared = new Map<number, { cellKey: string; level: number }>();
  private readonly buckets = new Map<number, { tokens: number; at: number }>();

  constructor(private readonly deps: OwnWaterDeps) {}

  private result(r: OwnWaterResult): true {
    this.deps.count(r);
    return true;
  }

  private allow(id: number): boolean {
    const now = this.deps.now();
    let b = this.buckets.get(id);
    if (!b) { b = { tokens: OwnWater.BURST, at: now }; this.buckets.set(id, b); }
    b.tokens = Math.min(OwnWater.BURST, b.tokens + (msSince(b.at, now) / 1000) * OwnWater.RATE);
    b.at = now;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  /** True when `name` is ours (handled, whatever became of it). */
  handleEvent(player: Player, name: string, value: LValue | undefined): boolean {
    if (name !== OWN_WATER_EVENT) return false;
    if (player.system === true) return this.result('peer');
    const body = value instanceof Map ? value : undefined;
    const cellKey = body ? str(body.get('cellKey'), MAX_CELL_KEY) : undefined;
    const level = body ? finite(body.get('level')) : undefined;
    if (!cellKey || level === undefined || Math.abs(level) > MAX_LEVEL) return this.result('invalid');
    const key = cellKey.toLowerCase();
    if (parseExterior(key)) return this.result('exterior'); // an exterior's water is the world's
    if (String(player.cellKey ?? '').toLowerCase() !== key) return this.result('not_own_cell');
    if (this.deps.hasTable?.() === true && this.deps.tableLevel?.(key) === undefined) return this.result('dry_cell');
    if (!this.allow(player.id)) return this.result('rate');
    const before = this.declared.get(player.id);
    this.declared.set(player.id, { cellKey: key, level });
    if (!before || before.cellKey !== key || Math.abs(before.level - level) >= 100) {
      log('info', 'water.own_level', { player: player.name, cellKey: key, own: level, content: this.deps.tableLevel?.(key) ?? null });
    }
    const holderId = this.deps.holderOf(key);
    const holder = holderId === undefined ? undefined : this.deps.byId(holderId);
    if (!holder || holder.system !== true) return this.result('no_peer'); // nobody simulates the avatar there
    holder.peer.sendEvent('AvatarWater', { id: player.id, cellKey: key, level });
    return this.result('relayed');
  }

  /** The player left: nothing of theirs is kept. */
  forget(player: Player): void {
    this.declared.delete(player.id);
    this.buckets.delete(player.id);
  }
}

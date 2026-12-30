// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 2804 and 2805: WHERE THE DEAD MUST NOT STAND UP AGAIN.
//
// The dead come back outside the door of the last town building they entered (plugins/builtin/respawn.ts). Two kinds of place kill
// them there again, every time, for as long as the server's answer stays the same:
//   2804: outside the door, when what kills them is outside: the sun for a vampire, every guard in the street for whoever is
//         wanted dead, or the enemy they fell to a few steps from it. Behind the door they are safe ([rules] respawnInside).
//   2805: Mournhold has no outside. There the point is the last ROOM they entered, also the one full of enemies they died in.
//         The room of the same town they came from is kept beside it, and is used for a death in the room itself.

import type { PlayerDoc } from '../persist/playerstore';

/** As it is stored. `inside`: in from outdoors, where that door put them down. `before`: the point is a room, and this the last one of the same town before it. */
export type TownPoint = NonNullable<PlayerDoc['settlement']>;
export interface Spot { cellKey: string; x: number; y: number; z: number }

const EXTERIOR = /^-?\d+,-?\d+$/;
const spot = (p: Spot): Spot => ({ cellKey: p.cellKey, x: p.x, y: p.y, z: p.z });
/** 'mournhold' and 'mournhold temple' are one town to whoever walks in it. */
const sameTown = (a: string, b: string): boolean => a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `);

/** The new point `at`, with what the old one knows of a room to fall back on. */
export function withRoomBefore(at: TownPoint, old: TownPoint | undefined): TownPoint {
  if (EXTERIOR.test(at.cellKey) || !old || EXTERIOR.test(old.cellKey) || !sameTown(at.name, old.name)) return at;
  const before = old.cellKey === at.cellKey ? old.before : spot(old); // a login or a hatch in the room itself: what it knew
  return before ? { ...at, before } : at;
}

// iCrimeThreshold (1000) times iCrimeThresholdMultiplier (5): from here on guards attack on sight, no arrest (actors.cpp).
export const WANTED_DEAD = 5000;
// The sun is up from 6 to 20 (Weather_Sunrise_Time, Weather_Sunset_Time and its two hours). An hour early: that is two minutes.
export const SUN_FROM = 5, SUN_TO = 20;

/** What waits outside every door for this character, if anything. `hour`: 0 to 24, of the sky they see. */
export function outsideKills(c: { bounty?: number; vampire: boolean; hour: number }): 'guards' | 'sun' | undefined {
  if ((c.bounty ?? 0) >= WANTED_DEAD) return 'guards';
  const h = ((c.hour % 24) + 24) % 24;
  return c.vampire && h >= SUN_FROM && h < SUN_TO ? 'sun' : undefined;
}

// Whoever fell this near the door (outdoors, world units; an NPC notices a player from about 2,000) meets the same enemy there.
export const NEAR_DOOR = 3000;

export function townReturn(town: TownPoint, fell: Spot | undefined, outside: 'guards' | 'sun' | undefined, insideOn: boolean): { at: Spot; why?: string } {
  if (fell !== undefined && town.before && fell.cellKey === town.cellKey) return { at: spot(town.before), why: 'before' };
  if (insideOn && town.inside && EXTERIOR.test(town.cellKey) && fell?.cellKey !== town.inside.cellKey) {
    const near = fell !== undefined && EXTERIOR.test(fell.cellKey) && Math.hypot(fell.x - town.x, fell.y - town.y) <= NEAR_DOOR;
    if (outside || near) return { at: spot(town.inside), why: outside ?? 'near' };
  }
  return { at: spot(town) };
}

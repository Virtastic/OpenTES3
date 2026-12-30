// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1023: WHAT OF A PLAYER'S BARS SOMEBODY FAR AWAY HAS TO HEAR NOW. Running drains fatigue and standing gives
// it back, so the peer reports nearly everybody four times a second, and each report went to every player in the nine
// cells around: with 200 players half of all messages, and 150 events a second for each browser's Lua. A watcher has
// no use for another player's magicka, and for their fatigue only these: the knockout below 0, and the flinch and the
// sound of the watcher's OWN punch (puppet.lua MP_Stats). Nothing draws either. So beyond any punch the drift of those
// two is told once a second; health, maxima, speed, a fall, a block and the fatigue's zero go at once, as before.

/** Farther than this (about 14 m) no punch of the watcher lands within the second: a reach is 2 to 3 m. */
export const BARS_NEAR = 1000;
export const BARS_FAR_MS = 900; // a report every 250 ms: this is every fourth

interface Bar { c: number; b: number }
export interface ShownBars { at: number; hp: number; hpMost: number; mpMost: number; ftMost: number; ftSign: number; speed: unknown }

/** What the far ones know after this report, or undefined when it can wait. */
export function barsNews(last: ShownBars | undefined, now: number, m: { hp: Bar; mp: Bar; ft: Bar; speed?: unknown; kd?: unknown; blk?: unknown; cry?: unknown; arm?: unknown }): ShownBars | undefined {
  if (last && m.kd === undefined && m.blk === undefined && m.cry === undefined && m.arm === undefined && now - last.at < BARS_FAR_MS && last.hp === m.hp.c && last.hpMost === m.hp.b
    && last.mpMost === m.mp.b && last.ftMost === m.ft.b && last.ftSign === Math.sign(m.ft.c) && last.speed === m.speed) return undefined;
  return { at: now, hp: m.hp.c, hpMost: m.hp.b, mpMost: m.mp.b, ftMost: m.ft.b, ftSign: Math.sign(m.ft.c), speed: m.speed };
}

/** Beside each other, or not known not to be. */
export function besides(a: { x: number; y: number; z: number } | undefined, b: { x: number; y: number; z: number } | undefined): boolean {
  return !a || !b || (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 <= BARS_NEAR * BARS_NEAR;
}

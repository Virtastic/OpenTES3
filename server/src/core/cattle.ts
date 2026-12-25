// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1262: WHOM A VAMPIRE CLAN'S CATTLE HOLD STILL FOR. cattleScript, struck by a player with PCVampire 1 whose clan
// has given the right to feed (the journal at exactly this stage): SetFight 0, SetFlee 0, StopCombat Player. The sim
// peer's player is no vampire, so its copy of the script never does it; the server orders it at the peer's word of the blow.
import type { PlayerDoc } from '../persist/playerstore';

export const CATTLE_SCRIPT = 'cattlescript';
const FEEDING: Readonly<Record<number, readonly [quest: string, stage: number]>> = {
  1: ['va_vamphunter', 100],
  2: ['va_vampcountess', 60],
  3: ['va_vampamulet', 40],
};
/** The script's three lines, as orders. */
export const SUBMISSION = [
  { kind: 'aisetting', args: { op: 'set', setting: 'fight', value: 0 } },
  { kind: 'aisetting', args: { op: 'set', setting: 'flee', value: 0 } },
  { kind: 'combat', args: { on: false } },
] as const;

const ci = (o: Readonly<Record<string, number>> | undefined, lower: string): number | undefined => {
  for (const [k, v] of Object.entries(o ?? {})) if (k.toLowerCase() === lower) return v;
  return undefined;
};
export function mayFeed(doc: PlayerDoc | undefined): boolean {
  if (ci(doc?.globals, 'pcvampire') !== 1) return false;
  const right = FEEDING[ci(doc?.globals, 'vampclan') ?? 0];
  return right !== undefined && ci(doc?.journal, right[0]) === right[1];
}

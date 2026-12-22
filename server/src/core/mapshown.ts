// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 558: THE PLACES MARKED ON A CHARACTER'S MAP. "I have marked it on your map" is
// MWScript's ShowMap "<name>": every exterior cell whose name starts with it gets its name on the
// world map. A save game kept those marks; the record kept only the cells the player walked into
// (PlayerDoc.explored), so a marked place was gone at the next login. Kept as the names ShowMap was
// given, lowercased, apart from `explored`: a marked place is not one the player has been to, and its
// local map stays black. Read back by the owner's client alone (global.lua, mp.showMap).
import type { PlayerDoc } from '../persist/playerstore';

/** Per character, oldest out first. Retail marks 77 different places. */
export const MAX_MAP_SHOWN = 512;
export const MAX_SHOWN_PER_MSG = 64;
const MAX_NAME = 64;

/** The names of one MapShown, or undefined when it is malformed. */
export function parseShown(raw: unknown): string[] | undefined {
  if (!(raw instanceof Map) || raw.size === 0 || raw.size > MAX_SHOWN_PER_MSG) return undefined;
  const out: string[] = [];
  for (const [, v] of raw) {
    if (typeof v !== 'string' || v.length === 0 || v.length > MAX_NAME) return undefined;
    out.push(v.toLowerCase());
  }
  return out;
}

export function addShown(doc: PlayerDoc, names: readonly string[]): void {
  const set = new Set(doc.mapShown ?? []);
  for (const n of names) set.add(n);
  doc.mapShown = [...set].slice(-MAX_MAP_SHOWN);
}

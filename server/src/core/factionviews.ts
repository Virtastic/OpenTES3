// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2745: WHAT A LINE CHANGES BETWEEN TWO FACTIONS IS THE CHARACTER'S OWN. Vivec's line that gives Wraithguard (B8_MeetVivec 50) also
// makes the Temple, Redoran and Hlaalu think better of the Nerevarine; the game keeps that per game, we per character (OT3-278). A friend credited with
// the stage had Wraithguard and the reputation, and for the Temple's people was still the false prophet: 30 points of liking less, for good.

/** One line that writes the stage. `house`: only a member of that faction hears it. `views`: 'who thinks|of whom' -> [what the game's file says, what the line adds]. */
export interface ViewLine { house?: string; views: Record<string, [number, number]> }

/** One row of phase-quests.json `views` as the scanner writes it. */
export function isViewLine(v: unknown): v is ViewLine {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const { house, views } = v as { house?: unknown; views?: unknown };
  return (house === undefined || typeof house === 'string') && !!views && typeof views === 'object' && !Array.isArray(views) && Object.entries(views).length <= 16
    && Object.entries(views).every(([k, n]) => /^[^|"]{1,64}\|[^|"]{1,64}$/.test(k) && Array.isArray(n) && n.length === 2 && n.every((x) => Number.isInteger(x) && Math.abs(x) <= 100));
}

/** The new values for a friend credited with the stage: of the lines they could have heard (their House's own, else the ones for anybody) the least change of
 *  each, on top of what they have. A change some of these lines do not make is not made. */
export function creditedViews(lines: readonly ViewLine[], member: (faction: string) => boolean, have: Readonly<Record<string, number>>): Record<string, number> {
  const inside = lines.filter((l) => l.house !== undefined && member(l.house)), heard = inside.length > 0 ? inside : lines.filter((l) => l.house === undefined);
  const out: Record<string, number> = {};
  for (const [k, [base]] of Object.entries(heard[0]?.views ?? {})) {
    const adds = heard.map((l) => l.views[k]?.[1] ?? 0);
    const add = adds.every((n) => n > 0) ? Math.min(...adds) : adds.every((n) => n < 0) ? Math.max(...adds) : 0;
    if (add !== 0) out[k] = Math.max(-1000, Math.min(1000, (Object.hasOwn(have, k) ? have[k]! : base) + add));
  }
  return out;
}

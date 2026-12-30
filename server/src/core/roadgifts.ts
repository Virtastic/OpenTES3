// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2744: ONE STAGE, SEVERAL LINES, DIFFERENT THANKS. Athyn Sarethi gives a member of House Redoran 5 reputation and a
// rank for his son (HR_RescueSarethi 100), a stranger nothing, and nothing beside the talk about the Hortator. Party credit hands on the least any
// line gives, so the friend had nothing. The scanner lists the lines of such a stage (phase-quests.json `thanks`), each with what it asks for; here
// the ones left are those the reporter can have said and the friend could have heard. The least of these is the friend's.

/** One line that writes the stage. `at`, `num`: [quest or global, comparison, value], the comparison as the game's files number it. */
export interface Road {
  topic: string;
  /** Only a member of this faction hears it, from this rank on (1: joined). */
  house?: string; rank?: number;
  /** Only somebody who is no member hears it. */
  stranger?: string;
  at?: [string, number, number][];
  num?: [string, number, number][];
  /** Stages the same line writes before this one: a reporter without them did not say it. */
  with?: [string, number][];
  /** What it asks that the server does not judge (an answer, a liking, somebody's death). */
  maybe?: string[];
  rep?: Record<string, number>;
  raise?: string[];
  raises?: Record<string, number>;
}
export interface RoadGift { rep: Record<string, number>; raise: string[]; raises: Record<string, number> }
/** What a line may ask about a character. */
export interface Hearer { rank(faction: string): number; at(quest: string): number; num(name: string): number | undefined }

const named = (v: unknown, most: number): boolean => v === undefined || (typeof v === 'object' && v !== null && !Array.isArray(v)
  && Object.values(v).every((n) => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= most));
const list = (v: unknown, of: (x: unknown) => boolean): boolean => v === undefined || (Array.isArray(v) && v.length <= 64 && v.every(of));
const asks = (x: unknown): boolean => Array.isArray(x) && typeof x[0] === 'string' && Number.isInteger(x[1]) && typeof x[2] === 'number';
/** One row of the table as the scanner writes it. */
export function isRoad(v: unknown): v is Road {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>, text = (x: unknown): boolean => typeof x === 'string';
  return text(r['topic']) && [r['house'], r['stranger']].every((x) => x === undefined || text(x)) && (r['rank'] === undefined || Number.isInteger(r['rank']))
    && list(r['at'], asks) && list(r['num'], asks) && list(r['maybe'], text) && list(r['raise'], text)
    && list(r['with'], (x) => Array.isArray(x) && text(x[0]) && Number.isInteger(x[1])) && named(r['rep'], 100) && named(r['raises'], 20);
}

const holds = (have: number, cmp: number, value: number): boolean => [have === value, have !== value, have > value, have >= value, have < value, have <= value][cmp] === true;

/** The lines this character can get. The game takes the first line of a topic that fits: a later one is not heard when an earlier one asks nothing more. */
function heard(roads: readonly Road[], h: Hearer): Road[] {
  const out: { road: Road; maybe: string[] }[] = [];
  for (const road of roads) {
    if (road.house !== undefined && h.rank(road.house) < (road.rank ?? 1)) continue;
    if (road.stranger !== undefined && h.rank(road.stranger) >= 1) continue;
    if (!(road.at ?? []).every(([q, cmp, v]) => holds(h.at(q), cmp, v))) continue;
    const maybe = [...(road.maybe ?? [])];
    let no = false;
    for (const [g, cmp, v] of road.num ?? []) {
      const n = h.num(g);
      if (n === undefined) maybe.push(`${g} ${cmp} ${v}`); else if (!holds(n, cmp, v)) no = true;
    }
    if (no || out.some((o) => o.road.topic === road.topic && o.maybe.every((m) => maybe.includes(m)))) continue;
    out.push({ road, maybe });
  }
  return out.map((o) => o.road);
}

/** What the friend gets for the stage: never more than the reporter's line gave, nor than their own would have given. A reporter who is not of the
 *  friend's House was thanked as a stranger; they count as one of it here, with the friend's rank, for the friend is not to lose a promotion by who
 *  spoke first (the coordinator, 25 December 2026). */
export function roadGift(roads: readonly Road[], reporter: Hearer, friend: Hearer): RoadGift | undefined {
  const spoken = roads.filter((r) => (r.with ?? []).every(([q, i]) => reporter.at(q) >= i));
  const asMember: Hearer = { rank: (f) => reporter.rank(f) || friend.rank(f), at: (q) => reporter.at(q), num: (g) => reporter.num(g) };
  const said = heard(spoken, asMember), could = heard(spoken, friend);
  if (said.length === 0 || could.length === 0) return undefined;
  const all = [...said, ...could], [first] = all;
  const least = (of: (r: Road) => number): number => Math.min(...all.map(of));
  const rep: Record<string, number> = {}, raises: Record<string, number> = {}, raise: string[] = [];
  const times = (r: Road, f: string): number => (r.raise ?? []).filter((x) => x === f).length;
  for (const f of Object.keys(first!.rep ?? {})) {
    const n = least((r) => r.rep?.[f] ?? 0);
    if (n > 0 && friend.rank(f) >= 1) rep[f] = n; // the House's thanks are for its own
  }
  for (const f of new Set(first!.raise ?? [])) if (friend.rank(f) >= 1) raise.push(...Array<string>(least((r) => times(r, f))).fill(f));
  for (const k of Object.keys(first!.raises ?? {})) {
    const n = least((r) => r.raises?.[k] ?? 0);
    if (n > 0) raises[k] = n;
  }
  return Object.keys(rep).length + raise.length + Object.keys(raises).length > 0 ? { rep, raise, raises } : undefined;
}

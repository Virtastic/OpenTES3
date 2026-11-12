// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// The base game's load order: which top-level files of Data Files load, and in what order.
// A pure port of the ordering in core/gamedata.ts detectGameData (which keeps its own copy for
// now; test/modlib.test.ts pins the two equal).

import { OFFICIAL_PAIRS } from './kinds';

const CONTENT_EXT = /\.(esm|esp|omwaddon|omwgame|omwscripts)$/i;
const ARCHIVE_EXT = /\.(bsa|ba2)$/i;

export type BaseLoadOrder =
  | { ok: true; contentFiles: string[]; archives: string[] }
  | { ok: false; problem: 'empty' | 'no-morrowind'; missing: [] }
  | { ok: false; problem: 'incomplete'; missing: string[] };

/**
 * `names` = the FILES (not directories) at the top of Data Files, as spelt on disk. `order` =
 * the operator's/player's base load order (ModDoc.entries).
 *
 * Rules: Morrowind.esm is required and always loads; Tribunal/Bloodmoon load when present and
 * not switched off, and each loading master needs its .bsa (else 'incomplete'). Then the other
 * plugins: .esm alphabetically, then everything else alphabetically -- or, when `order` is
 * non-empty, the enabled listed ones in list order followed by unlisted ones, re-tiered .esm
 * first. Archives: official ones in official order, then the rest alphabetically.
 */
export interface BaseOrderOpts {
  /** Off (the default): a non-empty `order` is re-tiered .esm first. On: the listed files keep
   *  exactly the order given (the official masters still lead). */
  honourOrder?: boolean;
}

export function baseLoadOrder(names: string[], order?: { file: string; enabled: boolean }[],
  opts: BaseOrderOpts = {}): BaseLoadOrder {
  if (names.length === 0) return { ok: false, problem: 'empty', missing: [] };
  const byLower = new Map(names.map((n) => [n.toLowerCase(), n]));
  const has = (n: string): string | undefined => byLower.get(n.toLowerCase());
  if (!has('Morrowind.esm')) return { ok: false, problem: 'no-morrowind', missing: [] };

  const disabled = new Set((order ?? []).filter((e) => !e.enabled).map((e) => e.file.toLowerCase()));
  const missing: string[] = [];
  const contentFiles: string[] = [];
  for (const { esm, bsa } of OFFICIAL_PAIRS) {
    const foundEsm = has(esm);
    if (!foundEsm) continue;
    if (esm.toLowerCase() !== 'morrowind.esm' && disabled.has(esm.toLowerCase())) continue;
    if (!has(bsa)) missing.push(bsa);
    contentFiles.push(foundEsm);
  }
  if (missing.length) return { ok: false, problem: 'incomplete', missing };

  const officialLower = new Set(OFFICIAL_PAIRS.flatMap(({ esm, bsa }) => [esm.toLowerCase(), bsa.toLowerCase()]));
  const byName = (a: string, b: string): number => (a.toLowerCase() < b.toLowerCase() ? -1 : 1);
  const modEsm: string[] = [];
  const modEsp: string[] = [];
  const archives: string[] = [];
  for (const n of names) {
    const lower = n.toLowerCase();
    if (ARCHIVE_EXT.test(lower)) { archives.push(n); continue; }
    if (officialLower.has(lower) || !CONTENT_EXT.test(lower)) continue;
    if (/\.esm$/i.test(lower)) modEsm.push(n);
    else modEsp.push(n);
  }
  modEsm.sort(byName);
  modEsp.sort(byName);
  const officialBsa = OFFICIAL_PAIRS.map(({ bsa }) => bsa.toLowerCase());
  const officialRank = (a: string): number => {
    const i = officialBsa.indexOf(a.toLowerCase());
    return i < 0 ? OFFICIAL_PAIRS.length : i;
  };
  archives.sort((a, b) => officialRank(a) - officialRank(b) || byName(a, b));

  let orderedMods = [...modEsm, ...modEsp];
  if (order && order.length > 0) {
    const known = new Set(orderedMods.map((m) => m.toLowerCase()));
    const mentioned = new Set(order.map((e) => e.file.toLowerCase()));
    const chosen = order
      .filter((e) => e.enabled && !officialLower.has(e.file.toLowerCase()) && known.has(e.file.toLowerCase()))
      .map((e) => e.file);
    const unmentioned = orderedMods.filter((m) => !mentioned.has(m.toLowerCase()));
    const rank = (f: string): number => (/\.esm$/i.test(f) ? 0 : 1);
    orderedMods = [...chosen, ...unmentioned];
    if (!opts.honourOrder) orderedMods.sort((a, b) => rank(a) - rank(b));
  }
  return { ok: true, contentFiles: [...contentFiles, ...orderedMods], archives };
}

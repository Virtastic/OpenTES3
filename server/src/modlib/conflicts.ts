// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Loose-file conflicts between mods. Normal and often intended (a texture replacer exists to
// overwrite), so the job is to SHOW OpenMW's answer: the last data= dir wins. Paths compare
// case-folded (toLowerCase), as the server has always done and as OpenMW's VFS looks them up.

import { modKey, type ModOrigin } from './model';
import { vfsKey } from './path';

export interface Conflict {
  /** The mod that wins, i.e. the one later in the list. Mods are named by modKey(): the slug,
   *  or `origin:slug` when the caller passed an origin. */
  winner: string;
  /** The mod that loses to it. */
  loser: string;
  files: number;
  /** Up to 8 contested paths (lower-cased, sorted), for the UI. */
  sample: string[];
}

/** A mod's file list as the conflict code wants it: case-folded paths. */
export const fileSet = (files: Iterable<string>): Set<string> => {
  const s = new Set<string>();
  for (const f of files) s.add(vfsKey(String(f)));
  return s;
};

/**
 * Every pair of mods (given ENABLED, in list order, files already case-folded e.g. via
 * fileSet) that provide the same file. A mod with an empty list takes part in nothing.
 */
export function pairConflicts(mods: { slug: string; origin?: ModOrigin; files: Set<string> }[]): Conflict[] {
  if (mods.length < 2) return [];
  const out: Conflict[] = [];
  for (let i = 0; i < mods.length; i++) {
    for (let j = i + 1; j < mods.length; j++) {
      const a = mods[i]!.files;
      const b = mods[j]!.files;
      if (a.size === 0 || b.size === 0) continue;
      const shared: string[] = [];
      const [small, big] = a.size <= b.size ? [a, b] : [b, a];
      for (const f of small) if (big.has(f)) shared.push(f);
      if (shared.length === 0) continue;
      shared.sort();
      out.push({ winner: modKey(mods[j]!), loser: modKey(mods[i]!), files: shared.length, sample: shared.slice(0, 8) });
    }
  }
  return out;
}

export interface FileWinner {
  /** Case-folded path. */
  path: string;
  /** The last mod in the list providing it. */
  winner: string;
  /** Every earlier provider, in list order. */
  losers: string[];
}

/** Per contested path: which mod's copy the engine will use. Mods in list order (pass only
 *  the enabled ones); sorted by path. Uncontested paths are omitted. */
export function fileWinners(mods: { slug: string; origin?: ModOrigin; files: Iterable<string> }[]): FileWinner[] {
  const owners = new Map<string, string[]>();
  for (const m of mods) {
    const k = modKey(m);
    for (const f of fileSet(m.files)) {
      const o = owners.get(f);
      if (o) { if (o[o.length - 1] !== k) o.push(k); } else owners.set(f, [k]);
    }
  }
  const out: FileWinner[] = [];
  for (const [path, o] of owners) {
    if (o.length > 1) out.push({ path, winner: o[o.length - 1]!, losers: o.slice(0, -1) });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

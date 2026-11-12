// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Which mods step on each other, and which ones need each other.
//
// Two different questions with two different consequences.
//
// FILE CONFLICTS are normal and often intended: a texture replacer exists to overwrite the base
// game's textures, and two of them overlapping is the operator's call, not an error. OpenMW
// already has an answer — the last data= dir wins — so the job here is to SHOW that answer,
// not to prevent it. "12 files also in Better Bodies; this one wins" turns an invisible rule
// into a visible one.
//
// MISSING MASTERS are not survivable. A plugin whose master is absent aborts the engine at
// startup, which reaches the player as a black screen. That one has to be caught before the
// save, and again in the browser as a backstop.

import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileSet, pairConflicts, type Conflict } from '../modlib';
import type { ModDoc } from './mods';

// The rules are in src/modlib/ (masters.ts, conflicts.ts), shared with the browser. This file
// reads each mod's parked file list from disk and caches it.
export { missingMasters } from '../modlib';

/** Where commitInstall parks each mod's file list. */
export const MOD_META = 'mod-files';

/**
 * Cached per file, keyed on its mtime.
 *
 * The dashboard polls, and a mod's file list is written once and then never changes until it is
 * uninstalled. Tamriel Rebuilt is around 40,000 paths; re-reading and re-lowercasing that on
 * every poll, for every installed mod, is megabytes of JSON parsing to answer a question whose
 * inputs did not move.
 */
const fileCache = new Map<string, { at: number; files: Set<string> }>();

const filesOf = (dataDir: string, slug: string): Set<string> => {
  const path = join(dataDir, MOD_META, `${slug}.json`);
  let at = 0;
  try { at = statSync(path).mtimeMs; } catch { return new Set(); }
  const hit = fileCache.get(path);
  if (hit && hit.at === at) return hit.files;
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'));
    const files = fileSet(Array.isArray(raw) ? raw : []);
    fileCache.set(path, { at, files });
    return files;
  } catch {
    return new Set(); // installed before file lists existed, or the list is gone
  }
};

/**
 * Every pair of enabled mods that provide the same file. The winner is whichever comes LATER
 * in doc.mods, which is exactly what OpenMW does with the data= lines built from that order.
 */
export function computeConflicts(dataDir: string, doc: ModDoc): Conflict[] {
  const enabled = doc.mods.filter((m) => m.enabled);
  if (enabled.length < 2) return [];
  return pairConflicts(enabled.map((m) => ({ slug: m.slug, files: filesOf(dataDir, m.slug) })));
}

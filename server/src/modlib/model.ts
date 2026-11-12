// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// The mod list model, shared by the server (modlist.json) and the browser's own mod manager.
//
// A MOD IS A FOLDER, and THE ARRAY IS THE ORDER: there is no `order` field, because two
// encodings of one fact drift. Later in the array wins a loose-file conflict, which is
// OpenMW's rule for `data=`. Each plugin has its own switch.

import { isStockFile, isValidSlug } from './kinds';

/** One plugin a mod provides. */
export interface ModPlugin {
  file: string;
  enabled: boolean;
  /** Plugins this one declares as masters, from its TES3 header. */
  masters?: string[];
  /** Tri-state (see isGroundcover): true = grass (`groundcover=`), false = never grass even if
   *  the filename says so, absent = decided by the filename. */
  groundcover?: boolean;
}

/** Whose mod this is when two lists are merged (mergeDocs): the server operator's defaults or
 *  the player's own. Absent = an untagged list, exactly as before origins existed. */
export type ModOrigin = 'operator' | 'player';

/** A mod's identity: its slug, or `origin:slug` when it carries an origin. Slugs are unique only
 *  within one origin; every report that names a tagged mod uses this key. */
export const modKey = (m: { slug: string; origin?: ModOrigin }): string =>
  (m.origin ? `${m.origin}:${m.slug}` : m.slug);

export interface InstalledMod {
  /** Folder name under gamedata/mods, and the id in every API. `[a-z0-9-]{1,64}`. */
  slug: string;
  name: string;
  /** The uploaded archive's filename. */
  archive: string;
  /** See ModOrigin. Absent on every server-written modlist.json. */
  origin?: ModOrigin;
  /** A recognised release (core/tr-releases.ts), when there is one. */
  release?: string;
  /** Which folder inside that archive was installed. '' = the archive root. */
  source: string;
  installedAt: string;
  enabled: boolean;
  /** Stock files this mod's copy REPLACES (honoured only with allowStockSwap). */
  replaces?: string[];
  plugins: ModPlugin[];
  archives: string[];
  files: number;
  bytes: number;
}

export interface ModEntry { file: string; enabled: boolean }

/** The whole of modlist.json. `entries` is the BASE game's flat load order. */
export interface ModDoc {
  version: 2;
  entries: ModEntry[];
  mods: InstalledMod[];
}

/** Reserved: a mod called "mods" would nest inside its own parent. */
export const MODS_SUBDIR = 'mods';

export const emptyDoc = (): ModDoc => ({ version: 2, entries: [], mods: [] });

/** The stock-named plugins and archives a mod ships, as it spells them. Plugins count even when
 *  switched off: the folder is still a data= root and shadows the stock file regardless. */
export const shadowedStock = (m: InstalledMod): string[] =>
  [...m.plugins.map((p) => p.file), ...m.archives].filter(isStockFile);

/** Optional diagnostics sink. The server passes its logger; the browser may pass console or
 *  nothing. Never required for a correct result. */
export type Warn = (event: string, fields: Record<string, unknown>) => void;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const bool = (v: unknown, dflt: boolean): boolean => (typeof v === 'boolean' ? v : dflt);

/**
 * A parsed modlist.json value -> a ModDoc, dropping whatever does not fit the model. Only
 * version 2 is read; anything else (past or future) is treated as empty rather than parsed
 * optimistically.
 */
export function parseModDoc(raw: unknown, warn?: Warn): ModDoc {
  const doc = raw as Record<string, unknown>;
  if (doc === null || typeof doc !== 'object') return emptyDoc();

  if (doc.version !== 2) {
    warn?.('admin.modlist_unknown_version', { version: doc.version ?? null });
    return emptyDoc();
  }

  const entries: ModEntry[] = Array.isArray(doc.entries)
    ? (doc.entries as Record<string, unknown>[])
      .filter((r) => r !== null && typeof r === 'object' && typeof r.file === 'string')
      .map((r) => ({ file: r.file as string, enabled: r.enabled !== false }))
    : [];

  const mods: InstalledMod[] = Array.isArray(doc.mods)
    ? (doc.mods as Record<string, unknown>[])
      .filter((m) => m !== null && typeof m === 'object' && isValidSlug(str(m.slug)))
      .map((m) => ({
        slug: str(m.slug),
        name: str(m.name) || str(m.slug),
        ...(m.origin === 'operator' || m.origin === 'player' ? { origin: m.origin as ModOrigin } : {}),
        archive: str(m.archive),
        ...(str(m.release) ? { release: str(m.release) } : {}),
        source: str(m.source),
        installedAt: str(m.installedAt),
        enabled: bool(m.enabled, true),
        ...(Array.isArray(m.replaces) && m.replaces.length
          ? { replaces: (m.replaces as unknown[]).map(str).filter((f) => isStockFile(f)) } : {}),
        plugins: Array.isArray(m.plugins)
          ? (m.plugins as Record<string, unknown>[])
            .filter((p) => p !== null && typeof p === 'object' && typeof p.file === 'string')
            .map((p) => ({
              file: p.file as string,
              enabled: p.enabled !== false,
              ...(Array.isArray(p.masters) ? { masters: (p.masters as unknown[]).map(str) } : {}),
              ...(typeof p.groundcover === 'boolean' ? { groundcover: p.groundcover } : {}),
            }))
          : [],
        archives: Array.isArray(m.archives) ? (m.archives as unknown[]).map(str).filter(Boolean) : [],
        files: typeof m.files === 'number' ? m.files : 0,
        bytes: typeof m.bytes === 'number' ? m.bytes : 0,
      }))
    : [];

  return { version: 2, entries, mods };
}

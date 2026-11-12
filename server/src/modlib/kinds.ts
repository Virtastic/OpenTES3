// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// What a file in a mod IS, decided from its name alone. One table, used by the server and by
// the browser's own mod manager, so the two can never disagree on what counts as a plugin.

/** Plugins. `.omwscripts` is here because a Lua mod is a mod. */
export const PLUGIN_EXT = /\.(esp|esm|omwaddon|omwgame|omwscripts)$/i;
/** Archives a `fallback-archive=` line can name. */
export const ARCHIVE_EXT = /\.(bsa|ba2)$/i;

export type FileKind = 'master' | 'plugin' | 'scripts' | 'archive';

/** master = .esm/.omwgame (loads before plugins), plugin = .esp/.omwaddon, scripts =
 *  .omwscripts (a plugin for load-order purposes, ranked with plugins), archive = .bsa/.ba2,
 *  null = anything else (a loose asset). */
export function classifyFile(name: string): FileKind | null {
  if (/\.(esm|omwgame)$/i.test(name)) return 'master';
  if (/\.(esp|omwaddon)$/i.test(name)) return 'plugin';
  if (/\.omwscripts$/i.test(name)) return 'scripts';
  if (ARCHIVE_EXT.test(name)) return 'archive';
  return null;
}

/** `.esm`/`.omwgame` before everything else: the order the engine expects. */
export const pluginRank = (f: string): number => (/\.(esm|omwgame)$/i.test(f) ? 0 : 1);

/** A grass plugin: emitted as `groundcover=`, never `content=` (backlog 301). TRI-STATE:
 *  `groundcover: true` = grass, `false` = NOT grass whatever the name says (the player's or
 *  operator's override), absent = the filename heuristic below. The server only ever stores
 *  `true` (mod-install.ts drops false), so an explicit false only arrives from the browser's
 *  manager or a hand-edited modlist.json. */
export const GROUNDCOVER_RE = /grass|groundcover/i;
export const isGroundcover = (p: { file: string; groundcover?: boolean }): boolean =>
  p.groundcover === true || (p.groundcover !== false && GROUNDCOVER_RE.test(p.file));
/** Why isGroundcover answers as it does: 'set' (explicit flag) or 'name' / 'none' (heuristic). */
export const groundcoverReason = (p: { file: string; groundcover?: boolean }): 'set' | 'name' | 'none' =>
  typeof p.groundcover === 'boolean' ? 'set' : GROUNDCOVER_RE.test(p.file) ? 'name' : 'none';

/** A deterministic string order (UTF-16 code units, case-folded first, then exact), the same
 *  in every JS engine and locale. localeCompare is not: its answer depends on the ICU build. */
export const codePointCompare = (a: string, b: string): number => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x !== y) return x < y ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

/** The official masters, lower-cased, in the order the engine needs them. */
export const OFFICIAL_MASTERS = ['morrowind.esm', 'tribunal.esm', 'bloodmoon.esm'];
/** Each official master and the archive it needs, in load order. */
export const OFFICIAL_PAIRS: readonly { esm: string; bsa: string }[] = [
  { esm: 'Morrowind.esm', bsa: 'Morrowind.bsa' },
  { esm: 'Tribunal.esm', bsa: 'Tribunal.bsa' },
  { esm: 'Bloodmoon.esm', bsa: 'Bloodmoon.bsa' },
];

/** The stock files a community copy can stand in for. */
const STOCK_FILES = ['morrowind.esm', 'tribunal.esm', 'bloodmoon.esm',
  'morrowind.bsa', 'tribunal.bsa', 'bloodmoon.bsa'];
export const isStockFile = (f: string): boolean => STOCK_FILES.includes(f.toLowerCase());

/** A mod's id and folder name. */
export const SLUG_RE = /^[a-z0-9-]{1,64}$/;
export const isValidSlug = (s: string): boolean => SLUG_RE.test(s);

/** A folder name for a mod: lowercase, hyphenated, safe as a single path segment. `now` is
 *  only for the fallback name (an empty or reserved slug), and defaults to Date.now(). */
export function slugify(name: string, now: () => number = Date.now): string {
  const s = name.toLowerCase().replace(/\.(zip|7z|rar)$/i, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 64);
  // "mods" would nest inside itself, and an empty slug would resolve to the mods root and let a
  // delete take every mod with it. The rest are Windows device names (gamedata is routinely a
  // bind mount from a Windows host).
  const reserved = /^(mods|con|prn|aux|nul|com[1-9]|lpt[1-9])$/;
  return s === '' || reserved.test(s) ? `mod-${now().toString(36)}` : s;
}

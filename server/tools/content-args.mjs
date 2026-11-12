// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278 (tables): what every table generator agrees on -- WHICH content files, in WHICH order,
// decoded with WHICH code page. Shared by scan-quests.mjs, gen-content-table.mjs,
// tables-stamp.mjs and build-tables.sh, so the tables of one set can never be built from two
// different lists.
//
//   --content-list <file>  the world's content files in load order, one per line (absolute, or
//                          relative to --data-dir / the list file's own dir); '#' starts a
//                          comment. Non-TES3 entries (.omwscripts) are skipped: they hold no
//                          records. The server writes this file from its own mod configuration
//                          (src/core/tables.ts tableContentList: the same source as the peer's
//                          content= lines).
//   --data-dir <dir>       without a list: the three retail masters found there, in the engine's
//                          order (Morrowind.esm, Tribunal.esm, Bloodmoon.esm). Any other plugin
//                          lying in the directory is IGNORED: a stray .esp must not feed the tables.
//   --encoding <e>         win1252 (default) | win1250 | win1251: the engine's `encoding=` setting.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { setEncoding } from './esm-reader.mjs';

export const MASTERS = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
const TES3 = /\.(esm|esp|omwaddon|omwgame)$/i;

/** The retail masters present in `dir`, in engine order (real on-disk casing). */
export function defaultContentList(dir) {
  const byLower = new Map(readdirSync(dir).map((n) => [n.toLowerCase(), n]));
  return MASTERS.map((m) => byLower.get(m.toLowerCase())).filter(Boolean).map((n) => join(dir, n));
}

/** A content list file -> absolute paths of its TES3 files, in order. Throws on a missing file. */
export function readContentList(file, dataDir) {
  const text = readFileSync(file, 'utf8');
  let entries;
  try { const j = JSON.parse(text); entries = Array.isArray(j) ? j.map((e) => (typeof e === 'string' ? e : e?.path ?? e?.name)) : undefined; }
  catch { entries = undefined; }
  entries ??= text.split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean);
  const base = dataDir ?? dirname(resolve(file));
  const out = [];
  for (const e of entries) {
    if (typeof e !== 'string' || !TES3.test(e)) continue;
    const p = isAbsolute(e) ? e : join(base, e);
    if (!existsSync(p)) throw new Error(`content list ${file}: ${e} not found (looked at ${p})`);
    out.push(p);
  }
  if (out.length === 0) throw new Error(`content list ${file}: no .esm/.esp/.omwaddon entry`);
  return out;
}

/** Take --content-list / --data-dir / --encoding out of `args` (mutated) and return the files. */
export function takeContentArgs(args) {
  const opt = (k) => { const i = args.indexOf(k); if (i === -1) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const list = opt('--content-list');
  const dataDir = opt('--data-dir');
  const encoding = opt('--encoding');
  if (encoding) setEncoding(encoding);
  if (list) return readContentList(list, dataDir);
  if (dataDir) return defaultContentList(dataDir);
  return undefined;
}

/** For a generator that takes its files as positional arguments (gen-content-table.mjs): replace
 *  the content options in process.argv by the files they name, so its own parsing is unchanged. */
export function expandContentArgs(argv) {
  const rest = argv.slice(2);
  const files = takeContentArgs(rest);
  argv.splice(2, argv.length - 2, ...rest, ...(files ?? []));
}

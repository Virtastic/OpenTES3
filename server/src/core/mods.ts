// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Installed mods: what is on disk, in what order, and what that becomes in openmw.cfg.
//
// A MOD IS A FOLDER, not a pile of files in the game data directory. That is OpenMW's own model
// — each mod is its own `data=` line — and it is the only one in which a mod can be uninstalled,
// reordered, or made to lose a file conflict on purpose. The flat folder this dashboard started
// with can do none of those things.
//
// THE ARRAY IS THE ORDER. There is no `order` field, because two encodings of one fact drift the
// first time a write is interrupted. Later in the array wins a loose-file conflict, which is
// OpenMW's rule for `data=` and therefore the one the operator is really choosing.

import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { log } from '../log';
import {
  emptyDoc, MODS_SUBDIR, parseModDoc, resolveMods as resolveModsPure,
  type ModDoc, type ModStack, type ResolveOpts,
} from '../modlib';

// The model and every rule over it live in src/modlib/ (shared with the browser's single-player
// mod manager, OT3-293). This file is the Node side: modlist.json on disk, folder presence, and
// the server's logger.
export {
  emptyDoc, isStockFile, MODS_SUBDIR, shadowedStock,
  type InstalledMod, type ModDoc, type ModEntry, type ModPlugin, type ModStack,
} from '../modlib';

export const MODLIST_FILE = 'modlist.json';

/**
 * Read modlist.json. Only version 2 is read: v2 starts on a fresh data dir (CL16), so the v1
 * in-memory migration is gone. Any other version, past or future, is treated as empty rather
 * than parsed optimistically: mangling a file we do not understand is worse than ignoring it.
 */
export function readModDoc(dataDir: string): ModDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(join(dataDir, MODLIST_FILE), 'utf8'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      log('warn', 'admin.modlist_unreadable', { error: String(err) });
    }
    return emptyDoc();
  }
  return parseModDoc(raw, (event, fields) => log('warn', event, fields));
}

/** Write the whole doc. Temp-then-rename, matching how saveMods has always done it. */
export function writeModDoc(dataDir: string, doc: ModDoc): { ok: true } | { ok: false; error: string } {
  const path = join(dataDir, MODLIST_FILE);
  try {
    writeFileSync(`${path}.tmp`, `${JSON.stringify(doc, null, 2)}\n`);
    renameSync(`${path}.tmp`, path);
    return { ok: true };
  } catch (err) {
    log('error', 'admin.modlist_write_failed', { error: String(err) });
    return { ok: false, error: 'Could not save the mod list. The data folder may be read-only or full.' };
  }
}

/**
 * The document with mods whose folder has gone missing dropped.
 *
 * A folder can vanish without the list knowing: an operator tidying gamedata by hand, a bind
 * mount that came up empty, a restore from a backup taken before the install. The dashboard
 * already reports that as `present: false`, but the CONFIG did not care — it went on emitting
 * data= and content= for a mod with no files, and OpenMW aborts at startup on a content file it
 * cannot open. The browser survived this because it verifies what it mounted; the sim peer had
 * no such gate and simply died.
 *
 * Dropped for the purpose of building a config, never deleted from the document: the folder may
 * be back on the next boot, and quietly rewriting the operator's mod list because a disk was
 * slow would be its own bug.
 */
export function presentMods(gameDataDir: string, doc: ModDoc): ModDoc {
  return {
    ...doc,
    mods: doc.mods.filter((m) => {
      try {
        return statSync(join(gameDataDir, MODS_SUBDIR, m.slug)).isDirectory();
      } catch {
        log('warn', 'mods.folder_missing', { slug: m.slug });
        return false;
      }
    }),
  };
}

/** OT3-278: [mods] allowLua, set once at boot (server.ts). false = every mod's .omwscripts is left
 *  out, so the peer cfg, the browser's load order and the tables (all built from resolveMods)
 *  agree. */
let allowLua = true;
export function setAllowLuaMods(v: boolean): void { allowLua = v; }

/** Turn the doc into the lines a config needs (src/modlib/resolve.ts), logging what it drops. */
export function resolveMods(doc: ModDoc, opts: ResolveOpts = {}): ModStack {
  const stack = resolveModsPure(doc, opts, (event, fields) => log('warn', event, fields));
  if (allowLua) return stack;
  const lua = stack.content.filter((c) => /\.omwscripts$/i.test(c));
  if (lua.length === 0) return stack;
  log('warn', 'mods.lua_skipped', { files: lua, why: '[mods] allowLua = false' });
  return { ...stack, content: stack.content.filter((c) => !/\.omwscripts$/i.test(c)) };
}

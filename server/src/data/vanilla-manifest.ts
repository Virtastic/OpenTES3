// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Building the locker's allow-list from a real Data Files tree.
//
// The manifest is the sha256 allow-list uploads are checked against, so the locker only ever
// accepts genuine retail Morrowind files and can never become general file hosting
// (docs/LEGAL.md §2). It is derived from the OPERATOR'S OWN legally-acquired copy — we ship
// no hashes of Bethesda's files, and generating them on the operator's own machine from the
// data they already had is the same act the CLI tool has always performed, just automatic.
//
// Lives here rather than only in tools/ because the server can do this itself: it already
// REFUSES TO START without real game data (see startServer), so the input is guaranteed
// present. An operator who had to know to run a script got a server that looked healthy and
// told every player "this server has no game manifest configured yet".
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat, writeFile, access, rename } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { log } from '../log';
import type { VanillaManifest } from './locker';

// Plugins and archives are loaded BY NAME (openmw.cfg lists them bare). Loose media is loaded
// BY PATH, so those entries keep their relative path.
const CORE = /\.(esm|esp|bsa|omwaddon)$/i;
const MEDIA_DIRS = /^(Sound|Music|Video|Fonts|Splash|BookArt|Icons|Textures|Meshes)([\\/]|$)/i;
const MEDIA_EXT = /\.(mp3|wav|bik|fnt|tex|dds|tga|bmp|zip)$/i;

function sha256(path: string): Promise<string> {
  const h = createHash('sha256');
  return new Promise((res, rej) => {
    createReadStream(path)
      .on('data', (c) => h.update(c as Buffer))
      .on('end', () => res(h.digest('hex')))
      .on('error', rej);
  });
}

async function walk(dir: string, root: string, out: string[] = []): Promise<string[]> {
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) await walk(full, root, out);
    else if (ent.isFile()) {
      const rel = relative(root, full);
      if (CORE.test(ent.name) || (MEDIA_DIRS.test(rel) && MEDIA_EXT.test(ent.name))) out.push(full);
    }
  }
  return out;
}

/** Hash a Data Files tree into a manifest. Point at a REAL install, never play/mwdata: that
 *  keeps media as pre-packed tars, so it yields a manifest of about six files and the server
 *  then asks uploaders for the ESMs alone — the game installs "fine" and runs with no voice,
 *  no music and no intro. A real install produces thousands of entries. */
async function buildVanillaManifest(dataFilesDir: string): Promise<VanillaManifest> {
  const files = await walk(dataFilesDir, dataFilesDir);
  const records = [];
  for (const f of files) {
    const size = (await stat(f)).size;
    const rel = relative(dataFilesDir, f).split(/[\\/]/).join('/');
    records.push({
      name: CORE.test(f) ? (rel.split('/').pop() as string) : rel,
      size,
      sha256: await sha256(f),
    });
  }
  return { files: records };
}

/** Size + mtime of each retail master present in `dir` (the vanilla manifest's stamp). */
async function mastersStamp(dir: string): Promise<Record<string, { size: number; mtimeMs: number }>> {
  const out: Record<string, { size: number; mtimeMs: number }> = {};
  for (const n of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    try { const st = await stat(join(dir, n)); out[n] = { size: st.size, mtimeMs: Math.round(st.mtimeMs) }; } catch { /* absent */ }
  }
  return out;
}

/** Write <sharedDir>/vanilla-manifest.json from the server's own game data if it is not
 *  already there. Returns true if it generated one. Never throws: a locker that cannot be
 *  configured must not stop the server from running single-player-adjacent work. */
export async function ensureVanillaManifest(sharedDir: string, dataFilesDir: string): Promise<boolean> {
  const out = join(sharedDir, 'vanilla-manifest.json');
  // OT3-278 (tables): a manifest THIS function wrote carries a stamp of the masters it hashed
  // (size + mtime); when the server's data changed since (another edition, a patched ESM) it is
  // regenerated instead of accepting the old hashes forever. An operator-supplied manifest (no
  // stamp) always wins, as before.
  let refresh = false;
  try {
    const cur = JSON.parse(await readFile(out, 'utf8')) as { stamp?: { generatedBy?: string; masters?: Record<string, { size: number; mtimeMs: number }> } };
    if (cur.stamp?.generatedBy !== 'server') return false;
    const now = await mastersStamp(dataFilesDir);
    if (JSON.stringify(now) === JSON.stringify(cur.stamp.masters ?? {})) return false;
    log('warn', 'locker.manifest_stale', { path: out, was: cur.stamp.masters, now, note: 'the server\'s game data changed since the manifest was generated: regenerating' });
    refresh = true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      try { await access(out); return false; } catch { /* gone: build it */ }
    }
  }
  // No game data at all (a free-demo or data-less server): nothing to hash, and not an error.
  // This used to reach readdir and log locker.manifest_generate_failed ENOENT at error level
  // on every such boot; the gamedata.detect line already says the data is missing.
  try {
    await access(dataFilesDir);
  } catch {
    log('info', 'locker.manifest_skipped', { from: dataFilesDir, reason: 'no game data directory' });
    return false;
  }
  try {
    // Hashing a full install is minutes of I/O on first boot and nothing thereafter. Say so,
    // or it reads as a hang.
    log('info', 'locker.manifest_generating', { from: dataFilesDir, note: refresh ? 'game data changed' : 'first boot only' });
    const manifest = { ...await buildVanillaManifest(dataFilesDir), stamp: { generatedBy: 'server', masters: await mastersStamp(dataFilesDir) } };
    if (manifest.files.length === 0) {
      log('warn', 'locker.manifest_empty', { from: dataFilesDir,
        reason: 'no game files found — uploads will be refused until a manifest exists' });
      return false;
    }
    // The world process and the front door both run this and neither sees the file until one
    // finishes, so on a fresh server they generate concurrently. Write to a private temp path
    // and rename: rename is atomic, so a reader sees either no file or a complete one, never
    // two interleaved writes of the same JSON.
    const tmp = `${out}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(manifest, null, 2) + '\n');
    await rename(tmp, out);
    log('info', 'locker.manifest_generated', { path: out, files: manifest.files.length });
    return true;
  } catch (err) {
    log('error', 'locker.manifest_generate_failed', { error: String(err) });
    return false;
  }
}

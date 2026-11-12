// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Finding the game data inside an uploaded mod tree (an archive's listing or a dropped folder).
// Nexus has no packaging standard for Morrowind, so this does the "find the folder with Meshes
// and Textures in it" step, and where the answer is ambiguous it returns every option. Pure:
// a listing in, candidates out.

import { ARCHIVE_EXT, codePointCompare, PLUGIN_EXT } from './kinds';
import { baseOf, dirOf } from './path';

/**
 * Folder names Morrowind itself uses inside Data Files. A directory holding one of these is
 * a data folder even with no plugin at all.
 */
const VANILLA_DIRS = new Set([
  'meshes', 'textures', 'icons', 'sound', 'bookart', 'fonts', 'music', 'splash', 'video',
  'scripts', 'shaders', 'mwse', 'distantland',
]);

/** Never data, whatever else they contain. */
const IGNORED_DIRS = new Set(['fomod', '__macosx', 'docs', 'optional files']);

export interface Candidate {
  /** Path inside the tree. '' means the root itself is the data folder. */
  path: string;
  plugins: string[];
  archives: string[];
  /** Vanilla-shaped asset directories directly inside this folder. */
  assetDirs: string[];
  files: number;
  bytes: number;
}

/** One entry of a tree listing: forward-slash path relative to the tree root. */
export interface Listed { path: string; size: number; isDir: boolean }

/**
 * Which folders in this archive look like game data.
 *
 * THE ANCESTOR RULE IS THE WHOLE ALGORITHM: a folder qualifies when it directly contains a
 * plugin, an archive or a vanilla-shaped asset directory, AND no folder above it already
 * qualified. That single condition produces the right answer for every shape these archives
 * come in:
 *
 *   root has Foo.esp + Meshes/          -> one candidate at the root; the subfolders are its
 *                                          CONTENT, not alternatives to it
 *   root has only 00 Core/ + 01 Opt/    -> two candidates, because the root itself has nothing
 *   MyMod/Data Files/Foo.esp            -> one candidate, however deeply it is buried
 *   root has Meshes/ AND Extra/Foo.esp  -> one candidate at the root. Conservative on purpose:
 *                                          it is one data folder with an extra subfolder, and
 *                                          the operator can see the file list and say otherwise.
 */
export interface FindOpts {
  /** Sort names with codePointCompare instead of String.localeCompare. localeCompare is the
   *  server's historical order and stays the default (it already differs from a code-point
   *  order for plain ASCII: ICU puts '_' before digits and 'a' before 'B'), but its answer
   *  depends on the ICU build, so the browser passes true to get the same order everywhere. */
  deterministic?: boolean;
}

export function findDataFolders(entries: Listed[], opts: FindOpts = {}): Candidate[] {
  const cmp = opts.deterministic ? codePointCompare : (a: string, b: string): number => a.localeCompare(b);
  const skipped = (p: string): boolean =>
    p.split('/').some((s) => IGNORED_DIRS.has(s.toLowerCase()) || s.startsWith('.'));

  // What each directory holds DIRECTLY. Every directory in the archive gets an entry, including
  // ones that only ever appear as a parent, so the ancestor walk below cannot miss a level.
  const direct = new Map<string, { plugins: string[]; archives: string[]; subDirs: Set<string> }>();
  const touch = (d: string): NonNullable<ReturnType<typeof direct.get>> => {
    let e = direct.get(d);
    if (!e) { e = { plugins: [], archives: [], subDirs: new Set() }; direct.set(d, e); }
    return e;
  };
  touch('');

  for (const e of entries) {
    if (skipped(e.path)) continue;
    const parent = dirOf(e.path);
    const name = baseOf(e.path);
    if (e.isDir) {
      touch(e.path);
      touch(parent).subDirs.add(name);
    } else {
      const p = touch(parent);
      if (PLUGIN_EXT.test(name)) p.plugins.push(name);
      else if (ARCHIVE_EXT.test(name)) p.archives.push(name);
    }
    // Intermediate directories are not always listed as their own entries, so walk the path up
    // and register each level. Without this, "a/b/c.esp" leaves "a" unknown and the ancestor
    // check below cannot see it.
    let cur = parent;
    while (cur !== '') {
      const up = dirOf(cur);
      touch(cur);
      touch(up).subDirs.add(baseOf(cur));
      cur = up;
    }
  }

  const qualifies = (d: string): boolean => {
    const e = direct.get(d);
    if (!e) return false;
    if (e.plugins.length > 0 || e.archives.length > 0) return true;
    for (const s of e.subDirs) if (VANILLA_DIRS.has(s.toLowerCase())) return true;
    return false;
  };

  const hasQualifyingAncestor = (d: string): boolean => {
    let cur = dirOf(d);
    for (;;) {
      if (qualifies(cur)) return true;
      if (cur === '') return false;
      cur = dirOf(cur);
    }
  };

  const out: Candidate[] = [];
  for (const d of [...direct.keys()].sort()) {
    if (skipped(d) || !qualifies(d)) continue;
    if (d !== '' && hasQualifyingAncestor(d)) continue;
    const e = direct.get(d)!;
    const prefix = d === '' ? '' : `${d}/`;
    let files = 0;
    let bytes = 0;
    for (const f of entries) {
      if (f.isDir || skipped(f.path)) continue;
      if (d === '' || f.path.startsWith(prefix)) { files++; bytes += f.size; }
    }
    out.push({
      path: d,
      plugins: e.plugins.sort(cmp),
      archives: e.archives.sort(cmp),
      assetDirs: [...e.subDirs].filter((s) => VANILLA_DIRS.has(s.toLowerCase())).sort(),
      files,
      bytes,
    });
  }

  // Most likely first: something with a plugin, then the biggest. The operator reads top-down and
  // the thing they almost certainly want should not be third.
  out.sort((a, b) => (b.plugins.length > 0 ? 1 : 0) - (a.plugins.length > 0 ? 1 : 0)
    || b.files - a.files || cmp(a.path, b.path));
  return out;
}


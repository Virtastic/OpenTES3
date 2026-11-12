// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// File access as an interface the caller implements: node:fs on the server, OPFS / IndexedDB /
// a dropped FileSystemDirectoryHandle in the browser. The module itself never touches a disk.

import { parseMasters, TES3_HEAD, tes3BodySize } from './esm';
import { joinPath } from './path';
import type { Listed } from './roots';

export interface ModFsEntry { name: string; isDir: boolean; size: number }

export interface ModFs {
  /** Direct children of `dir` ('' = the root). */
  list(dir: string): Promise<ModFsEntry[]>;
  /** `len` bytes from `start` (default: the whole file). May return fewer at EOF. */
  read(path: string, start?: number, len?: number): Promise<Uint8Array>;
}

/** A plugin's masters, reading only its header. [] on any read failure or non-TES3 file. */
export async function readPluginMasters(fs: ModFs, path: string): Promise<string[]> {
  try {
    const head = await fs.read(path, 0, TES3_HEAD);
    const size = tes3BodySize(head);
    if (size === null) return [];
    const body = await fs.read(path, TES3_HEAD, size);
    const all = new Uint8Array(TES3_HEAD + body.length);
    all.set(head.subarray(0, TES3_HEAD));
    all.set(body, TES3_HEAD);
    return parseMasters(all);
  } catch {
    return [];
  }
}

/** The whole tree under `root` as a flat listing (paths relative to root), for findDataFolders
 *  and the conflict file lists. Directories are listed too. */
export async function listTree(fs: ModFs, root = ''): Promise<Listed[]> {
  const out: Listed[] = [];
  const walk = async (rel: string): Promise<void> => {
    for (const e of await fs.list(joinPath(root, rel))) {
      const path = rel === '' ? e.name : `${rel}/${e.name}`;
      out.push({ path, size: e.isDir ? 0 : e.size, isDir: e.isDir });
      if (e.isDir) await walk(path);
    }
  };
  await walk('');
  return out;
}

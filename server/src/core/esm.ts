// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Which files a plugin needs loaded before it.
//
// WHY THIS EXISTS. A plugin declares its masters in its own header, and OpenMW ABORTS at startup
// when one is missing — not "skips the mod", aborts. From the player's side that is a black
// screen with no message. So the dashboard has to be able to say "switching this off will break
// that" BEFORE the save, and the browser has to be able to drop a plugin whose master did not
// make it rather than emit a content= line that kills the boot.
//
// Only the header is read: the first record of a .esm/.esp is TES3, and the masters are in it.
// Nothing here parses game records, and it must not start to — that is a different project and
// core/manifest.ts already explains why a server-side content list cannot be authoritative.

import { closeSync, openSync, readSync } from 'node:fs';
import { parseMasters, TES3_HEAD, tes3BodySize } from '../modlib';

// The parsing is src/modlib/esm.ts (bytes in, shared with the browser); this reads the bytes.

/**
 * The masters a plugin declares, in the order it declares them.
 *
 * Returns [] for anything unreadable, truncated, or not a TES3 file. A plugin we cannot parse
 * is reported as depending on nothing, which is the safe direction: it means no false warning
 * about a dependency that may not exist, and the engine remains the final authority either way.
 */
export function readMasters(path: string): string[] {
  let fd: number;
  try { fd = openSync(path, 'r'); } catch { return []; }
  try {
    const head = Buffer.alloc(TES3_HEAD);
    if (readSync(fd, head, 0, TES3_HEAD, 0) < TES3_HEAD) return [];
    const size = tes3BodySize(head);
    if (size === null) return [];
    const all = Buffer.alloc(TES3_HEAD + size);
    head.copy(all, 0);
    const got = readSync(fd, all, TES3_HEAD, size, TES3_HEAD);
    return parseMasters(all.subarray(0, TES3_HEAD + got));
  } catch {
    return [];
  } finally {
    closeSync(fd);
  }
}

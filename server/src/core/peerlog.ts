// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1639: THE SIMULATOR'S OWN LOG FILE HAD NO LIMIT. The engine writes <peer-config>/openmw.log for as long as
// it runs and starts it again only when it is started again. Live that was 0.43 MB for each hour somebody played, and
// a script error repeated for each actor and frame has no bound at all (the server folds repeats in ITS log, simpeer.ts;
// the engine does not). The lines are in the server's log as well.
//
// The engine keeps the file open, so it cannot be moved away. Emptied in place it goes on at its old position: the file
// then looks as long as before but holds nothing in front of that (a hole), so the blocks are what is counted here.
import { open, stat, truncate, writeFile } from 'node:fs/promises';
import { log } from '../log';

export const PEER_LOG_MAX = 64 * 1024 * 1024;
const PEER_LOG_KEEP = 8 * 1024 * 1024;

/** Over `max` bytes on the disk: the last `keep` go to <path>.1 (one, replaced each time) and the file is emptied. */
export async function trimPeerLog(path: string, max = PEER_LOG_MAX, keep = PEER_LOG_KEEP): Promise<boolean> {
  const st = await stat(path).catch(() => undefined);
  if (!st?.isFile() || st.blocks * 512 <= max) return false;
  try {
    const f = await open(path);
    try {
      const tail = Buffer.alloc(Math.min(keep, st.size));
      const { bytesRead } = await f.read(tail, 0, tail.length, st.size - tail.length);
      await writeFile(`${path}.1`, tail.subarray(0, bytesRead));
    } finally { await f.close(); }
  } catch (err) { log('warn', 'simpeer.log_tail_failed', { error: String(err) }); } // a full disk: emptying it matters more
  await truncate(path, 0);
  log('info', 'simpeer.log_trimmed', { bytes: st.blocks * 512 });
  return true;
}

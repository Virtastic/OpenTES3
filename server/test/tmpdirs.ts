// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-677: TEST TEMP DIRS CLEAN THEMSELVES UP. Every test made its data dir with mkdtempSync and
// nothing removed it. On the build machine /tmp is tmpfs (RAM), and what a test writes there is
// charged to the memory cgroup of the run (omw-tests.slice, ci/capped.sh) and STAYS charged after
// the process exits: one full `npm test` left about 3,000 directories (about 2 GB), and after
// seven runs the slice's 16 GB were gone and every capped run was OOM-killed (2026-11-16).
//
// tmpDir(prefix) is mkdtempSync(join(tmpdir(), prefix)) plus a record of the directory; every
// recorded directory is removed when the process exits (node:test runs each file in its own
// process, so a file's directories live for that file's run only). Removal is best effort: a
// process killed with SIGKILL (the OOM killer) or by an unhandled signal runs no exit hook.
//
// OMW_KEEP_TEST_DIRS=1 keeps everything, to read a failed test's data dir afterwards.
//
// No other imports on purpose: helpers.ts has side effects (OMW_NO_PROBATION), and a test that
// only needs a directory must not pick them up.
import { mkdtempSync, readdirSync, readlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';

const made = new Set<string>();
let hooked = false;

const keep = (): boolean => process.env['OMW_KEEP_TEST_DIRS'] === '1';

function remove(dir: string): void {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort: the next boot clears /tmp */ }
}

function sweep(): void {
  if (keep()) return;
  for (const dir of made) remove(dir);
  made.clear();
}

/** True when this process still holds a file open under `dir` (a running server's sqlite handles,
 *  a log stream). Linux only (/proc); anywhere else the answer is "cannot tell" = true. */
export function tmpDirInUse(dir: string): boolean {
  let fds: string[];
  try { fds = readdirSync('/proc/self/fd'); } catch { return true; }
  const under = dir.endsWith(sep) ? dir : dir + sep;
  for (const fd of fds) {
    let target: string;
    try { target = readlinkSync(`/proc/self/fd/${fd}`); } catch { continue; } // closed meanwhile (the readdir's own fd)
    if (target === dir || target.startsWith(under)) return true;
  }
  return false;
}

/** A fresh directory under the system temp dir, removed when this process exits.
 *
 *  With a test context the directory goes when that test ends instead (t.after). node:test runs
 *  after-hooks in the order they were registered, so a hook registered here runs BEFORE a later
 *  `t.after(() => server.close())`: a directory this process still holds a file open in (the
 *  server under test has not closed its sqlite handles yet) is left for the exit hook, never
 *  pulled from under a running server. */
export function tmpDir(prefix: string, t?: { after(fn: () => unknown): void }): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.add(dir);
  if (!hooked) { hooked = true; process.on('exit', sweep); }
  if (t) t.after(() => { removeTmpDir(dir); });
  return dir;
}

/** Removes one tmpDir() directory now, unless it is kept (OMW_KEEP_TEST_DIRS), was not made by
 *  tmpDir(), or is still in use by this process. Returns whether it was removed. */
export function removeTmpDir(dir: string): boolean {
  if (!made.has(dir) || keep() || tmpDirInUse(dir)) return false;
  made.delete(dir);
  remove(dir);
  return true;
}

/** The directories tmpDir() made in this process that are still due for removal. */
export function liveTmpDirs(): string[] { return [...made]; }

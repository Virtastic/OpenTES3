// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3495: a disk that does not take ONE plain write for a while (persiststall.test.ts slows only fsync). An LD_PRELOAD
// shim: as soon as the file OMW_WRITE_ARM exists, the next write to a file whose name ends in OMW_WRITE_FILE sleeps
// OMW_WRITE_MS, and the arm is gone. Not on Linux, or no C compiler (the image's build stage has none): `why` says so.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDataDir } from './helpers';

const SHIM = `#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>
static void held(int fd) {
  const char *arm = getenv("OMW_WRITE_ARM"), *end = getenv("OMW_WRITE_FILE"), *ms = getenv("OMW_WRITE_MS");
  if (!arm || !end || !ms || access(arm, F_OK) != 0) return;
  char path[4096], link[64]; snprintf(link, sizeof link, "/proc/self/fd/%d", fd);
  ssize_t n = readlink(link, path, sizeof path - 1); if (n <= 0) return;
  path[n] = 0; size_t e = strlen(end);
  if ((size_t)n < e || strcmp(path + n - e, end) != 0 || unlink(arm) != 0) return;
  long d = atol(ms); struct timespec t = { d / 1000, (d % 1000) * 1000000L }; nanosleep(&t, 0);
}
ssize_t write(int fd, const void *b, size_t n) { static ssize_t (*r)(int, const void *, size_t); if (!r) r = dlsym(RTLD_NEXT, "write"); held(fd); return r(fd, b, n); }
ssize_t pwrite(int fd, const void *b, size_t n, off_t o) { static ssize_t (*r)(int, const void *, size_t, off_t); if (!r) r = dlsym(RTLD_NEXT, "pwrite"); held(fd); return r(fd, b, n, o); }
ssize_t pwrite64(int fd, const void *b, size_t n, off_t o) { static ssize_t (*r)(int, const void *, size_t, off_t); if (!r) r = dlsym(RTLD_NEXT, "pwrite64"); held(fd); return r(fd, b, n, o); }
`;

function build(): { so?: string; why?: string } {
  if (process.platform !== 'linux') return { why: 'LD_PRELOAD shim: Linux only' };
  const dir = tmpDataDir(), src = join(dir, 'writewait.c'), so = join(dir, 'writewait.so');
  writeFileSync(src, SHIM);
  for (const cc of ['cc', 'gcc', 'clang']) {
    if (spawnSync(cc, ['-shared', '-fPIC', '-O2', '-o', so, src, '-ldl']).status === 0 && existsSync(so)) return { so };
  }
  return { why: 'no C compiler for the slow-disk shim' };
}
export const writeWait = build();

/** Runs fixtures/slowwrite3495.ts; without the shim (none could be built) nothing is held. */
export function slowRun(mode: string, dir: string, file: string, ms: number): { status: number | null; err: string; result?: Record<string, unknown> } {
  const server = fileURLToPath(new URL('..', import.meta.url));
  const r = spawnSync(process.execPath, ['--import', 'tsx', join(server, 'test', 'fixtures', 'slowwrite3495.ts'), mode, dir], {
    cwd: server, encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, ...(writeWait.so ? { LD_PRELOAD: writeWait.so, OMW_WRITE_ARM: join(dir, 'arm'), OMW_WRITE_FILE: file, OMW_WRITE_MS: String(ms) } : {}) },
  });
  const line = r.stderr.split('\n').find((l) => l.startsWith('RESULT '));
  return { status: r.status, err: r.stderr.slice(-1500), ...(line ? { result: JSON.parse(line.slice(7)) as Record<string, unknown> } : {}) };
}

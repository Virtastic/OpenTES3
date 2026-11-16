// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-677: the child of test/tmpdirs.test.ts. A small test file run in its own process with a
// private TMPDIR: it makes directories the way the suite does (a server on a tmpDataDir, a bare
// tmpDir, one with a test context) and writes what it made to OMW_TMPDIRS_REPORT. The parent
// checks what is left of them after this process has exited.
import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, existsSync, openSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../../src/server';
import { tmpDataDir } from '../helpers';
import { liveTmpDirs, removeTmpDir, tmpDir, tmpDirInUse } from '../tmpdirs';

const MODE = process.env['OMW_TMPDIRS_MODE'] ?? 'clean';
const KEEP = process.env['OMW_KEEP_TEST_DIRS'] === '1';
const PROC = existsSync('/proc/self/fd');
const made: string[] = [];
const note = (d: string): string => { made.push(d); return d; };

test('a server on a tmpDataDir: the directory outlives the test, not the process', async (t) => {
  const dataDir = note(tmpDataDir());
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'tmpdirs-child' } } });
  t.after(() => server.close());
  await server.flush();
  assert.ok(existsSync(dataDir));
  // A running server has files open in its data dir, so an early removal is refused.
  if (PROC) assert.equal(tmpDirInUse(dataDir), true, 'the server holds nothing open in its data dir');
  assert.equal(removeTmpDir(dataDir), false, 'the data dir was pulled from under a running server');
  assert.ok(existsSync(dataDir));
});

test('with a test context the directory goes with the test, unless it is still open', async (t) => {
  let early = '';
  let held = '';
  await t.test('inner', (st) => {
    early = note(tmpDir('omw-tmpdirs-early-', st));
    writeFileSync(join(early, 'f'), 'x');
    // Registered BEFORE the hook that closes the file, as tmpDataDir(t) is before server.close().
    held = note(tmpDir('omw-tmpdirs-held-', st));
    const fd = openSync(join(held, 'f'), 'w');
    st.after(() => closeSync(fd));
  });
  assert.equal(existsSync(held), true, 'a directory with an open file was removed');
  if (PROC && !KEEP) assert.equal(existsSync(early), false, 'the context did not remove the directory');
  else assert.equal(existsSync(early), true);
});

test('a bare tmpDir with files in it; a path tmpDir did not make is never removed', () => {
  const d = note(tmpDir('omw-tmpdirs-bare-'));
  writeFileSync(join(d, 'a.bin'), Buffer.alloc(4096));
  assert.ok(liveTmpDirs().includes(d));
  assert.equal(removeTmpDir(process.cwd()), false);
  assert.ok(existsSync(process.cwd()));
});

test('report', () => {
  writeFileSync(process.env['OMW_TMPDIRS_REPORT']!, JSON.stringify({ made, live: liveTmpDirs() }));
  if (MODE === 'fail') assert.fail('failing on purpose: the directories go all the same');
});

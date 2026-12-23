// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1639: the simulator's own log is held to a size while the simulator writes on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, openSync, readFileSync, statSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { trimPeerLog } from '../src/core/peerlog';
import { tmpDir } from './tmpdirs';

test('finding 1639: the log of a running simulator is emptied in place, its end is kept', async () => {
  const p = join(tmpDir('peerlog-'), 'openmw.log'), fd = openSync(p, 'w'); // as the engine: open, not appending, never closed
  const line = (n: number): string => `line ${n} ${'x'.repeat(1000)}\n`;
  for (let i = 0; i < 1000; i++) writeSync(fd, line(i));
  assert.equal(await trimPeerLog(p, 4 << 20, 64 << 10), false, 'under the limit nothing happens');
  for (let i = 1000; i < 5000; i++) writeSync(fd, line(i));
  assert.equal(await trimPeerLog(p, 4 << 20, 64 << 10), true);
  assert.ok(readFileSync(`${p}.1`, 'utf8').endsWith(line(4999)), 'the last lines are kept');
  assert.ok(statSync(`${p}.1`).size <= 64 << 10);
  for (let i = 5000; i < 5010; i++) writeSync(fd, line(i)); // the engine writes on where it was
  assert.ok(statSync(p).blocks * 512 < 1 << 20, `${statSync(p).blocks * 512} bytes on the disk`);
  assert.ok(readFileSync(p, 'latin1').endsWith(line(5009)), 'and nothing it says is lost');
  assert.equal(await trimPeerLog(p, 4 << 20, 64 << 10), false, 'the hole does not count');
  closeSync(fd);
});

// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-804 (s178, gate run rc1 on 31b30b2e): after a SHUTDOWN the redials pass through 'Connecting'
// for a few ms; the page's poll took that as "back in" and cleared the restart flag, so the screen
// flipped to "Reconnected." and then "Connection lost". The flag may clear only on 'Joined', and a
// flagged restart holds the screen for anything short of 'Joined'.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PAGE = join(import.meta.dirname, '..', '..', 'play', 'index.html');

test('the restart notice holds until Joined and clears its flags only on Joined', { skip: !existsSync(PAGE) && 'play/ is absent' }, () => {
  const src = readFileSync(PAGE, 'utf8');
  const hold = src.match(/var wantHold = ([^;]+);/);
  assert.ok(hold, 'the poll computes wantHold');
  srcMatch(hold![1] ?? '', /restartFlagged && mpSt !== 'Joined'/, 'a flagged restart holds the screen short of Joined');
  const clears = [...src.matchAll(/window\.omw\.state\.serverRestarting = ''/g)];
  assert.ok(clears.length >= 1, 'the flag is cleared somewhere');
  for (const c of clears) {
    const before = src.slice(Math.max(0, c.index! - 120), c.index!);
    srcMatch(before, /mpSt === 'Joined'/, 'every clear of the restart flag is guarded by Joined');
  }
});

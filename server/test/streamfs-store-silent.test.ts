// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 883: Chrome sometimes never answers the opening of a file in the origin's file store. The boot's
// download waited for that answer until its cap of three minutes (4 of 12 boots on 2026-12-22, each idle for
// 180 s with every byte there), and a cell prefetch that met one never ended, so no later cell was fetched
// ahead. Runs the real worker source (streamfsline.ts).

import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, line, skip } from './streamfsline';

for (const [what, silent] of [['the data file', /\.dat$/], ['the flag file', /\.map$/]] as const) {
  test(`finding 883: the boot goes on when the store never answers for ${what}`, { skip }, async () => {
    const l = line(100, [], silent);
    const t = l.now();
    l.preload([0, CHUNK, 2 * CHUNK]);
    await l.wait(170_000);
    const end = l.said.find((m) => m.preload && m.end);
    assert.ok(end, 'the download never ended');
    assert.equal(l.said.filter((m) => m.preload && m.buf).length, 3, 'every piece reached the page');
    const last = l.requests.at(-1)!;
    assert.ok(last.at - t < 5_000, `the last piece was asked for after ${last.at - t} ms`);
  });
}

test('finding 883: a cell prefetch ends too, so the next one is sent', { skip }, async () => {
  const l = line(100, [], /\.dat$/);
  l.prefetch([0], false);
  await l.wait(60_000);
  assert.ok(l.said.find((m) => m.prefetched), 'the prefetch never ended');
});

test('finding 883: the game\'s own read is served by the network, and the store that answers is still used', { skip }, async () => {
  const silent = line(100, [], /\.dat$/);
  const r = await silent.read(0);
  assert.ok(r.ok && r.ms < 3_500, `${r.ms} ms`);
  const l = line(100, []);
  l.preload([0]);
  await l.wait(10_000);
  assert.equal(l.flags[0], 1, 'stored in the file store');
});

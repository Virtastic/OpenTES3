// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-556: staff flags (a day of evidence) and the recent refusals were memory only, so every
// deploy wiped what staff had not read. They now cross a graceful restart, once.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Refusals, FLAG_TTL_MS } from '../src/core/refusals';
import type { Player } from '../src/core/players';

const pl = (accountKey: string): Player =>
  ({ id: 1, name: 'N', accountKey, peer: { sendEvent() {} } } as unknown as Player);

test('flags and recent refusals survive a graceful restart, once; an expired flag does not', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'refusals-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'refusals.json');
  const now = 1_000_000_000_000;

  const before = new Refusals();
  before.refuse(pl('a'), 'inventory_gold', 'implausible', { flag: true, detail: { gold: 90000 }, now });
  before.refuse(pl('a'), 'speed', 'observe', { now });
  before.refuse(pl('b'), 'old', 'implausible', { flag: true, now: now - FLAG_TTL_MS - 1 });
  assert.equal(before.save(file, now + 1000), 1);

  const after = new Refusals();
  assert.equal(after.load(file, now + 2000), 1);
  assert.equal(existsSync(file), false, 'the file is deleted on read');
  const f = after.flags('a', now + 2000);
  assert.equal(f.length, 1);
  assert.equal(f[0]!.check, 'inventory_gold');
  assert.equal((f[0]!.detail as { gold: number }).gold, 90000);
  assert.equal(after.recent('a').length, 2);
  assert.equal(after.flags('b', now + 2000).length, 0);
  assert.equal(new Refusals().load(file, now), 0, 'a later boot finds nothing');

  // A second load of the same file into a process that already holds them (tests): no duplicates.
  before.save(file, now + 1000);
  assert.equal(before.load(file, now + 2000), 0);
  assert.equal(before.flags('a', now + 2000).length, 1);
});

test('garbage loads nothing; an empty surface writes no file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'refusals-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'refusals.json');
  writeFileSync(file, JSON.stringify({ v: 1, flags: [['a', [{ check: 1 }, null]], ['', []]], recent: 'x' }));
  assert.equal(new Refusals().load(file), 0);
  writeFileSync(file, 'nope');
  assert.equal(new Refusals().load(file), 0);
  writeFileSync(file, '{}');
  assert.equal(new Refusals().save(file), 0);
  assert.equal(existsSync(file), false);
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-547: the OT3-513 departures ledger was memory only, so a deploy's announced restart was a
// window to give a stack away and declare the old pack back in the next process unseen. The
// live entries now cross a graceful restart: once, inside the window, never replayed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Departures, DEPARTURE_MS } from '../src/core/departures';
import type { Player } from '../src/core/players';

const pl = (charId: string): Player => ({ id: 1, name: 'N', charId, accountKey: 'acct' } as unknown as Player);

test('a departure survives a graceful restart and the redeclare is judged in the next process', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'depart-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'departures.json');
  const now = 1_000_000_000_000;

  const before = new Departures();
  before.mode = 'enforce';
  before.depart(pl('c1'), 'Daedric_Longsword', 1, now);
  before.depart(pl('c2'), 'gold_001', 500, now - DEPARTURE_MS - 1); // outside the window: not kept
  assert.equal(before.save(file, now + 1000), 1);

  const after = new Departures();
  after.mode = 'enforce';
  assert.equal(after.load(file, now + 5000), 1);
  assert.equal(existsSync(file), false, 'the file is deleted on read');
  assert.equal(after.outstanding(pl('c1'), 'daedric_longsword', now + 5000), 1, 'still outstanding (id case-folded)');
  assert.equal(after.judge(pl('c1'), 'daedric_longsword', 1, 'none', now + 5000), 1, 'the redeclare is refused in enforce');
  assert.equal(after.outstanding(pl('c2'), 'gold_001', now + 5000), 0);
  assert.equal(new Departures().load(file, now), 0, 'a later boot finds nothing');
});

test('without the file (the old behaviour) the next process cannot see it; garbage loads nothing', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'depart-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'departures.json');
  const now = 1_000_000_000_000;
  const fresh = new Departures();
  fresh.mode = 'enforce';
  assert.equal(fresh.judge(pl('c1'), 'daedric_longsword', 1, 'none', now), 0);

  writeFileSync(file, JSON.stringify({ v: 1, chars: [['', [['x', 1, now]]], ['c3', [['y', -2, now], ['z', 1, 'soon'], ['w', 2, now]]]] }));
  const d = new Departures();
  assert.equal(d.load(file, now), 1, 'only the well-formed entry');
  assert.equal(d.outstanding(pl('c3'), 'w', now), 2);
  writeFileSync(file, 'not json');
  assert.equal(new Departures().load(file, now), 0);
  assert.equal(existsSync(file), false);
});

test('an empty ledger writes no file and removes a stale one', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'depart-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'departures.json');
  writeFileSync(file, '{}');
  assert.equal(new Departures().save(file), 0);
  assert.equal(existsSync(file), false);
});

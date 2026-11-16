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

// OT3-673: a crash writes no file, so the next process rebuilds the window's departures from the
// trade ledger (trades.db rows are written with the swap's two docs).
test('after a crash the departures are rebuilt from the trade ledger rows of the window', () => {
  const now = 1_000_000_000_000;
  const rows = [
    { id: 1, ts: now - DEPARTURE_MS - 1, a: { char: 'c1', gave: [{ id: 'old_item', n: 1 }] }, b: { char: 'c2', gave: [] } }, // outside the window
    { id: 2, ts: now - 5000, a: { char: 'c1', gave: [{ id: 'Iron Dagger', n: 1 }] }, b: { char: 'c2', gave: [{ id: 'iron longsword', n: 1 }] } },
    { id: 3, ts: now - 4000, a: { char: 'c2', gave: [{ id: 'iron dagger', n: 1 }] }, b: { char: 'c3', gave: [] } }, // c2 passes it on
    { id: 4, ts: now - 3000, a: { char: 'c3', gave: [{ id: 'gold_001', n: 300 }] }, b: { char: 'c1', gave: [] } },
    { id: 5, ts: now - 2500, a: { char: 'c1', gave: [{ id: 'gold_001', n: 100 }] }, b: { char: 'c3', gave: [] } }, // 100 of it goes back
    { id: 0, ts: now - 2000, reason: 'charge: travel', a: { char: 'c1', gave: [{ id: 'gold_001', n: 40 }] }, b: { char: 'server:travel', gave: [] } },
    { id: 0, ts: now - 1000, reason: 'restore: ticket 12', a: { char: 'staff', gave: [{ id: 'ebony_shield', n: 1 }] }, b: { char: 'c2', gave: [] } },
    { id: 0, ts: now - 900, key: 'h:1', a: { char: 'server:helper', gave: [{ id: 'gold_001', n: 50 }] }, b: { char: 'c2', gave: [] } },
    null, { id: 9, ts: 'x' }, { id: 9, ts: now, a: { char: 'c9', gave: [{ id: 'bad', n: -1 }, { id: '', n: 1 }] } },
  ];
  const d = new Departures();
  d.mode = 'enforce';
  assert.ok(d.rebuild(rows as never, now) > 0);
  assert.equal(d.outstanding(pl('c1'), 'iron dagger', now), 1, 'the giver\'s dagger is outstanding');
  assert.equal(d.outstanding(pl('c1'), 'old_item', now), 0);
  assert.equal(d.outstanding(pl('c2'), 'iron longsword', now), 1);
  assert.equal(d.outstanding(pl('c2'), 'iron dagger', now), 1, 'received (nothing to net), then given on');
  assert.equal(d.outstanding(pl('c3'), 'gold_001', now), 200, '300 given, 100 came back by a trade');
  assert.equal(d.outstanding(pl('c1'), 'gold_001', now), 140, 'the trade give and the server charge');
  assert.equal(d.outstanding(pl('staff'), 'ebony_shield', now), 0, 'a staff restoration took nothing from a pack');
  assert.equal(d.outstanding(pl('c9'), 'bad', now), 0);
  // The redeclare is judged in the new process.
  assert.equal(d.judge(pl('c1'), 'iron dagger', 1, 'none', now), 1);

  // A character this process already holds entries for is not counted twice; off rebuilds nothing.
  assert.equal(d.rebuild(rows as never, now), 0);
  assert.equal(d.outstanding(pl('c3'), 'gold_001', now), 200);
  const off = new Departures();
  off.mode = 'off';
  assert.equal(off.rebuild(rows as never, now), 0);
});

test('the server\'s close keeps an empty file: a clean stop with nothing outstanding is not a crash', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'depart-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'departures.json');
  assert.equal(new Departures().save(file, 1_000_000_000_000, true), 0);
  assert.equal(existsSync(file), true);
  assert.equal(new Departures().load(file), 0);
  assert.equal(existsSync(file), false, 'read once');
});

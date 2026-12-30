// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3495: a commit that held the event loop is in the log, with its database. Only its name: the loop still waits for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { openDb, tx } from '../src/persist/sqlite';
import { recentLogs } from '../src/log';
import { tmpDataDir } from './helpers';
import { slowRun, writeWait } from './writewait';

test('OT3-3495: the disk holds a commit for 1.5 s: one line names the database and the time, and no value of the row', { skip: writeWait.why ?? false }, (t) => {
  const r = slowRun('commit', tmpDataDir(t), 'things.db-wal', 1_500);
  assert.ok(r.result, `the child reported (status ${r.status}): ${r.err}`);
  const lines = r.result.lines as Record<string, unknown>[];
  assert.equal(r.result.kept, 2, 'the row is there');
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0]!.level, lines[0]!.db, lines[0]!.op], ['warn', 'things.db', 'COMMIT']);
  assert.ok((lines[0]!.ms as number) >= 1_400, String(lines[0]!.ms));
  assert.ok(!JSON.stringify(lines).includes('Hazel'));
});

test('OT3-3495: a room saved on its own is a commit without a BEGIN (its savepoint): it is named too', { skip: writeWait.why ?? false }, (t) => {
  const r = slowRun('room', tmpDataDir(t), 'world.db-wal', 1_500);
  assert.ok(r.result, `the child reported (status ${r.status}): ${r.err}`);
  const lines = r.result.lines as Record<string, unknown>[];
  assert.deepEqual(lines.map((e) => [e.db, e.op]), [['world.db', 'RELEASE']]);
  assert.ok((lines[0]!.ms as number) >= 1_400, String(lines[0]!.ms));
});

test('OT3-3495: a write outside a transaction is a commit too; quick ones say nothing; results and errors come through', (t) => {
  const db = openDb(join(tmpDataDir(t), 'single.db'), [{ name: 'one', up: (d) => d.exec('CREATE TABLE t (n INTEGER PRIMARY KEY)') }]);
  const mine = (): Record<string, unknown>[] => recentLogs(500, 'sqlite.slow_commit').filter((e) => e.db === 'single.db');
  db.function('slow', () => { const until = performance.now() + 600; while (performance.now() < until) { /* the disk's part */ } return 7; });
  assert.equal(Number(db.prepare('INSERT INTO t (n) VALUES (?)').run(1).changes), 1);
  assert.throws(() => tx(db, () => { db.prepare('INSERT INTO t (n) VALUES (?)').run(2); db.prepare('INSERT INTO t (n) VALUES (?)').run(1); }), /UNIQUE/);
  assert.equal((db.prepare('SELECT count(*) AS n FROM t').get() as { n: number }).n, 1, 'and it was undone');
  assert.equal(mine().length, 0);
  db.prepare('INSERT INTO t (n) VALUES (slow())').run();
  assert.deepEqual(mine().map((e) => e.op), ['INSERT']);
  db.close();
});

test('OT3-3495: at most one line per database in 10 s; the others are counted, also when no slow one follows', async () => {
  const { SlowWrites } = await import('../src/persist/sqlite');
  const said: Record<string, unknown>[] = [], timers: { at: number; fn: () => void }[] = [];
  let now = 0;
  const s = new SlowWrites((f) => said.push(f), () => now, (fn, ms) => timers.push({ at: now + ms, fn }));
  s.note('players.db', 'COMMIT', 499);
  s.note('players.db', 'COMMIT', 800);
  for (now = 1_000; now <= 4_000; now += 1_000) s.note('players.db', 'COMMIT', now);
  s.note('world.db', 'COMMIT', 600); // its own count
  assert.deepEqual(said, [{ db: 'players.db', op: 'COMMIT', ms: 800, n: 1 }, { db: 'world.db', op: 'COMMIT', ms: 600, n: 1 }]);
  assert.deepEqual(timers.map((x) => x.at), [10_000]);
  now = 10_000; timers[0]!.fn();
  assert.deepEqual(said[2], { db: 'players.db', op: 'several', ms: 4_000, n: 4 });
  now = 12_000; s.note('players.db', 'COMMIT', 700); // 2 s after that line: counted
  assert.equal(said.length, 3);
  now = 20_000; timers[1]!.fn();
  assert.deepEqual(said[3], { db: 'players.db', op: 'several', ms: 700, n: 1 });
  s.note('world.db', 'COMMIT', 900); // long after its first line: said at once
  now = 21_000; s.note('world.db', 'COMMIT', 2_000);
  now = 31_000; s.note('world.db', 'COMMIT', 500); // before the late timer: nothing is lost
  assert.deepEqual(said.slice(4), [{ db: 'world.db', op: 'COMMIT', ms: 900, n: 1 }, { db: 'world.db', op: 'several', ms: 2_000, n: 2 }]);
  timers[2]!.fn();
  assert.equal(said.length, 6);
});

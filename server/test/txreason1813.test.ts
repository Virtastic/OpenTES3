// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1813: a write that fails because the disk is full says so. SQLite undoes the transaction itself then, and the
// ROLLBACK that followed threw "no transaction is active", which is what the log named as the reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { openDb, tx } from '../src/persist/sqlite';
import { tmpDir } from './tmpdirs';

test('finding 1813: a full disk is named, and the store works again when there is room', () => {
  const db = openDb(join(tmpDir('txreason-'), 'a.db'), [{ name: '001', up: (d) => d.exec('CREATE TABLE t (v)') }]);
  const fill = (n: number) => () => { for (let i = 0; i < n; i++) db.prepare('INSERT INTO t VALUES (randomblob(9000))').run(); };
  db.exec('PRAGMA max_page_count = 40'); // SQLite's own "disk full"
  assert.throws(() => tx(db, fill(100)), /database or disk is full/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM t').get()!.n, 0, 'nothing of it stays');
  db.exec('PRAGMA max_page_count = 100000');
  tx(db, fill(100));
  assert.equal(db.prepare('SELECT count(*) AS n FROM t').get()!.n, 100);
  assert.throws(() => tx(db, () => { db.exec('DELETE FROM t'); throw new Error('mine'); }), /mine/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM t').get()!.n, 100, 'any other failure is undone as before');
  db.close();
});

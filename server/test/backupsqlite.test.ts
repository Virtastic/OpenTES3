// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-305: tools/backup-sqlite.mjs snapshots EVERY sqlite store of the data dir, social.sqlite
// included (a WAL database, which was copied raw with its -wal/-shm while the server wrote).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('a live WAL social.sqlite is backed up as a consistent image, without its -wal/-shm', () => {
  const base = mkdtempSync(join(tmpdir(), 'bk-sqlite-'));
  const data = join(base, 'data');
  mkdirSync(data);
  const open = (f: string) => {
    const db = new DatabaseSync(join(data, f));
    db.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE t (v TEXT)');
    for (let i = 0; i < 50; i++) db.prepare('INSERT INTO t VALUES (?)').run(`row${i}`);
    return db;
  };
  // Held open, nothing checkpointed: the rows live only in the -wal file.
  const social = open('social.sqlite');
  const players = open('players.db');
  try {
    assert.ok(readdirSync(data).includes('social.sqlite-wal'));
    const out = join(base, 'backups');
    const r = spawnSync(process.execPath, ['tools/backup-sqlite.mjs', '--data', data, '--out', out], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /backup ok: 2 dbs/);
    const x = join(base, 'x');
    mkdirSync(x);
    const archive = readdirSync(out).find((f) => f.endsWith('.tar.gz'))!;
    // OT3-322: accounts and the gateway token are in there: owner-only.
    assert.equal(statSync(out).mode & 0o777, 0o700, 'backup dir is 700');
    assert.equal(statSync(join(out, archive)).mode & 0o777, 0o600, 'archive is 600');
    assert.equal(spawnSync('tar', ['xzf', join(out, archive), '-C', x]).status, 0);
    assert.deepEqual(readdirSync(x).sort(), ['players.db', 'social.sqlite'], 'no -wal/-shm in the archive');
    for (const f of ['social.sqlite', 'players.db']) {
      const db = new DatabaseSync(join(x, f), { readOnly: true });
      assert.equal((db.prepare('SELECT count(*) AS n FROM t').get() as { n: number }).n, 50, `${f}: every committed row`);
      db.close();
    }
  } finally { social.close(); players.close(); }
});

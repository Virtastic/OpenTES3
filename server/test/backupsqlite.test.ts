// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-305: tools/backup-sqlite.mjs snapshots EVERY sqlite store of the data dir, social.sqlite
// included (a WAL database, which was copied raw with its -wal/-shm while the server wrote).
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('a live WAL social.sqlite is backed up as a consistent image, without its -wal/-shm', () => {
  const base = tmpDir('bk-sqlite-');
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
    srcMatch(r.stdout, /backup ok: 2 dbs/);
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

test('OT3-322: symbolic links in the data dir are skipped, not followed', () => {
  const base = tmpDir('bk-sqlite-');
  const data = join(base, 'data');
  const outside = join(base, 'outside');
  mkdirSync(data);
  mkdirSync(outside);
  writeFileSync(join(outside, 'secret.txt'), 'not part of the data dir\n');
  const outsideDb = new DatabaseSync(join(outside, 'other.db'));
  outsideDb.exec('CREATE TABLE t (v TEXT)');
  outsideDb.close();
  const db = new DatabaseSync(join(data, 'players.db'));
  db.exec('CREATE TABLE t (v TEXT)');
  db.close();
  writeFileSync(join(data, 'chat.log'), 'hello\n');
  symlinkSync(join(outside, 'secret.txt'), join(data, 'link.txt'));
  symlinkSync(join(outside, 'other.db'), join(data, 'link.db'));
  symlinkSync(outside, join(data, 'linkdir'));
  const out = join(base, 'backups');
  const r = spawnSync(process.execPath, ['tools/backup-sqlite.mjs', '--data', data, '--out', out], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  srcMatch(r.stdout, /backup ok: 1 dbs/);
  const x = join(base, 'x');
  mkdirSync(x);
  const archive = readdirSync(out).find((f) => f.endsWith('.tar.gz'))!;
  assert.equal(spawnSync('tar', ['xzf', join(out, archive), '-C', x]).status, 0);
  assert.deepEqual(readdirSync(x).sort(), ['chat.log', 'players.db'], 'no symlink or its target in the archive');
  assert.deepEqual(readdirSync(outside).sort(), ['other.db', 'secret.txt'], 'nothing written outside --out');
  assert.deepEqual(readdirSync(out).filter((f) => !f.endsWith('.tar.gz')), [], 'only the archive under --out');
});

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1810: the hourly backup leaves out what the simulator can make again, and does not stop the simulator's own
// writes to it. A restore keeps the navmesh that is there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

test('finding 1810: the hourly backup leaves the simulator\'s files alone', async () => {
  const base = tmpDir('peerfiles-'), data = join(base, 'data'), peer = join(data, 'worlds', 'w', 'peer-userdata');
  mkdirSync(peer, { recursive: true });
  const db = new DatabaseSync(join(data, 'players.db')); db.exec('PRAGMA journal_mode = WAL; CREATE TABLE t (v); INSERT INTO t VALUES (1)');
  const nav = new DatabaseSync(join(peer, 'navmesh.db')); // the engine sets neither WAL nor a time to wait
  nav.exec('PRAGMA busy_timeout = 0; CREATE TABLE tiles (v); INSERT INTO tiles VALUES (1)');
  writeFileSync(join(data, 'worlds', 'w', 'openmw.log'), 'x'); writeFileSync(join(data, 'worlds', 'w', 'seed.json'), '{}');
  // Why: while a backup copies such a file, a write to it fails at once, and the engine then keeps no tile any more.
  const { snapshotDbs } = await import('../tools/snapshot-dbs.mjs' as string) as { snapshotDbs: (s: string[], d: (s: string) => string, h: object) => Promise<void> };
  let said = '';
  await snapshotDbs([join(peer, 'navmesh.db')], () => join(base, 'copy.db'), { afterPin: () => { try { nav.exec('INSERT INTO tiles VALUES (2)'); } catch (e) { said = String(e); } } });
  assert.match(said, /database is locked/);
  const out = join(base, 'out');
  const r = execFileSync(process.execPath, ['tools/backup-sqlite.mjs', '--data', data, '--out', out], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' });
  assert.match(r, /backup ok: 1 dbs/);
  const files = execFileSync('sh', ['-c', 'tar tzf "$0"/sqlite-*.tar.gz', out], { encoding: 'utf8' });
  assert.match(files, /players\.db/); assert.doesNotMatch(files, /navmesh|openmw\.log/);
  assert.ok(existsSync(join(peer, 'navmesh.db')));
  db.close(); nav.close();
  const archive = execFileSync('sh', ['-c', 'ls "$0"/sqlite-*.tar.gz', out], { encoding: 'utf8' }).trim();
  writeFileSync(join(data, 'worlds', 'w', 'new.json'), '{}');
  execFileSync(process.execPath, ['tools/restore-sqlite.mjs', '--archive', archive, '--data', data, '--apply'], { cwd: join(import.meta.dirname, '..') });
  assert.ok(existsSync(join(data, 'players.db')));
  assert.ok(!existsSync(join(data, 'worlds', 'w', 'new.json')), 'the restore replaced the world folder');
  assert.ok(existsSync(join(peer, 'navmesh.db')), 'and kept what the simulator had computed');
});

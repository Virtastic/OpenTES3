// OT3-1710 (finding 253): the hourly backup refuses to stage its copies when the disk cannot hold
// them plus a reserve, instead of filling the disk under the live worlds' writes.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

test('backup-sqlite refuses when the out disk lacks room for its copies plus the reserve', () => {
  const base = tmpDir('bk-full-');
  const data = join(base, 'data');
  mkdirSync(data);
  const db = new DatabaseSync(join(data, 'players.db'));
  db.exec('CREATE TABLE t (v TEXT); INSERT INTO t VALUES (1)');
  db.close();
  const out = join(base, 'backups');
  const run = (extra: string[]) => spawnSync(process.execPath, ['tools/backup-sqlite.mjs', '--data', data, '--out', out, ...extra], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' });
  const r = run(['--min-free-mb', String(1024 * 1024 * 1024)]); // a petabyte reserve: no disk has it
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /backup REFUSED/);
  assert.equal(readdirSync(out).length, 0, 'no staging dir, no archive');
  assert.ok(!existsSync(join(data, 'backup-status.json')), 'the age alert must still fire');
  const ok = run([]);
  assert.equal(ok.status, 0, ok.stderr);
});

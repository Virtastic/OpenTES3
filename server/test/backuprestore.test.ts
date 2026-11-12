// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-397: the restore drill as a test. tools/backup-sqlite.mjs backs up a data dir whose
// databases are open and written (WAL), the data dir is then changed in every way a server
// changes it, tools/restore-sqlite.mjs puts the archive back, and the data dir must equal the
// backup point: every row, every other file byte for byte, nothing newer left behind.
// Also the off-box age check (backup-sqlite.mjs --verify-ship).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

const SERVER = join(import.meta.dirname, '..');
const tool = (name: string, ...args: string[]) => spawnSync(process.execPath, [`tools/${name}`, ...args], { cwd: SERVER, encoding: 'utf8' });
const isDb = (f: string): boolean => /[.](db|sqlite)$/.test(f);
const DBS = ['players.db', 'accounts.db', 'social.sqlite', 'world/world.db'];

/** Every file under `dir` (relative path -> content), except the directories a restore leaves
 *  alone. A database is read as its rows (with whatever its -wal holds), any other file as its
 *  bytes. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const rel = relative(dir, p);
      if (d === dir && (e.name === 'gamedata' || e.name === 'backups' || e.name === 'backup-status.json' || e.name.startsWith('pre-restore-'))) continue;
      if (e.isDirectory()) { walk(p); continue; }
      if (/-(wal|shm)$/.test(e.name)) continue; // part of its database, read through it below
      if (!isDb(e.name)) { out[rel] = readFileSync(p).toString('base64'); continue; }
      const db = new DatabaseSync(p, { readOnly: true });
      out[rel] = JSON.stringify(db.prepare('SELECT k, v FROM t ORDER BY k').all());
      db.close();
    }
  };
  walk(dir);
  return out;
}

/** A data dir shaped like a server's: WAL databases held open with rows not yet checkpointed,
 *  JSON state files, config.toml, a chat log, the operator's gamedata. */
function seed(): { base: string; data: string; open: Map<string, DatabaseSync> } {
  const base = mkdtempSync(join(tmpdir(), 'bk-restore-'));
  const data = join(base, 'data');
  mkdirSync(join(data, 'world'), { recursive: true });
  mkdirSync(join(data, 'logs'));
  mkdirSync(join(data, 'gamedata'));
  writeFileSync(join(data, 'gamedata', 'placeholder.esm'), 'operator game file\n');
  writeFileSync(join(data, 'config.toml'), '[server]\nmaxPlayers = 30\n');
  writeFileSync(join(data, 'resume-tickets.json'), '{"tickets":["at-backup"]}\n');
  writeFileSync(join(data, 'downed.json'), '{"downs":[]}\n');
  writeFileSync(join(data, 'logs', 'chat-2026-11-16.jsonl'), '{"line":"before the backup"}\n');
  const open = new Map<string, DatabaseSync>();
  for (const f of DBS) {
    const db = new DatabaseSync(join(data, f));
    db.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE t (k INTEGER PRIMARY KEY, v TEXT)');
    for (let i = 0; i < 40; i++) db.prepare('INSERT INTO t VALUES (?, ?)').run(i, `${f} row ${i}`);
    open.set(f, db);
  }
  return { base, data, open };
}

test('backup -> change everything -> restore: the data dir equals the backup point', () => {
  const { base, data, open } = seed();
  const out = join(data, 'backups');
  try {
    assert.ok(existsSync(join(data, 'players.db-wal')), 'rows are only in the -wal: the backup reads a live database');
    const bk = tool('backup-sqlite.mjs', '--data', data, '--out', out);
    assert.equal(bk.status, 0, bk.stderr);
    assert.match(bk.stdout, /backup ok: 4 dbs/);
    const archive = join(out, readdirSync(out).find((f) => f.endsWith('.tar.gz'))!);

    // The backup point: what the data dir held at that moment (read through the live -wal).
    const atBackup = snapshot(data);
    assert.equal(Object.keys(atBackup).length, 8);

    // The server keeps running: rows added, changed and deleted; state files rewritten; a new
    // file, a new database, a deleted file.
    for (const [f, db] of open) {
      db.prepare('INSERT INTO t VALUES (?, ?)').run(1000, `${f} written after the backup`);
      db.prepare('UPDATE t SET v = ? WHERE k = 3').run('changed after the backup');
      db.prepare('DELETE FROM t WHERE k = 7').run();
    }
    writeFileSync(join(data, 'resume-tickets.json'), '{"tickets":["after-backup"]}\n');
    writeFileSync(join(data, 'logs', 'chat-2026-11-16.jsonl'), '{"line":"before the backup"}\n{"line":"after the backup"}\n');
    writeFileSync(join(data, 'logs', 'chat-2026-11-17.jsonl'), '{"line":"a file made after the backup"}\n');
    rmSync(join(data, 'downed.json'));
    const late = new DatabaseSync(join(data, 'world', 'late.db'));
    late.exec('CREATE TABLE t (k INTEGER PRIMARY KEY, v TEXT)');
    late.close();
    assert.notDeepEqual(snapshot(data), atBackup);

    // Without --apply the archive is checked and the data dir is left as it is.
    const before = snapshot(data);
    const dry = tool('restore-sqlite.mjs', '--archive', archive, '--data', data);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /archive ok: 4 dbs, 8 files/);
    assert.deepEqual(snapshot(data), before);
    assert.deepEqual(readdirSync(data).filter((n) => /^([.]restore-|pre-restore-)/.test(n)), []);

    // The server dies without a clean close: the -wal/-shm files stay next to the databases.
    for (const f of DBS) for (const ext of ['-wal', '-shm']) copyFileSync(join(data, f + ext), join(base, f.replace('/', '_') + ext));
    for (const db of open.values()) db.close();
    open.clear();
    for (const f of DBS) for (const ext of ['-wal', '-shm']) copyFileSync(join(base, f.replace('/', '_') + ext), join(data, f + ext));

    const rs = tool('restore-sqlite.mjs', '--archive', archive, '--data', data, '--apply');
    assert.equal(rs.status, 0, rs.stderr);
    assert.match(rs.stdout, /restore ok: 4 dbs, 8 files/);

    // No old -wal/-shm next to a restored database (it would be replayed over it or shadow it).
    const left: string[] = [];
    const scan = (d: string): void => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) { if (!e.name.startsWith('pre-restore-')) scan(join(d, e.name)); } else if (/-(wal|shm|journal)$/.test(e.name)) left.push(e.name); } };
    scan(data);
    assert.deepEqual(left, []);
    // The data dir IS the backup point: same rows, same bytes, the deleted file back, the two
    // newer files gone.
    assert.deepEqual(snapshot(data), atBackup);
    assert.ok(!existsSync(join(data, 'world', 'late.db')) && !existsSync(join(data, 'logs', 'chat-2026-11-17.jsonl')));
    // Left in place: the game files and the backups. Nothing deleted: the replaced data is aside.
    assert.equal(readFileSync(join(data, 'gamedata', 'placeholder.esm'), 'utf8'), 'operator game file\n');
    assert.ok(existsSync(archive));
    const asideName = readdirSync(data).find((n) => n.startsWith('pre-restore-'))!;
    const aside = join(data, asideName);
    assert.equal(statSync(aside).mode & 0o777, 0o700, 'the replaced data holds accounts: owner-only');
    assert.equal(readFileSync(join(aside, 'resume-tickets.json'), 'utf8'), '{"tickets":["after-backup"]}\n');
    assert.ok(existsSync(join(aside, 'players.db-wal')) && existsSync(join(aside, 'world', 'late.db')));
    // The restored databases open for writing, as the server opens them.
    for (const f of DBS) {
      const db = new DatabaseSync(join(data, f));
      db.exec('PRAGMA journal_mode = WAL');
      db.prepare('INSERT INTO t VALUES (?, ?)').run(2000, 'written after the restore');
      assert.equal((db.prepare('SELECT count(*) AS n FROM t').get() as { n: number }).n, 41);
      db.close();
    }
    // The next backup does not carry the moved-aside copy.
    const again = tool('backup-sqlite.mjs', '--data', data, '--out', out);
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /backup ok: 4 dbs/);
  } finally { for (const db of open.values()) db.close(); rmSync(base, { recursive: true, force: true }); }
});

test('a damaged archive, or one that is not a backup, is refused and the data dir is untouched', () => {
  const { base, data, open } = seed();
  try {
    for (const db of open.values()) db.close();
    open.clear();
    const before = snapshot(data);
    const untouched = (): void => {
      assert.deepEqual(snapshot(data), before);
      assert.deepEqual(readdirSync(data).filter((n) => /^([.]restore-|pre-restore-)/.test(n)), []);
    };
    const pack = (name: string, fill: (dir: string) => void): string => {
      const dir = join(base, name);
      mkdirSync(dir);
      fill(dir);
      assert.equal(spawnSync('tar', ['czf', `${name}.tar.gz`, '-C', name, '.'], { cwd: base }).status, 0);
      return join(base, `${name}.tar.gz`);
    };
    // A database file that is not a database.
    const torn = pack('torn', (d) => { writeFileSync(join(d, 'players.db'), 'x'.repeat(8192)); });
    let r = tool('restore-sqlite.mjs', '--archive', torn, '--data', data, '--apply');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /restore FAIL/);
    untouched();
    // No database at all.
    const empty = pack('empty', (d) => { writeFileSync(join(d, 'notes.txt'), 'hello\n'); });
    r = tool('restore-sqlite.mjs', '--archive', empty, '--data', data, '--apply');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /holds no \.db/);
    untouched();
    // A symbolic link inside the archive.
    const linked = pack('linked', (d) => {
      const db = new DatabaseSync(join(d, 'players.db'));
      db.exec('CREATE TABLE t (k INTEGER PRIMARY KEY, v TEXT)');
      db.close();
      symlinkSync('/etc/hostname', join(d, 'link.txt'));
    });
    r = tool('restore-sqlite.mjs', '--archive', linked, '--data', data, '--apply');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /not a plain file/);
    untouched();
    // A truncated archive.
    writeFileSync(join(base, 'cut.tar.gz'), readFileSync(linked).subarray(0, 40));
    r = tool('restore-sqlite.mjs', '--archive', join(base, 'cut.tar.gz'), '--data', data, '--apply');
    assert.equal(r.status, 1);
    untouched();
    // Missing arguments.
    assert.equal(tool('restore-sqlite.mjs', '--data', data).status, 2);
  } finally { for (const db of open.values()) db.close(); rmSync(base, { recursive: true, force: true }); }
});

test('--verify-ship: the newest archive name in the off-box listing must be recent', () => {
  const name = (msAgo: number): string => `sqlite-${new Date(Date.now() - msAgo).toISOString().replace(/[:.]/g, '-')}.tar.gz`;
  const HOUR = 3_600_000;
  const base = mkdtempSync(join(tmpdir(), 'bk-ship-'));
  try {
    // The listing command is the operator's own (rclone lsf ...); here it prints a file.
    const listing = (lines: string[]): string => { const f = join(base, 'listing.txt'); writeFileSync(f, lines.join('\n') + '\n'); return `cat ${JSON.stringify(f)}`; };
    let r = tool('backup-sqlite.mjs', '--verify-ship', listing([name(30 * HOUR), name(0.5 * HOUR), name(5 * HOUR)]));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /verify-ship ok: newest of 3 off-box archive\(s\)/);
    r = tool('backup-sqlite.mjs', '--verify-ship', listing([name(30 * HOUR), name(5 * HOUR)]));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /verify-ship FAIL: newest of 2/);
    assert.equal(tool('backup-sqlite.mjs', '--verify-ship', listing([name(30 * HOUR), name(5 * HOUR)]), '--max-age-hours', '6').status, 0);
    r = tool('backup-sqlite.mjs', '--verify-ship', listing(['readme.txt']));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /names no sqlite-/);
    assert.equal(tool('backup-sqlite.mjs', '--verify-ship', 'exit 3').status, 1, 'a failed listing is not a pass');
    assert.equal(tool('backup-sqlite.mjs', '--verify-ship').status, 2);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

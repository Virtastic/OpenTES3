// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// Shared SQLite open/migrate helper (docs/archive/SQLITE-CONSOLIDATION.md step 1). Every store that
// moves off JSON goes through here so the pragmas and the migration runner exist in ONE place.
//
// WAL is not optional. The shared dir (accounts, identities, locker, players) is opened by the
// front door AND by every world process at once — verified live: two processes against one
// /data. WAL is exactly the multi-process reader/writer case, and busy_timeout turns a
// concurrent writer from an instant SQLITE_BUSY throw into a short wait.
//
// The pre-existing social.db already runs WAL against that same shared dir, so this is the
// arrangement already proven in production here rather than a new bet.
import { DatabaseSync } from 'node:sqlite';
import { closeSync, existsSync, fdatasyncSync, fsyncSync, mkdirSync, openSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { Worker } from 'node:worker_threads';
import { log } from '../log';
import { guardedTimeout } from '../core/beat';
import { envValue } from '../envnames';

type Migration = {
  // Human label, logged when applied. Keep it descriptive: it is the schema's changelog.
  name: string;
  up: (db: DatabaseSync) => void;
  // OT3-278: runs OUTSIDE the migration's transaction, only when the migration is pending
  // (VACUUM INTO, the pre-migration backup, cannot run inside one). Best effort by contract:
  // a racing sibling process may run it too, which is harmless for a backup.
  before?: (db: DatabaseSync, path: string) => void;
};

// OT3-278: WAL growth. The default autocheckpoint (1000 pages) only runs when no reader holds
// an old snapshot; journal_size_limit truncates the -wal back to this after a checkpoint so a
// burst (a migration, a big sweep) does not leave a 1 GB file behind for the life of the db.
const WAL_SIZE_LIMIT = 64 * 1024 * 1024;

/** OT3-278: the refusal a corrupt database gets at boot. Exported for the test. */
export function corruptDbMessage(path: string, detail: string): string {
  return `${path} failed PRAGMA quick_check (${detail}). Refusing to start: writing to a corrupt `
    + 'database spreads the damage. Restore: stop every process using the data dir; move the file '
    + 'and its -wal/-shm aside (keep them); extract the newest sqlite-*.tar.gz written by '
    + 'tools/backup-sqlite.mjs and copy that file back into place; start again (server/README.md, '
    + 'Backups). Set OPENTES3_SQLITE_CHECK=off (or OMW_SQLITE_CHECK=off) only to inspect the damaged file, never to serve players.';
}

// One check per path per process: shared stores are opened by several owners in tests.
const checked = new Set<string>();

// Open a database, apply pragmas, and run any migrations not yet applied. Idempotent: the
// applied set is recorded in schema_migrations, so re-running is a no-op.
export function openDb(path: string, migrations: Migration[] = []): DatabaseSync {
  try {
    return openDbInner(path, migrations);
  } catch (err) {
    // A damaged header or page can fail any pragma before quick_check runs: same refusal.
    if (/malformed|not a database|SQLITE_CORRUPT|SQLITE_NOTADB/i.test(String(err)) && !/Refusing to start/.test(String(err))) {
      log('error', 'sqlite.corrupt', { db: path, detail: String(err) });
      throw new Error(corruptDbMessage(path, String(err)));
    }
    throw err;
  }
}

function openDbInner(path: string, migrations: Migration[]): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  const created = path !== ':memory:' && !existsSync(path);
  const db = new DatabaseSync(path);
  // busy_timeout FIRST, before anything that can contend. Switching journal_mode to WAL takes
  // a brief EXCLUSIVE lock, so if another process is mid-write at that moment a connection
  // with no timeout set yet fails outright with "database is locked" — which is precisely what
  // happens when a world process and the front door start together against the shared dir.
  // A two-process concurrent-write test caught this: one process lost every write.
  db.exec('PRAGMA busy_timeout = 5000');
  // WAL: concurrent readers do not block the writer, and a crash mid-write cannot shear the
  // file. Multi-process readers/writers on one file is exactly what WAL is for.
  //
  // Setting it needs a brief EXCLUSIVE lock, and busy_timeout does NOT cover every lock
  // conversion — a concurrent opener can still fail outright. Two things make that safe:
  // the mode is PERSISTENT in the file, so it only has to be set once ever; and a contended
  // attempt is retried rather than thrown. A two-process test caught both the ordering and
  // this: one process died on the pragma and lost every write.
  setWalMode(db);
  // FULL would fsync every commit (slow); NORMAL is the documented WAL pairing and still
  // crash-safe — a power loss can only lose the last commits, never corrupt the file.
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(`PRAGMA journal_size_limit = ${WAL_SIZE_LIMIT}`);
  // OT3-954: this connection never checkpoints. A checkpoint fsyncs the -wal and the .db, and on
  // this connection that is ON THE EVENT LOOP: the default autocheckpoint ran one inside whichever
  // commit crossed 1000 pages. The disk worker (below) checkpoints every database openDb opened,
  // PASSIVE (it never takes the write lock, so a commit here never waits for it), off the loop.
  db.exec('PRAGMA wal_autocheckpoint = 0');
  // OT3-278: a corrupt file is refused at boot with the restore steps, instead of serving
  // from it until a write hits the damaged page. quick_check is O(pages) without the index
  // cross-checks: measured ~0.3 s on a 3,000-character players.db (durability.test.ts).
  if (!created && !checked.has(path) && envValue('SQLITE_CHECK') !== 'off') {
    checked.add(path);
    const rows = db.prepare('PRAGMA quick_check').all() as Record<string, unknown>[];
    const first = rows.length ? String(Object.values(rows[0]!)[0]) : 'no result';
    if (rows.length !== 1 || first !== 'ok') {
      db.close();
      log('error', 'sqlite.corrupt', { db: path, detail: first });
      throw new Error(corruptDbMessage(path, rows.slice(0, 3).map((r) => String(Object.values(r)[0])).join('; ')));
    }
  }
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    appliedAt TEXT NOT NULL
  )`);
  const done = new Set(
    (db.prepare('SELECT name FROM schema_migrations').all() as { name: string }[]).map((r) => r.name),
  );
  const applied = db.prepare('SELECT 1 FROM schema_migrations WHERE name = ?');
  for (const m of migrations) {
    if (done.has(m.name)) continue;
    if (m.before) {
      try { m.before(db, path); } catch (err) { db.close(); throw new Error(`migration "${m.name}" pre-step failed on ${path}: ${String(err)}`); }
    }
    // One transaction per migration: a migration that throws leaves NOTHING behind, so the
    // next boot retries it from a clean state instead of resuming a half-applied schema.
    //
    // IMMEDIATE, and re-checked INSIDE the transaction. The `done` set above was read once,
    // before the loop, and a plain BEGIN is deferred — it takes no write lock until the first
    // write. So two processes opening the same shared database at the same moment both saw a
    // migration as pending and both ran it, and the second died on `CREATE TABLE ... already
    // exists`. That kills the WORLD PROCESS at boot, and the gateway starts its worlds
    // together, so it is exactly the shape that shows up on a busy launch and never in a test
    // that opens one database. Found by scripts/two-world-soak.ts at eight concurrent worlds.
    //
    // IMMEDIATE takes the write lock up front, which serialises the racing processes;
    // busy_timeout (set above, before anything can contend) makes the loser wait rather than
    // throw. The re-check is what the loser needs when it finally gets the lock.
    db.exec('BEGIN IMMEDIATE');
    try {
      if (applied.get(m.name) !== undefined) {
        db.exec('ROLLBACK'); // another process got there first; nothing to do and nothing wrong
        log('info', 'sqlite.migration_raced', { db: path, migration: m.name });
        continue;
      }
      m.up(db);
      db.prepare('INSERT INTO schema_migrations (name, appliedAt) VALUES (?, ?)')
        .run(m.name, new Date().toISOString());
      db.exec('COMMIT');
      log('info', 'sqlite.migrated', { db: path, migration: m.name });
    } catch (err) {
      rollback(db);
      throw new Error(`migration "${m.name}" failed on ${path}: ${String(err)}`);
    }
  }
  // OT3-278: a NEW file's directory entry is durable only once the directory is fsynced; a
  // power cut right after creation could otherwise lose the whole file, not just a commit.
  if (created) fsyncDir(dirname(path));
  if (path !== ':memory:') { dbPaths.set(db, path); diskWorker.watch(path); timeWrites(db, basename(path)); }
  return db;
}

// ---------------------------------------------------------------------------------------------
// OT3-3495: A SLOW WRITE SAYS ITS NAME. Commits are made on the event loop, without an fsync (OT3-954), but a plain write
// waits as long as the file system does, and server.loop_stalled cannot say for what. So everything that can write to the
// disk on a connection of openDb is timed: COMMIT and END, RELEASE (a savepoint that no transaction is round is one, and its
// RELEASE is the commit: a room saved on its own, cellstore.ts writeKey), BEGIN (IMMEDIATE waits for another process's lock)
// and each INSERT, UPDATE and DELETE (outside a transaction it is a commit itself; inside a large one it may spill). The line has the database, the
// kind of statement and the time; never the statement or its values, which can hold names.

/** One write of at least this long is logged (sqlite.slow_commit). The same as persist/atomic.ts SLOW_COMMIT_MS. */
export const SLOW_WRITE_MS = 500;
/** One line per database in this time; the others are counted into the next one. */
const SLOW_LINE_MS = 10_000;
const WRITES = /^\s*(COMMIT|END|RELEASE|BEGIN|INSERT|UPDATE|DELETE|REPLACE)\b/i;

export class SlowWrites {
  private readonly dbs = new Map<string, { until: number; more: number; worst: number }>();
  constructor(private readonly write: (fields: Record<string, unknown>) => void,
    private readonly clock: () => number = () => performance.now(),
    private readonly later: (fn: () => void, ms: number) => void = (fn, ms) => { guardedTimeout('slowWriteLine', fn, ms).unref(); }) {}

  /** Never throws: it runs after a commit that has landed, and nobody may take that for a failed one. */
  private say(fields: Record<string, unknown>): void { try { this.write(fields); } catch { /* only the line is lost */ } }

  note(db: string, op: string, ms: number): void {
    if (ms < SLOW_WRITE_MS) return;
    const now = this.clock(), d = this.dbs.get(db);
    if (d && now < d.until) {
      if (d.more++ === 0) this.later(() => this.rest(db), d.until - now);
      d.worst = Math.max(d.worst, ms);
      return;
    }
    // Counted ones still waiting: this one came before their timer (the loop stood still).
    this.dbs.set(db, { until: now + SLOW_LINE_MS, more: 0, worst: 0 });
    this.say({ db, op: d?.more ? 'several' : op, ms: Math.round(Math.max(ms, d?.worst ?? 0)), n: 1 + (d?.more ?? 0) });
  }

  /** The ones that were only counted, once their time is up. */
  private rest(db: string): void {
    const d = this.dbs.get(db);
    if (!d || d.more === 0) return;
    this.say({ db, op: 'several', ms: Math.round(d.worst), n: d.more });
    this.dbs.set(db, { until: this.clock() + SLOW_LINE_MS, more: 0, worst: 0 });
  }
}
const slowWrites = new SlowWrites((f) => log('warn', 'sqlite.slow_commit', f));

function timeWrites(db: DatabaseSync, name: string): void {
  const timed = <T>(op: string, fn: () => T): T => {
    const t0 = performance.now();
    try { return fn(); } finally { slowWrites.note(name, op, performance.now() - t0); }
  };
  const kind = (sql: string): string | undefined => WRITES.exec(sql)?.[1]!.toUpperCase();
  const exec = db.exec.bind(db), prepare = db.prepare.bind(db);
  db.exec = (sql) => { const op = kind(sql); if (op) timed(op, () => exec(sql)); else exec(sql); };
  db.prepare = (...a: Parameters<DatabaseSync['prepare']>) => {
    const st = prepare(...a), op = kind(a[0]);
    if (op) {
      const run = st.run.bind(st) as unknown as (...v: unknown[]) => ReturnType<typeof st.run>;
      (st as { run: unknown }).run = (...v: unknown[]) => timed(op, () => run(...v));
    }
    return st;
  };
}

/** OT3-954: the file a database openDb opened lives in (undefined for :memory:). */
export function dbPath(db: DatabaseSync): string | undefined {
  return dbPaths.get(db);
}
const dbPaths = new WeakMap<DatabaseSync, string>();

export function fsyncDir(dir: string): void {
  try { const fd = openSync(dir, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); } }
  catch { /* not supported on this platform/filesystem: best effort */ }
}

// Switch a database to WAL, tolerating a concurrent opener doing the same thing.
function setWalMode(db: DatabaseSync, attempts = 5): void {
  for (let i = 0; i < attempts; i++) {
    const mode = (db.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode;
    if (mode.toLowerCase() === 'wal') return; // already persistent in the file
    try {
      db.exec('PRAGMA journal_mode = WAL');
      return;
    } catch (err) {
      if (!/lock|busy/i.test(String(err)) || i === attempts - 1) throw err;
      // Spin briefly: the sibling holding the lock is mid-pragma, not mid-transaction.
      const until = Date.now() + 50;
      while (Date.now() < until) { /* short backoff */ }
    }
  }
}

/** Undo the open transaction. Finding 1813: on a full disk SQLite has undone it already, and a second ROLLBACK then
 *  throws "no transaction is active" in place of the reason, which is what stood in the log. */
export function rollback(db: DatabaseSync): void {
  try { db.exec('ROLLBACK'); } catch { /* it is gone already: the caller has the reason */ }
}

// Run fn inside a transaction, rolling back if it throws. This is the point of the move off
// JSON: multi-row writes that must not be observable half-done.
export function tx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    rollback(db);
    throw err;
  }
}

// Fold the WAL back into the main file and truncate it, NOW, on the calling thread: two fsyncs and
// the write lock for as long as they take. Only where nothing waits on the loop (OT3-954): a store's
// close() at shutdown, and the operator's export (net/admin/ops.ts), which tars the files right
// after. A store's sweep calls checkpointSoon instead, and backups read a live database through
// VACUUM INTO (tools/backup-sqlite.mjs), which needs no checkpoint. Best effort: a checkpoint
// cannot complete past a reader in another process.
export function checkpoint(db: DatabaseSync): void {
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* busy or closed: next flush */ }
}

// ---------------------------------------------------------------------------------------------
// OT3-954: THE DISK WORKER. Every fsync the persist layer needs happens on this thread, never on
// the event loop. In s463 one fsync (the intent commit, synchronous FULL) held the world's loop
// for ~14 s on a loaded disk and every client and the sim peer timed out at once. Measured with
// test/persiststall.test.ts (an LD_PRELOAD shim makes every fsync slow): the old code made 15
// fsyncs on the main thread in a few item moves and two sweeps.
//
// It does two things, both off the loop:
//   - checkpoints: PASSIVE, of every database openDb opened in this process, when its -wal has
//     grown past CHECKPOINT_BYTES (checked every CHECKPOINT_POLL_MS) or when a store asks
//     (checkpointSoon after a flush). PASSIVE never takes the write lock, so a commit on the loop
//     is never queued behind the checkpoint's fsyncs (FULL/RESTART/TRUNCATE would hold it). The
//     worker's connection is synchronous NORMAL, so a checkpoint syncs the -wal before it copies
//     and the .db before it lets the WAL restart: SQLite's own crash-safety order.
//   - sync(paths): fdatasync of each database's -wal and .db, for persist/atomic.ts, which uses
//     it to know when both sides of an item move are on the platter before it drops the records
//     that could otherwise redo them after a power cut.
// KEEP THE .db OPEN (OT3-3570). SQLite's lock on a .db is a POSIX lock, and closing ANY descriptor of a file drops every
// such lock the process has on it (sqlite.org/howtocorrupt.html, 2.2). So a .db opened here for a datasync stays open, one
// descriptor for each file. A -wal has no lock on it and is closed.
// While a server runs on a data dir, other programs open its databases read-only (sqlite3 -readonly, mode=ro).
// What stays on the loop: SQLite syncs a new WAL header once each time the WAL restarts (after a
// complete checkpoint), whatever the connection's settings short of OFF; it is required against
// corruption on power loss (sqlite.org ticket ff5be73dee). That is one in-place one-page datasync
// per CHECKPOINT_BYTES of writes per database, instead of one fsync per item move plus four per
// sweep.

/** OT3-954: the -wal size at which the disk worker checkpoints a database (the old
 *  wal_autocheckpoint was 1000 pages, ~4 MB). Fewer checkpoints = fewer WAL restarts, each of
 *  which syncs one header page on the writing connection. */
export const CHECKPOINT_BYTES = 4 * 1024 * 1024;
const CHECKPOINT_POLL_MS = 30_000;

// Plain JS, evaluated as a worker (no file to ship next to dist/*.mjs).
const WORKER_SRC = `
const { parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const watched = new Set();
const datasync = (file) => { // a -wal only: SQLite puts no lock on it
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  try { fs.fdatasyncSync(fd); } finally { fs.closeSync(fd); }
};
const held = new Map(); // .db path -> { fd, ino }: KEPT OPEN, see KEEP THE .db OPEN below
const datasyncDb = (file) => {
  let ino;
  try { ino = fs.statSync(file).ino; } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  let h = held.get(file);
  if (!h || h.ino !== ino) { h = { fd: fs.openSync(file, 'r'), ino }; held.set(file, h); }
  fs.fdatasyncSync(h.fd);
};
// OT3-3571: are workerData.bytes or more of the -wal in use? Not the file's size: SQLite starts the -wal over after a complete
// checkpoint and leaves the file as long as it was. A frame belongs to the run in use if it carries the header's salts.
const grown = (wal) => {
  const fd = fs.openSync(wal, 'r');
  try {
    const head = Buffer.alloc(32), salts = Buffer.alloc(8);
    if (fs.readSync(fd, head, 0, 32, 0) < 32) return false;
    const frame = 24 + head.readUInt32BE(8), at = 32 + (Math.ceil(workerData.bytes / frame) - 1) * frame;
    return fs.readSync(fd, salts, 0, 8, at + 8) === 8 && salts.equals(head.subarray(16, 24));
  } finally { fs.closeSync(fd); }
};
const checkpoint = (path, force) => {
  let size;
  try { size = fs.statSync(path + '-wal').size; } catch { if (!fs.existsSync(path)) watched.delete(path); return undefined; }
  if (size === 0 || (!force && (size < workerData.bytes || !grown(path + '-wal')))) return undefined;
  if (!fs.existsSync(path)) { watched.delete(path); return undefined; }
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout = 0');
    db.exec('PRAGMA synchronous = NORMAL');
    const r = db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get();
    return { path, size, busy: r.busy, log: r.log, checkpointed: r.checkpointed };
  } finally { db.close(); }
};
const poll = () => { for (const p of [...watched]) { try { checkpoint(p, false); } catch (e) { parentPort.postMessage({ op: 'error', path: p, error: String(e) }); } } };
setInterval(poll, workerData.pollMs);
parentPort.on('message', (m) => {
  if (m.op === 'watch') { watched.add(m.path); return; }
  try {
    if (m.op === 'checkpoint') { const r = checkpoint(m.path, m.force); if (m.id !== undefined) parentPort.postMessage({ op: 'done', id: m.id, result: r }); return; }
    if (m.op === 'sync') { for (const p of m.paths) { datasync(p + '-wal'); datasyncDb(p); } parentPort.postMessage({ op: 'done', id: m.id }); return; }
  } catch (e) { if (m.id !== undefined) parentPort.postMessage({ op: 'done', id: m.id, error: String(e) }); else parentPort.postMessage({ op: 'error', path: m.path, error: String(e) }); }
});
`;

class DiskWorker {
  private worker: Worker | undefined;
  private readonly watched = new Set<string>();
  private nextId = 1;
  private readonly waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  private get(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(WORKER_SRC, { eval: true, trackUnmanagedFds: false /* a lost worker closes no .db either */, workerData: { bytes: CHECKPOINT_BYTES, pollMs: CHECKPOINT_POLL_MS } });
    w.on('message', (m: { op: string; id?: number; error?: string; path?: string; result?: unknown }) => {
      if (m.op === 'error') { log('warn', 'sqlite.disk_worker_error', { db: m.path, error: m.error }); return; }
      const wait = m.id === undefined ? undefined : this.waiting.get(m.id);
      if (!wait) return;
      this.waiting.delete(m.id!);
      if (this.waiting.size === 0) w.unref();
      if (m.error) wait.reject(new Error(m.error)); else wait.resolve(m.result);
    });
    const lost = (why: string) => {
      if (this.worker !== w) return;
      this.worker = undefined; // the next request starts a new one
      log('error', 'sqlite.disk_worker_lost', { why });
      for (const [id, wait] of this.waiting) { this.waiting.delete(id); wait.reject(new Error(`disk worker lost: ${why}`)); }
    };
    w.on('error', (err) => lost(String(err)));
    w.on('exit', (code) => lost(`exit ${code}`));
    for (const p of this.watched) w.postMessage({ op: 'watch', path: p });
    // Never keeps a process (a tool, a test) alive on its own: referenced only while a request
    // is waiting for its answer. AFTER the listeners: adding one references the port again.
    w.unref();
    this.worker = w;
    return w;
  }

  watch(path: string): void {
    if (this.watched.has(path)) return;
    this.watched.add(path);
    this.get().postMessage({ op: 'watch', path });
  }

  private ask(msg: Record<string, unknown>): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const w = this.get();
      this.waiting.set(id, { resolve, reject });
      w.ref();
      w.postMessage({ ...msg, id });
    });
  }

  sync(paths: readonly string[]): Promise<void> {
    return this.ask({ op: 'sync', paths }).then(() => undefined);
  }

  checkpoint(path: string, force: boolean): Promise<unknown> {
    return this.ask({ op: 'checkpoint', path, force });
  }
}

const diskWorker = new DiskWorker();

/** OT3-954: what a disk-worker checkpoint did (PRAGMA wal_checkpoint's row), or undefined when
 *  the -wal was under CHECKPOINT_BYTES (and not forced) or gone. */
export type CheckpointResult = { path: string; size: number; busy: number; log: number; checkpointed: number } | undefined;

/** OT3-954: asks the disk worker to checkpoint this database (PASSIVE, off the event loop) if its
 *  -wal has grown past CHECKPOINT_BYTES, or at all with `force`. Never blocks and never rejects;
 *  callers need not await it (tests do). */
export function checkpointSoon(db: DatabaseSync, force = false): Promise<CheckpointResult> {
  const path = dbPaths.get(db);
  if (!path) return Promise.resolve(undefined);
  return diskWorker.checkpoint(path, force).then((r) => r as CheckpointResult, (err) => {
    log('warn', 'sqlite.checkpoint_failed', { db: path, error: String(err) }); // the poll retries
    return undefined;
  });
}

/** OT3-954: resolves once every listed database's -wal and .db have been fdatasync'ed, on the disk
 *  worker. The event loop never waits for the disk. */
export function syncDbs(dbs: readonly DatabaseSync[]): Promise<void> {
  const paths = dbs.map((d) => dbPaths.get(d)).filter((p): p is string => p !== undefined);
  return paths.length ? diskWorker.sync(paths) : Promise.resolve();
}

const bootFds = new WeakMap<DatabaseSync, number>();
/** OT3-954: the same, on the CALLING thread. Boot only (persist/atomic.ts replay), before any
 *  player is connected: there is no loop to stall yet. */
export function syncDbsNow(dbs: readonly DatabaseSync[]): void {
  for (const d of dbs) {
    const path = dbPaths.get(d);
    if (!path) continue;
    let wal: number | undefined, fd = bootFds.get(d);
    try { wal = openSync(`${path}-wal`, 'r'); } catch { /* none yet */ }
    if (wal !== undefined) { try { fdatasyncSync(wal); } finally { closeSync(wal); } }
    if (fd === undefined) { try { fd = openSync(path, 'r'); } catch { continue; } bootFds.set(d, fd); } // never closed: KEEP THE .db OPEN
    fdatasyncSync(fd);
  }
}

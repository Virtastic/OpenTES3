// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1715 (finding 255): ONE snapshot instant for every database of the data dir.
//
// A value moving between a cell and a character (container take/put, pickup, drop) changes two
// files: world.db and the shared players.db (persist/atomic.ts). The write-ahead records there
// (an intent row in world.db, a redo row in players.db) make any state a CRASH can leave
// recoverable: a crash stops both files at one instant. The backup used to copy the files one
// after the other (VACUUM INTO each, seconds apart on a big world.db), and a copy taken that way
// is a state no crash can produce: players.db copied before a move's step 2, world.db copied
// after its step 3 had already deleted the intent row. The restore then boots with the item gone
// from the container and never in the pack (or in both, the other way round), and no record left
// to repair it.
//
// The fix: take a write lock (BEGIN IMMEDIATE) on EVERY database, so no commit can land in any of
// them; while all are held, open a read transaction on each from a second connection (WAL: that
// pins the snapshot); release the write locks at once (milliseconds: the server's writers wait on
// their busy_timeout, they never fail). Then copy each pinned snapshot with SQLite's online backup
// API, which reads inside the open read transaction. The archive is the state of a kill -9 at one
// instant, which boot recovery (Atomic.recover) already repairs.
import { DatabaseSync, backup } from 'node:sqlite';

/**
 * Copies every `srcs[i]` to `dstFor(srcs[i])`, all as of one instant.
 * hooks.afterPin(): test seam, runs after the snapshots are pinned and the write locks released.
 * hooks.afterCopy(i): test seam, runs after srcs[i] is copied.
 */
export async function snapshotDbs(srcs, dstFor, hooks = {}) {
  if (typeof backup !== 'function') throw new Error('node:sqlite has no backup(): node >= 22.16 is required for a consistent backup');
  const open = (p) => { const d = new DatabaseSync(p); d.exec('PRAGMA busy_timeout = 5000'); return d; };
  const holders = [];
  const readers = [];
  try {
    // Lock in a fixed order: two backups at once cannot deadlock each other.
    for (const p of [...srcs].sort()) {
      const h = open(p);
      holders.push(h);
      h.exec('BEGIN IMMEDIATE');
    }
    for (const p of srcs) {
      const r = open(p);
      readers.push(r);
      r.exec('BEGIN');
      r.prepare('SELECT count(*) FROM sqlite_master').get(); // the read that pins the snapshot
    }
  } finally {
    for (const h of holders) { try { h.exec('ROLLBACK'); } catch {} h.close(); }
  }
  try {
    hooks.afterPin?.();
    for (let i = 0; i < srcs.length; i++) {
      await backup(readers[i], dstFor(srcs[i]));
      // The page copy carries the WAL flag; a rollback-journal file packs alone (no -wal/-shm
      // next to it in the archive). openDb turns WAL back on at boot.
      const d = new DatabaseSync(dstFor(srcs[i])); d.exec('PRAGMA journal_mode = DELETE'); d.close();
      hooks.afterCopy?.(i);
    }
  } finally {
    for (const r of readers) { try { r.exec('COMMIT'); } catch {} r.close(); }
  }
}

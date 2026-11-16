// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-503 (peer cluster Stage 4, OFF by default): leases in the SHARED dir, <shared>/leases.db.
//
// Several world processes ("layers", docs/PEER-CLUSTER-STAGE4.md) share the one store. Two
// things must have exactly one holder at a time across them:
//   scope 'account' -- which layer an account plays in (one layer per character: a character
//                      live in two layers is two sessions flushing one doc);
//   scope 'cell'    -- which process may write a shared cell row (a hub overflow copy that
//                      shares the cell's doc with its origin layer).
//
// A LEASE, NOT A LOCK. It expires (a dead process cannot hold anything forever) and carries an
// EPOCH that goes up every time the holder changes. A writer passes its epoch with every write
// it fences (`fenced`): a process that stalled past its expiry and woke up after someone else
// took the lease sees the epoch moved and must drop the write, which is what a plain
// "do I still hold it?" flag cannot tell it.
//
// SQLite WAL across processes is what the shared dir already runs (persist/sqlite.ts); every
// mutation is one BEGIN IMMEDIATE transaction, so two processes racing for one key serialise
// on the write lock and the loser re-reads the winner's row.

import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from './sqlite';

export type LeaseScope = 'account' | 'cell';

export interface Lease {
  scope: LeaseScope;
  key: string;
  owner: string;
  epoch: number;
  expiresAt: number; // ms since epoch
}

export type Acquired = { ok: true; lease: Lease } | { ok: false; held: Lease };

const MIGRATIONS = [
  {
    name: '001-leases',
    up: (db: DatabaseSync) => {
      db.exec(`CREATE TABLE leases (
        scope     TEXT NOT NULL,
        key       TEXT NOT NULL,
        owner     TEXT NOT NULL,
        epoch     INTEGER NOT NULL,
        expiresAt INTEGER NOT NULL,
        PRIMARY KEY (scope, key)
      )`);
      db.exec('CREATE INDEX leases_expiry ON leases (expiresAt)');
    },
  },
];

type Row = { scope: string; key: string; owner: string; epoch: number; expiresAt: number };
const toLease = (r: Row): Lease => ({ scope: r.scope as LeaseScope, key: r.key, owner: r.owner, epoch: Number(r.epoch), expiresAt: Number(r.expiresAt) });

export class LeaseStore {
  private readonly db: DatabaseSync;
  private readonly now: () => number;

  /** `path` is the db file; tests open two stores on one file to stand for two processes. */
  constructor(sharedDir: string, opts: { now?: () => number; file?: string } = {}) {
    this.db = openDb(join(sharedDir, opts.file ?? 'leases.db'), MIGRATIONS);
    this.now = opts.now ?? Date.now;
  }

  close(): void { try { this.db.close(); } catch { /* already closed */ } }

  // One write transaction; IMMEDIATE so the read below is the row the write replaces, not a
  // snapshot another process changed in between (the same race persist/sqlite.ts documents
  // for migrations).
  private immediate<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const out = fn(); this.db.exec('COMMIT'); return out; } catch (err) { this.db.exec('ROLLBACK'); throw err; }
  }

  private row(scope: LeaseScope, key: string): Row | undefined {
    return this.db.prepare('SELECT scope, key, owner, epoch, expiresAt FROM leases WHERE scope = ? AND key = ?')
      .get(scope, key) as Row | undefined;
  }

  /** Take or extend the lease. The current owner always gets it (an extension: same epoch);
   *  anyone else only once it has expired (a takeover: epoch + 1). */
  acquire(scope: LeaseScope, key: string, owner: string, ttlMs: number): Acquired {
    if (!(ttlMs > 0)) throw new Error('lease ttl must be > 0');
    return this.immediate(() => {
      const now = this.now();
      const r = this.row(scope, key);
      if (r && r.owner !== owner && Number(r.expiresAt) > now) return { ok: false as const, held: toLease(r) };
      const epoch = !r ? 1 : (r.owner === owner && Number(r.expiresAt) > now ? Number(r.epoch) : Number(r.epoch) + 1);
      const lease: Lease = { scope, key, owner, epoch, expiresAt: now + ttlMs };
      this.db.prepare(`INSERT INTO leases (scope, key, owner, epoch, expiresAt) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (scope, key) DO UPDATE SET owner = excluded.owner, epoch = excluded.epoch, expiresAt = excluded.expiresAt`)
        .run(scope, key, owner, epoch, lease.expiresAt);
      return { ok: true as const, lease };
    });
  }

  /** Extend a lease this owner holds at this epoch. False when it moved on (taken over, or
   *  released): the caller has lost it and must stop acting as its holder. An expired lease
   *  nobody took yet still renews -- the epoch proves nobody else wrote under it. */
  renew(scope: LeaseScope, key: string, owner: string, epoch: number, ttlMs: number): boolean {
    return this.immediate(() => {
      const r = this.row(scope, key);
      if (!r || r.owner !== owner || Number(r.epoch) !== epoch) return false;
      this.db.prepare('UPDATE leases SET expiresAt = ? WHERE scope = ? AND key = ?').run(this.now() + ttlMs, scope, key);
      return true;
    });
  }

  /** Give it up. Only the holder at that epoch can; a stale release is a no-op. The row is
   *  EXPIRED, not deleted: its epoch must survive, or the next holder would start again at 1
   *  and a stale writer still carrying epoch 1 would pass the fence. */
  release(scope: LeaseScope, key: string, owner: string, epoch: number): boolean {
    return this.immediate(() => {
      const res = this.db.prepare('UPDATE leases SET expiresAt = 0 WHERE scope = ? AND key = ? AND owner = ? AND epoch = ?')
        .run(scope, key, owner, epoch) as { changes: number | bigint };
      return Number(res.changes) > 0;
    });
  }

  /** The live holder, or undefined when free or expired. */
  holder(scope: LeaseScope, key: string): Lease | undefined {
    const r = this.row(scope, key);
    return r && Number(r.expiresAt) > this.now() ? toLease(r) : undefined;
  }

  /** The fencing check a writer runs before a write the lease guards. */
  fenced(scope: LeaseScope, key: string, owner: string, epoch: number): boolean {
    const r = this.row(scope, key);
    return !!r && r.owner === owner && Number(r.epoch) === epoch && Number(r.expiresAt) > this.now();
  }

  /** The row still names this owner at this epoch, live or expired. What a fenced WRITE needs:
   *  an expired lease nobody took yet proves nobody else wrote under it (the same rule as
   *  `renew`), so a renewal missed to SQLITE_BUSY never drops a write; a takeover, a handoff or
   *  a release-then-acquire moves the epoch and does. */
  owns(scope: LeaseScope, key: string, owner: string, epoch: number): boolean {
    const r = this.row(scope, key);
    return !!r && r.owner === owner && Number(r.epoch) === epoch;
  }

  /** Live leases of one scope held by `owner` (a layer's accounts or cells). */
  heldBy(scope: LeaseScope, owner: string): Lease[] {
    return (this.db.prepare('SELECT scope, key, owner, epoch, expiresAt FROM leases WHERE scope = ? AND owner = ? AND expiresAt > ?')
      .all(scope, owner, this.now()) as Row[]).map(toLease);
  }

  /** Drop rows expired for longer than `keepMs` (default a day). Never needed for correctness
   *  (an expired row is free); keeps the table small. Deleting resets a key's epoch, so only
   *  rows far older than any writer could plausibly stall are dropped. */
  sweep(keepMs = 24 * 3600_000): number {
    const res = this.db.prepare('DELETE FROM leases WHERE expiresAt <= ?').run(this.now() - keepMs) as { changes: number | bigint };
    return Number(res.changes);
  }
}

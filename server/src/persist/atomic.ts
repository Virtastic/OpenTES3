// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-278: ONE primitive for writes that must land together.
//
// A value moving between a cell doc and a character doc (container take/put, pickup, drop)
// changes two databases: the cells live in this world's world.db, the characters in the SHARED
// players.db every world writes. SQLite cannot commit across files atomically in WAL mode
// (ATTACH + one transaction is atomic per file only), so a kill -9 between the two flushes
// duplicated or lost the item. Instead, a write-ahead record ON BOTH SIDES:
//
//   1. world.db, ONE transaction: the cells + an intent row holding the character writes, already
//      encoded (PlayerStore.stageKeys).
//   2. players.db, ONE transaction: those character writes, each stamped with a rev, + a redo row
//      (cell_redo) holding the cell rows step 1 wrote.
//   3. Later, OFF the event loop: once both files have been fdatasync'ed (the disk worker,
//      persist/sqlite.ts), the intent row and the redo row are deleted.
//
// A kill -9 loses nothing the OS already has: before 1, neither side; after 1, the boot replays
// the character writes (only over a doc whose rev is older -- another world may have written the
// character since). A POWER CUT can take back the tail of either file independently (both are
// synchronous NORMAL), and a WAL file is lost as a suffix: a commit survives only if every
// earlier one in that file did. So at boot:
//   - an intent row in world.db (its player side may be gone): replay it, as above;
//   - a redo row in players.db above world.db's intent high-water (world.db lost step 1 and
//     everything after it): write those cell rows back.
// Whichever side survived, the other is redone; neither record is dropped before both sides are
// known to be on the platter (step 3).
//
// OT3-954: step 1 used to be synchronous FULL -- an fsync ON THE EVENT LOOP, so world.db held the
// commit before players.db was touched. On a loaded disk that one fsync took ~14 s in s463 and
// every client and the sim peer of the world timed out at once. The redo row is what replaces it:
// the order between the files no longer matters, so nothing here waits for the disk.
//
// Writes between two character docs (a trade) are one players.db transaction and need no
// intent: PlayerStore.batch().
import type { DatabaseSync } from 'node:sqlite';
import type { CellStore, RedoCell } from './cellstore';
import { applyStagedRows, type PlayerStore, type StagedDoc } from './playerstore';
import { syncDbs, syncDbsNow, tx } from './sqlite';
import { log } from '../log';
import { metrics } from '../metrics';

/** OT3-953: a commitTogether at least this long is logged (persist.slow_commit). */
export const SLOW_COMMIT_MS = 500;

/** OT3-954: the redo record's body (cell_redo.cells). */
type RedoBody = { ceiling: number; cells: RedoCell[] };

export class Atomic {
  /** Test seam: throws at a named step to simulate a crash there. */
  crashAt?: (step: 'afterIntent' | 'afterPlayers') => void;

  /** Test seam: the clock commitTogether is timed by (OT3-953). */
  clock: () => number = () => performance.now();

  /** OT3-954: resolves once both files are on the platter. The disk worker's fdatasync of each
   *  (persist/sqlite.ts): never on the event loop. A test seam. */
  durable: () => Promise<void> = () => syncDbs([this.cells.database, this.players.database]);

  /** OT3-954: intents whose both sides are written, waiting for `durable` before their records go. */
  private written: number[] = [];
  private cleanup: Promise<void> | undefined;

  constructor(private readonly players: PlayerStore, private readonly cells: CellStore) {}

  /** Persists the named character and cell docs together, now. Synchronous, and never waits for
   *  the disk (OT3-954): both commits are synchronous NORMAL (no fsync); the records that make a
   *  power cut recoverable are dropped later, off the loop. Timed (OT3-953): one that takes long
   *  stalls every socket of the world. */
  commitTogether(o: { players?: readonly string[]; cells?: readonly string[]; why: string }): void {
    const t0 = this.clock();
    try { this.commitTogetherNow(o); } finally {
      const ms = Math.round(this.clock() - t0);
      if (ms >= SLOW_COMMIT_MS) {
        log('warn', 'persist.slow_commit', { why: o.why, ms, players: (o.players ?? []).length, cells: o.cells ?? [] });
      }
    }
  }

  private commitTogetherNow(o: { players?: readonly string[]; cells?: readonly string[]; why: string }): void {
    const staged = this.players.stageKeys(o.players ?? []);
    const wrote: RedoCell[] = [];
    let id: number | undefined;
    try {
      id = this.cells.commitWithIntent(o.cells ?? [], o.why, staged.length ? JSON.stringify(staged) : undefined, (c) => wrote.push(c));
    } catch (err) {
      this.players.unstage(staged); // nothing landed: both sides stay dirty for the sweep
      metrics.persistIntents.inc({ outcome: 'failed' });
      log('error', 'persist.intent_failed', { why: o.why, error: String(err) });
      return;
    }
    if (id === undefined) return;
    this.crashAt?.('afterIntent');
    const seq = id;
    const redo = wrote.length ? (db: DatabaseSync) => {
      const body: RedoBody = { ceiling: this.cells.netIdCeilingNow, cells: wrote };
      db.prepare('INSERT OR REPLACE INTO cell_redo (world, seq, at, why, cells) VALUES (?, ?, ?, ?, ?)')
        .run(this.cells.worldKey, seq, Date.now(), o.why, JSON.stringify(body));
    } : undefined;
    if (!this.players.applyStaged(staged, redo)) {
      // The intent stays: the next boot replays it, and the docs are dirty again meanwhile
      // (a later, newer write outranks the replay by rev).
      metrics.persistIntents.inc({ outcome: 'deferred' });
      return;
    }
    this.crashAt?.('afterPlayers');
    this.written.push(seq);
    this.startCleanup();
    metrics.persistIntents.inc({ outcome: 'ok' });
  }

  /** OT3-954 step 3: one sync of both files covers every intent written before it started; the
   *  ones written meanwhile wait for the next. A failed sync keeps them (the boot replay is a
   *  no-op for them: every write is rev-guarded, every redo is below the high-water). */
  private startCleanup(): void {
    if (this.cleanup) return;
    this.cleanup = (async () => {
      while (this.written.length) {
        const ids = this.written.splice(0);
        try {
          await this.durable();
        } catch (err) {
          this.written.unshift(...ids);
          log('warn', 'persist.sync_failed', { intents: ids.length, error: String(err) });
          return;
        }
        try {
          this.cells.deleteIntents(ids);
          this.players.deleteRedo(this.cells.worldKey, ids);
        } catch (err) {
          log('warn', 'persist.intent_cleanup_failed', { intents: ids.length, error: String(err) }); // the boot drops them
        }
      }
    })().finally(() => { this.cleanup = undefined; });
  }

  /** OT3-954: waits for the record cleanup in flight (shutdown, SIGUSR1 flush, tests). */
  async drain(): Promise<void> {
    while (this.cleanup) await this.cleanup;
  }

  /** At boot, before anything reads a character or a cell: redoes whichever side of an item move
   *  a crash or a power cut took back. Blocking (fdatasync on this thread) is fine here: no player
   *  is connected yet. */
  replay(): number {
    const world = this.cells.worldKey;
    const high = this.cells.intentHighWater();
    const redos = this.players.redoRows(world);
    // A power cut took these commits (and everything after them) back from world.db, but not
    // their character side from players.db: write the cell rows back.
    const lost = redos.filter((r) => r.seq > high).map((r) => ({ seq: r.seq, why: r.why, ...(JSON.parse(r.cells) as RedoBody) }));
    if (lost.length) {
      this.cells.applyRedo(lost);
      for (const r of lost) {
        log('warn', 'persist.redo_applied', { seq: r.seq, why: r.why, cells: r.cells.map((c) => c.key) });
        metrics.persistIntents.inc({ outcome: 'redone' });
      }
    }
    let n = lost.length;
    const replayed: number[] = [];
    for (const it of this.cells.pendingIntents()) {
      const staged = JSON.parse(it.players) as StagedDoc[];
      const db = this.players.database;
      const { written } = tx(db, () => applyStagedRows(db, staged, Date.now(), true));
      replayed.push(it.id);
      log('warn', 'persist.intent_replayed', { id: it.id, why: it.why, applied: written, skippedNewer: staged.length - written.length });
      metrics.persistIntents.inc({ outcome: 'replayed' });
      n++;
    }
    if (replayed.length || redos.length) {
      // Both sides on the platter before either record goes.
      syncDbsNow([this.cells.database, this.players.database]);
      this.cells.deleteIntents(replayed);
      this.players.deleteRedo(world, redos.map((r) => r.seq));
    }
    return n;
  }
}

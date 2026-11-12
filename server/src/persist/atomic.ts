// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
//
// OT3-278: ONE primitive for writes that must land together.
//
// A value moving between a cell doc and a character doc (container take/put, pickup, drop)
// changes two databases: the cells live in this world's world.db, the characters in the SHARED
// players.db every world writes. SQLite cannot commit across files atomically in WAL mode
// (ATTACH + one transaction is atomic per file only), so a kill -9 between the two flushes
// duplicated or lost the item. Instead, a write-ahead intent:
//
//   1. world.db, ONE transaction, synchronous FULL: the cells + an intent row holding the
//      character writes, already encoded (PlayerStore.stageKeys).
//   2. players.db, one transaction: those character writes, each stamped with a rev.
//   3. world.db: the intent row is deleted.
//
// A crash before 1 commits loses both sides (consistent); after 1, the boot replay applies the
// character writes -- only over a doc whose rev is older, because another world may have
// written the character since. Writes between two character docs (a trade) are one players.db
// transaction and need no intent: PlayerStore.batch().
import type { CellStore } from './cellstore';
import { applyStagedRows, type PlayerStore, type StagedDoc } from './playerstore';
import { tx } from './sqlite';
import { log } from '../log';
import { metrics } from '../metrics';

export class Atomic {
  /** Test seam: throws at a named step to simulate a crash there. */
  crashAt?: (step: 'afterIntent' | 'afterPlayers') => void;

  constructor(private readonly players: PlayerStore, private readonly cells: CellStore) {}

  /** Persists the named character and cell docs together, now. Synchronous. */
  commitTogether(o: { players?: readonly string[]; cells?: readonly string[]; why: string }): void {
    const staged = this.players.stageKeys(o.players ?? []);
    let id: number | undefined;
    try {
      id = this.cells.commitWithIntent(o.cells ?? [], o.why, staged.length ? JSON.stringify(staged) : undefined);
    } catch (err) {
      this.players.unstage(staged); // nothing landed: both sides stay dirty for the sweep
      metrics.persistIntents.inc({ outcome: 'failed' });
      log('error', 'persist.intent_failed', { why: o.why, error: String(err) });
      return;
    }
    if (id === undefined) return;
    this.crashAt?.('afterIntent');
    if (!this.players.applyStaged(staged)) {
      // The intent stays: the next boot replays it, and the docs are dirty again meanwhile
      // (a later, newer write outranks the replay by rev).
      metrics.persistIntents.inc({ outcome: 'deferred' });
      return;
    }
    this.crashAt?.('afterPlayers');
    try { this.cells.deleteIntent(id); } catch { /* replayed (a no-op by rev) at the next boot */ }
    metrics.persistIntents.inc({ outcome: 'ok' });
  }

  /** At boot, before anything reads a character: applies every intent left by a crash. */
  replay(): number {
    let n = 0;
    for (const it of this.cells.pendingIntents()) {
      const staged = JSON.parse(it.players) as StagedDoc[];
      const db = this.players.database;
      const { written } = tx(db, () => applyStagedRows(db, staged, Date.now(), true));
      this.cells.deleteIntent(it.id);
      log('warn', 'persist.intent_replayed', { id: it.id, why: it.why, applied: written, skippedNewer: staged.length - written.length });
      metrics.persistIntents.inc({ outcome: 'replayed' });
      n++;
    }
    return n;
  }
}

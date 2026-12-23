// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-503 slice 4 (peer cluster Stage 4, OFF by default): the CROSS-LAYER CHAT RELAY, a mailbox
// per layer in the shared dir (<shared>/layerrelay.db). A whisper to someone in another layer,
// or a party line whose members are spread over layers, is posted to the recipient layer's
// mailbox; each layer takes its own mail on a short poll and delivers it locally.
//
// Why a table and not the gateway: every layer already shares this dir on one box (the Stage 4
// store, docs/PEER-CLUSTER-STAGE4.md section 3), so the relay needs no new channel, no new
// credential and keeps working while the gateway restarts. The cost is the poll interval
// ([gateway.layers] relayPollMs, 500 ms): fine for whispers and party chat, which is all this
// carries. Local chat ('say', world, global) stays per layer by design.
//
// Delivery is at most once: `take` reads and deletes in one BEGIN IMMEDIATE transaction. Mail
// older than maxAgeMs (a layer that was down) is dropped, not delivered late out of context.
// Postgres/Redis replace this file (LISTEN/NOTIFY, a stream) when layers leave one box.

import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDb, rollback } from './sqlite';

export type RelayKind = 'whisper' | 'party';

export interface RelayMail {
  id: number;
  kind: RelayKind;
  body: Record<string, unknown>;
  createdAt: number;
}

const MIGRATIONS = [
  {
    name: '001-relay',
    up: (db: DatabaseSync) => {
      db.exec(`CREATE TABLE relay (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        toLayer   TEXT NOT NULL,
        kind      TEXT NOT NULL,
        body      TEXT NOT NULL,
        createdAt INTEGER NOT NULL
      )`);
      db.exec('CREATE INDEX relay_to ON relay (toLayer, id)');
    },
  },
];

/** A line is a few hundred bytes; this bounds one layer's backlog if it stops taking. */
const MAX_BODY = 4096;

export class LayerRelay {
  private readonly db: DatabaseSync;
  private readonly now: () => number;

  constructor(sharedDir: string, opts: { now?: () => number; file?: string } = {}) {
    this.db = openDb(join(sharedDir, opts.file ?? 'layerrelay.db'), MIGRATIONS);
    this.now = opts.now ?? Date.now;
  }

  close(): void { try { this.db.close(); } catch { /* already closed */ } }

  /** Mail one item to a layer. False when the body is too big to be a chat line. */
  post(toLayer: string, kind: RelayKind, body: Record<string, unknown>): boolean {
    const text = JSON.stringify(body);
    if (text.length > MAX_BODY) return false;
    this.db.prepare('INSERT INTO relay (toLayer, kind, body, createdAt) VALUES (?, ?, ?, ?)').run(toLayer, kind, text, this.now());
    return true;
  }

  /** This layer's mail, oldest first, removed as it is read. Anything older than `maxAgeMs`
   *  (for any layer) is deleted undelivered. */
  take(layer: string, maxAgeMs = 60_000, limit = 500): RelayMail[] {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const cutoff = this.now() - maxAgeMs;
      this.db.prepare('DELETE FROM relay WHERE createdAt < ?').run(cutoff);
      const rows = this.db.prepare('SELECT id, kind, body, createdAt FROM relay WHERE toLayer = ? ORDER BY id LIMIT ?')
        .all(layer, limit) as { id: number; kind: string; body: string; createdAt: number }[];
      if (rows.length > 0) this.db.prepare('DELETE FROM relay WHERE toLayer = ? AND id <= ?').run(layer, rows[rows.length - 1]!.id);
      this.db.exec('COMMIT');
      const out: RelayMail[] = [];
      for (const r of rows) {
        try {
          out.push({ id: Number(r.id), kind: r.kind as RelayKind, body: JSON.parse(r.body) as Record<string, unknown>, createdAt: Number(r.createdAt) });
        } catch { /* a row this code did not write: skip it */ }
      }
      return out;
    } catch (err) {
      rollback(this.db);
      throw err;
    }
  }
}

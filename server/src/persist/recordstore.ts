// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M7 custom-record store: <dataDir>/world/records.db (SQLite). Player-made records (enchanted
// items, custom spells/potions) get a SERVER-issued recordNetId here — M3 showed that
// client-local dynamic record ids collide across clients, so a peer resolving a raw
// local id could land on an unrelated record. The id is minted once, persisted, and
// replayed to every joiner via RecordsSync, so every client resolves the same string.
//
// The ack path AWAITS durability: a client that holds an ack for a record the server forgot
// after a crash would carry a dangling id forever. node:sqlite writes synchronously and the
// WAL commit is durable when the statement returns, so create() is safe once run() returns.
//
// Insertion order IS the RecordsSync order, so rows carry an explicit autoincrement `seq`
// rather than relying on rowid ordering by accident.
//
// ONE REGISTRY PER DEPLOYMENT (backlog 315). The player doc crosses worlds while the ids used
// to be minted per world, from 1 in each: a friend's potion carried home resolved to another
// world's record or fell out of the doc. The file now lives on the SHARED dir and every world
// process opens it at once, so the id is minted INSIDE an immediate transaction from the
// counter row (never from this process's memory), and reads pull rows other processes appended
// (seq past the last one seen) before answering.

import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { checkpoint, checkpointSoon, openDb, rollback } from './sqlite';
import type { JsLike } from '../proto/lser';
import { log } from '../log';
import { timeFlush } from '../metrics';
import { sanitiseStoredRecord } from '../core/recordschema';

export type RecordKind =
  | 'spell' | 'potion' | 'enchantment' | 'armor' | 'weapon' | 'clothing' | 'book' | 'misc';

export const RECORD_KINDS: ReadonlySet<string> = new Set<RecordKind>([
  'spell', 'potion', 'enchantment', 'armor', 'weapon', 'clothing', 'book', 'misc',
]);

export interface CustomRecord {
  recordNetId: string;
  kind: RecordKind;
  data: JsLike;
  byAccount?: string; // informational: who authored it
  /** OT3-278: a stored body that is still out of bounds after sanitising; never delivered. */
  quarantined?: boolean;
}

const MIGRATIONS = [
  {
    name: '001-records',
    up: (db: DatabaseSync) => {
      db.exec(`CREATE TABLE records (
        seq        INTEGER PRIMARY KEY AUTOINCREMENT,
        recordNetId TEXT NOT NULL UNIQUE,
        kind       TEXT NOT NULL,
        data       TEXT NOT NULL,   -- JSON: the record body is free-form client data
        byAccount  TEXT
      )`);
      // nextId is a counter, not derivable from the rows: ids are never reused even after a
      // record is removed, so it is stored rather than computed as MAX(seq)+1.
      db.exec(`CREATE TABLE records_meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)`);
    },
  },
];

// OT3-581: keyed by a digest, not the whole body (a 48 KiB book text was held twice per record).
// Finding 1691: a made spell belongs to the account that made it (playerstate.ts handleSpellbook), so its key names the account.
// Finding 1696: an enchantment too. An item may name only an enchantment its maker owns or was sent (m7.ts recordCreate), and the
// second maker of an equal one was sent it for one connection only.
const OWN_KINDS = new Set(['spell', 'enchantment']);
const contentKey = (kind: string, json: string, account?: string | null): string =>
  createHash('sha256').update(OWN_KINDS.has(kind) ? `${kind}\0${account ?? ''}` : kind).update('\0').update(inOrder(json)).digest('base64');
// Finding 3854: the fields in one order. A browser lists them as its Lua happens to, so the same potion from two friends was two records and
// did not stack. Lists (the effects) keep theirs.
function inOrder(json: string): string {
  return JSON.stringify(JSON.parse(json), (_k, v: unknown) => (v !== null && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) : v));
}

// Finding 2767: what is kept of the cleared records, the oldest out first: one clean-up of the whole world, and in all 16 million
// characters (a made book has up to 48 K of text; a potion or a sword some 300).
export const CLEARED = { records: 10_000, chars: 16_000_000 };

export class RecordStore {
  private readonly db: DatabaseSync;
  private records: CustomRecord[] = [];
  private byId = new Map<string, CustomRecord>();
  // OT3-81: dedupe is a hash lookup, not a scan of every record (kind + body JSON -> record), and
  // the per-account counts the quota reads are kept in step as rows arrive.
  private byContent = new Map<string, CustomRecord>();
  private perAccount = new Map<string, number>();
  // Finding 2767: what remove() took, the newest of it (CLEARED), until the server stops; past that a number is unknown again. A page keeps the number of everything it
  // was given or made for as long as it is open, and the same brew made again is that number again: get() brings the record back.
  private cleared = new Map<string, { kind: RecordKind; data: string; byAccount?: string }>();
  private clearedChars = 0;
  private lastSeq = 0;
  private loaded: Promise<void>;
  private write: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.db = openDb(join(dataDir, 'world', 'records.db'), MIGRATIONS);
    this.loaded = this.load();
  }

  private async load(): Promise<void> {
    this.sync();
  }

  // Pull rows appended since the last read -- by this process or by a sibling world on the
  // same shared dir. Cheap (an indexed range on seq), and every read path runs it.
  private sync(): void {
    const rows = this.db
      .prepare('SELECT seq, recordNetId, kind, data, byAccount FROM records WHERE seq > ? ORDER BY seq')
      .all(this.lastSeq) as
      { seq: number; recordNetId: string; kind: string; data: string; byAccount: string | null }[];
    for (const r of rows) {
      this.lastSeq = r.seq;
      if (this.byId.has(r.recordNetId)) continue;
      // OT3-278 (wire F1): a body stored before the field schema existed may carry a script, a
      // retail enchantment or a field no honest client sends. Engines only ever get the cleaned
      // body; the row itself (and so the dedupe key below) is left as written.
      const clean = sanitiseStoredRecord(r.kind, JSON.parse(r.data));
      if (clean.dropped.length > 0 || clean.quarantine) {
        log('warn', 'records.sanitised', { recordNetId: r.recordNetId, kind: r.kind, dropped: clean.dropped.join(','), quarantine: clean.quarantine });
      }
      const rec: CustomRecord = {
        recordNetId: r.recordNetId,
        kind: r.kind as RecordKind,
        data: clean.data as JsLike,
        ...(r.byAccount ? { byAccount: r.byAccount } : {}),
        ...(clean.quarantine ? { quarantined: true } : {}),
      };
      this.records.push(rec);
      this.byId.set(rec.recordNetId, rec);
      this.byContent.set(contentKey(rec.kind, r.data, r.byAccount), rec);
      if (rec.byAccount) this.perAccount.set(rec.byAccount, (this.perAccount.get(rec.byAccount) ?? 0) + 1);
    }
  }

  ready(): Promise<void> {
    return this.loaded;
  }

  count(): number {
    this.sync();
    return this.records.length;
  }

  all(): CustomRecord[] {
    this.sync();
    return this.records;
  }

  /** The record with exactly this kind and body (`json` = JSON.stringify of the data), if any. Of the spells, only this account's. */
  findByContent(kind: string, json: string, account?: string): CustomRecord | undefined {
    this.sync();
    const rec = this.byContent.get(contentKey(kind, json, account));
    if (rec) this.note(rec.recordNetId);
    return rec;
  }

  /** How many records this account has authored. */
  countBy(account: string): number {
    this.sync();
    return this.perAccount.get(account) ?? 0;
  }

  /** Records this account authored, in creation order. */
  authoredBy(account: string): CustomRecord[] {
    this.sync();
    return this.records.filter((r) => r.byAccount === account);
  }

  // Finding 2811: the clean-up reads the databases for some seconds while the game goes on. What is asked for in that time, or made,
  // may be named by nothing it has read.
  private readonly notes = new Set<Set<string>>();
  private note(id: string): void { for (const n of this.notes) n.add(id); }
  /** Every id asked for or made from now until stop(). */
  noteNamed(): { ids: ReadonlySet<string>; stop(): void } {
    const ids = new Set<string>();
    this.notes.add(ids);
    return { ids, stop: () => { this.notes.delete(ids); } };
  }

  get(recordNetId: string): CustomRecord | undefined {
    this.note(recordNetId);
    if (!this.byId.has(recordNetId)) this.sync();
    return this.byId.get(recordNetId) ?? this.bringBack(recordNetId);
  }

  /** Finding 2767: somebody names a record that was cleared: it is stored again under its number, after what it names itself (a
   *  sword's enchantment, which the page needs first). */
  private bringBack(id: string): CustomRecord | undefined {
    const rec = this.cleared.get(id);
    if (!rec) return undefined;
    const enchant = (JSON.parse(rec.data) as { enchant?: unknown } | null)?.enchant;
    if (typeof enchant === 'string' && enchant !== id) this.get(enchant);
    try {
      this.db.prepare('INSERT OR REPLACE INTO records (recordNetId, kind, data, byAccount) VALUES (?, ?, ?, ?)')
        .run(id, rec.kind, rec.data, rec.byAccount ?? null);
    } catch (err) {
      log('error', 'records.bring_back_failed', { recordNetId: id, error: String(err) }); // kept: the next one who names it tries again
      return undefined;
    }
    this.forget(id);
    this.sync();
    log('info', 'records.brought_back', { recordNetId: id });
    return this.byId.get(id);
  }

  private forget(id: string): void {
    this.clearedChars -= this.cleared.get(id)?.data.length ?? 0;
    this.cleared.delete(id);
  }

  // Mints the id, appends, and resolves only once the row is durably committed.
  async create(kind: RecordKind, data: JsLike, byAccount?: string): Promise<CustomRecord> {
    let record!: CustomRecord;
    // The counter read, the row and the bumped counter go in ONE IMMEDIATE transaction: a
    // crash between them would either reissue an id or skip one, and the id is the thing
    // clients hold onto; a sibling process minting at the same moment waits on the write lock
    // (busy_timeout) and then reads the counter this one bumped.
    this.queue(() => {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const meta = this.db.prepare("SELECT v FROM records_meta WHERE k = 'nextId'").get() as
          { v: number } | undefined;
        const id = meta?.v ?? 1;
        record = { recordNetId: `mp_${kind}_${id}`, kind, data, ...(byAccount ? { byAccount } : {}) };
        this.db
          .prepare('INSERT INTO records (recordNetId, kind, data, byAccount) VALUES (?, ?, ?, ?)')
          .run(record.recordNetId, record.kind, JSON.stringify(record.data), record.byAccount ?? null);
        this.db
          .prepare("INSERT INTO records_meta (k, v) VALUES ('nextId', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v")
          .run(id + 1);
        this.db.exec('COMMIT');
      } catch (err) {
        rollback(this.db);
        throw err;
      }
    });
    await this.write;
    if (record === undefined) throw new Error('records: create did not commit');
    this.sync(); // picks up our own row (and any sibling's) in seq order
    this.note(record.recordNetId);
    return record;
  }

  /** OT3-377: delete these records (ids are never reused: the counter row stays). Resolves to how
   *  many rows went. Another world process keeps them in memory until it restarts; none of them
   *  can be named by a stored document, which is why they were chosen. An open page still can: get() (finding 2767). */
  async remove(ids: readonly string[]): Promise<number> {
    let removed = 0;
    this.queue(() => {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const del = this.db.prepare('DELETE FROM records WHERE recordNetId = ?');
        for (const id of ids) removed += Number(del.run(id).changes);
        this.db.exec('COMMIT');
      } catch (err) {
        rollback(this.db);
        removed = 0;
        throw err;
      }
    });
    await this.write;
    const gone = new Set(ids);
    this.records = this.records.filter((r) => !gone.has(r.recordNetId));
    for (const id of gone) {
      const rec = this.byId.get(id);
      if (!rec) continue;
      this.byId.delete(id);
      this.forget(id);
      const data = JSON.stringify(rec.data);
      this.cleared.set(id, { kind: rec.kind, data, ...(rec.byAccount ? { byAccount: rec.byAccount } : {}) });
      this.clearedChars += data.length;
      if (rec.byAccount) {
        const n = (this.perAccount.get(rec.byAccount) ?? 1) - 1;
        if (n > 0) this.perAccount.set(rec.byAccount, n); else this.perAccount.delete(rec.byAccount);
      }
    }
    for (const [k, rec] of [...this.byContent]) if (gone.has(rec.recordNetId)) this.byContent.delete(k);
    for (const id of this.cleared.keys()) {
      if (this.cleared.size <= CLEARED.records && this.clearedChars <= CLEARED.chars) break;
      this.forget(id);
    }
    return removed;
  }

  private queue(fn: () => void): void {
    this.write = this.write.then(() =>
      timeFlush('records', async () => fn()).catch((err) =>
        log('error', 'records.flush_failed', { error: String(err) }),
      ),
    );
  }

  async flush(): Promise<void> {
    await this.write;
    void checkpointSoon(this.db); // OT3-954: off the event loop (persist/sqlite.ts, the disk worker)
  }

  async close(): Promise<void> {
    await this.write;
    // OT3-954: shutdown only -- the loop has nothing left to serve. Folds the WAL back now (the sweeps
    // leave it to the disk worker), so the files a stopped world leaves are one .db each.
    checkpoint(this.db);
  }
}

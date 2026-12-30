// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-377: EVICTING CUSTOM RECORDS NOTHING REFERENCES. The record store is one registry per
// deployment with a ceiling (m7.ts MAX_CUSTOM_RECORDS), and every join replays all of it, so
// about fifty heavy crafters could fill it and stop enchanting and alchemy for everyone. A
// record that no character, cell, trade or mail row names can never be shown again, so it goes
// when the store nears the ceiling: oldest first, never the newest few (their item may still be
// in flight to a document), never one any stored row mentions.
//
// "Mentions" is a text match over every stored row of the databases that can hold an item
// (the players db including its snapshots, each world's cells, trades, social), the same
// pattern the join replay uses to find ids in an outbound body (recordRefsIn). Cruder than
// walking each document type, and so it cannot go stale when a new place for items is added.
//
// Finding 2765: A RECORD IS NAMED BY RECORDS TOO. A made sword names its enchantment in its own record and nowhere else, so the
// enchantment of a sword in somebody's pack was named by no stored row and went. Now nothing goes that a record names which
// stays: whoever made it, however new, quarantined or not (pickEvictable).
//
// Finding 2811: THE READING IS DONE ON A THREAD OF ITS OWN. It goes through every row of every database, which with a full week is
// gigabytes, and it did that on the event loop: the world stood still for everybody each time somebody with 1,000 made records brewed one
// more. Now nobody waits but one who is at the full number all the same (m7.ts roomFor).
// What is named meanwhile must not be lost. The thread takes its view of all databases in one moment, right after the stores were flushed,
// while the event loop stands still for it (some milliseconds): a thing carried from one database to another is in that view on one side at
// least. What comes to be named after it is asked for by its number, or has just been made, and the store notes that (RecordStore.noteNamed).
// Two conditions. (1) What a page names is looked up in the store only where the content table lists the items (server.ts knownItem);
// without that list, on a development server, every number passes unasked. (2) One world: a second world process on the same shared folder
// writes while this one stands still, and what is asked for there is not noted here. Finding 2767 brings back what goes all the same.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { log } from '../log';
import { guardedTimeout } from './beat';
import type { CustomRecord, RecordStore } from '../persist/recordstore';

const REF = /mp_(?:spell|potion|enchantment|armor|weapon|clothing|book|misc)_\d+/g;

/** The event loop waits at most this long for the thread's view, and for all of its reading. Too late: nothing is cleared this time. */
const VIEW_MS = 2_000;
const READ_MS = 60_000;

// Plain JS, evaluated as a worker (no file to ship next to dist/*.mjs), as persist/sqlite.ts does.
const WORKER_SRC = `
const { parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const REF = new RegExp(workerData.ref, 'g');
parentPort.once('message', (files) => {
  const open = [], ids = new Set();
  let file, error;
  try {
    for (file of files) {
      const db = new DatabaseSync(file, { readOnly: true });
      open.push([file, db]);
      db.exec('PRAGMA busy_timeout = 1000');
      db.exec('BEGIN');
      db.prepare('SELECT COUNT(*) FROM sqlite_master').get(); // the first read makes the view
    }
  } catch (e) { error = String(e); }
  Atomics.store(workerData.flag, 0, 1); Atomics.notify(workerData.flag, 0);
  try {
    for (const [f, db] of error ? [] : open) {
      file = f;
      for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
        for (const row of db.prepare('SELECT * FROM "' + name.replace(/"/g, '""') + '"').iterate()) {
          if (Atomics.load(workerData.flag, 1)) throw 'the server stops';
          for (const v of Object.values(row)) if (typeof v === 'string' && v.includes('mp_')) for (const m of v.match(REF) ?? []) ids.add(m);
        }
      }
    }
  } catch (e) { error = String(e); }
  for (const [, db] of open) try { db.close(); } catch { /* read only: nothing is lost */ }
  parentPort.postMessage(error ? { file, error } : { ids: [...ids] });
});
parentPort.postMessage('ready');
`;

/** Every custom record id any text value of any table of these databases names, as they are at one moment after `flush`. A missing file
 *  names nothing. Undefined (logged) when one of them cannot be read: the caller must then evict nothing. `stop` ends the reading, and the
 *  answer comes when nothing holds the databases any more: a store that closes waits for whoever still reads its file. */
export function namedInDbs(files: readonly string[], flush: () => Promise<void> = async () => {}, stop?: AbortSignal): Promise<Set<string> | undefined> {
  return new Promise((resolve) => {
    const flag = new Int32Array(new SharedArrayBuffer(8)); // the view stands; stop
    const w = new Worker(WORKER_SRC, { eval: true, workerData: { flag, ref: REF.source } });
    let over = false, flushing = false;
    const end = (ids: Set<string> | undefined, why?: { file?: string; error: string }): void => {
      if (over) return;
      over = true;
      clearTimeout(late); clearTimeout(slow); stop?.removeEventListener('abort', stopped);
      if (why) log(stop?.aborted ? 'info' : 'error', 'records.evict_scan_failed', { ...why });
      void w.terminate().finally(() => resolve(ids));
    };
    const late = guardedTimeout('evictScanLate', () => end(undefined, { error: `not read within ${READ_MS / 1000} s` }), READ_MS);
    let slow: NodeJS.Timeout | undefined;
    const stopped = (): void => {
      Atomics.store(flag, 1, 1);
      if (!flushing) slow = guardedTimeout('evictScanStop', () => end(undefined, { error: 'the server stops' }), 1_000); // it answers after the next row
    };
    if (stop?.aborted) stopped(); else stop?.addEventListener('abort', stopped);
    w.on('error', (e) => end(undefined, { error: String(e) }));
    w.on('exit', (code) => end(undefined, { error: `the thread ended with ${code}` }));
    w.on('message', (m: 'ready' | { ids?: string[]; file?: string; error?: string }) => {
      if (m !== 'ready') { if (m.ids) end(new Set(m.ids)); else end(undefined, { file: m.file, error: m.error ?? '?' }); return; }
      if (stop?.aborted) { end(undefined, { error: 'the server stops' }); return; }
      flushing = true;
      flush().then(() => {
        flushing = false;
        if (over) return;
        if (stop?.aborted) { end(undefined, { error: 'the server stops' }); return; }
        w.postMessage(files.filter((f) => existsSync(f)));
        // Nothing is written between the views of two databases: the writer is this thread, and it stands here.
        if (Atomics.wait(flag, 0, 0, VIEW_MS) === 'timed-out') end(undefined, { error: `no view of the databases within ${VIEW_MS} ms` });
      }).catch((e) => end(undefined, { error: String(e) }));
    });
  });
}

/** The databases to scan. `sharedDir` holds players, trades and social; each world keeps its
 *  cells in <world dir>/world/world.db. In a multi-world deployment (`sharedDir` is not the
 *  world's own dir) the sibling worlds beside it are scanned too. */
export function scanFiles(dataDir: string, sharedDir: string, siblingsDir?: string): string[] {
  const files = [join(sharedDir, 'players.db'), join(sharedDir, 'trades.db'), join(sharedDir, 'social.sqlite'), join(dataDir, 'world', 'world.db')];
  if (siblingsDir && sharedDir !== dataDir) {
    try {
      for (const d of readdirSync(siblingsDir, { withFileTypes: true })) {
        if (d.isDirectory()) files.push(join(siblingsDir, d.name, 'world', 'world.db'));
      }
    } catch { /* no siblings dir */ }
  }
  return [...new Set(files)];
}

export interface EvictOptions {
  /** Evict until the store holds at most this many records. */
  target: number;
  /** The newest this-many records are never evicted. */
  protectNewest: number;
  /** Databases to scan for references. */
  files: string[];
  /** OT3-1063 finding 041: only this account's records (`target` and `protectNewest` count them alone). */
  account?: string;
  /** Finding 2765: ids that stay in any case: what a record about to be stored names. Asked when the rows are picked. */
  keep?(): Iterable<string>;
  /** Brings the files up to date, or rejects: then something is known only in memory, and nothing may go. Finding 2811: called when the
   *  reading thread stands ready, so that little can change after it. */
  flush?(): Promise<void>;
  /** The server stops: end the reading, clear nothing. */
  stop?: AbortSignal;
}

export interface EvictResult { scanned: number; referenced: number; evicted: number; ok: boolean; ms: number }

/** The records this one names (a made item its enchantment). */
function namesIn(r: CustomRecord): string[] {
  const text = JSON.stringify(r.data) ?? '';
  return text.includes('mp_') ? [...new Set(text.match(REF) ?? [])].filter((id) => id !== r.recordNetId) : [];
}

/** Which records to evict: unreferenced, oldest first, never the newest `protectNewest`, until
 *  `count - evicted <= target`. Pure. Finding 2765: and named by no record of `every` that stays. `every` is the whole store, also
 *  when `pool` is one account's: a friend's sword may carry this account's enchantment. An enchantment is older than its item, so
 *  it can go one round after it. */
export function pickEvictable(pool: readonly CustomRecord[], referenced: ReadonlySet<string>, target: number, protectNewest: number,
  every: readonly CustomRecord[] = pool): string[] {
  const need = pool.length - target;
  if (need <= 0) return [];
  const namedBy = new Map<string, number>();
  for (const r of every) for (const id of namesIn(r)) namedBy.set(id, (namedBy.get(id) ?? 0) + 1);
  const gone = new Set<string>();
  const end = Math.max(0, pool.length - protectNewest);
  for (let before = -1; gone.size < need && gone.size > before;) {
    before = gone.size;
    for (let i = 0; i < end && gone.size < need; i++) {
      const r = pool[i]!, id = r.recordNetId;
      if (gone.has(id) || referenced.has(id) || (namedBy.get(id) ?? 0) > 0) continue;
      gone.add(id);
      for (const n of namesIn(r)) namedBy.set(n, namedBy.get(n)! - 1);
    }
  }
  return [...gone];
}

/** Scan (on its own thread), pick, remove. `flush` writes the player and cell stores first so the files are current. */
export async function evictUnreferenced(records: RecordStore, o: EvictOptions): Promise<EvictResult> {
  const t0 = Date.now();
  const named = records.noteNamed(); // finding 2811: from before the flush until the rows are gone
  const result: EvictResult = { scanned: 0, referenced: 0, evicted: 0, ok: false, ms: 0 };
  try {
    const read = await namedInDbs(o.files, o.flush, o.stop);
    const referenced = new Set<string>([...(read ?? []), ...named.ids, ...(o.keep?.() ?? [])]);
    const all = records.all();
    Object.assign(result, { scanned: all.length, referenced: referenced.size, ok: read !== undefined });
    if (read) {
      const pool = o.account === undefined ? all : all.filter((r) => r.byAccount === o.account);
      const ids = pickEvictable(pool, referenced, o.target, o.protectNewest, all);
      if (ids.length) result.evicted = await records.remove(ids);
      // Asked for between the choice and the end of it (a sword sent in with that enchantment): stored again under its number.
      for (const id of ids) if (named.ids.has(id) && records.get(id)) result.evicted--;
    }
  } finally { named.stop(); }
  result.ms = Date.now() - t0;
  log(result.ok ? 'info' : 'warn', 'records.evicted', { ...result, target: o.target, protectNewest: o.protectNewest, ...(o.account !== undefined ? { account: o.account } : {}) });
  return result;
}

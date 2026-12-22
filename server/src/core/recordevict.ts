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
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { log } from '../log';
import type { CustomRecord, RecordStore } from '../persist/recordstore';

const REF = /mp_(?:spell|potion|enchantment|armor|weapon|clothing|book|misc)_\d+/g;

/** Every custom record id any text value of any table of the database at `file` names.
 *  Missing or unreadable file = nothing (logged): an unreadable store makes `ok` false, and
 *  the caller must then evict nothing. */
export function idsInDb(file: string, into: Set<string>): boolean {
  if (!existsSync(file)) return true;
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 5000');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
    for (const { name } of tables) {
      for (const row of db.prepare(`SELECT * FROM "${name.replace(/"/g, '""')}"`).iterate() as Iterable<Record<string, unknown>>) {
        for (const v of Object.values(row)) {
          if (typeof v === 'string' && v.includes('mp_')) for (const m of v.match(REF) ?? []) into.add(m);
        }
      }
    }
    return true;
  } catch (err) {
    log('error', 'records.evict_scan_failed', { file, error: String(err) });
    return false;
  } finally {
    try { db?.close(); } catch { /* already closed */ }
  }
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
}

export interface EvictResult { scanned: number; referenced: number; evicted: number; ok: boolean; ms: number }

/** Which records to evict: unreferenced, oldest first, never the newest `protectNewest`, until
 *  `count - evicted <= target`. Pure. */
export function pickEvictable(all: readonly CustomRecord[], referenced: ReadonlySet<string>, target: number, protectNewest: number): string[] {
  const need = all.length - target;
  if (need <= 0) return [];
  const out: string[] = [];
  const end = Math.max(0, all.length - protectNewest);
  for (let i = 0; i < end && out.length < need; i++) {
    const r = all[i]!;
    if (!referenced.has(r.recordNetId)) out.push(r.recordNetId);
  }
  return out;
}

/** Scan, pick, remove. Callers flush the player and cell stores first so the files are current. */
export async function evictUnreferenced(records: RecordStore, o: EvictOptions): Promise<EvictResult> {
  const t0 = Date.now();
  const referenced = new Set<string>();
  let ok = true;
  for (const f of o.files) if (!idsInDb(f, referenced)) ok = false;
  const all = records.all();
  const result: EvictResult = { scanned: all.length, referenced: referenced.size, evicted: 0, ok, ms: 0 };
  if (ok) {
    const pool = o.account === undefined ? all : all.filter((r) => r.byAccount === o.account);
    const ids = pickEvictable(pool, referenced, o.target, o.protectNewest);
    if (ids.length) result.evicted = await records.remove(ids);
  }
  result.ms = Date.now() - t0;
  log(ok ? 'info' : 'warn', 'records.evicted', { ...result, target: o.target, protectNewest: o.protectNewest, ...(o.account !== undefined ? { account: o.account } : {}) });
  return result;
}

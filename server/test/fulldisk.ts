// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Every write into every database under `dir` fails as on a full disk (reading goes on, and SQLite undoes the transaction itself).
 *  Returns what makes room again. */
export function fullDisk(dir: string): () => void {
  const undo: (() => void)[] = [];
  for (const f of readdirSync(dir, { recursive: true }) as string[]) {
    if (!/\.(db|sqlite)$/.test(f)) continue;
    const db = new DatabaseSync(join(dir, f));
    db.exec('PRAGMA busy_timeout = 5000');
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((r) => r.name);
    const all = tables.flatMap((t) => ['INSERT', 'UPDATE', 'DELETE'].map((op) => ({ t, op, name: `full_${t}_${op}` })));
    db.exec(all.map((x) => `CREATE TRIGGER "${x.name}" BEFORE ${x.op} ON "${x.t}" BEGIN SELECT RAISE(ROLLBACK, 'database or disk is full'); END;`).join('\n'));
    undo.push(() => { db.exec(all.map((x) => `DROP TRIGGER "${x.name}";`).join('\n')); db.close(); });
  }
  if (undo.length === 0) throw new Error(`no database under ${dir}`);
  return () => { for (const u of undo.splice(0)) u(); };
}

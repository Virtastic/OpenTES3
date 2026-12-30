// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2547: THE DRY RUN OF [persist] stuckJournal = "apply" (src/core/journalback.ts). Lists every character whose stored journal or
// numbers the login would set back, by id only, and what it would do. It opens the database read only and writes nothing, ever.
//   node dist/tools/stuck-journal.mjs --players <a copy of players.db>
// JSON on stdout: { characters, wouldChange: [{ charId, what: [...] }] }. Exit 0 = read, 1 = could not be read, 2 = usage.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { journalBack } from '../src/core/journalback';
import { readFullDoc } from '../src/persist/playerstore';

export interface StuckJournalReport { characters: number; unreadable: string[]; wouldChange: { charId: string; what: string[] }[] }

export function stuckJournal(playersDb: string): StuckJournalReport {
  const db = new DatabaseSync(playersDb, { readOnly: true });
  try {
    const report: StuckJournalReport = { characters: 0, unreadable: [], wouldChange: [] };
    for (const row of db.prepare('SELECT key, doc FROM players ORDER BY key').iterate() as Iterable<{ key: string; doc: string }>) {
      report.characters++;
      try {
        const did = journalBack(readFullDoc(db, row.key, row.doc));
        if (did.length > 0) report.wouldChange.push({ charId: row.key, what: did.map((r) => r.what) });
      } catch { report.unreadable.push(row.key); }
    }
    return report;
  } finally { db.close(); }
}

export function isMainModule(url: string, argv1: string | undefined): boolean {
  return argv1 !== undefined && url === pathToFileURL(resolve(argv1)).href && /^stuck-journal\.(ts|mjs|js)$/.test(basename(argv1));
}

if (isMainModule(import.meta.url, process.argv[1])) {
  const at = process.argv.indexOf('--players'), file = at > 0 ? process.argv[at + 1] : undefined;
  if (!file || !existsSync(file)) {
    console.error('usage: stuck-journal --players <a copy of players.db>');
    process.exit(2);
  }
  try {
    const r = stuckJournal(file);
    console.log(JSON.stringify(r, null, 2));
    console.error(`${r.characters} characters read, ${r.wouldChange.length} would be set back, ${r.unreadable.length} could not be read. Nothing was written.`);
  } catch (err) {
    console.error(`could not read ${file}: ${(err as Error).message}`);
    process.exit(1);
  }
}

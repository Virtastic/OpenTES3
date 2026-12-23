// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-265: REPAIR CHARACTER FACTS WRITTEN IN THE SCANNER'S KEY SPACE.
//
// Facts (PlayerDoc.facts: cellKey -> "c:<refnum>:<contentFile>" -> Fact) are keyed by the
// world's content list (builtin.omwscripts = 0, Morrowind.esm = 1). Before a1d0e331,
// `/quest set ... effects` and tools/migrate-quest-facts.ts took the key straight from
// phase-refs.json, which numbers files as the SCANNER does (Morrowind.esm = 0): those facts name
// a ref of the wrong file (or of builtin.omwscripts, which holds none) and never apply.
//
// A fact key is REWRITTEN only when all of these hold:
//   - it is NOT a phase-relevant ref of its cell in the world's key space (then it is valid
//     as-is and never touched, whatever else matches);
//   - it IS a ref of its cell in the raw (scanner-keyed) phase-refs.json;
//   - mapped scanner -> world (rekeyPhaseTable's mapping) it becomes a key that IS a phase ref
//     of the cell, and the character has no fact under that key already (the SAME fact there:
//     `duplicate`, the scanner copy is dropped; a different one: `conflict`, left alone);
//   - AND IT IS PROVABLY NOT A WORLD KEY: its file index names no content plugin of the world's
//     list. In practice that is index 0 (builtin.omwscripts holds no refs, so `c:R:0` can only
//     be the scanner's Morrowind.esm), or any other index whose entry is not an .esm/.esp/
//     .omwaddon, or one past the end of the list.
// A key that matches everything above but whose index IS a plugin of the world's list is
// `ambiguous` and NEVER rewritten: `c:R:1` may be a scanner-space Tribunal ref, or a perfectly
// valid fact on Morrowind.esm ref R that the phase tables simply do not list (they hold only
// phase-relevant refs). Nothing in the store or the tables can tell the two apart -- that
// takes the plugin's own ref list -- so the tool reports it and a human decides (edit by hand
// from the report, with the backup). Facts written by the legacy paths on a Morrowind.esm ref
// are always index 0 and always provable; only their refs on the SECOND and later scanner files
// land here.
// A key whose file index names no content plugin that the rule above cannot place is reported
// `unresolved` and left alone. Any other key is not judged (a fact on a ref the tables do not
// list may be perfectly valid).
// A doc stamped with a different list (PlayerDoc.keyspace) is skipped: the server brings it
// into the world's list on load first; run again after that.
// Snapshots (players.db `snapshots`) are not rewritten: a restore from before the repair brings
// the old keys back and the tool can be run again.
//
// Dry run by default. --apply requires --backup-dir: a VACUUM INTO copy of players.db is
// written and integrity-checked first, then every rewrite commits in ONE transaction. A re-run
// after --apply finds nothing (a rewritten key is a valid world key). players.db is opened
// EXCLUSIVE: a live server holding it makes the tool refuse.
//
// Usage (from server/, server stopped):
//   node --import tsx tools/repair-fact-keys.ts --data <worldDataDir> [--shared <sharedDir>]
//        --tables <phaseTablesDir> [--content-list a,b,...] [--json] [--apply --backup-dir <dir>]
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFullDoc, writeFullDoc, type PlayerDoc } from '../src/persist/playerstore';
import { rekeyPhaseTable, scanIndexMap } from '../src/core/content-table';
import { contentRefKey, sameContentList } from '../src/proto/ref';
import { LiveStoreError, openExclusive, stampedContentList } from './migrate-quest-facts';
import { envValue } from '../src/envnames';
import { logToStderr } from '../src/log';

export interface RepairOptions {
  data: string;
  shared?: string;
  tables: string;
  contentList?: string[];
  apply?: boolean;
  backupDir?: string;
}
export interface KeyFinding {
  charId: string; cellKey: string; refKey: string;
  outcome: 'rewrite' | 'duplicate' | 'conflict' | 'ambiguous' | 'unresolved';
  to?: string; id?: string;
}
export interface RepairReport {
  mode: 'dry-run' | 'apply';
  playersDb: string; contentList: string[]; characters: number; facts: number;
  findings: KeyFinding[];
  skippedStamped: string[];
  backup?: string;
  applied?: { keysRewritten: number; duplicatesDropped: number; charactersWritten: number };
}

const PLUGIN = /\.(esm|esp|omwaddon)$/i;
const KEY = /^c:(-?\d+):(-?\d+)$/;

export function repairFactKeys(o: RepairOptions): RepairReport {
  if (o.apply && !o.backupDir) throw new Error('--apply requires --backup-dir <dir>');
  const playersPath = join(o.shared ?? o.data, 'players.db');
  const worldPath = join(o.data, 'world', 'world.db');
  let list = o.contentList;
  if (!list?.length && existsSync(worldPath)) {
    const w = openExclusive(worldPath, 'world.db');
    try { list = stampedContentList(w); } finally { w.close(); }
  }
  if (!list?.length) throw new Error('world.db has no content list stamped (world_global.content) and none was given (--content-list)');
  const world = list;

  const read = (f: string): unknown => JSON.parse(readFileSync(join(o.tables, f), 'utf8'));
  const order = existsSync(join(o.tables, 'phase-load-order.json')) ? read('phase-load-order.json') : undefined;
  const scanOrder = Array.isArray(order) && order.every((n) => typeof n === 'string') ? order as string[] : undefined;
  const raw = read('phase-refs.json') as Record<string, Record<string, { id?: string }>>;
  const wire = rekeyPhaseTable(raw, scanOrder, world);
  const lc = <T>(t: Record<string, T>): Map<string, T> => new Map(Object.entries(t).map(([k, v]) => [k.toLowerCase(), v]));
  const rawByCell = lc(raw), wireByCell = lc(wire);
  const scanToWorld = scanIndexMap(scanOrder, world);

  const players = openExclusive(playersPath, 'players.db');
  try {
    const rows = players.prepare('SELECT key, doc FROM players').all() as { key: string; doc: string }[];
    const report: RepairReport = {
      mode: o.apply ? 'apply' : 'dry-run', playersDb: playersPath, contentList: world,
      characters: rows.length, facts: 0, findings: [], skippedStamped: [],
    };
    const rewrites = new Map<string, PlayerDoc>();
    for (const row of rows) {
      const doc = readFullDoc(players, row.key, row.doc); // OT3-278: facts live in player_facts
      if (!doc.facts) continue;
      if (doc.keyspace && !sameContentList(doc.keyspace, world)) { report.skippedStamped.push(row.key); continue; }
      let touched = false;
      for (const [cellKey, facts] of Object.entries(doc.facts)) {
        const w = wireByCell.get(cellKey.toLowerCase()) ?? {};
        const r = rawByCell.get(cellKey.toLowerCase()) ?? {};
        for (const refKey of Object.keys(facts)) {
          report.facts++;
          if (refKey in w) continue; // valid as-is: never touched
          const m = KEY.exec(refKey);
          if (!m) continue;
          const file = Number(m[2]);
          const to = scanToWorld.get(file);
          const target = to === undefined ? undefined : contentRefKey(Number(m[1]), to);
          // Provably not a world key: the index names no plugin of the world's list.
          const notWorld = !PLUGIN.test(world[file] ?? '');
          if (refKey in r && target !== undefined && target in w) {
            const id = w[target]?.id;
            if (!notWorld) { report.findings.push({ charId: row.key, cellKey, refKey, outcome: 'ambiguous', to: target, ...(id ? { id } : {}) }); continue; }
            if (target in facts) {
              // OT3-305: the SAME fact under the right key already (kill credit wrote c:R:1, a later
              // `/quest set ... effects` the scanner's c:R:0): the scanner copy is redundant and is
              // dropped. A different fact there is a real conflict: left alone, decided by hand.
              const same = JSON.stringify(facts[target]) === JSON.stringify(facts[refKey]);
              report.findings.push({ charId: row.key, cellKey, refKey, outcome: same ? 'duplicate' : 'conflict', to: target, ...(id ? { id } : {}) });
              if (same) { delete facts[refKey]; touched = true; }
              continue;
            }
            report.findings.push({ charId: row.key, cellKey, refKey, outcome: 'rewrite', to: target, ...(id ? { id } : {}) });
            facts[target] = facts[refKey]!;
            delete facts[refKey];
            touched = true;
          } else if (notWorld) {
            report.findings.push({ charId: row.key, cellKey, refKey, outcome: 'unresolved' });
          }
        }
      }
      if (touched) rewrites.set(row.key, doc);
    }
    if (o.apply && rewrites.size) {
      const dir = resolve(o.backupDir!);
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `players-factkeys-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
      players.prepare('VACUUM INTO ?').run(file);
      const b = new DatabaseSync(file, { readOnly: true });
      try {
        const ok = (b.prepare('PRAGMA integrity_check').get() as Record<string, unknown>)['integrity_check'];
        if (ok !== 'ok') throw new Error(`backup ${file} failed integrity_check: ${String(ok)}`);
        const n = (b.prepare('SELECT count(*) AS n FROM players').get() as { n: number }).n;
        if (n !== rows.length) throw new Error(`backup ${file} holds ${n} characters, players.db ${rows.length}`);
      } finally { b.close(); }
      report.backup = file;
      players.exec('BEGIN IMMEDIATE');
      try {
        for (const [key, doc] of rewrites) writeFullDoc(players, key, doc); // the server splits it again
        players.exec('COMMIT');
      } catch (e) { players.exec('ROLLBACK'); throw e; }
      report.applied = { keysRewritten: report.findings.filter((f) => f.outcome === 'rewrite').length,
        duplicatesDropped: report.findings.filter((f) => f.outcome === 'duplicate').length, charactersWritten: rewrites.size };
    }
    return report;
  } finally {
    players.close();
  }
}

export function formatRepairReport(r: RepairReport): string {
  const out: string[] = [];
  out.push(`repair-fact-keys (${r.mode}): ${r.playersDb}, ${r.characters} characters, ${r.facts} facts, key space ${r.contentList.join(',')}`);
  for (const f of r.findings) {
    out.push(`  ${f.outcome.padEnd(10)} ${f.charId} ${f.cellKey} ${f.refKey}${f.to ? ` -> ${f.to}` : ''}${f.id ? ` (${f.id})` : ''}`);
  }
  for (const k of r.skippedStamped) out.push(`  skipped    ${k}: stamped with another content list (let the server load it first)`);
  const n = (o: KeyFinding['outcome']): number => r.findings.filter((f) => f.outcome === o).length;
  out.push(`totals: rewrite ${n('rewrite')}, duplicate ${n('duplicate')}, conflict ${n('conflict')}, ambiguous ${n('ambiguous')}, unresolved ${n('unresolved')}, skipped ${r.skippedStamped.length}`);
  if (n('ambiguous')) out.push('ambiguous: may be a valid fact on a ref the phase tables do not list; never rewritten. Check each by hand.');
  if (r.backup) out.push(`backup: ${r.backup}\n  restore: stop the server; cp ${r.backup} ${r.playersDb}; rm -f ${r.playersDb}-wal ${r.playersDb}-shm`);
  if (r.applied) out.push(`applied: ${r.applied.keysRewritten} keys rewritten, ${r.applied.duplicatesDropped} duplicates dropped, in ${r.applied.charactersWritten} characters`);
  else if (r.mode === 'dry-run' && (n('rewrite') || n('duplicate'))) out.push('dry run: nothing written. Re-run with --apply --backup-dir <dir> to rewrite.');
  return out.join('\n');
}

function cli(argv: string[]): number {
  logToStderr();
  const opt = (k: string): string | undefined => { const i = argv.indexOf(k); return i === -1 ? undefined : argv[i + 1]; };
  const flag = (k: string): boolean => argv.includes(k);
  const data = opt('--data');
  if (!data || flag('--help')) {
    console.error('usage: node --import tsx tools/repair-fact-keys.ts --data <dir> [--shared <dir>] --tables <dir> '
      + '[--content-list <a,b,...>] [--json] [--apply --backup-dir <dir>]');
    return 2;
  }
  try {
    const r = repairFactKeys({
      data: resolve(data), ...(opt('--shared') ? { shared: resolve(opt('--shared')!) } : {}),
      tables: resolve(opt('--tables') ?? envValue('PHASE_TABLES') ?? 'phase-tables'),
      ...(opt('--content-list') ? { contentList: opt('--content-list')!.split(',') } : {}),
      apply: flag('--apply'), ...(opt('--backup-dir') ? { backupDir: opt('--backup-dir')! } : {}),
    });
    console.log(flag('--json') ? JSON.stringify(r, null, 2) : formatRepairReport(r));
    return 0;
  } catch (e) {
    console.error(`repair-fact-keys: ${e instanceof Error ? e.message : String(e)}`);
    return e instanceof LiveStoreError ? 3 : 1;
  }
}

// OT3-278: also by NAME. Bundled into dist/tools/ (esbuild.mjs), repair-fact-keys carries this
// module inside it and both share the bundle's import.meta.url, so the URL test alone would run
// BOTH tools' cli from either bundle.
export const isMainModule = (url: string, argv1: string | undefined): boolean =>
  url === pathToFileURL(argv1 ?? '').href && /(^|[\\/])repair-fact-keys\.[cm]?[jt]s$/.test(argv1 ?? '');
if (isMainModule(import.meta.url, process.argv[1])) process.exitCode = cli(process.argv.slice(2));
